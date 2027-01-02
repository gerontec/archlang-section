#!/usr/bin/env python3
"""floor_heating.py - draw underfloor-heating circuits into an exported ArchLang floor plan.

ArchLang has no underfloor heating. This script reads `# @fbh` comment lines in the .arch
source and draws each heating circuit (Heizkreis) as a bifilar spiral (Schnecke): supply
(red) and return (blue) pipes alternate at the laying pitch, the supply spirals inwards,
turns in the middle and the return spirals back out. Connection pipes run from the
manifold along given waypoints. Everything goes into a copy of the level's sheet,
<base>_fbh.* (svg/png/pdf/dxf), as layer M-HEAT-FLOR, under furniture and walls.

  # @fbh-manifold level=0 rect=x0,y0,x1,y1 label="…" [label2="…"]
  # @fbh-sheet level=0 hide=x0,y0,x1,y1 [hide=…]    furniture wholly inside is left off the heating sheet
  # @fbh-opening level=0 id=D1 rect=x0,y0,x1,y1 tag=x,y text="…"   a wall opening for the pipes
  # @fbh level=0 hk=1 name="Stube" region=x0,y0,x1,y1 [region=…] [exclude=x0,y0,x1,y1 …]
  #      entry=x,y dir=n|s|e|w via=x,y;x,y;… [spacing=150] [edge=100] [pipe=16]

  region   clear floor rectangles (plan mm), joined; exclude = areas without pipes
  entry    where the circuit's connection pipes enter its region (a point on the region edge)
  dir      direction from the entry into the room (the spiral's opening runs that way)
  via      waypoints of the connection pipes from the manifold to the entry (first = manifold port)
  spacing  laying pitch (Verlegeabstand) between neighbouring pipes, mm (default 150)
  edge     distance of the outermost pipe from the region edge, mm (default 100)
  pipe     outer pipe diameter, mm (default 16): the drawn line width and the Blender pipe

Usage: floor_heating.py <plan.arch> <base> [--level N]
  <base> = path without extension of the level's export, e.g. out/haus_arch.L0
"""
import argparse
import html
import os
import re
import shutil
import sys

from shapely.geometry import LineString, MultiLineString, Point, box
from shapely.ops import linemerge, unary_union

LAYER = "M-HEAT-FLOR"
SUPPLY, RETURN = "#c62828", "#1565c0"
STROKE_W = 16          # plan mm: 0,32 mm on paper at 1:50
PAIR_GAP = 60          # plan mm between the supply and return connection pipes
GAP = 90               # plan mm: width of the spiral's opening
DIRS = {"n": (0, -1), "s": (0, 1), "e": (1, 0), "w": (-1, 0)}


def _kv(text):
    return {k: (a if a else b) for k, a, b in re.findall(r'(\w+)=(?:"([^"]*)"|(\S+))', text)}


def sheet_hides(arch, level):
    """Rectangles from `# @fbh-sheet level=… hide=x0,y0,x1,y1` lines."""
    out = []
    for line in open(arch, encoding="utf-8"):
        m = re.match(r"\s*#\s*@fbh-sheet\s+(.*)", line)
        if m and int(_kv(m.group(1)).get("level", 0)) == level:
            out += [tuple(float(t) for t in v.split(",")) for v in re.findall(r"\bhide=(\S+)", m.group(1))]
    return out


def openings(arch, level):
    """`# @fbh-opening` lines: wall openings for the pipes, [{id, rect, tag, text}]."""
    out = []
    for line in open(arch, encoding="utf-8"):
        m = re.match(r"\s*#\s*@fbh-opening\s+(.*)", line)
        if not m:
            continue
        kv = _kv(m.group(1))
        if int(kv.get("level", 0)) != level:
            continue
        kv["rect"] = tuple(float(t) for t in kv["rect"].split(","))
        kv["tag"] = tuple(float(t) for t in kv["tag"].split(","))
        out.append(kv)
    return out


