#!/usr/bin/env python3
"""outside_stair.py - construct an outside cellar stair of an ArchLang plan.

The stair (a straight flight outside the house, its sunken forecourt and the L-shaped retaining
wall round it) is drawn in the .arch file; the heights ArchLang has no statement for come from a
comment directive, mm relative to the datum:

  # @stair <id> outside ground=-1530 rim=-1400 goings=5 pit=<outdoor id> wall=<wall id> [up=100]
        ground  terrain at the head of the flight (the flight climbs from its level's floor to it)
        rim     highest terrain along the retaining wall, whose top stands `up` mm over it
        goings  treads of the flight; risers = goings + 1

Computed: equal risers, the going, the step formula 2h + a, the strip between the flight and the
wall (a channel to push a bicycle, as steep as the flight), the solids of steps, forecourt and wall.
Drawn (SVG/PNG): section 1 along the flight, looking at the house; section 2 across the forecourt
through the door nearest to the flight, looking up the stair.

Usage:
  outside_stair.py plan.arch [--stair ID] [-o outdir] [--scale 25] [--json FILE] [--no-png]

--json writes the solids for a 3D model: plan mm, z in mm relative to the datum.
Assumed and said so on the sheet: slab 150 mm, flight slab as in arch_section.py; no foundation,
drainage, reinforcement or railing. Not a structural design.
"""
import argparse
import json
import math
import os
import sys
from xml.sax.saxutils import escape

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import arch_section as AS  # noqa: E402

SLAB = 150
LOOK = {(1, 0): "east", (-1, 0): "west", (0, 1): "south", (0, -1): "north"}      # plan y points south
DE = {"north": "Norden", "south": "Süden", "east": "Osten", "west": "Westen"}


def construct(levels, d, sid):
    """Everything about one outside stair: frame, figures, solids."""
    o = d["outside"][sid]
    lv, v = next(((l, v) for l in levels for v in l["verticals"] if v.get("id") == sid), (None, None))
    if v is None:
        sys.exit(f"@stair {sid}: the plan has no stair with this id")
    pj = lv["plan"]
    pit = next((e for e in pj.get("outdoor", []) if e["id"] == o["pit"]), None)
    wall = next((w for w in pj["walls"] if w["id"] == o["wall"]), None)
    if not pit or not wall or len(wall["points"]) != 3:
        sys.exit(f"@stair {sid}: needs the paving {o['pit']} and the three-point wall {o['wall']}")
    piece = AS.stair_pieces(v)
    if len(piece) != 1:
        sys.exit(f"@stair {sid}: only a straight flight")
    piece = piece[0]
    datum = next((l["elev"] for l in levels if l["n"] == d["datum"]), levels[0]["elev"])
    z0 = lv["elev"] - datum
    ax = piece["axis"]
    foot, up = piece["low"], 1 if piece["high"] > piece["low"] else -1
    ext = {"x": (pit["x"], pit["x"] + pit["width"]), "y": (pit["y"], pit["y"] + pit["height"])}
    ac = "y" if ax == "x" else "x"
    # the long leg of the wall runs along the flight, on the far side of the pit from the house
    far = next(p[ac] for p, q in zip(wall["points"], wall["points"][1:]) if abs(p[ac] - q[ac]) < 1)
    face, rim_c = sorted(ext[ac], key=lambda c: -abs(c - far))
    out = 1 if rim_c > face else -1

    def at(s, t):                                        # s up the flight from its foot, t out from the house
        a, c = foot + up * s, face + out * t
        return (a, c) if ax == "x" else (c, a)
    run, depth = piece["run"], abs(rim_c - face)
    s_ends = sorted((c - foot) * up for c in ext[ax])
    bb = v["bbox"]
    fc = (bb[ac], bb[ac] + bb["w" if ac == "x" else "h"])
    t0, t1 = sorted((c - face) * out for c in fc)
    H, n = o["ground"] - z0, o["goings"]
    rise, going, tw, top = H / (n + 1), run / n, wall["thickness"], o["rim"] + o["up"]
    if H <= 0 or not -1 < t0 < 1:
        sys.exit(f"@stair {sid}: ground below the floor, or the flight does not lie against the house")
    solids = []

    def solid(kind, s0, s1, ta, tb, za, zb, zb_head=None):
        """Plan quad with the height of its top at each corner (sloping along s when zb_head is given)."""
        q = [(s0, ta), (s1, ta), (s1, tb), (s0, tb)]
        head = zb if zb_head is None else zb_head
        solids.append({"kind": kind, "quad": [list(at(*p)) for p in q], "z0": za, "z1": [zb, head, head, zb]})
    base = z0 - SLAB
    for k in range(1, n + 1):
        solid("step", (k - 1) * going, k * going, 0, t1, base, z0 + k * rise)
    if depth - t1 > 1:
        solid("channel", 0, run, t1, depth, base, z0, o["ground"])
    if s_ends[1] - run > 1:
        solid("head", run, s_ends[1], 0, depth, base, o["ground"])
    solid("forecourt", s_ends[0], 0, 0, depth, base, z0)
    solid("wall", s_ends[0] - tw, s_ends[1], depth, depth + tw, base, top)
    solid("wall", s_ends[0] - tw, s_ends[0], 0, depth, base, top)
    doors = []
    ext_t = (pj.get("walls_from_rooms") or {}).get("exterior", 250)
    for q in pj.get("openings", []):
        s, t = (q[ax] - foot) * up, (q[ac] - face) * out
        if q.get("wall") == "exterior" and abs(t + ext_t / 2) < ext_t and s_ends[0] - 1 < s < s_ends[1] + 1:
            doors.append({"s": s, "width": q["width"], "kind": q["kind"], "head": q.get("head", 2100),
                          "sill": q.get("sill", 0) if q["kind"] == "window" else 0})
    grad = lambda a, b: LOOK[tuple(int(math.copysign(1, q - p)) if abs(q - p) > 1 else 0 for p, q in zip(at(*a), at(*b)))]
    formula = 2 * rise + going
    notes = []
    if rise > 210 or rise < 120:
        notes.append(f"Steigung {rise:.0f} mm ungewöhnlich")
    if not 590 <= formula <= 650:
        notes.append(f"Schrittmaß {formula:.0f} mm außerhalb 590–650")
    return {"id": sid, "label": pit.get("label") or sid, "z0": z0, "ground": o["ground"], "rim": o["rim"], "top": top, "height": lv["height"],
            "n": n, "rise": rise, "going": going, "formula": formula, "run": run, "width": t1, "channel": depth - t1,
            "depth": depth, "tw": tw, "s": s_ends, "doors": sorted(doors, key=lambda q: -q["s"]), "ext_t": ext_t,
            "look_house": grad((0, 1000), (0, 0)), "look_up": grad((0, 0), (1000, 0)), "up": up, "out": out,
            "solids": solids, "notes": notes}


