#!/usr/bin/env python3
"""
statik.py - Ueberschlagsrechnung: Firstbalken auf Stuetzen, Decke, Flurwaende

ACHTUNG: Das ist ein Ueberschlag zum Verstehen der Groessenordnungen und fuer
das Gespraech mit dem Tragwerksplaner. Es ist KEIN statischer Nachweis.
Nicht enthalten: Wind, Schneesack/Verwehungen, Dachfenster, PV, Eigengewicht
des Firstbalkens (ausser per --g-first), Biegung/Querkraft der Decke,
Knicken der Stuetze, Nachweis der Waende.

Beispiele:
    python statik.py                                  # Zone 3, 600/800/1000 m
    python statik.py --zone 2 --hoehe 450
    python statik.py --sk 3.5                         # sk direkt vorgeben (AT/CH)
    python statik.py --stuetzen-pos 4 9               # Stuetzen bei x = 4 m, 9 m
    python statik.py --selftest
"""
import argparse
import math

KN_PRO_T = 9.81
GAMMA_G, GAMMA_Q = 1.35, 1.5

# Schneelastzonen DIN EN 1991-1-3/NA: (c1, c2, Faktor, Mindestwert in kN/m2)
ZONEN = {
    "1": (0.19, 0.91, 1.00, 0.65),
    "1a": (0.19, 0.91, 1.25, 0.81),
    "2": (0.25, 1.91, 1.00, 0.85),
    "2a": (0.25, 1.91, 1.25, 1.06),
    "3": (0.31, 2.91, 1.00, 1.10),
}


# --------------------------------------------------------------------------
# Lasten
# --------------------------------------------------------------------------
def sk_boden(zone, hoehe_m):
    """Charakteristische Schneelast am Boden in kN/m2."""
    c1, c2, f, smin = ZONEN[zone]
    return max(smin, f * (c1 + c2 * ((hoehe_m + 140.0) / 760.0) ** 2))


def mu1(neigung_grad):
    """Formbeiwert Schnee (gleichmaessige Verteilung, ohne Schneefang)."""
    if neigung_grad <= 30:
        return 0.8
    if neigung_grad < 60:
        return 0.8 * (60 - neigung_grad) / 30
    return 0.0


def dachlast_grundflaeche(a):
    """Staendige Last des Daches in kN/m2 Grundflaeche."""
    sparren = a.sparren_b * a.sparren_h * a.rohdichte / a.sparren_abstand
    g_dach = a.g_deckung + a.g_ausbau + sparren  # je m2 Dachflaeche
    return g_dach / math.cos(math.radians(a.neigung)), g_dach, sparren


# --------------------------------------------------------------------------
# Durchlauftraeger (Euler-Bernoulli, konstante Steifigkeit, starre Lager)
# --------------------------------------------------------------------------
def loese(a, b):
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(m[r][i]))
        m[i], m[p] = m[p], m[i]
        for r in range(i + 1, n):
            f = m[r][i] / m[i][i]
            for c in range(i, n + 1):
                m[r][c] -= f * m[i][c]
    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        x[i] = (m[i][n] - sum(m[i][c] * x[c] for c in range(i + 1, n))) / m[i][i]
    return x


def durchlauftraeger(xs, q):
    """Auflagerkraefte (nach oben, kN) fuer Gleichlast q (kN/m).
    xs: sortierte Lagerpositionen inkl. beider Enden."""
    n = len(xs)
    K = [[0.0] * (2 * n) for _ in range(2 * n)]
    F = [0.0] * (2 * n)
    for e in range(n - 1):
        l = xs[e + 1] - xs[e]
        k = [[12, 6 * l, -12, 6 * l],
             [6 * l, 4 * l * l, -6 * l, 2 * l * l],
             [-12, -6 * l, 12, -6 * l],
             [6 * l, 2 * l * l, -6 * l, 4 * l * l]]
        f = [q * l / 2, q * l * l / 12, q * l / 2, -q * l * l / 12]
        idx = [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3]
        for i in range(4):
            F[idx[i]] += f[i]
            for j in range(4):
                K[idx[i]][idx[j]] += k[i][j] / l ** 3
    th = [2 * i + 1 for i in range(n)]  # Verdrehungen sind die Unbekannten
    u = loese([[K[i][j] for j in th] for i in th], [F[i] for i in th])
    return [F[2 * i] - sum(K[2 * i][th[j]] * u[j] for j in range(n)) for i in range(n)]


