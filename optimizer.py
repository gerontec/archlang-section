#!/usr/bin/env python3
"""optimizer.py - route the underfloor-heating connection pipes by itself.

Given only the fixed things of the .arch source, this script plans the connection routes,
the manifold ports and the room entries that `# @fbh … via=… entry=… dir=…` otherwise spell out
by hand:

  fixed      # @fbh-manifold   where the manifold is
             # @fbh-opening    wall openings for the pipes (D1, D2, …)
             # @fbh-passage    floor-level openings in a wall without a door leaf, e.g. an archway
             # @fbh            per circuit only room data: hk, name, region, exclude, spacing, pipe, mode
  ignored    via, entry, dir of the @fbh lines (the hand-made plan, only used for comparison)

Method: the floor of all heating regions plus the openings becomes a 50 mm grid. Every circuit
is routed from the manifold to the edge of its own region by Dijkstra, the farthest circuit
first. A step costs its length, more away from the walls (pipes belong along the walls, the room
stays free for the spiral) and more in rooms whose circuit is mostly off (mode "aus" / "selten":
the transit pipes would heat a room that should stay cold). Each routed pair then blocks a lane
of PAIR_LANE mm, so the next pair runs beside it; inside wall openings the lanes may share.
Ports on the manifold are handed out in the order the routes leave it, so the pairs do not cross;
port 1 (default the northmost, "ganz links" seen from the room) stays free.

The spirals are then laid by floor_heating.build, exactly like the hand-made plan.

Output: a copy of the .arch with the optimised @fbh lines (<out>.arch), the heating sheet
<base>_opt_fbh.svg/png drawn from it, an A4 PDF (fbh_a4.py) and a comparison table on stdout.

Usage: optimizer.py <plan.arch> <base> [--level 0] [--out DIR] [--free-port 1] [--ports 8]
  <base> = path without extension of the level's export, e.g. ~/Dokumente/Plan/archlang/haus_arch.L0
"""
import argparse
import os
import re
import shutil
import subprocess
import sys

import numpy as np
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from shapely.geometry import LineString, Point, box
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import floor_heating as fh  # noqa: E402

CELL = 50.0            # grid, mm
WALL_BAND = 350.0      # within this distance of a region edge a step costs 1, else INNER
INNER = 4.0            # cost factor of a step in the open room
TURN = 600.0           # cost of a corner, mm of straight pipe
EXCLUDED = 3.0         # cost factor under furniture/fixtures (exclude= areas): possible, not wanted
COLD = {"aus": 1.6, "selten an": 1.3}    # cost factor of a transit step through a room of this mode
FAN = 600.0           # mm around the manifold where the pairs fan out to their ports: no lanes there
MOUTH = 250.0         # mm before and behind a wall opening where pairs may bunch up
PAIR_LANE = 130.0      # mm one supply+return pair takes in a bundle (as floor_heating: 60 gap + pipe + clearance)


def passages(arch, level):
    """`# @fbh-passage level=… rect=x0,y0,x1,y1 [text=…]`: floor-level openings without a pipe opening tag."""
    out = []
    for line in open(arch, encoding="utf-8"):
        m = re.match(r"\s*#\s*@fbh-passage\s+(.*)", line)
        if m:
            kv = fh._kv(m.group(1))
            if int(kv.get("level", 0)) == level:
                out.append(tuple(float(t) for t in kv["rect"].split(",")))
    return out


