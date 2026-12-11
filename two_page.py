#!/usr/bin/env python3
"""two_page.py - turn an ArchLang floor-plan sheet into the two-page layout.

  page 1  the drawing alone, fitted to fill the sheet's paper (schedule, notes, title block
          and any `sheet-note` text cut off; north arrow and scale bar kept), footer
  page 2  legend: storey, scale, room schedule with net areas, floor build-up, notes,
          floor-covering notes (`sheet-note` texts, e.g. from floor_boards.py), footer

Called by arch_export.py for every <stem>_arch.L<n>[_variant].svg; writes the .pdf (two
pages) and the .png (page 1). The .svg stays the full ArchLang sheet.
"""
import io
import os
import re
from xml.sax.saxutils import escape

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONT_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
MARGIN = 10.0      # mm round the drawing on page 1
FOOT_ROOM = 8.0    # mm extra at the bottom of page 1 for the footer


def _cut_group(s, start):
    depth = 0
    for g in re.finditer(r"<g\b|</g>", s[start:]):
        depth += -1 if g.group() == "</g>" else 1
        if depth == 0:
            return s[:start] + s[start + g.end():]
    return s


def drawing_only(s):
    """The sheet SVG without schedule/notes (A-ANNO), title block and sheet-note texts."""
    i = s.find('<g id="A-ANNO" ')
    if i >= 0:
        s = _cut_group(s, i)
    for g in re.finditer(r"<g>|<g [^>]*>", s):
        if "id=" in g.group():
            continue
        depth, k = 0, g.start()
        for h in re.finditer(r"<g\b|</g>", s[k:]):
            depth += -1 if h.group() == "</g>" else 1
            if depth == 0:
                break
        if "PROJECT" in s[k:k + h.end()]:
            s = _cut_group(s, k)
            break
    return re.sub(r'<text [^>]*class="sheet-note"[^>]*>.*?</text>\n?', "", s, flags=re.S)


def sheet_notes(s):
    return [re.sub(r"<[^>]+>", "", t) for t in re.findall(r'<text [^>]*class="sheet-note"[^>]*>(.*?)</text>', s, re.S)]


def page1_svg(s, footer, tmp_png):
    """Fit the drawing into its own paper; returns (svg, paper_w_mm, paper_h_mm, scale denominator)."""
    import cairosvg
    from PIL import Image, ImageOps
    m = re.search(r'<svg\b[^>]*\bwidth="([\d.]+)mm"[^>]*\bheight="([\d.]+)mm"[^>]*\bviewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"', s)
    pw, ph = float(m.group(1)), float(m.group(2))
    vx, vy, vw, vh = map(float, m.group(3, 4, 5, 6))
    s = drawing_only(s)
    k = 0.05                                          # px per plan mm for the ink box
    cairosvg.svg2png(bytestring=s.encode("utf-8"), write_to=tmp_png,
                     output_width=int(vw * k), output_height=int(vh * k), background_color="white")
    im = Image.open(tmp_png).convert("L").point(lambda v: 255 if v > 245 else 0)
    bx = ImageOps.invert(im).getbbox()
    x0, y0 = vx + bx[0] / k, vy + bx[1] / k
    x1, y1 = vx + bx[2] / k, vy + bx[3] / k
    den = max((x1 - x0) / (pw - 2 * MARGIN), (y1 - y0) / (ph - 2 * MARGIN - FOOT_ROOM))
    nw, nh = pw * den, ph * den
    nx = (x0 + x1) / 2 - nw / 2
    ny = (y0 + y1) / 2 - (nh + FOOT_ROOM * den) / 2
    s = re.sub(r'viewBox="[-\d. ]+"', f'viewBox="{nx:.1f} {ny:.1f} {nw:.1f} {nh:.1f}"', s, count=1)
    s = re.sub(r'<rect x="[-\d.]+" y="[-\d.]+" width="[\d.]+" height="[\d.]+" fill="#ffffff"/>',
               f'<rect x="{nx:.1f}" y="{ny:.1f}" width="{nw:.1f}" height="{nh:.1f}" fill="#ffffff"/>', s, count=1)
    foot = (f'<text x="{nx + MARGIN * den:.1f}" y="{ny + nh - 6 * den:.1f}" font-size="{1.6 * den:.1f}" '
            f'font-family="DejaVu Sans, Helvetica, sans-serif" fill="#555">{escape(footer)}</text>\n')
    i = s.rindex("</svg>")
    return s[:i] + foot + s[i:], pw, ph, den


def _wrap(c, text, font, size, width):
    lines, cur = [], ""
    for w in text.split():
        t = (cur + " " + w).strip()
        if c.stringWidth(t, font, size) > width and cur:
            lines.append(cur)
            cur = w
        else:
            cur = t
    return lines + ([cur] if cur else [])


