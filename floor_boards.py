#!/usr/bin/env python3
"""floor_boards.py - draw floor-board joints into an exported ArchLang floor plan.

ArchLang's `floor timber` is a fixed herringbone hatch per room: no board size, no
direction, and it cannot run on through an opening into the next room. This script
reads `# @boards` comment lines in the .arch source and draws the long-edge joints of
a board floor into the level's SVG (as layer A-FLOR-PATT, under furniture, walls and
text) and DXF (layer A-FLOR-PATT). Run alone, it re-renders PNG and PDF from the SVG;
under arch_export.py two_page.py does that (plan page 1, legend page 2).

  # @boards level=0 dir=y width=240 joint=1 length=7000 origin=1845 region=x0,y0,x1,y1 [region=…]

  level   storey number
  dir     y = boards run along y (north-south on a `north up` plan), x = along x
  width   board width, mm; joint = gap between boards, mm (pitch = width + joint)
  length  board length, mm: a run longer than one board gets end joints, staggered from
          board to board (even boards start a full length at the run's start, odd ones at its end)
  flip    optional board centres (across, mm, comma separated) whose stagger is inverted, or `all`
          (the other alternation), e.g. to put end joints under furniture. Two neighbouring boards
          with their end joint at the same place are reported (owner's rule: never two side by side)
  name    optional variant: drawn into a copy <base>_<name>.* instead of the level's own sheet
  origin  coordinate across the boards at which one board's centre lies
  region  clear floor rectangles in plan mm; a joint is drawn where it crosses a
          region, joints of touching regions join into one line

Usage: floor_boards.py <plan.arch> <base> [--level N]
  <base> = path without extension of the level's export, e.g. out/haus_arch.L0
"""
import argparse
import html
import os
import re
import sys

STROKE = "#9c8158"     # joint line colour (light timber brown)
STROKE_W = 7           # plan mm: 0,14 mm on paper at 1:50
TEXT_PAD = 35          # plan mm kept clear round every text


def parse(arch):
    out = []
    for line in open(arch, encoding="utf-8"):
        m = re.match(r"\s*#\s*@boards\s+(.*)", line)
        if not m:
            continue
        d = {"region": []}
        for tok in m.group(1).split():
            k, _, v = tok.partition("=")
            if k == "region":
                d["region"].append(tuple(float(t) for t in v.split(",")))
            elif k in ("dir", "name"):
                d[k] = v
            elif k == "flip":
                d[k] = "all" if v == "all" else [float(t) for t in v.split(",")]
            else:
                d[k] = float(v)
        if d.get("dir", "y") not in ("x", "y") or len(d["region"]) == 0:
            sys.exit(f"bad @boards line: {line.strip()}")
        out.append(d)
    return out


