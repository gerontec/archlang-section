#!/usr/bin/env python3
"""fbh_a4.py - A4 print of the underfloor-heating sheet: front = the plan at 1:50, back = the text.

Reads the heating sheet <base>_fbh.svg written by arch_export.py / floor_heating.py and the
`# @fbh` lines of the .arch source. Page 1 is the plan only, cropped to the house at exactly
1:50 on A4 portrait (print at 100 %, no fit-to-page); page 2 lists the circuits, the legend and
the assumptions, for duplex printing (long edge).

Optional in the .arch source: `mode="…"` on a `# @fbh` line adds a column "Betrieb" (how the
circuit is run), `note="…"` on `# @fbh-manifold` adds a line under "Verteiler".

Usage: fbh_a4.py <plan.arch> <sheet_fbh.svg> -o <out.pdf> [--level 0] [--origin X,Y]
  --origin  plan mm at the page's top-left corner (default -800,-1125: the house with its dimensions)
"""
import argparse
import io
import os
import re
import shlex
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import floor_heating  # noqa: E402

SCALE = 50
PAGE_W, PAGE_H = 210, 297         # mm


def front(svg_path, origin):
    """The sheet's SVG re-framed to A4 at 1:50, as PDF bytes."""
    import cairosvg
    s = open(svg_path, encoding="utf-8").read()
    x0, y0 = origin
    vb = f'viewBox="{x0:g} {y0:g} {PAGE_W * SCALE:g} {PAGE_H * SCALE:g}"'
    s = re.sub(r'(<svg\b[^>]*?)\bwidth="[^"]*"', rf'\1width="{PAGE_W}mm"', s, count=1)
    s = re.sub(r'(<svg\b[^>]*?)\bheight="[^"]*"', rf'\1height="{PAGE_H}mm"', s, count=1)
    s = re.sub(r'viewBox="[^"]*"', vb, s, count=1)
    return cairosvg.svg2pdf(bytestring=s.encode("utf-8"))