def page2_pdf(pw, ph, info, footer):
    """info: project, storey, scale_note, drawn, rooms [(no, name, m2)], floor, notes, covering."""
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas
    pdfmetrics.registerFont(TTFont("DV", FONT))
    pdfmetrics.registerFont(TTFont("DVB", FONT_B))
    W, H = pw * mm, ph * mm
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(W, H))
    x0, x1 = 20 * mm, W - 20 * mm
    y = H - 25 * mm
    c.setFont("DVB", 15)
    c.drawString(x0, y, "Legende – " + info["project"])
    y -= 8 * mm
    c.setFont("DV", 10)
    c.drawString(x0, y, info["storey"])
    y -= 9 * mm
    for k_, v_ in (("Zeichnung", "Seite 1: Grundriss, Norden oben"), ("Maßstab", info["scale_note"]),
                   ("Gezeichnet", info["drawn"])):
        c.setFont("DVB", 9)
        c.drawString(x0, y, k_)
        c.setFont("DV", 9)
        c.drawString(x0 + 30 * mm, y, v_)
        y -= 5.5 * mm
    y -= 7 * mm

    c.setFont("DVB", 9)
    c.drawString(x0, y, "Nr.")
    c.drawString(x0 + 10 * mm, y, "Raum")
    c.drawRightString(x0 + 130 * mm, y, "Fläche netto m²")
    y -= 2 * mm
    c.setLineWidth(0.6)
    c.line(x0, y, x0 + 132 * mm, y)
    y -= 5 * mm
    c.setFont("DV", 9)
    tot = 0.0
    for no, name, a in info["rooms"]:
        c.drawString(x0, y, no)
        c.drawString(x0 + 10 * mm, y, name)
        c.drawRightString(x0 + 130 * mm, y, f"{a:.2f}".replace(".", ","))
        tot += a
        y -= 5.5 * mm
    c.setLineWidth(0.3)
    c.line(x0, y + 3.5 * mm, x0 + 132 * mm, y + 3.5 * mm)
    c.setFont("DVB", 9)
    c.drawString(x0 + 10 * mm, y, "Summe")
    c.drawRightString(x0 + 130 * mm, y, f"{tot:.2f}".replace(".", ","))
    y -= 5 * mm
    c.setFont("DV", 7.5)
    c.drawString(x0, y, "Netto = lichte Fläche zwischen den Wandoberflächen, aus der Zeichnung berechnet.")
    y -= 10 * mm

    def section(title, items, bullet):
        nonlocal y
        if not items:
            return
        c.setFont("DVB", 11)
        c.drawString(x0, y, title)
        y -= 6.5 * mm
        c.setFont("DV", 9)
        for n, t in enumerate(items, 1):
            for i, ln in enumerate(_wrap(c, t, "DV", 9, x1 - x0 - 8 * mm)):
                if i == 0:
                    c.drawString(x0, y, f"{n}." if bullet == "n" else "–")
                c.drawString(x0 + 8 * mm, y, ln)
                y -= 4.8 * mm
            y -= 1.5 * mm
        y -= 6 * mm

    section("Bodenaufbau", info["floor"], "-")
    section("Bodenbelag", info["covering"], "-")
    section("Hinweise", info["notes"], "n")

    c.setFont("DV", 6)
    c.setFillGray(0.35)
    for i, ln in enumerate(_wrap(c, footer, "DV", 6, x1 - x0)):
        c.drawString(x0, 10 * mm - i * 2.8 * mm, ln)
    c.showPage()
    c.save()
    buf.seek(0)
    return buf


def make(svg_path, info, footer_pdf, footer_png, png_width):
    """Write <base>.pdf (2 pages) and <base>.png (page 1) next to svg_path."""
    import tempfile
    import cairosvg
    from pypdf import PdfReader, PdfWriter
    base = os.path.splitext(svg_path)[0]
    s = open(svg_path, encoding="utf-8").read()
    info = dict(info, covering=info.get("covering", []) + sheet_notes(s))
    with tempfile.TemporaryDirectory() as tmp:
        p1, pw, ph, den = page1_svg(s, footer_pdf, os.path.join(tmp, "ink.png"))
        info.setdefault("scale_note", f"ca. 1:{den:.0f} auf {pw:g} × {ph:g} mm (seitenfüllend, Maßstabsleiste auf Seite 1)")
        f1 = io.BytesIO(cairosvg.svg2pdf(bytestring=p1.encode("utf-8")))
        f2 = page2_pdf(pw, ph, info, footer_pdf)
        w = PdfWriter()
        w.add_page(PdfReader(f1).pages[0])
        w.add_page(PdfReader(f2).pages[0])
        with open(base + ".pdf", "wb") as fh:
            w.write(fh)
        p1png, _, _, _ = page1_svg(s, footer_png, os.path.join(tmp, "ink.png"))
        cairosvg.svg2png(bytestring=p1png.encode("utf-8"), write_to=base + ".png",
                         output_width=png_width, background_color="white")