def hide_furniture(s, rects, tol=5.0):
    """Drop the A-FURN elements whose every point lies inside one of `rects` (one element per line)."""
    if not rects or '<g id="A-FURN"' not in s:
        return s
    i = s.index('<g id="A-FURN"')
    j = s.index("\n", i) + 1
    depth, k = 1, j
    for m in re.finditer(r"<g\b|</g>", s[j:]):            # the layer's closing tag
        depth += 1 if m.group(0) == "<g" else -1
        if depth == 0:
            k = j + m.start()
            break
    keep = []
    for el in s[j:k].split("\n"):
        at = dict(re.findall(r'([\w-]+)="([^"]*)"', el))
        pts = [(float(a), float(b)) for a, b in re.findall(r"(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)", at.get("d", "") + " " + at.get("points", ""))]
        for a, b in (("cx", "cy"), ("x", "y"), ("x1", "y1"), ("x2", "y2")):
            if a in at and b in at:
                pts.append((float(at[a]), float(at[b])))
        if "width" in at and "x" in at and "height" in at:
            pts.append((float(at["x"]) + float(at["width"]), float(at["y"]) + float(at["height"])))
        inside = pts and any(all(x0 - tol <= x <= x1 + tol and y0 - tol <= y <= y1 + tol for x, y in pts)
                             for x0, y0, x1, y1 in rects)
        if not inside:
            keep.append(el)
    return s[:j] + "\n".join(keep) + s[k:]


def parse(arch):
    circuits, manifolds = [], []
    for line in open(arch, encoding="utf-8"):
        m = re.match(r"\s*#\s*@fbh(-manifold)?\s+(.*)", line)    # not @fbh-sheet: its own parser
        if not m:
            continue
        kv = _kv(m.group(2))
        kv["level"] = int(kv.get("level", 0))
        if m.group(1):
            kv["rect"] = tuple(float(t) for t in kv["rect"].split(","))
            manifolds.append(kv)
            continue
        kv["regions"] = [tuple(float(t) for t in v.split(",")) for v in re.findall(r"\bregion=(\S+)", m.group(2))]
        kv["excludes"] = [tuple(float(t) for t in v.split(",")) for v in re.findall(r"\bexclude=(\S+)", m.group(2))]
        kv["entry"] = tuple(float(t) for t in kv["entry"].split(","))
        kv["via"] = [tuple(float(t) for t in p.split(",")) for p in kv.get("via", "").split(";") if p]
        kv["spacing"] = float(kv.get("spacing", 150))
        kv["edge"] = float(kv.get("edge", 100))
        kv["pipe"] = float(kv.get("pipe", 16))
        if kv.get("dir") not in DIRS or not kv["regions"]:
            sys.exit(f"bad @fbh line: {line.strip()}")
        circuits.append(kv)
    return circuits, manifolds


def _ends(line):
    c = list(line.coords)
    return c[0], c[-1]


def _gap(ring):
    """Middle of the opening in a ring."""
    (x0, y0), (x1, y1) = _ends(ring)
    return (x0 + x1) / 2, (y0 + y1) / 2


