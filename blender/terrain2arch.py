"""ArchLang site data for haus.arch from the survey, the DGM1 and the LoD2 roofs.

Prints: the mean ground beside the outer walls (site { ground }), the eaves outlines of the LoD2
roofs (roof polygon) with eave, ridge and pitch, and writes a terrain { tri ... } block on a plan-
aligned grid whose heights come from the surveyor's TIN where it exists and the DGM1 elsewhere.
Plan coordinates: x = model x, y = -model y, in mm; z relative to the EG finished floor (±0).
usage: terrain2arch.py <mosaic.npz> <survey.dxf> <lod2.json> <out.block> [grid mm] [x0 x1 y0 y1 mm]
"""
import json
import math
import sys

import ezdxf
import numpy as np

NPZ, DXF, LOD, OUT = sys.argv[1:5]
STEP = int(sys.argv[5]) if len(sys.argv) > 5 else 2000
BOX = [int(v) for v in sys.argv[6:10]] if len(sys.argv) > 9 else [-12000, 22000, -12000, 26000]
src = open(__file__.replace("terrain2arch.py", "site2json.py")).read()
ns = {"np": np, "math": math, "sys": sys, "json": json, "os": __import__("os")}
sys.argv = [sys.argv[0], "", ""]
exec(src[src.index("FIT = json.load"):src.index("d = ezdxf.readfile")], ns)
R, cu, cm, FFB = ns["R"], ns["cu"], ns["cm"], ns["FFB_NHN"]

m = np.load(NPZ)
a, x0, y0 = m["a"].astype(float), float(m["x0"]), float(m["y0"])


def dgm(x, y):
    c, r = x - x0 - 0.5, y0 - y - 0.5
    c0, r0 = int(np.floor(c)), int(np.floor(r))
    fc, fr = c - c0, r - r0
    q = a[r0:r0 + 2, c0:c0 + 2]
    return q[0, 0] * (1 - fc) * (1 - fr) + q[0, 1] * fc * (1 - fr) + q[1, 0] * (1 - fc) * fr + q[1, 1] * fc * fr


tris = []
for e in ezdxf.readfile(DXF).modelspace().query('3DFACE[layer=="$DGM_Urgelände"]'):
    v = [tuple(e.dxf.get(f"vtx{i}"))[:3] for i in range(4)]
    tris.append(v[:3])
    if v[3] != v[2]:
        tris.append([v[0], v[2], v[3]])


def survey(x, y):
    for (ax, ay, az), (bx, by, bz), (cx, cy, cz) in tris:
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-9:
            continue
        l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d
        l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d
        if l1 >= -1e-9 and l2 >= -1e-9 and 1 - l1 - l2 >= -1e-9:
            return l1 * az + l2 * bz + (1 - l1 - l2) * cz
    return None


def utm(px, py):                      # plan mm -> UTM
    return R.T @ (np.array([px / 1000, -py / 1000]) - cm) + cu


def ground(px, py):                   # NHN, survey first
    u = utm(px, py)
    s = survey(*u)
    return (s, "survey") if s is not None else (dgm(*u), "DGM1")


# 1) ground beside house 9's outer walls (plan: x -140..9050, y -140..13140), 1 m out, every 1 m
ring = [(x, -1140) for x in range(-1140, 10051, 1000)] + [(x, 14140) for x in range(-1140, 10051, 1000)] + \
       [(-1140, y) for y in range(-140, 13141, 1000)] + [(10050, y) for y in range(-140, 13141, 1000)]
gs = [ground(*p) for p in ring]
z = np.array([g for g, _ in gs]) - FFB
print(f"ground beside house 9: mean {z.mean() * 1000:+.0f} mm, min {z.min() * 1000:+.0f}, max {z.max() * 1000:+.0f} "
      f"({sum(s == 'survey' for _, s in gs)} of {len(gs)} points from the survey)")

# 2) LoD2 roofs of the own houses: eaves outline (convex hull of the roof faces), eave, ridge, pitch
L = json.load(open(LOD))
for i, b in enumerate(x for x in L["buildings"] if x["own"]):
    pts = [(round(p[0] * 1000), round(-p[1] * 1000)) for f in b["roofs"] for p in f]
    pts = sorted(set(pts))
    def cross(o, a_, b_):
        return (a_[0] - o[0]) * (b_[1] - o[1]) - (a_[1] - o[1]) * (b_[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    hull = lo[:-1] + up[:-1]
    pitches = []
    for f in b["roofs"]:
        v = np.array(f)
        n = np.cross(v[1] - v[0], v[2] - v[0])
        for k in range(2, len(v) - 1):
            if np.linalg.norm(n) > 1e-6:
                break
            n = np.cross(v[1] - v[0], v[k + 1] - v[0])
        pitches.append(math.degrees(math.acos(abs(n[2]) / np.linalg.norm(n))))
    zr = [p[2] for f in b["roofs"] for p in f]
    top = max(zr); ridge_pts = [p for f in b["roofs"] for p in f if abs(p[2] - top) < 0.05]
    rd = np.array(ridge_pts[-1][:2]) - np.array(ridge_pts[0][:2])
    ang = math.degrees(math.atan2(-rd[1], rd[0])) % 180          # in plan coordinates
    print(f"roof {i + 1}: polygon " + " ".join(f"({x},{y})" for x, y in hull))
    print(f"   eave {b['eave_min']:.2f} NHN ({(b['eave_min'] - FFB) * 1000:+.0f}), ridge {b['ridge']:.2f} NHN "
          f"({(b['ridge'] - FFB) * 1000:+.0f}), pitch {', '.join(f'{p:.0f}°' for p in pitches)}, ridge line {ang:.0f}° to plan x")

# 3) terrain block: plan-aligned grid, two triangles per cell
xs, ys = range(BOX[0], BOX[1] + 1, STEP), range(BOX[2], BOX[3] + 1, STEP)
Z = {(x, y): round((ground(x, y)[0] - FFB) * 1000) for x in xs for y in ys}
lines = ["    terrain {",
         f"      # {len(xs) - 1} x {len(ys) - 1} cells of {STEP} mm: heights from the surveyor's TIN where it exists,",
         "      # elsewhere the DGM1 (Bayerische Vermessungsverwaltung, CC BY 4.0); z relative to FFB EG"]
for x, y in zip(xs[:-1], xs[1:]):
    pass
xl, yl = list(xs), list(ys)
for i in range(len(xl) - 1):
    for j in range(len(yl) - 1):
        p = [(xl[i], yl[j]), (xl[i + 1], yl[j]), (xl[i + 1], yl[j + 1]), (xl[i], yl[j + 1])]
        t = lambda q: f"({q[0]}, {q[1]}, {Z[q]})"
        lines.append(f"      tri {t(p[0])} {t(p[1])} {t(p[2])}")
        lines.append(f"      tri {t(p[0])} {t(p[2])} {t(p[3])}")
lines.append("    }")
open(OUT, "w").write("\n".join(lines) + "\n")
zz = list(Z.values())
print(f"terrain: {2 * (len(xl) - 1) * (len(yl) - 1)} tri, z {min(zz):+d}..{max(zz):+d} mm -> {OUT}")