def joints(spec):
    """[(across, a0, a1)]: joint position across the boards, run from a0 to a1 along them."""
    w, j, o = spec["width"], spec.get("joint", 0.0), spec["origin"]
    pitch = w + j
    along_y = spec.get("dir", "y") == "y"
    regs = [(x0, y0, x1, y1) if along_y else (y0, x0, y1, x1) for x0, y0, x1, y1 in spec["region"]]
    lo, hi = min(r[0] for r in regs), max(r[2] for r in regs)
    k0 = int((lo - o) // pitch) - 1
    k1 = int((hi - o) // pitch) + 1
    segs, runs = [], []
    for k in range(k0, k1 + 1):
        c = o + w / 2 + j / 2 + k * pitch          # centre of the joint east/south of board k
        iv = sorted((r[1], r[3]) for r in regs if r[0] < c < r[2])
        merged = []
        for a, b in iv:
            if merged and a <= merged[-1][1] + 0.5:
                merged[-1][1] = max(merged[-1][1], b)
            else:
                merged.append([a, b])
        segs += [(c, a, b) for a, b in merged]
        runs += [b - a for a, b in merged]
    return segs, (max(runs) if runs else 0.0)


def end_joints(spec):
    """[(along, c0, c1)]: end joints across board k, staggered between neighbouring boards."""
    w, j, o, L = spec["width"], spec.get("joint", 0.0), spec["origin"], spec.get("length", 0.0)
    if not L:
        return []
    pitch = w + j
    along_y = spec.get("dir", "y") == "y"
    regs = [(x0, y0, x1, y1) if along_y else (y0, x0, y1, x1) for x0, y0, x1, y1 in spec["region"]]
    lo, hi = min(r[0] for r in regs), max(r[2] for r in regs)
    out = []
    for k in range(int((lo - o) // pitch) - 1, int((hi - o) // pitch) + 2):
        bc = o + k * pitch
        b0, b1 = bc - w / 2, bc + w / 2             # a board is in a region where any of its width is
        iv = sorted((r[1], r[3]) for r in regs if r[0] < b1 and b0 < r[2])
        merged = []
        for a, b in iv:
            if merged and a <= merged[-1][1] + 0.5:
                merged[-1][1] = max(merged[-1][1], b)
            else:
                merged.append([a, b])
        flip = spec.get("flip", [])
        from_start = (k % 2 == 0) != (flip == "all" or any(abs(bc - f) < 1 for f in flip))
        for a, b in merged:
            n, cuts = 1, []
            while b - a > n * L:
                cuts.append(a + n * L if from_start else b - n * L)
                n += 1
            for t in cuts:
                reg = next((r for r in regs if r[1] <= t <= r[3] and r[0] < b1 and b0 < r[2]), None)
                c0, c1 = bc - w / 2, bc + w / 2
                if reg:
                    c0, c1 = max(c0, reg[0]), min(c1, reg[2])
                out.append((t, c0, c1))
    # owner's rule: neighbouring boards never have their end joint at the same place
    pitch_tol = pitch * 1.5
    for t, c0, c1 in out:
        for u, d0, d1 in out:
            if (c0 + c1) < (d0 + d1) and abs(t - u) < 1 and abs((c0 + c1) - (d0 + d1)) / 2 < pitch_tol:
                print(f"floor_boards: WARNING neighbouring boards x {(c0 + c1) / 2:.0f} and {(d0 + d1) / 2:.0f} "
                      f"both have their end joint at {t:.0f}", file=sys.stderr)
    return out


def label(spec):
    t = f"Dielen {spec['width']:g} × {spec.get('length', 0):g} mm, Fuge {spec.get('joint', 0):g} mm"
    return t + (", Stöße wechselnd versetzt" if end_joints(spec) else ", ohne Querstoß")


def to_xy(spec, seg):
    c, a, b = seg
    return ((c, a), (c, b)) if spec.get("dir", "y") == "y" else ((a, c), (b, c))


def text_boxes(svg):
    """Rough boxes of every <text> (DejaVu/Helvetica: ~0.58 em per character)."""
    boxes = []
    for m in re.finditer(r"<text\b([^>]*)>(.*?)</text>", svg, re.S):
        at = dict(re.findall(r'([\w-]+)="([^"]*)"', m.group(1)))
        if "transform" in at or "x" not in at or "y" not in at:
            continue
        try:
            x, y, fs = float(at["x"]), float(at["y"]), float(at.get("font-size", "100"))
        except ValueError:
            continue
        w = 0.58 * fs * len(html.unescape(re.sub(r"<[^>]+>", "", m.group(2))))
        anchor = at.get("text-anchor", "start")
        x0 = x - w / 2 if anchor == "middle" else (x - w if anchor == "end" else x)
        y0 = y - fs / 2 if at.get("dominant-baseline") == "central" else y - 0.8 * fs
        boxes.append((x0 - TEXT_PAD, y0 - TEXT_PAD, w + 2 * TEXT_PAD, fs + 2 * TEXT_PAD))
    return boxes


def draw_svg(path, specs):
    s = open(path, encoding="utf-8").read()
    if 'id="A-FLOR-PATT"' in s:
        return
    vb = re.search(r'viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"', s)
    vx, vy, vw, vh = map(float, vb.groups())
    holes = "".join(f'<rect x="{x:.0f}" y="{y:.0f}" width="{w:.0f}" height="{h:.0f}" fill="#000"/>'
                    for x, y, w, h in text_boxes(s))
    lines = []
    for spec in specs:
        segs, _ = joints(spec)
        for seg in segs:
            (x1, y1), (x2, y2) = to_xy(spec, seg)
            lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}"/>')
        for t, c0, c1 in end_joints(spec):
            (x1, y1), (x2, y2) = _end_xy(spec, t, c0, c1)
            lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}"/>')
    wmm = float(re.search(r'width="([\d.]+)mm"', s).group(1))
    u = vw / wmm
    note = "; ".join(label(sp) for sp in specs)
    txt = (f'<text class="sheet-note" x="{vx + 12 * u:.1f}" y="{vy + vh - 11 * u:.1f}" font-size="{2.6 * u:.1f}" fill="#555555" '
           f'font-family="DejaVu Sans, Helvetica, Arial, sans-serif">{html.escape(note)}</text>\n')
    g = (f'<defs><mask id="boards-text" maskUnits="userSpaceOnUse" x="{vx}" y="{vy}" width="{vw}" height="{vh}">'
         f'<rect x="{vx}" y="{vy}" width="{vw}" height="{vh}" fill="#fff"/>{holes}</mask></defs>\n'
         f'<g id="A-FLOR-PATT" inkscape:groupmode="layer" inkscape:label="A-FLOR-PATT" '
         f'stroke="{STROKE}" stroke-width="{STROKE_W}" mask="url(#boards-text)">\n' + "\n".join(lines) + "\n</g>\n")
    i = s.index('<g id="A-FLOR-STRS"') if '<g id="A-FLOR-STRS"' in s else s.index('<g id="A-FURN"')
    s = s[:i] + g + s[i:]
    i = s.rindex("</svg>")
    open(path, "w", encoding="utf-8").write(s[:i] + txt + s[i:])


def _end_xy(spec, t, c0, c1):
    return ((c0, t), (c1, t)) if spec.get("dir", "y") == "y" else ((t, c0), (t, c1))


def draw_dxf(path, specs):
    import ezdxf
    doc = ezdxf.readfile(path)
    if "A-FLOR-PATT" not in doc.layers:
        doc.layers.add("A-FLOR-PATT", color=33, lineweight=13)
    msp = doc.modelspace()
    for e in msp.query('LINE[layer=="A-FLOR-PATT"]'):
        msp.delete_entity(e)
    for spec in specs:
        segs, _ = joints(spec)
        for seg in segs:
            (x1, y1), (x2, y2) = to_xy(spec, seg)
            msp.add_line((x1, -y1), (x2, -y2), dxfattribs={"layer": "A-FLOR-PATT"})   # ArchLang DXF: y up
        for t, c0, c1 in end_joints(spec):
            (x1, y1), (x2, y2) = _end_xy(spec, t, c0, c1)
            msp.add_line((x1, -y1), (x2, -y2), dxfattribs={"layer": "A-FLOR-PATT"})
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


def draw(base, specs):
    draw_svg(base + ".svg", specs)
    if os.path.exists(base + ".dxf"):
        draw_dxf(base + ".dxf", specs)


def apply(arch, base, level):
    """Draw the level's @boards; a named variant goes into a copy <base>_<name>.*. Returns the bases written."""
    import shutil
    specs = [d for d in parse(arch) if int(d.get("level", 0)) == level]
    done = []
    for name in sorted({d["name"] for d in specs if "name" in d}):
        vb = f"{base}_{name}"
        for ext in (".svg", ".png", ".pdf", ".dxf"):
            if os.path.exists(base + ext):
                shutil.copy2(base + ext, vb + ext)
        draw(vb, [d for d in specs if d.get("name") == name])
        done.append(vb)
    plain = [d for d in specs if "name" not in d]
    if plain:
        draw(base, plain)
        done.append(base)
    return done


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("arch")
    ap.add_argument("base")
    ap.add_argument("--level", type=int, default=0)
    a = ap.parse_args()
    done = apply(a.arch, a.base, a.level)
    for b in done:
        render(b)                                   # arch_export.py renders through two_page.py instead
    print("drawn: " + ", ".join(done) if done else "no @boards for this level")


if __name__ == "__main__":
    main()