def spiral(c, avoid=None):
    """Pipes of one circuit: [(colour, [(x, y), …])], the floor area (m²) and pipe length in the room (m).
    `avoid`: other circuits' connection pipes crossing this room; the spiral keeps clear of them."""
    poly = unary_union([box(*r) for r in c["regions"]])
    if c["excludes"]:
        poly = poly.difference(unary_union([box(*r) for r in c["excludes"]]))
    area = poly.area / 1e6
    if avoid is not None and not avoid.is_empty:
        poly = poly.difference(avoid)
        if poly.geom_type == "MultiPolygon":
            poly = max(poly.geoms, key=lambda g: g.area)
    ex, ey = c["entry"]
    # the opening runs from the entry straight to the middle of the (remaining) area, so it cuts
    # every concentric ring exactly once whatever side of the room the entry is on
    # core=x,y: aim there instead, where the middle of an L-shaped floor makes the opening miss the inner rings
    cen = Point(*map(float, c["core"].split(","))) if c.get("core") else poly.centroid
    vx, vy = cen.x - ex, cen.y - ey
    n = (vx * vx + vy * vy) ** 0.5 or 1.0
    dx, dy = vx / n, vy / n
    px, py = -dy, dx                                   # across the opening
    # backwards from the entry to the region's edge too: an entry inside the room (a connection
    # bundle along the wall) still opens the outer rings
    back = 100.0
    while back < 20000 and poly.contains(Point(ex - dx * back, ey - dy * back)):
        back += 50.0
    band = LineString([(ex - dx * (back + 50), ey - dy * (back + 50)), (cen.x + dx * c["spacing"], cen.y + dy * c["spacing"])]
                      ).buffer(GAP / 2, cap_style="flat")
    rings = []
    k = 0
    while True:
        inner = poly.buffer(-(c["edge"] + k * c["spacing"]), join_style="mitre")
        if inner.is_empty or inner.area < (c["spacing"] ** 2):
            break
        if inner.geom_type == "MultiPolygon":
            inner = max(inner.geoms, key=lambda g: g.area)
        cut = inner.exterior.difference(band)
        if cut.length > inner.exterior.length - 1:   # the opening misses this ring: the spiral ends here
            break
        cut = linemerge(cut) if isinstance(cut, MultiLineString) else cut
        if cut.geom_type == "MultiLineString":       # the band missed a piece: keep the longest run
            cut = max(cut.geoms, key=lambda g: g.length)
        a, b = _ends(cut)
        side = lambda p: (p[0] - ex) * px + (p[1] - ey) * py
        if side(a) > side(b):                         # A = the end on the negative side of the opening
            cut = LineString(list(cut.coords)[::-1])
        rings.append(cut)
        k += 1
    pipes = []
    for i, r in enumerate(rings):
        pipes.append((SUPPLY if i % 2 == 0 else RETURN, list(r.coords)))
    # jogs inwards, always from a ring's end B to the next but one's end A, through the middle of the gap between:
    # supply ring k B -> ring k+2 A; the return is run the other way round, ring k+2 A -> ring k B, so the two
    # pass the opening side by side (an irregular floor can still bring them together: look at the drawing)
    for i in range(len(rings) - 2):
        a, b = (_ends(rings[i])[1], _ends(rings[i + 2])[0]) if i % 2 == 0 else (_ends(rings[i + 2])[0], _ends(rings[i])[1])
        pipes.append((SUPPLY if i % 2 == 0 else RETURN, [a, _gap(rings[i + 1]), b]))
    if len(rings) >= 2:                                # turn in the middle: last supply ring -> last return ring
        ls = max(i for i in range(len(rings)) if i % 2 == 0)
        lr = max(i for i in range(len(rings)) if i % 2 == 1)
        pipes.append((SUPPLY, [_ends(rings[ls])[1], _ends(rings[lr])[1]]))
    length = sum(LineString(p).length for _, p in pipes) / 1000
    return pipes, rings, area, length


def connections(c, rings):
    """Supply and return connection pipes from the manifold to the outermost two rings."""
    if not rings or not c["via"]:
        return [], 0.0
    path = LineString(c["via"] + [c["entry"]])
    out, total = [], 0.0
    for colour, off, target in ((SUPPLY, -PAIR_GAP / 2, [_ends(rings[0])[0]]),
                                (RETURN, PAIR_GAP / 2, [_gap(rings[0]), _ends(rings[1])[0]] if len(rings) > 1 else [_ends(rings[0])[1]])):
        line = path.offset_curve(off, join_style="mitre") if path.length else path
        pts = list(line.coords) + target
        out.append((colour, pts))
        total += LineString(pts).length / 1000
    return out, total


