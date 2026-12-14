"""Surveyor's site DXF (UTM 32N, m ü. NHN) -> JSON in the house model's Blender coordinates.

The house is fitted by its four outer corners: the cadastral ring of house 9 against the model's
outer wall faces (rotation + translation, no scale). Heights: EG finished floor = FFB_NHN.
"""
import json
import math
import os
import sys

import ezdxf
import numpy as np

SRC, OUT = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else ""
# the site's position stays out of the repo: site_fit.json (or $SITE_FIT) next to the data, see README
FIT = json.load(open(os.environ.get("SITE_FIT", "site_fit.json")))
FFB_NHN = float(sys.argv[3]) if len(sys.argv) > 3 else FIT["ffb_nhn"]   # EG finished floor, m ü. NHN
Z0 = 2.51                                                         # EG finished floor in the GLB
# model outer corners (Blender x, y): exterior walls 280, inner faces x 140..8770, y 140..12860
MODEL = np.array([(-0.14, -13.14), (9.05, -13.14), (9.05, 0.14), (-0.14, 0.14)])        # SW SE NE NW
UTM = np.array(FIT["utm_corners_sw_se_ne_nw"])                                     # cadastral corners, same order

# least-squares rigid fit UTM -> model (Kabsch in 2D)
cu, cm = UTM.mean(0), MODEL.mean(0)
Hm = (UTM - cu).T @ (MODEL - cm)
U, _, Vt = np.linalg.svd(Hm)
R = (U @ Vt).T
if np.linalg.det(R) < 0:
    Vt[1] *= -1
    R = (U @ Vt).T
res = [float(np.linalg.norm(R @ (u - cu) + cm - m)) for u, m in zip(UTM, MODEL)]
rot = math.degrees(math.atan2(R[1, 0], R[0, 0]))


def tr(x, y, z=None):
    p = R @ (np.array([x, y]) - cu) + cm
    return [round(float(p[0]), 3), round(float(p[1]), 3), None if z is None else round(z - FFB_NHN + Z0, 3)]


d = ezdxf.readfile(SRC)
msp = d.modelspace()
out = {"ffb_nhn": FFB_NHN, "rotation_deg": round(rot, 2), "fit_residuals_m": [round(r, 3) for r in res],
       "terrain": {"verts": [], "faces": []}, "contours": [], "parcels": [], "buildings": [], "walls": [], "labels": []}
vid = {}


def v(p):
    k = (round(p.x, 3), round(p.y, 3), round(p.z, 3))
    if k not in vid:
        vid[k] = len(out["terrain"]["verts"])
        out["terrain"]["verts"].append(tr(*k))
    return vid[k]


for e in msp.query('3DFACE[layer=="$DGM_Urgelände"]'):
    ids = [v(e.dxf.get(f"vtx{i}")) for i in range(4)]
    ids = [i for n, i in enumerate(ids) if i not in ids[:n]]
    if len(ids) >= 3:
        out["terrain"]["faces"].append(ids)
for lay, major in (("$DGM_Urgelände_HOEHEN", False), ("$DGM_Urgelände_HOEHEN_Haupt", True)):
    for e in msp.query(f'POLYLINE[layer=="{lay}"]'):
        elev = e.dxf.elevation.z if e.dxf.hasattr("elevation") else 0.0
        zs = [p.dxf.location.z if p.dxf.location.z > 100 else elev for p in e.vertices]
        if not zs or min(zs) < 100:                 # no usable height: skip rather than drop to 0
            continue
        pts = [tr(p.dxf.location.x, p.dxf.location.y, z) for p, z in zip(e.vertices, zs)]
        out["contours"].append({"major": major, "z_nhn": round(zs[0], 2), "pts": pts})
for e in msp.query('LINE[layer=="flurstueck"]'):
    out["parcels"].append([tr(e.dxf.start.x, e.dxf.start.y), tr(e.dxf.end.x, e.dxf.end.y)])
for e in msp.query('LWPOLYLINE[layer=="gebaeude_Umring"]'):
    out["buildings"].append([tr(x, y) for x, y, *_ in e.get_points()])
for e in msp.query('POLYLINE[layer=="Mauer_L"]'):
    out["walls"].append([tr(p.dxf.location.x, p.dxf.location.y, p.dxf.location.z) for p in e.vertices])
for e in msp.query("TEXT MTEXT"):
    t = e.dxf.text if e.dxftype() == "TEXT" else e.plain_text()
    if e.dxf.layer in ("hausnummer", "flurstuecksnummer") or "OK" in t or "Stütz" in t:
        out["labels"].append({"text": t.replace("\n", " "), "at": tr(e.dxf.insert.x, e.dxf.insert.y)})

zt = [p[2] for p in out["terrain"]["verts"]]
print(f"rotation {rot:.2f} deg, corner residuals {['%.2f' % r for r in res]} m")
print(f"terrain {len(zt)} verts, {len(out['terrain']['faces'])} faces, z {min(zt):.2f}..{max(zt):.2f} (model m)")
print(f"contours {len(out['contours'])}, parcels {len(out['parcels'])}, buildings {len(out['buildings'])}, walls {len(out['walls'])}")
json.dump(out, open(OUT, "w"))