def back(arch, level, cmd):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas
    pdfmetrics.registerFont(TTFont("DV", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
    pdfmetrics.registerFont(TTFont("DVB", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"))
    circuits, manifolds = floor_heating.parse(arch)
    circuits = [c for c in circuits if c["level"] == level]
    circuits = [floor_heating.build(c, [o for o in circuits if o is not c]) for c in circuits]
    manifolds = [m for m in manifolds if m["level"] == level]

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    W, H = A4
    x, y = 20 * mm, H - 25 * mm
    c.setFont("DVB", 16)
    c.drawString(x, y, "Fußbodenheizung Erdgeschoss")
    y -= 7 * mm
    c.setFont("DV", 10)
    c.drawString(x, y, "Haus · Vorderseite: Grundriss EG, Maßstab 1:50 auf A4 (mit 100 % gedruckt)")
    y -= 14 * mm

    modes = any(ci.get("mode") for ci in circuits)       # optional operating column, @fbh … mode="…"
    if modes:
        cols = [x, x + 10 * mm, x + 45 * mm, x + 62 * mm, x + 75 * mm, x + 93 * mm, x + 118 * mm, x + 136 * mm]
        head = ["HK", "Raum", "Fläche", "VA", "im Raum", "Anbindung", "gesamt", "Betrieb"]
    else:
        cols = [x, x + 12 * mm, x + 52 * mm, x + 72 * mm, x + 90 * mm, x + 112 * mm, x + 138 * mm]
        head = ["HK", "Raum", "Fläche", "VA", "im Raum", "Anbindung", "Rohr gesamt"]
    tw = (170 if modes else 165) * mm
    c.setFont("DVB", 10)
    for cx, t in zip(cols, head):
        c.drawString(cx, y, t)
    y -= 2.5 * mm
    c.setStrokeColor(colors.black)
    c.line(x, y, x + tw, y)
    y -= 5.5 * mm
    c.setFont("DV", 10)
    tot = [0.0, 0.0, 0.0]
    for ci in circuits:
        row = [ci["hk"], ci["name"], f"{ci['area']:.1f} m²", f"{ci['spacing'] / 10:g} cm", f"{ci['room_len']:.0f} m", f"{ci['conn_len']:.0f} m",
               f"≈ {ci['room_len'] + ci['conn_len']:.0f} m"] + ([ci.get("mode", "")] if modes else [])
        for cx, t in zip(cols, row):
            c.drawString(cx, y, t)
        tot[0] += ci["area"]
        tot[1] += ci["room_len"]
        tot[2] += ci["conn_len"]
        y -= 6 * mm
    c.line(x, y + 3.5 * mm, x + tw, y + 3.5 * mm)
    c.setFont("DVB", 10)
    for cx, t in zip(cols, ["", "Summe", f"{tot[0]:.1f} m²", "", f"{tot[1]:.0f} m", f"{tot[2]:.0f} m", f"≈ {tot[1] + tot[2]:.0f} m"]):
        c.drawString(cx, y - 1 * mm, t)
    y -= 14 * mm

    c.setFont("DVB", 11)
    c.drawString(x, y, "Legende")
    y -= 7 * mm
    for colour, text in ((floor_heating.SUPPLY, "Vorlauf"), (floor_heating.RETURN, "Rücklauf"), ("#e65100", "Heizkreisverteiler (HKV)")):
        c.setStrokeColor(colors.HexColor(colour))
        c.setLineWidth(2.2 if colour != "#e65100" else 4)
        c.line(x, y + 1.2 * mm, x + 12 * mm, y + 1.2 * mm)
        c.setFillColor(colors.black)
        c.setFont("DV", 10)
        c.drawString(x + 16 * mm, y, text)
        y -= 6 * mm
    c.setLineWidth(1)
    c.setStrokeColor(colors.black)
    y -= 6 * mm

    pipe = sorted({f"{ci['pipe']:g}" for ci in circuits})
    va = sorted({f"{ci['spacing'] / 10:g}" for ci in circuits})
    lines = [
        ("Ausführung", True),
        (f"Rohr {', '.join(pipe)} mm, Verlegeabstand (VA) {' / '.join(va)} cm je Kreis (Tabelle), Verlegung als Schnecke (bifilar):", False),
        ("Vor- und Rücklauf liegen abwechselnd nebeneinander, Wende in der Raummitte.", False),
        ("Bodenaufbau EG: Dielen 24 mm, Estrich 76 mm (Rohre darin), Dämmung 40 mm, Stahlbeton 180 mm.", False),
        ("Stube und Wohnzimmer VA 10 cm, weil 24 mm Eichendielen darüber kommen; das Wohnzimmer hat "
         "deshalb zwei Kreise (2a West mit der Schiebetür, 2b Ost). Zimmer SO hat ebenfalls zwei Kreise (3a Nord, 3b Süd).", False),
        ("", False),
        ("Verteiler", True),
    ]
    for m in manifolds:
        lines.append((f"{m.get('label', 'HKV')}: in der zugemauerten Tür Flur → Stube, südlich vom Kamin.", False))
        if m.get("label2"):
            lines.append((m["label2"][0].upper() + m["label2"][1:] + ".", False))
        if m.get("note"):                                  # @fbh-manifold … note="…": operation, flow temperature
            lines.append((m["note"], False))
    holes = floor_heating.openings(arch, level)
    if holes:
        lines += [("", False), ("Wanddurchbrüche (am Wandfuß, ab OK Dämmung = Rohbeton + 40 mm, ca. 8 cm hoch)", True)]
        lines += [(f"{h['id']}: {h['text'].replace('->', '→')}", False) for h in holes]
    lines += [
        ("", False),
        ("Anbindung", True),
        ("Der Flur bleibt frei: alle Anbindungen laufen durch die Zimmer. HK 1 geht direkt südlich vom Kamin "
         "in die Stube. Die übrigen sechs Paare laufen gebündelt an der Ostwand der Stube entlang, durch den "
         "Rundbogen ins Wohnzimmer (2a, 2b zweigen ab), an dessen Nord- und Ostwand durch die Wand ins Zimmer SO "
         "(3a, 3b zweigen ab), an dessen Westwand ins Schlafzimmer (HK 4).", False),
        ("HK 5 Bad (der längste Kreis laut Eigentümer) läuft durch alle Zimmer weiter, unter dem "
         "Kleiderschrank ins Bad.", False),
        ("", False),
        ("Annahmen (nicht vorgegeben, bitte prüfen)", True),
        ("Randabstand 10 cm; keine Rohre unter Kamin, Kleiderschrank/Schreibtisch, Dusche, WC, Wanne, Vormauer.", False),
        ("Trassen an den Wänden entlang, Rohrpaare im Bündel 13 cm auseinander.", False),
        ("Rohrlängen aus der Zeichnung geschätzt; laut Zeichnung ist HK 5 nicht der längste Kreis.", False),
        (("Über den üblichen max. ca. 120 m je Kreis: " + ", ".join(
            f"HK {ci['hk']} {ci['name']} ≈ {ci['room_len'] + ci['conn_len']:.0f} m" for ci in circuits
            if ci["room_len"] + ci["conn_len"] > 120) + " (mit Heizungsbauer klären, ggf. teilen).")
         if any(ci["room_len"] + ci["conn_len"] > 120 for ci in circuits) else "", False),
        ("Doppelbett, Esstisch, Bank und Stühle sind auf der Vorderseite weggelassen, damit die Kreise lesbar sind.", False),
    ]
    from reportlab.lib.utils import simpleSplit
    for text, bold in lines:
        font, size = ("DVB", 11) if bold else ("DV", 9.5)
        c.setFont(font, size)
        for part in simpleSplit(text, font, size, W - 2 * x) or [""]:
            c.drawString(x, y, part)
            y -= (6.5 if bold else 5) * mm
    c.setFont("DV", 6.5)
    c.setFillColor(colors.HexColor("#555555"))
    import textwrap
    for n, part in enumerate(textwrap.wrap("erstellt mit: " + cmd, 120)):
        c.drawString(x, (16 - 3 * n) * mm, part)
    c.showPage()
    c.save()
    return buf.getvalue()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("arch")
    ap.add_argument("svg")
    ap.add_argument("-o", "--out", required=True)
    ap.add_argument("--level", type=int, default=0)
    ap.add_argument("--origin", default="-800,-1125")
    a = ap.parse_args()
    from pypdf import PdfReader, PdfWriter
    cmd = shlex.join([os.path.realpath(__file__), os.path.abspath(a.arch), os.path.abspath(a.svg), "-o", os.path.abspath(a.out)])
    w = PdfWriter()
    for data in (front(a.svg, tuple(float(t) for t in a.origin.split(","))), back(a.arch, a.level, cmd)):
        for p in PdfReader(io.BytesIO(data)).pages:
            w.add_page(p)
    with open(a.out, "wb") as fh:
        w.write(fh)
    print(a.out)


if __name__ == "__main__":
    main()