def route(c):
    return LineString(c["via"] + [c["entry"]]) if c["via"] else None


def build(c, others=()):
    """`others`: the level's other circuits, whose connection pipes this circuit's spiral avoids."""
    lines = [route(o) for o in others if route(o) is not None]
    avoid = unary_union([ln.buffer(PAIR_GAP / 2 + 50, cap_style="flat", join_style="mitre") for ln in lines]) if lines else None
    pipes, rings, area, room_len = spiral(c, avoid)
    conn, conn_len = connections(c, rings)
    c.update(pipes=pipes + conn, area=area, room_len=room_len, conn_len=conn_len,
             label_at=unary_union([box(*r) for r in c["regions"]]).centroid)
    return c


def summary(c):
    return (f"HK {c['hk']} {c['name']}: {c['area']:.1f} m², Rohr {c['pipe']:g} mm, VA {c['spacing']:g}, "
            f"Länge ≈ {c['room_len'] + c['conn_len']:.0f} m ({c['room_len']:.0f} im Raum + {c['conn_len']:.0f} Anbindung)")


def draw_svg(path, circuits, manifolds, hides=(), holes=()):
    s = open(path, encoding="utf-8").read()
    if f'id="{LAYER}"' in s:
        return
    s = hide_furniture(s, hides)
    vx, vy, vw, vh = map(float, re.search(r'viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"', s).groups())
    u = vw / float(re.search(r'width="([\d.]+)mm"', s).group(1))
    parts = []
    for c in circuits:
        for colour, pts in c["pipes"]:
            d = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
            parts.append(f'<polyline points="{d}" stroke="{colour}" stroke-width="{c["pipe"]:g}"/>')
    labels = []
    for c in circuits:
        p = c["label_at"]
        fs = 3.0 * u
        t = f"HK {c['hk']}"
        w = 0.62 * fs * len(t) + 0.8 * u
        labels.append(f'<rect x="{p.x - w / 2:.0f}" y="{p.y + 330 - 0.95 * fs:.0f}" width="{w:.0f}" height="{1.25 * fs:.0f}" '
                      f'fill="#fff" stroke="#222" stroke-width="{0.15 * u:.0f}"/>'
                      f'<text x="{p.x:.0f}" y="{p.y + 330:.0f}" font-size="{fs:.0f}" text-anchor="middle" '
                      f'fill="#222" font-weight="bold">{html.escape(t)}</text>')
    for m in manifolds:
        x0, y0, x1, y1 = m["rect"]
        parts.append(f'<rect x="{x0:g}" y="{y0:g}" width="{x1 - x0:g}" height="{y1 - y0:g}" fill="#fff3e0" '
                     f'stroke="#e65100" stroke-width="{STROKE_W * 1.5:g}"/>')
        ty = (y0 + y1) / 2
        for i, key in enumerate(("label", "label2")):
            if m.get(key):
                fs = 2.4 * u
                y = ty + (i - 0.3) * 3.2 * u
                w = 0.58 * fs * len(m[key]) + 0.8 * u
                labels.append(f'<rect x="{x1 + 60:g}" y="{y - 0.95 * fs:.0f}" width="{w:.0f}" height="{1.25 * fs:.0f}" fill="#fff"/>'
                              f'<text x="{x1 + 60 + 0.4 * u:g}" y="{y:.0f}" font-size="{fs:.0f}" fill="#e65100">'
                              f'{html.escape(m[key])}</text>')
    for h in holes:                                   # on top of the walls: drawn with the labels
        x0, y0, x1, y1 = h["rect"]
        tx, ty = h["tag"]
        fs = 2.6 * u
        w = 0.62 * fs * len(h["id"]) + 0.8 * u
        labels.append(f'<rect x="{x0:g}" y="{y0:g}" width="{x1 - x0:g}" height="{y1 - y0:g}" fill="#fff" '
                      f'stroke="#6a1b9a" stroke-width="{0.35 * u:.0f}"/>'
                      f'<line x1="{(x0 + x1) / 2:g}" y1="{(y0 + y1) / 2:g}" x2="{tx:g}" y2="{ty:g}" stroke="#6a1b9a" '
                      f'stroke-width="{0.2 * u:.0f}"/>'
                      f'<rect x="{tx - w / 2:.0f}" y="{ty - 0.95 * fs:.0f}" width="{w:.0f}" height="{1.25 * fs:.0f}" fill="#fff" '
                      f'stroke="#6a1b9a" stroke-width="{0.2 * u:.0f}"/>'
                      f'<text x="{tx:.0f}" y="{ty:.0f}" font-size="{fs:.0f}" text-anchor="middle" fill="#6a1b9a" '
                      f'font-weight="bold">{html.escape(h["id"])}</text>')
    g = (f'<g id="{LAYER}" inkscape:groupmode="layer" inkscape:label="{LAYER}" fill="none" '
         f'stroke-width="{STROKE_W}" stroke-linejoin="round" stroke-linecap="round">\n' + "\n".join(parts) + "\n</g>\n")
    i = s.index('<g id="A-FLOR-STRS"') if '<g id="A-FLOR-STRS"' in s else s.index('<g id="A-FURN"')
    s = s[:i] + g + s[i:]
    total = sum(c["room_len"] + c["conn_len"] for c in circuits)
    note = [summary(c) for c in circuits] + [f"{h['id']}: {h['text']}" for h in holes] + [
        f"Fußbodenheizung: {len(circuits)} Heizkreise, Schnecke (bifilar), Vorlauf rot / Rücklauf blau, "
        f"Rohr gesamt ≈ {total:.0f} m (Rohrlängen geschätzt aus der Zeichnung)"]
    note_svg = "".join(
        f'<text x="{vx + 0.42 * vw:.1f}" y="{vy + vh - (8 + 3.4 * (len(note) - 1 - n)) * u:.1f}" font-size="{2.4 * u:.1f}" '
        f'fill="#555555" font-family="DejaVu Sans, Helvetica, Arial, sans-serif">{html.escape(t)}</text>\n'
        for n, t in enumerate(note))
    i = s.rindex("</svg>")
    s = s[:i] + f'<g id="{LAYER}-TEXT" font-family="DejaVu Sans, Helvetica, Arial, sans-serif">' + "".join(labels) + "</g>\n" + note_svg + s[i:]
    if 'xmlns:inkscape=' not in s:       # a sheet re-serialised by ElementTree names the namespace ns1: declare our prefix
        s = re.sub(r"<svg\b", '<svg xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"', s, count=1)
    open(path, "w", encoding="utf-8").write(s)