# --------------------------------------------------------------------------
# Nachweise (Ueberschlag)
# --------------------------------------------------------------------------
def durchstanzwiderstand(c1, c2, d, fck, rho, beta=1.10, gamma_c=1.5):
    """Durchstanzwiderstand ohne Bewehrung, Innenstuetze, Rundschnitt 1,0 d
    (EC2 + deutscher NA, nach meinem Kenntnisstand), Bemessungswert in kN."""
    k = min(2.0, 1 + math.sqrt(200 / (d * 1000)))
    u0 = 2 * (c1 + c2)
    cr = 0.18 / gamma_c
    if u0 / d < 4:
        cr *= 0.1 * u0 / d + 0.6
    v_c = cr * k * (100 * rho * fck) ** (1 / 3)
    v_min = 0.0525 / gamma_c * k ** 1.5 * math.sqrt(fck)
    v = max(v_c, v_min)  # N/mm2
    u1 = u0 + 2 * math.pi * d
    return v * u1 * d * 1000 / beta, v, u1


def querdruck_grenze(fc90k, kmod, gamma_m, kc90):
    return kc90 * fc90k * kmod / gamma_m


# --------------------------------------------------------------------------
# Ausgabe
# --------------------------------------------------------------------------
def t(kn):
    return kn / KN_PRO_T


def rechne(a, hoehe):
    L = a.laenge
    sk = a.sk if a.sk is not None else sk_boden(a.zone, hoehe)
    m1 = mu1(a.neigung)
    s = m1 * sk
    g_grund, g_dach, g_spar = dachlast_grundflaeche(a)
    b_ein = a.einzugsbreite if a.einzugsbreite else a.breite / 2
    g_lin = g_grund * b_ein + a.g_first
    s_lin = s * b_ein
    q_d = GAMMA_G * g_lin + GAMMA_Q * s_lin

    if a.stuetzen_pos:
        pos = sorted(a.stuetzen_pos)
    else:
        pos = [L * i / (a.n_stuetzen + 1) for i in range(1, a.n_stuetzen + 1)]
    xs = [0.0] + pos + [L]
    R = durchlauftraeger(xs, q_d)
    assert abs(sum(R) - q_d * L) < 1e-6 * max(1, q_d * L), "Gleichgewicht verletzt"

    titel = f"Hoehe {hoehe:g} m, Zone {a.zone}" if a.sk is None else f"sk vorgegeben ({sk:.2f} kN/m2)"
    print(f"\n=== {titel} ===")
    print(f"Schnee: sk = {sk:.2f} kN/m2, mu1 = {m1:.2f}, s = {s:.2f} kN/m2 Grundflaeche "
          f"(gesamt {s * a.breite * L:.0f} kN = {t(s * a.breite * L):.1f} t auf {a.breite * L:.0f} m2)")
    print(f"Dach:   g = {g_dach:.2f} kN/m2 Dachflaeche (davon Sparren {g_spar:.2f}) "
          f"= {g_grund:.2f} kN/m2 Grundflaeche")
    print(f"First:  Einzugsbreite {b_ein:.2f} m, q_k,g = {g_lin:.1f} kN/m, q_k,s = {s_lin:.1f} kN/m, "
          f"q_d = {q_d:.1f} kN/m")
    print("Auflagerkraefte Firstbalken (Bemessungswerte):")
    for x, r in zip(xs, R):
        art = "Giebelauflager" if x in (0.0, L) else "Stuetze"
        print(f"  x = {x:6.2f} m  {art:15s} {r:7.1f} kN  = {t(r):5.1f} t")

    # Nachweise an der am hoechsten belasteten Stuetze
    inner = R[1:-1]
    if not inner:
        return
    P = max(inner)
    c1 = c2 = a.stuetze
    print(f"Nachweise an der groessten Stuetze (P = {P:.1f} kN):")

    vrd, v, u1 = durchstanzwiderstand(c1, c2, a.d_nutz, a.fck, a.rho, a.beta)
    print(f"  Decke, Durchstanzen: V_Rd,c ~ {vrd:.0f} kN (vRd,c {v:.2f} N/mm2, u1 {u1:.2f} m) "
          f"-> Ausnutzung {P / vrd * 100:.0f} %"
          + ("  <-- UEBERSCHRITTEN" if P > vrd else ""))

    sigma = P / (c1 * c2) / 1000
    g1 = querdruck_grenze(a.fc90k, a.kmod, a.gamma_m, 1.0)
    g2 = querdruck_grenze(a.fc90k, a.kmod, a.gamma_m, 1.5)
    print(f"  Firstbalken, Querdruck am Stuetzenkopf: {sigma:.2f} N/mm2 "
          f"(Grenze etwa {g1:.1f} bis {g2:.1f} N/mm2)"
          + ("  <-- Lastverteilplatte/Stahlsattel noetig" if sigma > g1 else ""))

    for laenge in (1.2, 1.5):
        line = P / 2 / laenge
        print(f"  Flurwand, Verteilung auf {laenge:.1f} m: {line:.0f} kN/m = {t(line):.1f} t/m; "
              f"Pressung Wand {a.wand1 * 1000:.0f} mm: {line / a.wand1 / 1000:.2f} N/mm2, "
              f"Wand {a.wand2 * 1000:.0f} mm: {line / a.wand2 / 1000:.2f} N/mm2")


