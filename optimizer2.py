#!/usr/bin/env python3
"""optimizer2.py - v2: the solver also decides the wall openings for the heating pipes.

Fixed: the manifold (# @fbh-manifold), the rooms (# @fbh regions, excludes, modes) and floor-level
openings that are already there (# @fbh-passage, e.g. an archway). Not given: the pipe openings
(# @fbh-opening lines are ignored) and the routes.

1. Rooms = connected heating regions (Wohnzimmer West + Ost are one room). Two rooms are
   neighbours where their regions face each other across a wall of at most MAX_WALL mm.
   Along every such wall a candidate opening sits every STEP mm; a passage is a candidate too.
2. In every room, the cost of a pair from each candidate mouth to every other mouth and to each
   of the room's circuits is measured once (Dijkstra, as optimizer.py: straight runs along the
   walls, corners and open floor cost extra).
3. Recursive branch and bound over the tree of openings: starting at the manifold's room, attach
   one room after another through one opening to a room already reached. A circuit's cost is
   the way of its pair from the manifold through the openings to its own region; transit through
   a room that is mostly off costs COLD times more. Every new opening costs --open-cost (mm of
   pair route: core drilling, breaking out, making good); a passage costs nothing. A branch is
   cut as soon as it costs more than the best complete tree.
4. The openings found are sized for their pipes and written as # @fbh-opening lines; then
   optimizer.py routes all circuits through them and draws the sheet.

Output (next to <base>): <stem>_v2.arch, <base>_v2_fbh.svg/png, <stem>_fbh_v2_A4.pdf.

Usage: optimizer2.py <plan.arch> <base> [--level 0] [--open-cost 3000] [--step 150]
"""
import argparse
import os
import re
import subprocess
import sys
import time

import numpy as np
import shapely
from scipy.sparse.csgraph import dijkstra
from shapely.geometry import box
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import floor_heating as fh  # noqa: E402
import optimizer as opt  # noqa: E402

MAX_WALL = 400.0       # mm: regions closer than this across a gap are neighbours through a wall
MIN_FACE = 300.0       # mm of facing wall needed for an opening
END_CLEAR = 150.0      # mm from an opening to the wall's ends (corners)
MOUTH_IN = 100.0       # mm into the room where a pair leaves/enters an opening


def opening_width(pipes):
    """Width of a broken-out opening for n pipes 17 mm (8 -> 500, 4 -> 260, 2 -> 140 mm)."""
    return pipes * 60 + 20


class Room:
    def __init__(self, idx, circuits):
        self.idx = idx
        self.circuits = circuits
        self.rects = [r for c in circuits for r in c["regions"]]
        self.poly = unary_union([box(*r) for r in self.rects])
        self.name = " + ".join(c["name"] for c in circuits)
        # transit through a room is cold only if none of its circuits runs regularly
        self.cold = min(opt.COLD.get(c.get("mode", ""), 1.0) for c in circuits)