def sheet(c, scale, footer):
    """Both sections side by side, sheet mm = model mm / scale."""
    S, txt = scale, 2.6 * scale
    z0, zg, n, rise, going = c["z0"], c["ground"], c["n"], c["rise"], c["going"]
    zc, (s0, s1), w, tw, dep = z0 + c["height"], c["s"], AS.STAIR_WAIST, c["tw"], c["depth"]
    body, xs = [], []
    num = lambda mm: f"{mm / 1000:.2f}".replace(".", ",")
    cm = lambda mm: f"{mm / 10:.1f}".replace(".", ",")

    def line(a, b, lw=0.25, dash=None, col="#000"):
        xs.extend((a[0], b[0]))
        body.append(f'<line x1="{a[0]:.0f}" y1="{-a[1]:.0f}" x2="{b[0]:.0f}" y2="{-b[1]:.0f}" stroke="{col}" stroke-width="{lw * S:.1f}"'
                    + (f' stroke-dasharray="{dash * S:.0f} {dash * S / 2:.0f}"' if dash else "") + "/>")

    def poly(pts, fill, lw=0.5):
        xs.extend(p[0] for p in pts)
        body.append('<polygon points="' + " ".join(f"{x:.0f},{-z:.0f}" for x, z in pts) + f'" fill="{fill}" stroke="#000" stroke-width="{lw * S:.1f}"/>')

    def rect(xa, xb, za, zb, fill, lw=0.5):
        poly([(xa, za), (xb, za), (xb, zb), (xa, zb)], fill, lw)

    def text(x, z, s, size=1.0, anchor="middle", col="#000", rot=False, bold=False):
        r = f' transform="rotate(-90 {x:.0f} {-z:.0f})"' if rot else ""
        body.append(f'<text x="{x:.0f}" y="{-z:.0f}" font-size="{txt * size:.0f}" text-anchor="{anchor}" fill="{col}"{r}{" font-weight=\"bold\"" if bold else ""}>{escape(s)}</text>')

    def tick(x, z):
        line((x - 0.9 * S, z - 0.9 * S), (x + 0.9 * S, z + 0.9 * S), 0.3)

    def dim_h(xa, xb, z, s=None):
        xa, xb = sorted((xa, xb)); line((xa, z), (xb, z), 0.13); tick(xa, z); tick(xb, z)
        text((xa + xb) / 2, z + 0.5 * txt, s or num(xb - xa), 0.85)

    def dim_v(x, za, zb, s=None):
        line((x, za), (x, zb), 0.13); tick(x, za); tick(x, zb)
        text(x - 0.4 * txt, (za + zb) / 2, s or num(abs(zb - za)), 0.85, rot=True)

    def level(x, z, s, col="#000"):
        line((x, z), (x + 10 * S, z), 0.13, col=col); text(x + 1 * S, z + 0.4 * txt, f"{AS.fmt_m(z)} {s}", 0.8, "start", col)

    def earth(pts):
        line(*pts, 0.6, col="#3a7a20")
    grey, conc, G = "#f1efe9", "url(#concrete)", "#3a7a20"

    # ---- section 1 along the flight, looking at the house: x = +/- s
    m = c["up"] * (1 if c["look_house"] in ("east", "north") else -1)
    X = lambda s: m * s
    far, head = s0 - tw, s1 + 700
    rect(X(far - 500), X(head), z0, zc, grey, 0.13)
    for q in c["doors"]:
        rect(X(q["s"] - q["width"] / 2), X(q["s"] + q["width"] / 2), z0 + q["sill"], z0 + q["head"], "#fff", 0.25)
        text(X(q["s"]), z0 + q["head"] - 1.6 * txt, {"door": "Tür", "window": "Fenster"}.get(q["kind"], "Öffnung"), 0.8)
    k = rise / going
    prof = [(0, z0)]
    for i in range(1, n + 1):
        prof += [((i - 1) * going, z0 + i * rise), (i * going, z0 + i * rise)]
    prof += [(c["run"], zg), (s1, zg)]
    wv = w * math.hypot(going, rise) / going
    soffit = lambda s: min(zg - SLAB, max(z0 - SLAB, z0 + k * s - wv))
    back = [s1] + sorted((s for s in ((wv - SLAB) / k, (zg - SLAB - z0 + wv) / k) if 0 < s < s1), reverse=True)
    poly([(X(a), z) for a, z in [(s0, z0)] + prof + [(s, soffit(s)) for s in back] + [(s0, z0 - SLAB)]], conc)
    rect(X(far), X(s0), z0 - SLAB, c["top"], conc)
    line((X(s0), c["top"]), (X(s1), c["top"]), 0.25, 2)                    # the wall in front of the cut plane
    text(X((s0 + 0) / 2), c["top"] + 0.4 * txt, "OK Stützmauer (vor der Schnittebene)", 0.7)
    earth(((X(s1), zg), (X(head), zg))); earth(((X(far), c["rim"]), (X(far - 500), c["rim"])))
    zd = z0 - SLAB - 3.2 * txt
    dim_h(X(0), X(c["run"]), zd, f"{n} × {cm(going)} = {num(c['run'])}"); dim_h(X(s0), X(0), zd)
    dim_h(X(far), X(s0), zd); dim_v(X(far - 500 + 180) if m > 0 else X(head - 250), z0, zg, None)
    text(X(c["run"] / 2), zg + 2.2 * txt, f"{n + 1} Stg. {cm(rise)}/{cm(going)}", 1.0, bold=True)
    x_hi = max(X(head), X(far - 500))
    level(x_hi + 60, z0, "Vorplatz = OKFF"); level(x_hi + 60, zg, "Gelände am Austritt", G); level(x_hi + 60, c["top"], "OK Stützmauer")
    x_lo = min(X(head), X(far - 500))
    text(x_lo, zc + 1.6 * txt, f"Schnitt 1 längs, Blick nach {DE[c['look_house']]}", 1.15, "start", bold=True)

    # ---- section 2 across the forecourt, looking up the stair: x = shift +/- t
    q = next((q for q in c["doors"] if q["kind"] == "door"), None)
    m2 = c["out"] * (1 if c["look_up"] in ("east", "north") else -1)
    inside = 900
    shift = x_hi + 60 + 34 * S + (c["ext_t"] + inside if m2 > 0 else dep + tw + 600) + 8 * S
    Y = lambda t: shift + m2 * t
    e = c["ext_t"]
    for i in range(1, n + 1):                                             # steps in view
        rect(Y(0), Y(c["width"]), z0 + (i - 1) * rise, z0 + i * rise, "#fbfaf7", 0.25)
    rect(Y(0), Y(c["width"]), z0 + n * rise, zg, "#fbfaf7", 0.25)
    if c["channel"] > 1:
        rect(Y(c["width"]), Y(dep), z0, zg, "#e6e4dd", 0.25)
        text(Y(c["width"] + c["channel"] / 2) + 0.3 * txt, (z0 + zg) / 2, "Rinne", 0.75, rot=True)
    if q:
        rect(Y(0), Y(-e), z0 + q["head"], zc, "#222"); rect(Y(0), Y(-e), z0 - SLAB, z0, conc)
        line((Y(0), z0), (Y(0), z0 + q["head"]), 0.2); line((Y(-e), z0), (Y(-e), z0 + q["head"]), 0.2)
        dim_v(Y(-e - 420), z0, z0 + q["head"], f"Tür {num(q['head'])}")
    else:
        rect(Y(0), Y(-e), z0 - SLAB, zc, "#222")
    rect(Y(-e), Y(-e - inside), z0 - SLAB, z0, conc); rect(Y(0), Y(dep + tw), z0 - SLAB, z0, conc); rect(Y(dep), Y(dep + tw), z0, c["top"], conc)
    earth(((Y(dep + tw), c["rim"]), (Y(dep + tw + 600), c["rim"])))
    dim_h(Y(0), Y(c["width"]), zd)
    if c["channel"] > 1: dim_h(Y(c["width"]), Y(dep), zd)
    dim_h(Y(dep), Y(dep + tw), zd); dim_h(Y(0), Y(dep), zd - 2.6 * txt)
    level(max(Y(dep + tw + 600), Y(-e - inside)) + 60, c["rim"], "Gelände, höchste Stelle", G)
    text(min(Y(dep + tw + 600), Y(-e - inside)), zc + 1.6 * txt, f"Schnitt 2 quer{' durch die Tür' if q else ''}, Blick nach {DE[c['look_up']]}", 1.15, "start", bold=True)

    x0, x1 = min(xs) - 9 * S, max(xs) + 30 * S
    ytop, ybot = -(zc + 7 * txt), -(zd - 11 * txt)
    y = lambda i: -(zd - (5.2 + 1.5 * i) * txt)
    cap = [f"Schrittmaß 2h + a = {c['formula']:.0f} mm (bequem 590–650). " + ("Hinweis: " + "; ".join(c["notes"]) + "." if c["notes"] else "Ohne Auffälligkeit."),
           f"M 1:{scale:g} · outside_stair.py · Angenommen: Platte {SLAB} mm, Laufplatte {w} mm; nicht dargestellt: Gründung, Entwässerung, Geländer. Kein Standsicherheitsnachweis.", footer]
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{(x1 - x0) / S:.1f}mm" height="{(ybot - ytop) / S:.1f}mm" viewBox="{x0:.0f} {ytop:.0f} {x1 - x0:.0f} {ybot - ytop:.0f}" font-family="DejaVu Sans, sans-serif">',
           f"<defs>{AS.PATTERNS}</defs>", f'<rect x="{x0:.0f}" y="{ytop:.0f}" width="{x1 - x0:.0f}" height="{ybot - ytop:.0f}" fill="white"/>', *body,
           f'<text x="{min(xs):.0f}" y="{ytop + 2.2 * txt:.0f}" font-size="{1.6 * txt:.0f}" font-weight="bold">{escape(c["label"])}</text>']
    out += [f'<text x="{min(xs):.0f}" y="{y(i):.0f}" font-size="{0.8 * txt:.0f}" fill="{"#555" if i == 2 else "#000"}">{escape(t)}</text>' for i, t in enumerate(cap)]
    return "\n".join(out + ["</svg>"])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("arch"); ap.add_argument("--stair", help="only this stair id")
    ap.add_argument("-o", "--outdir"); ap.add_argument("--scale", type=float, default=25)
    ap.add_argument("--json", help="write the solids for a 3D model"); ap.add_argument("--no-png", action="store_true")
    a = ap.parse_args()
    arch = os.path.abspath(a.arch)
    d = AS.parse_directives(arch)
    ids = [a.stair] if a.stair else list(d["outside"])
    if not ids or any(i not in d["outside"] for i in ids):
        sys.exit(f"no '# @stair {a.stair or '<id>'} outside …' directive in {arch}")
    levels = AS.load_plan(arch)
    outdir = a.outdir or os.path.dirname(arch)
    stem = os.path.splitext(os.path.basename(arch))[0]
    made = []
    for i in ids:
        c = construct(levels, d, i); made.append(c)
        base = os.path.join(outdir, f"{stem}_treppe_{i}")
        svg = sheet(c, a.scale, f"created by: {os.path.realpath(__file__)} {arch} --stair {i}   →   {os.path.basename(base)}.svg")
        open(base + ".svg", "w", encoding="utf-8").write(svg)
        if not a.no_png:
            import cairosvg
            cairosvg.svg2png(bytestring=svg.encode(), write_to=base + ".png", output_width=2400)
        print(f"{i}: {c['n'] + 1} risers {c['rise']:.1f} / going {c['going']:.1f} mm, 2h + a = {c['formula']:.0f}, climbs {c['ground'] - c['z0']:.0f} mm"
              + (f"; {'; '.join(c['notes'])}" if c["notes"] else ""))
    if a.json:
        json.dump(made, open(a.json, "w", encoding="utf-8"), ensure_ascii=False); open(a.json, "a").write("\n")


if __name__ == "__main__":
    main()