def selftest():
    # Zweifeldtraeger: Mittelstuetze 1,25 q l
    r = durchlauftraeger([0, 1, 2], 1.0)
    assert abs(r[1] - 1.25) < 1e-9 and abs(r[0] - 0.375) < 1e-9, r
    # Dreifeldtraeger: innen 1,1 q l, aussen 0,4 q l
    r = durchlauftraeger([0, 1, 2, 3], 1.0)
    assert abs(r[1] - 1.1) < 1e-9 and abs(r[0] - 0.4) < 1e-9, r
    # Schneelast Zone 3, 844 m ~ 5,2 kN/m2 (Gutachten Almbergbahn)
    assert abs(sk_boden("3", 844) - 5.19) < 0.02
    # Zone 2 Beispiel: 100 m -> Mindestwert 0,85
    assert abs(sk_boden("2", 100) - 0.85) < 1e-9
    assert mu1(26) == 0.8 and mu1(60) == 0.0 and abs(mu1(45) - 0.4) < 1e-9
    print("Selbsttest OK")


def main():
    p = argparse.ArgumentParser(description="Ueberschlag Firstbalken/Stuetzen/Decke/Waende")
    g = p.add_argument_group("Dach")
    g.add_argument("--breite", type=float, default=8.0, help="Gebaeudebreite in m (Traufe-Traufe)")
    g.add_argument("--laenge", type=float, default=13.0, help="Firstlaenge in m")
    g.add_argument("--neigung", type=float, default=26.0, help="Dachneigung in Grad")
    g.add_argument("--sparren-b", type=float, default=0.20, help="Sparrenbreite in m")
    g.add_argument("--sparren-h", type=float, default=0.25, help="Sparrenhoehe in m")
    g.add_argument("--sparren-abstand", type=float, default=0.67, help="Sparrenabstand in m")
    g.add_argument("--rohdichte", type=float, default=5.0, help="Holzwichte in kN/m3")
    g.add_argument("--g-deckung", type=float, default=0.70, help="Deckung+Lattung kN/m2 Dachflaeche (Annahme)")
    g.add_argument("--g-ausbau", type=float, default=0.30, help="Daemmung+Verkleidung kN/m2 (Annahme)")
    g.add_argument("--g-first", type=float, default=0.0, help="Eigengewicht Firstbalken kN/m")
    g.add_argument("--einzugsbreite", type=float, default=None, help="Einzugsbreite First in m (Standard: Breite/2)")

    s = p.add_argument_group("Schnee")
    s.add_argument("--zone", choices=list(ZONEN), default="3", help="Schneelastzone (DE)")
    s.add_argument("--hoehe", type=float, nargs="+", default=[600, 800, 1000], help="Gelaendehoehen in m")
    s.add_argument("--sk", type=float, default=None, help="sk direkt vorgeben (z.B. AT/CH), in kN/m2")

    f = p.add_argument_group("Firstbalken und Stuetzen")
    f.add_argument("--n-stuetzen", type=int, default=2, help="Anzahl Zwischenstuetzen (gleiche Felder)")
    f.add_argument("--stuetzen-pos", type=float, nargs="+", default=None, help="Stuetzenpositionen x in m")
    f.add_argument("--stuetze", type=float, default=0.20, help="Stuetzenseite in m (quadratisch)")
    f.add_argument("--fc90k", type=float, default=2.5, help="Querdruckfestigkeit Holz N/mm2 (C24)")
    f.add_argument("--kmod", type=float, default=0.8)
    f.add_argument("--gamma-m", type=float, default=1.3)

    d = p.add_argument_group("Decke und Waende")
    d.add_argument("--fck", type=float, default=20.0, help="Betondruckfestigkeit N/mm2 (C20/25)")
    d.add_argument("--rho", type=float, default=0.003, help="Laengsbewehrungsgrad (Annahme)")
    d.add_argument("--d-nutz", type=float, default=0.205, help="Nutzhoehe der Decke in m")
    d.add_argument("--beta", type=float, default=1.10, help="Lasterhoehungsbeiwert Innenstuetze")
    d.add_argument("--wand1", type=float, default=0.150, help="Dicke Flurwand 1 in m")
    d.add_argument("--wand2", type=float, default=0.280, help="Dicke Flurwand 2 in m")

    p.add_argument("--selftest", action="store_true")
    a = p.parse_args()

    if a.selftest:
        selftest()
        return

    print("Ueberschlag, kein Nachweis. Annahmen siehe Kopf der Datei und --help.")
    hoehen = [0.0] if a.sk is not None else a.hoehe
    for h in hoehen:
        rechne(a, h)


if __name__ == "__main__":
    main()
