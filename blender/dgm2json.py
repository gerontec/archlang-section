"""Public DGM1 tile (Bavarian survey office, 1 m grid, CC BY 4.0) -> JSON in the house model's coordinates.

Fills the terrain around the surveyor's DGM: grid cells inside the surveyor's triangles are left out,
so the survey (cm accuracy) wins wherever it exists. Parcel and building lines from site.json are
draped onto the DGM1. Uses the same rigid fit as site2json.py (read from there).
usage: dgm2json.py <dgm1.tif | mosaic.npz (a, x0, y0)> <survey.dxf> <site.json> <out.json> [half-size m]
"""
import json
import sys

import ezdxf
import numpy as np
from PIL import Image

TIF, DXF, SITE, OUT = sys.argv[1:5]
HALF = float(sys.argv[5]) if len(sys.argv) > 5 else 130.0

# rigid fit and height datum: the same lines as site2json.py
src = open(__file__.replace("dgm2json.py", "site2json.py")).read()
fit = src[src.index("FIT = json.load"):src.index("d = ezdxf.readfile")]
sys.argv = [sys.argv[0], "", "", sys.argv[6]] if len(sys.argv) > 6 else [sys.argv[0], "", ""]
ns = {"np": np, "math": __import__("math"), "sys": sys, "json": json, "os": __import__("os")}
exec(fit, ns)
R, cu, cm, tr = ns["R"], ns["cu"], ns["cm"], ns["tr"]

if TIF.endswith(".npz"):                                       # mosaic of several tiles
    m = np.load(TIF)
    a, x0, y0 = m["a"].astype(float), float(m["x0"]), float(m["y0"])
else:
    im = Image.open(TIF)
    a = np.array(im).astype(float)
    x0, y0 = im.tag_v2[33922][3], im.tag_v2[33922][4]      # upper-left corner, 1 m pixels


def dgm(x, y):
    c, r = x - x0 - 0.5, y0 - y - 0.5
    c0, r0 = int(np.floor(c)), int(np.floor(r))
    fc, fr = c - c0, r - r0
    q = a[r0:r0 + 2, c0:c0 + 2]
    return float(q[0, 0] * (1 - fc) * (1 - fr) + q[0, 1] * fc * (1 - fr) + q[1, 0] * (1 - fc) * fr + q[1, 1] * fc * fr)


# survey triangles (UTM) -> mask of DGM1 cells whose centre lies in one of them
tris = []
for e in ezdxf.readfile(DXF).modelspace().query('3DFACE[layer=="$DGM_Urgelände"]'):
    v = [(e.dxf.get(f"vtx{i}").x, e.dxf.get(f"vtx{i}").y) for i in range(4)]
    tris.append(v[:3])
    if v[3] != v[2]:
        tris.append([v[0], v[2], v[3]])

ux, uy = cu  # centre of house 9 in UTM
cmin, cmax = int(ux - HALF - x0), int(ux + HALF - x0)
rmin, rmax = int(y0 - (uy + HALF)), int(y0 - (uy - HALF))
cols, rows = np.arange(cmin, cmax + 1), np.arange(rmin, rmax + 1)
X = x0 + cols + 0.5            # cell centres = grid vertices
Y = y0 - rows - 0.5
GX, GY = np.meshgrid(X, Y)
inside = np.zeros(GX.shape, bool)
for t in tris:
    (ax, ay), (bx, by), (cx, cy) = t
    d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if abs(d) < 1e-9:
        continue
    l1 = ((by - cy) * (GX - cx) + (cx - bx) * (GY - cy)) / d
    l2 = ((cy - ay) * (GX - cx) + (ax - cx) * (GY - cy)) / d
    inside |= (l1 >= 0) & (l2 >= 0) & (1 - l1 - l2 >= 0)

Z = a[rmin:rmax + 1, cmin:cmax + 1]
verts, vid, faces = [], {}, []


def v(i, j):
    if (i, j) not in vid:
        vid[(i, j)] = len(verts)
        verts.append(tr(GX[i, j], GY[i, j], Z[i, j]))
    return vid[(i, j)]


for i in range(len(rows) - 1):
    for j in range(len(cols) - 1):
        if inside[i, j] and inside[i + 1, j] and inside[i, j + 1] and inside[i + 1, j + 1]:
            continue                       # quad entirely under the survey: survey wins
        faces.append([v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)])

site = json.load(open(SITE))
Rt = R.T


def drape(poly, step=2.0):
    out = []
    pts = [np.array(p[:2]) for p in poly]
    for k, p in enumerate(pts):
        nxt = pts[k + 1] if k + 1 < len(pts) else None
        segs = [p] if nxt is None else [p + (nxt - p) * s for s in np.linspace(0, 1, max(2, int(np.linalg.norm(nxt - p) / step) + 1))[:-1]]
        for q in segs:
            u = Rt @ (q - cm) + cu
            out.append(tr(u[0], u[1], dgm(*u)))
    return out


# contours from the DGM1 (3 x 3 mean first: the 1 m raster is +-5..25 cm, finer lines would be noise);
# 0.5 m lines, every full metre a major line like the surveyor's; nothing inside the survey
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
Zs = Z.copy()
Zs[1:-1, 1:-1] = sum(Z[1 + di:Z.shape[0] - 1 + di, 1 + dj:Z.shape[1] - 1 + dj] for di in (-1, 0, 1) for dj in (-1, 0, 1)) / 9
levels = np.arange(np.ceil(Zs.min() * 2) / 2, Zs.max(), 0.5)
cs = plt.contour(GX, GY, Zs, levels=levels)
from matplotlib.path import Path
mask_paths = [Path(t) for t in tris]
contours = []
for lev, segs in zip(cs.levels, cs.allsegs):
    for seg in segs:
        run = []
        for x, y in seg:
            if any(mp.contains_point((x, y)) for mp in mask_paths if mp.get_extents().contains(x, y)):
                if len(run) > 2:
                    contours.append({"major": bool(abs(lev - round(lev)) < 1e-6), "pts": run})
                run = []
            else:
                run.append(tr(x, y, lev))
        if len(run) > 2:
            contours.append({"major": bool(abs(lev - round(lev)) < 1e-6), "pts": run})

res = {"source": "DGM1 © Bayerische Vermessungsverwaltung (geodaten.bayern.de), CC BY 4.0",
       "verts": verts, "faces": faces,
       "parcels": [drape(p) for p in site["parcels"]],
       "buildings": [drape(p + [p[0]]) for p in site["buildings"]], "contours": contours}
zs = [p[2] for p in verts]
print(f"DGM1 contours {len(contours)} lines ({sum(c['major'] for c in contours)} major); {len(verts)} verts, {len(faces)} quads, {int(inside.sum())} cells under the survey left out, z {min(zs):.2f}..{max(zs):.2f}")
json.dump(res, open(OUT, "w"))