def draw_dxf(path, circuits, manifolds, holes=()):
    import ezdxf
    doc = ezdxf.readfile(path)
    for name, col in ((LAYER + "-VL", 1), (LAYER + "-RL", 5), (LAYER + "-HKV", 30)):
        if name not in doc.layers:
            doc.layers.add(name, color=col, lineweight=25)
    msp = doc.modelspace()
    for c in circuits:
        for colour, pts in c["pipes"]:
            msp.add_lwpolyline([(x, -y) for x, y in pts],            # ArchLang DXF: y up
                               dxfattribs={"layer": LAYER + ("-VL" if colour == SUPPLY else "-RL")})
        p = c["label_at"]
        msp.add_text(f"HK {c['hk']}", height=150, dxfattribs={"layer": LAYER + "-HKV"}).set_placement((p.x, -(p.y + 330)))
    if holes and LAYER + "-DURCH" not in doc.layers:
        doc.layers.add(LAYER + "-DURCH", color=6, lineweight=35)
    for h in holes:
        x0, y0, x1, y1 = h["rect"]
        msp.add_lwpolyline([(x0, -y0), (x1, -y0), (x1, -y1), (x0, -y1)], close=True, dxfattribs={"layer": LAYER + "-DURCH"})
        msp.add_text(f"{h['id']}: {h['text']}", height=100, dxfattribs={"layer": LAYER + "-DURCH"}).set_placement(
            (h["tag"][0], -h["tag"][1]))
    for m in manifolds:
        x0, y0, x1, y1 = m["rect"]
        msp.add_lwpolyline([(x0, -y0), (x1, -y0), (x1, -y1), (x0, -y1)], close=True, dxfattribs={"layer": LAYER + "-HKV"})
        for i, key in enumerate(("label", "label2")):
            if m.get(key):
                msp.add_text(m[key], height=120, dxfattribs={"layer": LAYER + "-HKV"}).set_placement(
                    (x1 + 90, -((y0 + y1) / 2 + (i - 0.3) * 170)))
    doc.saveas(path)


