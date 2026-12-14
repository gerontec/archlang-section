#!/usr/bin/env python3
"""arch_export.py - export every sheet of an ArchLang plan into one folder, each with a footer.

Writes, for plan.arch into OUTDIR:
  plan.arch                             a copy of the source
  plan_arch.L<n>.svg|png|pdf|dxf        floor plans, one per level (ArchLang compile)
  plan_schnitt_<name>.svg|png|dxf       sections (arch_section.py, one per # @section)
Floor-board joints of `# @boards` lines are drawn into their level (floor_boards.py), underfloor-heating
circuits of `# @fbh` lines into a copy plan_arch.L<n>_fbh.* (floor_heating.py).

Before anything is drawn every quarter-turn stair runs through stair_check.py (the
winder construction of stair_quarter_turn.py, variants 3 to 6 winders): its table and
any complaint about the authored stair go to stderr. Advisory only, the export goes on.

Every sheet (SVG, PNG, PDF) carries a footer line at the bottom with the command
that produced it, i.e. this script's invocation with absolute paths, plus the
sheet's own file name. DXF has no sheet and gets no footer. The npm package is
untouched: the floor-plan footer is stamped onto ArchLang's output afterwards.

Usage:
  arch_export.py plan.arch -o OUTDIR

Requires: node + `npm install` in this directory (ArchLang), Python 3 with
Pillow (PNG), pypdf + reportlab (PDF), plus what arch_section.py needs.
"""
import argparse
import time
import glob
import os
import re
import shlex
import shutil
import subprocess
import sys
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.realpath(__file__))
ARCHLANG_DIR = os.environ.get("ARCHLANG_DIR", HERE)
CLI = os.environ.get("ARCHLANG_CLI", os.path.join(ARCHLANG_DIR, "node_modules/@chanmeng666/archlang/dist/cli.js"))
FORMATS = ("svg", "png", "pdf", "dxf")
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"   # has the arrow; Helvetica in PDF has not

# footer geometry on the sheet, mm
FOOT_X = 12.0          # from the left edge
FOOT_Y = 6.0           # baseline above the bottom edge
FOOT_EM = 3.0          # nominal font size (em); shrunk to fit the sheet width, not below FOOT_EM_MIN
FOOT_EM_MIN = 1.6
FOOT_GREY = (85, 85, 85)


def fit_em(text, paper_w_mm):
    """Font size in mm so the line fits between the margins (DejaVu Sans metrics)."""
    from PIL import ImageFont
    per_em = ImageFont.truetype(FONT, 100).getlength(text) / 100     # line width in em
    return max(FOOT_EM_MIN, min(FOOT_EM, (paper_w_mm - 2 * FOOT_X) / per_em))


def footer_text(cmd, sheet):
    return f"created by: {cmd}   →   {sheet}"


# ------------------------------------------------------------- stamping ---
def stamp_svg(path, text):
    s = open(path, encoding="utf-8").read()
    m = re.search(r'<svg\b[^>]*\bwidth="([\d.]+)mm"[^>]*\bviewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"', s)
    if not m:
        sys.exit(f"{path}: no width in mm / viewBox on the root element, cannot place the footer")
    w_mm = float(m.group(1))
    vx, vy, vw, vh = map(float, m.group(2, 3, 4, 5))
    u = vw / w_mm                                   # user units per paper mm
    x, y = vx + FOOT_X * u, vy + vh - FOOT_Y * u
    em = fit_em(text, w_mm)
    g = "#%02x%02x%02x" % FOOT_GREY
    tag = (f'<text x="{x:.1f}" y="{y:.1f}" font-size="{em * u:.1f}" fill="{g}" '
           f'font-family="DejaVu Sans, Helvetica, Arial, sans-serif">{escape(text)}</text>\n')
    i = s.rindex("</svg>")
    open(path, "w", encoding="utf-8").write(s[:i] + tag + s[i:])


def stamp_png(path, text, paper_w_mm):
    from PIL import Image, ImageDraw, ImageFont
    im = Image.open(path).convert("RGB")
    px = im.width / paper_w_mm                      # pixels per paper mm
    font = ImageFont.truetype(FONT, max(6, round(fit_em(text, paper_w_mm) * px)))
    ImageDraw.Draw(im).text((FOOT_X * px, im.height - FOOT_Y * px), text, font=font, fill=FOOT_GREY, anchor="ls")
    im.save(path)