def group_rooms(circuits):
    """Circuits whose regions touch belong to one room."""
    parent = list(range(len(circuits)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    polys = [unary_union([box(*r) for r in c["regions"]]) for c in circuits]
    for i in range(len(circuits)):
        for j in range(i + 1, len(circuits)):
            if polys[i].distance(polys[j]) < 1:
                parent[find(i)] = find(j)
    groups = {}
    for i, c in enumerate(circuits):
        groups.setdefault(find(i), []).append(c)
    return [Room(n, g) for n, g in enumerate(groups.values())]


def walls(rooms):
    """Facing region edges of two rooms across a wall: (a, b, axis, t0, t1, lo, hi).
    axis 'y': a horizontal wall from y=t0 (face in room a) to y=t1 (face in room b), x in lo..hi."""
    out = []
    for a in rooms:
        for b in rooms:
            if a.idx == b.idx:
                continue
            for A in a.rects:
                for B in b.rects:
                    ax0, ay0, ax1, ay1 = A
                    bx0, by0, bx1, by1 = B
                    if 0 < by0 - ay1 <= MAX_WALL:                      # b south of a
                        lo, hi = max(ax0, bx0), min(ax1, bx1)
                        if hi - lo >= MIN_FACE:
                            out.append((a.idx, b.idx, "y", ay1, by0, lo, hi))
                    if 0 < bx0 - ax1 <= MAX_WALL:                      # b east of a
                        lo, hi = max(ay0, by0), min(ay1, by1)
                        if hi - lo >= MIN_FACE:
                            out.append((a.idx, b.idx, "x", ax1, bx0, lo, hi))
    return out


def candidates(rooms, passages, step):
    """Candidate openings: dict(a, b, mouth_a, mouth_b, cost, wall, pos, passage)."""
    out = []
    for n, (a, b, axis, t0, t1, lo, hi) in enumerate(walls(rooms)):
        for pos in np.arange(lo + END_CLEAR, hi - END_CLEAR + 1, step):
            if axis == "y":
                ma, mb = (pos, t0 - MOUTH_IN), (pos, t1 + MOUTH_IN)
            else:
                ma, mb = (t0 - MOUTH_IN, pos), (t1 + MOUTH_IN, pos)
            out.append(dict(a=a, b=b, mouth_a=ma, mouth_b=mb, wall=(axis, t0, t1, lo, hi), pos=float(pos),
                            passage=None))
    for p in passages:
        pb = box(*p)
        near = [r.idx for r in rooms if r.poly.distance(pb) < 1]
        if len(near) != 2:
            continue
        a, b = near
        x0, y0, x1, y1 = p
        horizontal = (x1 - x0) >= (y1 - y0)          # a passage in a horizontal wall
        lo, hi = (x0, x1) if horizontal else (y0, y1)
        for pos in np.arange(lo + END_CLEAR, hi - END_CLEAR + 1, step):
            pts = [((pos, y0 - MOUTH_IN), (pos, y1 + MOUTH_IN)) if horizontal else ((x0 - MOUTH_IN, pos), (x1 + MOUTH_IN, pos))][0]
            ra = rooms[a].poly
            ma, mb = pts if ra.distance(shapely.Point(pts[0])) < ra.distance(shapely.Point(pts[1])) else pts[::-1]
            out.append(dict(a=a, b=b, mouth_a=ma, mouth_b=mb, wall=None, pos=float(pos), passage=p))
    return out


def measure(grid, rooms, cands, src):
    """Pair cost between mouths inside each room and from each mouth to each circuit's region."""
    g = grid.graph(-1, cold=False)
    cx, cy = grid.X.ravel(), grid.Y.ravel()
    inner = {}
    for r in rooms:
        for c in r.circuits:
            k = next(i for i, (cc, _) in enumerate(grid.rooms) if cc is c)
            inner[id(c)] = np.flatnonzero((grid.room_of == k) &
                                          shapely.contains_xy(grid.rooms[k][1].buffer(-opt.PAIR_LANE / 2), cx, cy))

    def field(cell):
        d, _, _ = dijkstra(g, indices=[cell * 4 + h for h in range(4)], return_predecessors=True, min_only=True)
        return d.reshape(-1, 4).min(axis=1)

    def cell_in(room, pt):
        k = grid.idx(*pt)
        if grid.free[k] and room.poly.buffer(1).contains(shapely.Point(grid.xy(k))):
            return k
        ok = np.flatnonzero(grid.free & shapely.contains_xy(room.poly.buffer(1), cx, cy))
        return ok[int(np.argmin((cx[ok] - pt[0]) ** 2 + (cy[ok] - pt[1]) ** 2))]

    # every mouth: (room, cell); the manifold is mouth "M"
    mouths = {"M": (next(r.idx for r in rooms if r.poly.buffer(1).contains(shapely.Point(grid.xy(src)))), src)}
    for n, c in enumerate(cands):
        mouths[(n, "a")] = (c["a"], cell_in(rooms[c["a"]], c["mouth_a"]))
        mouths[(n, "b")] = (c["b"], cell_in(rooms[c["b"]], c["mouth_b"]))
    by_room = {}
    for key, (r, k) in mouths.items():
        by_room.setdefault(r, []).append((key, k))
    seg, own = {}, {}
    for r, lst in by_room.items():
        for key, k in lst:
            d = field(k)
            for key2, k2 in lst:
                seg[key, key2] = d[k2]
            for c in rooms[r].circuits:
                cells = inner[id(c)]
                own[key, c["hk"]] = d[cells].min() if cells.size else np.inf
    return mouths, seg, own


def solve(rooms, cands, mouths, seg, own, open_cost):
    """Recursive branch and bound over the trees of openings. Returns (cost, [(cand, from_side)], nodes)."""
    root = mouths["M"][0]
    best = [np.inf, None]
    nodes = [0]
    by_pair = {}
    for n, c in enumerate(cands):
        by_pair.setdefault(c["a"], []).append((n, "a", "b", c["b"]))
        by_pair.setdefault(c["b"], []).append((n, "b", "a", c["a"]))
    # the manifold's room: its own circuits are reached directly
    base = sum(own["M", c["hk"]] for c in rooms[root].circuits)

    def rec(reached, cost, chosen):
        nodes[0] += 1
        if cost >= best[0]:
            return
        if len(reached) == len(rooms):
            best[0], best[1] = cost, list(chosen)
            return
        # every way to attach one more room through one opening to a reached room, cheapest first.
        # The cost of a step is exact: the pairs of the new room's circuits along their whole way
        # (d = manifold -> opening, transit through cold rooms weighted) plus the opening itself.
        opts = []
        for r, (entry, dist) in reached.items():
            for n, side, other_side, x in by_pair.get(r, []):
                if x in reached:
                    continue
                c = cands[n]
                d = dist + seg[entry, (n, side)] * rooms[r].cold
                step = ((0.0 if c["passage"] else open_cost) + len(rooms[x].circuits) * d
                        + sum(own[(n, other_side), cc["hk"]] for cc in rooms[x].circuits))
                opts.append((step, x, n, other_side, d, r))
        for step, x, n, other_side, d, r in sorted(opts):
            reached[x] = ((n, other_side), d)
            chosen.append((n, r, x))
            rec(reached, cost + step, chosen)
            chosen.pop()
            del reached[x]

    rec({root: ("M", 0.0)}, base, [])
    return best[0], best[1], nodes[0]


def fix_transit(rooms, cands, chosen, mouths, seg, own, open_cost):
    """Exact cost of a tree (every pair along its whole way), for the report."""
    root = mouths["M"][0]
    parent = {x: (n, r) for n, r, x in chosen}
    total, per = 0.0, {}
    for room in rooms:
        path = []
        x = room.idx
        while x != root:
            n, r = parent[x]
            path.append((n, r, x))
            x = r
        path = path[::-1]
        entry, d = "M", 0.0
        for n, r, x in path:
            c = cands[n]
            side_r = "a" if c["a"] == r else "b"
            side_x = "b" if side_r == "a" else "a"
            d += seg[entry, (n, side_r)] * rooms[r].cold
            entry = (n, side_x)
        for c in room.circuits:
            per[c["hk"]] = d + own[entry, c["hk"]]
            total += per[c["hk"]]
    total += sum(open_cost for n, _, _ in chosen if not cands[n]["passage"])
    return total, per


def opening_lines(rooms, cands, chosen, level):
    """# @fbh-opening lines for the openings found (passages stay passages)."""
    below = {}
    parent = {x: r for n, r, x in chosen}

    def subtree(x):
        return [x] + [y for y, p in parent.items() if p == x for y in subtree(y)]
    lines, used_passages = [], []
    k = 0
    for n, r, x in chosen:
        c = cands[n]
        pipes = 2 * sum(len(rooms[y].circuits) for y in subtree(x))
        if c["passage"]:
            used_passages.append(c["passage"])
            continue
        k += 1
        axis, t0, t1, lo, hi = c["wall"]
        w = opening_width(pipes)
        p = min(max(c["pos"], lo + END_CLEAR + w / 2), hi - END_CLEAR - w / 2)    # clear of the corners
        if axis == "y":
            rect = (p - w / 2, t0, p + w / 2, t1)
            tag = (p + 300, t1 + 250)
        else:
            rect = (t0, p - w / 2, t1, p + w / 2)
            tag = (t1 + 250, p + 300)
        a, b = rooms[r].name, rooms[x].name
        text = f"{a} | {b}, {pipes} Rohre, Breite {w:.0f} mm, Mitte {'x' if axis == 'y' else 'y'} = {p:.0f} (optimizer2)"
        lines.append(f'    # @fbh-opening level={level} id=O{k} rect={rect[0]:.0f},{rect[1]:.0f},{rect[2]:.0f},{rect[3]:.0f} '
                     f'tag={tag[0]:.0f},{tag[1]:.0f} text="{text}"\n')
    return lines, used_passages


def write_input(src, dst, level, lines, used_passages):
    """The .arch with the found openings in place of the old ones; unused passages dropped."""
    out, put = [], False
    for line in open(src, encoding="utf-8"):
        if re.match(r"\s*#\s*@fbh-opening\s", line):
            continue
        m = re.match(r"\s*#\s*@fbh-passage\s+(.*)", line)
        if m:
            kv = fh._kv(m.group(1))
            rect = tuple(float(t) for t in kv["rect"].split(","))
            if int(kv.get("level", 0)) == level and rect not in used_passages:
                continue
        out.append(line)
        if not put and re.match(r"\s*#\s*@fbh-manifold\s", line):
            out += lines
            put = True
    open(dst, "w", encoding="utf-8").write("".join(out))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("arch")
    ap.add_argument("base")
    ap.add_argument("--level", type=int, default=0)
    ap.add_argument("--open-cost", type=float, default=3000.0,
                    help="cost of one new opening in mm of pair route (default 3000)")
    ap.add_argument("--step", type=float, default=150.0, help="spacing of candidate openings along a wall, mm")
    ap.add_argument("--ports", type=int, default=8)
    ap.add_argument("--free-port", type=int, default=1)
    a = ap.parse_args()
    t = time.time()

    circuits, manifolds = fh.parse(a.arch)
    circuits = [c for c in circuits if c["level"] == a.level]
    man = [m for m in manifolds if m["level"] == a.level][0]
    rooms = group_rooms(circuits)
    passages = opt.passages(a.arch, a.level)
    cands = candidates(rooms, passages, a.step)
    grid = opt.Grid(circuits, man, [], [])                 # no openings: every room on its own
    ports = opt.ports_of(man, a.ports, a.free_port)
    src = grid.nearest_free(sum(p[0] for p in ports) / len(ports) - opt.CELL, sum(p[1] for p in ports) / len(ports))
    print(f"optimizer2: {len(rooms)} Räume, {len(walls(rooms))} Wandstücke, {len(cands)} Kandidaten", file=sys.stderr)
    mouths, seg, own = measure(grid, rooms, cands, src)
    cost, chosen, nodes = solve(rooms, cands, mouths, seg, own, a.open_cost)
    if chosen is None:
        sys.exit("optimizer2: no tree of openings reaches every room")
    total, per = fix_transit(rooms, cands, chosen, mouths, seg, own, a.open_cost)
    lines, used = opening_lines(rooms, cands, chosen, a.level)
    print(f"optimizer2: {nodes} Knoten durchsucht, {time.time() - t:.0f} s, Kosten {total / 1000:.1f} m-Paar-Äquivalent")
    print("\nGefundene Durchbrüche:")
    for line in lines:
        print("  " + line.strip().replace("# @fbh-opening ", ""))
    for p in used:
        print(f"  Durchgang vorhanden: rect={','.join(f'{v:.0f}' for v in p)}")
    print("\nbisher von Hand:")
    for h in fh.openings(a.arch, a.level):
        print(f"  {h['id']}: rect={','.join(f'{v:.0f}' for v in h['rect'])}  {h['text']}")

    out_dir = os.path.dirname(os.path.abspath(a.base))
    stem = os.path.splitext(os.path.basename(a.arch))[0]
    tmp = os.path.join(out_dir, f".{stem}_v2_in.arch")
    write_input(a.arch, tmp, a.level, lines, used)
    try:
        subprocess.run([sys.executable, os.path.join(HERE, "optimizer.py"), tmp, a.base, "--level", str(a.level),
                        "--ports", str(a.ports), "--free-port", str(a.free_port), "--suffix", "_v2", "--stem", stem],
                       check=True, stderr=subprocess.DEVNULL)
    finally:
        os.remove(tmp)


if __name__ == "__main__":
    main()