def render(base):
    """PNG (same pixel width as ArchLang's) and PDF from the edited SVG."""
    import cairosvg
    from PIL import Image
    svg = base + ".svg"
    if os.path.exists(base + ".png"):
        w = Image.open(base + ".png").width
        cairosvg.svg2png(url=svg, write_to=base + ".png", output_width=w, background_color="white")
    if os.path.exists(base + ".pdf"):
        cairosvg.svg2pdf(url=svg, write_to=base + ".pdf")


def apply(arch, base, level):
    """Copy the level's sheet to <base>_fbh.* and draw its circuits there. Returns the bases written."""
    circuits, manifolds = parse(arch)
    circuits = [c for c in circuits if c["level"] == level]
    circuits = [build(c, [o for o in circuits if o is not c]) for c in circuits]
    manifolds = [m for m in manifolds if m["level"] == level]
    if not circuits:
        return []
    vb = base + "_fbh"
    for ext in (".svg", ".png", ".pdf", ".dxf"):
        if os.path.exists(base + ext):
            shutil.copy2(base + ext, vb + ext)
    holes = openings(arch, level)
    draw_svg(vb + ".svg", circuits, manifolds, sheet_hides(arch, level), holes)
    if os.path.exists(vb + ".dxf"):
        draw_dxf(vb + ".dxf", circuits, manifolds, holes)
    for c in circuits:
        print("floor_heating: " + summary(c), file=sys.stderr)
    return [vb]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("arch")
    ap.add_argument("base")
    ap.add_argument("--level", type=int, default=0)
    ap.add_argument("--json", metavar="FILE", help="write the pipes (plan mm, per circuit) as JSON instead, e.g. for Blender")
    a = ap.parse_args()
    if a.json:
        import json
        circuits, manifolds = parse(a.arch)
        circuits = [c for c in circuits if c["level"] == a.level]
        circuits = [build(c, [o for o in circuits if o is not c]) for c in circuits]
        out = {"level": a.level, "units": "mm", "y": "plan (down = south)",
               "manifolds": [{k: m[k] for k in ("rect", "label", "label2") if k in m} for m in manifolds if m["level"] == a.level],
               "circuits": [{"hk": c["hk"], "name": c["name"], "area_m2": round(c["area"], 2), "pipe_mm": c["pipe"],
                             "length_m": round(c["room_len"] + c["conn_len"], 1),
                             "pipes": [{"kind": "supply" if col == SUPPLY else "return", "points": [[round(x, 1), round(y, 1)] for x, y in pts]}
                                       for col, pts in c["pipes"]]} for c in circuits]}
        json.dump(out, open(a.json, "w"), ensure_ascii=False)
        print(f"{a.json}: {len(out['circuits'])} circuits")
        return
    done = apply(a.arch, a.base, a.level)
    for b in done:
        render(b)                                   # arch_export.py renders through two_page.py instead
    print("drawn: " + ", ".join(done) if done else "no @fbh for this level")


if __name__ == "__main__":
    main()