class Grid:
    def __init__(self, circuits, manifold, holes, extra):
        self.rooms = [(c, self._poly(c)) for c in circuits]
        floor = unary_union([unary_union([box(*r) for r in c["regions"]]) for c in circuits])
        self.gates = unary_union([box(*h["rect"]) for h in holes] + [box(*r) for r in extra])
        self.man = box(*manifold["rect"])
        free = unary_union([floor, self.gates, self.man])
        x0, y0, x1, y1 = free.bounds
        self.x0, self.y0 = x0, y0
        self.nx, self.ny = int((x1 - x0) // CELL) + 1, int((y1 - y0) // CELL) + 1
        xs = x0 + CELL / 2 + CELL * np.arange(self.nx)
        ys = y0 + CELL / 2 + CELL * np.arange(self.ny)
        self.X, self.Y = np.meshgrid(xs, ys)
        cx, cy = self.X.ravel(), self.Y.ravel()
        self.free = shapely.contains_xy(free, cx, cy)
        self.gate = shapely.contains_xy(self.gates, cx, cy) | shapely.contains_xy(self.man, cx, cy)
        # base cost: near a wall 1, in the open INNER, under furniture EXCLUDED
        d = shapely.distance(shapely.boundary(floor), shapely.points(cx, cy))
        self.base = np.where(d <= WALL_BAND, 1.0, INNER)
        excl = unary_union([box(*e) for c in circuits for e in c["excludes"]]) if any(c["excludes"] for c in circuits) else None
        if excl is not None:
            self.base = np.where(shapely.contains_xy(excl, cx, cy), np.maximum(self.base, EXCLUDED), self.base)
        self.base[self.gate] = 1.0
        self.room_of = np.full(cx.size, -1)
        for i, (c, poly) in enumerate(self.rooms):
            self.room_of[shapely.contains_xy(unary_union([box(*r) for r in c["regions"]]), cx, cy)] = i
        self.fan = shapely.contains_xy(self.man.buffer(FAN), cx, cy)
        if not self.gates.is_empty:                     # the mouths of the openings: pairs bunch up there
            self.fan |= shapely.contains_xy(self.gates.buffer(MOUTH), cx, cy)
        self.blocked = np.zeros(cx.size, bool)

    @staticmethod
    def _poly(c):
        p = unary_union([box(*r) for r in c["regions"]])
        return p.difference(unary_union([box(*e) for e in c["excludes"]])) if c["excludes"] else p

    def idx(self, x, y):
        i = int((x - self.x0) // CELL)
        j = int((y - self.y0) // CELL)
        return min(max(j, 0), self.ny - 1) * self.nx + min(max(i, 0), self.nx - 1)

    def xy(self, k):
        return self.X.ravel()[k], self.Y.ravel()[k]

    def nearest_free(self, x, y):
        ok = np.flatnonzero(self.free & ~self.blocked)
        d = (self.X.ravel()[ok] - x) ** 2 + (self.Y.ravel()[ok] - y) ** 2
        return ok[int(np.argmin(d))]

    def graph(self, own, cold=True):
        """Graph over (cell, heading) states: a step to the 4-neighbour in the heading costs its length
        (times the cell costs), turning on the spot costs TURN. So the cheapest route is straight runs
        with few corners, as pipes are laid, not a staircase."""
        cost = self.base.copy()
        for i, (c, _) in enumerate(self.rooms):
            f = COLD.get(c.get("mode", ""), 1.0)
            if cold and f != 1.0 and i != own:
                cost[self.room_of == i] *= f
        ok = self.free & ~self.blocked
        n = self.nx * self.ny
        k = np.arange(n).reshape(self.ny, self.nx)
        rows, cols, w = [], [], []
        # headings 0 E, 1 W, 2 S, 3 N
        for d, (a, b) in enumerate(((k[:, :-1], k[:, 1:]), (k[:, 1:], k[:, :-1]), (k[:-1, :], k[1:, :]), (k[1:, :], k[:-1, :]))):
            a, b = a.ravel(), b.ravel()
            m = ok[a] & ok[b]
            a, b = a[m], b[m]
            rows.append(a * 4 + d)
            cols.append(b * 4 + d)
            w.append(CELL * (cost[a] + cost[b]) / 2)
        cells = np.flatnonzero(ok)
        for d in range(4):
            for e in range(4):
                if d != e:
                    rows.append(cells * 4 + d)
                    cols.append(cells * 4 + e)
                    w.append(np.full(cells.size, TURN))
        return coo_matrix((np.concatenate(w), (np.concatenate(rows), np.concatenate(cols))), shape=(4 * n, 4 * n)).tocsr()

    def route(self, src, own):
        """Cheapest path from cell `src` to a cell of the circuit's own region (not in an opening)."""
        g = self.graph(own)
        dist, pred, _ = dijkstra(g, indices=[src * 4 + d for d in range(4)], return_predecessors=True, min_only=True)
        dcell = dist.reshape(-1, 4).min(axis=1)
        target = (self.room_of == own) & ~self.gate & np.isfinite(dcell)
        # enter far enough inside to leave room for the pair: at least one lane from the region edge
        own_poly = self.rooms[own][1]
        cx, cy = self.X.ravel(), self.Y.ravel()
        inner = shapely.contains_xy(own_poly.buffer(-PAIR_LANE / 2), cx, cy)
        cand = np.flatnonzero(target & inner)
        if cand.size == 0:
            return None, np.inf
        end = cand[int(np.argmin(dcell[cand]))]
        state = end * 4 + int(np.argmin(dist[end * 4:end * 4 + 4]))
        path = [end]
        while pred[state] >= 0:                         # back to a source state (pred -1)
            state = pred[state]
            if state // 4 != path[-1]:
                path.append(state // 4)
        if path[-1] != src:
            return None, np.inf
        return path[::-1], dcell[end]

    def block(self, line):
        """The lane of one pair: cells within PAIR_LANE/2 of its route, except inside openings."""
        cx, cy = self.X.ravel(), self.Y.ravel()
        hit = shapely.dwithin(line, shapely.points(cx, cy), PAIR_LANE / 2 + CELL / 2)
        self.blocked |= hit & ~self.gate & ~self.fan


def simplify(pts):
    """Grid path -> polyline with only the corners."""
    out = [pts[0]]
    for a, b in zip(pts[1:], pts[2:]):
        o = out[-1]
        if not ((abs(o[0] - a[0]) < 1 and abs(a[0] - b[0]) < 1) or (abs(o[1] - a[1]) < 1 and abs(a[1] - b[1]) < 1)):
            out.append(a)
    out.append(pts[-1])
    return out


def entry_dir(c, entry):
    """Direction from the entry into the room: towards the region's centre, as n/s/e/w."""
    cen = Grid._poly(c).centroid
    dx, dy = cen.x - entry[0], cen.y - entry[1]
    return ("e" if dx > 0 else "w") if abs(dx) >= abs(dy) else ("s" if dy > 0 else "n")


def ports_of(man, n, free_port):
    """Port points on the manifold face towards the heated room (west face), north to south."""
    x0, y0, x1, y1 = man["rect"]
    pitch = (y1 - y0) / n
    pts = [(x0, y0 + pitch * (i + 0.5)) for i in range(n)]
    return [p for i, p in enumerate(pts, 1) if i != free_port]


def optimise(circuits, man, holes, extra, ports):
    grid = Grid(circuits, man, holes, extra)
    cxy = Point(sum(p[0] for p in ports) / len(ports), sum(p[1] for p in ports) / len(ports))
    src0 = grid.nearest_free(cxy.x - CELL, cxy.y)
    # 1. a free route for each circuit from the manifold: its length orders the routing
    #    (farthest first: it takes the lane along the wall) and the first metre orders the ports
    probe = {}
    for i, c in enumerate(circuits):
        path, cost = grid.route(src0, i)
        if path is None:
            sys.exit(f"optimizer: no way from the manifold to HK {c['hk']} {c['name']}: an opening missing?")
        pts = [grid.xy(k) for k in path]
        line = LineString(pts) if len(pts) > 1 else Point(pts[0]).buffer(1).exterior
        a = line.interpolate(min(1000.0, line.length))
        probe[i] = (cost, a.y)
    # ports north -> south go to the routes leaving most to the north first
    by_y = sorted(range(len(circuits)), key=lambda i: probe[i][1])
    port_of = {i: ports[n] for n, i in enumerate(by_y)}
    # 2. route for real, farthest first, each pair blocking its lane
    result = {}
    for i in sorted(range(len(circuits)), key=lambda i: -probe[i][0]):
        c = circuits[i]
        px, py = port_of[i]
        src = grid.nearest_free(px - CELL / 2, py)
        path, cost = grid.route(src, i)
        if path is None:
            sys.exit(f"optimizer: HK {c['hk']} {c['name']} finds no free lane: the openings are too narrow "
                     f"for {len(circuits)} pairs at {PAIR_LANE:g} mm")
        pts = [(px, py)] + [grid.xy(k) for k in path]
        pts = simplify(pts)
        grid.block(LineString(pts))
        result[i] = pts
    return result, port_of


def write_arch(src, dst, level, routes):
    """Copy of the .arch with via/entry/dir of each @fbh line replaced by the optimised route."""
    out = []
    for line in open(src, encoding="utf-8"):
        m = re.match(r"(\s*#\s*@fbh\s+)(.*)", line)
        if m:
            kv = fh._kv(m.group(2))
            key = (int(kv.get("level", 0)), kv.get("hk"))
            if key[0] == level and key[1] in routes:
                pts, d = routes[key[1]]
                body = re.sub(r"\s(via|entry|dir)=\S+", "", m.group(2).rstrip("\n"))
                via = ";".join(f"{x:.0f},{y:.0f}" for x, y in pts[:-1])
                ex, ey = pts[-1]
                line = f"{m.group(1)}{body} entry={ex:.0f},{ey:.0f} dir={d} via={via}\n"
        out.append(line)
    open(dst, "w", encoding="utf-8").write("".join(out))


def built(arch, level):
    circuits, _ = fh.parse(arch)
    circuits = [c for c in circuits if c["level"] == level]
    return {c["hk"]: fh.build(c, [o for o in circuits if o is not c]) for c in circuits}


def transit(circuits_by_hk):
    """Metres of connection pipe (supply+return) lying in rooms of mode aus/selten that are not the circuit's own."""
    rooms = {hk: unary_union([box(*r) for r in c["regions"]]) for hk, c in circuits_by_hk.items()}
    out = {}
    for hk, c in circuits_by_hk.items():
        r = fh.route(c)
        if r is None:
            out[hk] = 0.0
            continue
        cold = [rooms[o] for o, oc in circuits_by_hk.items() if o != hk and oc.get("mode") in COLD
                and not rooms[o].equals(rooms[hk])]
        out[hk] = 2 * (r.intersection(unary_union(cold)).length / 1000 if cold else 0.0)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("arch")
    ap.add_argument("base")
    ap.add_argument("--level", type=int, default=0)
    ap.add_argument("--out", help="output directory (default: next to <base>)")
    ap.add_argument("--ports", type=int, default=8, help="outlets of the manifold (default 8)")
    ap.add_argument("--free-port", type=int, default=1, help="outlet left free, counted from the north (default 1)")
    ap.add_argument("--suffix", default="_opt", help="name suffix of the outputs (default _opt)")
    ap.add_argument("--stem", help="name of the outputs before the suffix (default: the .arch file's name)")
    a = ap.parse_args()

    circuits, manifolds = fh.parse(a.arch)
    circuits = [c for c in circuits if c["level"] == a.level]
    manifolds = [m for m in manifolds if m["level"] == a.level]
    if not circuits or not manifolds:
        sys.exit("optimizer: need @fbh circuits and an @fbh-manifold on this level")
    holes = fh.openings(a.arch, a.level)
    extra = passages(a.arch, a.level)
    ports = ports_of(manifolds[0], a.ports, a.free_port)
    if len(ports) < len(circuits):
        sys.exit(f"optimizer: {len(circuits)} circuits but only {len(ports)} ports")

    paths, port_of = optimise(circuits, manifolds[0], holes, extra, ports)
    routes = {circuits[i]["hk"]: (pts, entry_dir(circuits[i], pts[-1])) for i, pts in paths.items()}

    out_dir = a.out or os.path.dirname(os.path.abspath(a.base))
    stem = a.stem or os.path.splitext(os.path.basename(a.arch))[0]
    arch_opt = os.path.join(out_dir, stem + a.suffix + ".arch")
    write_arch(a.arch, arch_opt, a.level, routes)

    base_opt = os.path.join(out_dir, os.path.basename(a.base) + a.suffix)
    for ext in (".svg", ".png", ".pdf", ".dxf"):
        if os.path.exists(a.base + ext):
            shutil.copy2(a.base + ext, base_opt + ext)
    for b in fh.apply(arch_opt, base_opt, a.level):
        fh.render(b)
    for ext in (".svg", ".png", ".pdf", ".dxf"):               # the plain copies were only the canvas
        if os.path.exists(base_opt + ext):
            os.remove(base_opt + ext)
    pdf = os.path.join(out_dir, stem + "_fbh" + a.suffix + "_A4.pdf")
    subprocess.run([sys.executable, os.path.join(HERE, "fbh_a4.py"), arch_opt, base_opt + "_fbh.svg", "-o", pdf], check=True)

    hand, opt = built(a.arch, a.level), built(arch_opt, a.level)
    th, to = transit(hand), transit(opt)
    port_no = {}
    allp = ports_of(manifolds[0], a.ports, 0)
    for i, p in port_of.items():
        port_no[circuits[i]["hk"]] = allp.index(p) + 1
    print(f"\n{'HK':4}{'Raum':18}{'Abgang':>7}{'Hand: Anb.':>12}{'gesamt':>8}{'kalt':>6}{'Opt: Anb.':>11}{'gesamt':>8}{'kalt':>6}")
    tot = [0.0] * 6
    for hk, c in opt.items():
        h = hand[hk]
        v = [h["conn_len"], h["room_len"] + h["conn_len"], th[hk], c["conn_len"], c["room_len"] + c["conn_len"], to[hk]]
        tot = [s + x for s, x in zip(tot, v)]
        print(f"{hk:4}{c['name'][:17]:18}{port_no[hk]:>7}{v[0]:>10.0f} m{v[1]:>6.0f} m{v[2]:>4.0f} m{v[3]:>9.0f} m{v[4]:>6.0f} m{v[5]:>4.0f} m")
    print(f"{'':4}{'Summe':18}{'':>7}{tot[0]:>10.0f} m{tot[1]:>6.0f} m{tot[2]:>4.0f} m{tot[3]:>9.0f} m{tot[4]:>6.0f} m{tot[5]:>4.0f} m")
    lens = [c["room_len"] + c["conn_len"] for c in opt.values()]
    print(f"Spreizung der Kreislängen: Hand {min(h['room_len'] + h['conn_len'] for h in hand.values()):.0f}–"
          f"{max(h['room_len'] + h['conn_len'] for h in hand.values()):.0f} m, Optimierer {min(lens):.0f}–{max(lens):.0f} m")
    print("kalt = Anbindung (Vor- + Rücklauf) durch fremde Räume mit Betrieb „aus“/„selten an“")
    print(f"\n{arch_opt}\n{base_opt}_fbh.svg / .png\n{pdf}")


if __name__ == "__main__":
    main()