def stamp_pdf(path, text):
    import io
    from pypdf import PdfReader, PdfWriter
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas
    pdfmetrics.registerFont(TTFont("DejaVuSans", FONT))
    reader, writer = PdfReader(path), PdfWriter()
    for page in reader.pages:
        w, h = float(page.mediabox.width), float(page.mediabox.height)
        buf = io.BytesIO()
        c = canvas.Canvas(buf, pagesize=(w, h))
        c.setFont("DejaVuSans", fit_em(text, w / mm) * mm)
        c.setFillColorRGB(*(v / 255 for v in FOOT_GREY))
        c.drawString(float(page.mediabox.left) + FOOT_X * mm, float(page.mediabox.bottom) + FOOT_Y * mm, text)
        c.save()
        buf.seek(0)
        page.merge_page(PdfReader(buf).pages[0])
        writer.add_page(page)
    with open(path, "wb") as f:
        writer.write(f)


# --------------------------------------------------------------- export ---
def run(cmd, cwd=None):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=300)
    if r.returncode != 0:
        sys.exit(f"{shlex.join(cmd)} failed:\n{r.stderr[-2000:]}")
    return r


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("arch")
    ap.add_argument("-o", "--outdir", required=True)
    a = ap.parse_args()
    arch, outdir = os.path.abspath(a.arch), os.path.abspath(a.outdir)
    os.makedirs(outdir, exist_ok=True)
    stem = os.path.splitext(os.path.basename(arch))[0]
    cmd = shlex.join([os.path.realpath(__file__), arch, "-o", outdir])

    if os.path.realpath(os.path.join(outdir, os.path.basename(arch))) != os.path.realpath(arch):
        shutil.copy2(arch, outdir)

    # stairs first: every quarter-turn stair through the winder construction (advisory)
    env = dict(os.environ, ARCHLANG_CLI=os.environ.get("ARCHLANG_CLI", CLI))
    r = subprocess.run([sys.executable, os.path.join(HERE, "stair_check.py"), arch],
                       capture_output=True, text=True, timeout=300, env=env)
    for line in (r.stdout + r.stderr).splitlines():
        print(line, file=sys.stderr)

    # floor plans: one compile per format writes every level (<stem>_arch.L<n>.<fmt>)
    for fmt in FORMATS:
        out = os.path.join(outdir, f"{stem}_arch.{fmt}")
        r = run(["node", CLI, "compile", arch, "-f", fmt, "-o", out], cwd=ARCHLANG_DIR)
        for line in r.stderr.splitlines():
            if line.strip() and not line.startswith("✓"):
                print(line, file=sys.stderr)          # compiler warnings, shown once per format
    sys.path.insert(0, HERE)
    # underfloor heating (# @fbh lines): its own sheet <base>_fbh.*, copied before the board joints are drawn
    import floor_heating
    for svg in sorted(glob.glob(os.path.join(outdir, f"{stem}_arch.L*.svg"))):
        m = re.search(r"\.L(-?\d+)\.svg$", svg)
        if m:
            floor_heating.apply(arch, os.path.splitext(svg)[0], int(m.group(1)))
    # floor-board joints (# @boards lines) before the footer: the level's PNG/PDF are re-rendered from its SVG
    import floor_boards
    for svg in sorted(glob.glob(os.path.join(outdir, f"{stem}_arch.L*.svg"))):
        m = re.search(r"\.L(-?\d+)\.svg$", svg)
        if m:                                       # a level's own sheet, not an earlier variant copy
            floor_boards.apply(arch, os.path.splitext(svg)[0], int(m.group(1)))
    # `# @hide level=0,1|all rect=x0,y0,x1,y1 [layer=A-FLOR-STRS] [fill=#rrggbb]` lines: cover a compiler-only
    # part of the drawing with the room's floor colour (default #fbfaf7, ArchLang's room fill) (e.g. the short flight ArchLang needs after a winder landing although the
    # real stair ends there). Done on the SVG, so the PDF and PNG made from it below show it too; DXF not.
    import xml.etree.ElementTree as ET
    hides = re.findall(r"#\s*@hide\s+(.*)", open(arch, encoding="utf-8").read())
    if hides:
        ET.register_namespace("", "http://www.w3.org/2000/svg")
        for svg in sorted(glob.glob(os.path.join(outdir, f"{stem}_arch.L*.svg"))):
            lvl = re.search(r"\.L(-?\d+)(?:_.+)?\.svg$", svg).group(1)
            tree = ET.parse(svg)
            root = tree.getroot()
            for h in hides:
                kv = dict(re.findall(r"(\w+)=(\S+)", h))
                if kv.get("level", "all") != "all" and lvl not in kv["level"].split(","):
                    continue
                parent = next((e for e in root.iter() if e.get("id") == kv.get("layer")), root)
                x0, y0, x1, y1 = (float(v) for v in kv["rect"].split(","))
                ET.SubElement(parent, "{http://www.w3.org/2000/svg}rect", {
                    "x": f"{x0:g}", "y": f"{y0:g}", "width": f"{x1 - x0:g}", "height": f"{y1 - y0:g}",
                    "fill": kv.get("fill", "#fbfaf7"), "stroke": "none"})
            tree.write(svg, encoding="utf-8", xml_declaration=True)
    # two pages per sheet (user rule): PDF page 1 = the drawing filling the paper, page 2 = legend;
    # PNG = page 1. The SVG keeps ArchLang's full sheet and gets the footer.
    import json
    import two_page
    from PIL import Image
    desc = json.loads(run(["node", CLI, "describe", arch, "--json"], cwd=ARCHLANG_DIR).stdout)
    src = open(arch, encoding="utf-8").read()
    title = dict(re.findall(r'(\w+) "([^"]*)"', (re.search(r"\btitle \{([^}]*)\}", src) or re.search("()", "")).group(1)))
    nm = re.search(r'\n\s*notes((?:\s*"[^"]*")+)', src)
    notes = re.findall(r'"([^"]*)"', nm.group(1)) if nm else []
    floors = {int(n): v for n, v in re.findall(r"#\s*@floor\s+(-?\d+)\s+(.*)", src)}
    # version of the compiler actually used (npm package or a git checkout via ARCHLANG_CLI), with the commit if any
    pkg_dir = os.path.dirname(os.path.dirname(os.path.abspath(CLI)))
    version = json.load(open(os.path.join(pkg_dir, "package.json")))["version"]
    rev = subprocess.run(["git", "-C", pkg_dir, "rev-parse", "--short", "HEAD"], capture_output=True, text=True)
    if rev.returncode == 0 and os.path.isdir(os.path.join(pkg_dir, ".git")):
        version += "+" + rev.stdout.strip()
    for svg in sorted(glob.glob(os.path.join(outdir, f"{stem}_arch.L*.svg"))):
        base = os.path.splitext(svg)[0]
        m = re.search(r"\.L(-?\d+)(?:_(.+))?$", base)
        lvl, variant = int(m.group(1)), m.group(2)
        lv = next((x for x in desc.get("levels", []) if x["level"] == lvl), desc)
        layers = [f"{a} {b}" for a, b in re.findall(r"([^\s:]+):(\d+)", floors.get(lvl, ""))]
        info = {
            "project": title.get("project", stem),
            "storey": f"Ebene {lvl}: {lv.get('name', '')}" + (f" – Variante {variant}" if variant else ""),
            "drawn": f"{title.get('drawn_by', '')}, {title.get('date', '')}; Stand {time.strftime('%d.%m.%Y')}, ArchLang {version}",
            "rooms": [(r["no"], r["name"], r["net_area_m2"]) for r in lv.get("schedule", [])],
            "floor": [" / ".join(layers) + f" mm = {sum(int(b) for b in re.findall(r':(\d+)', floors[lvl]))} mm "
                      "(von oben, Fertigfußboden bis Unterkante Decke darunter)"] if lvl in floors else [],
            "notes": notes,
        }
        png_w = Image.open(base + ".png").width if os.path.exists(base + ".png") else 1123
        two_page.make(svg, info, footer_text(cmd, os.path.basename(base) + ".pdf"),
                      footer_text(cmd, os.path.basename(base) + ".png"), png_w)
        stamp_svg(svg, footer_text(cmd, os.path.basename(svg)))

    # sections: arch_section.py writes the footer itself, showing this command
    run([sys.executable, os.path.join(HERE, "arch_section.py"), arch, "-o", outdir, "--footer", cmd])

    made = sorted(os.listdir(outdir))
    print(f"{len(made)} files in {outdir}")


if __name__ == "__main__":
    main()
