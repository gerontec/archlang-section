"""LoD2 building models (CityGML, Bavarian survey office, CC BY 4.0) -> JSON in the model's coordinates.

Takes every building whose ground lies within HALF m of house 9, with its roof, wall and ground
surfaces (UTM 32N, m ü. NHN, same frame as the DGM1). Buildings drawn in ArchLang (house 9 and the
annexe) are marked "own": the scene shows only their roofs on top of the ArchLang model.
usage: lod2json.py <out.json> <tile.gml> [<tile.gml> ...] [--half 130]
"""
import json
import sys
import xml.etree.ElementTree as ET

import numpy as np

args = sys.argv[1:]
HALF = 130.0
if "--half" in args:
    i = args.index("--half"); HALF = float(args[i + 1]); del args[i:i + 2]
OUT, TILES = args[0], args[1:]

src = open(__file__.replace("lod2json.py", "site2json.py")).read()
ns = {"np": np, "math": __import__("math"), "sys": sys, "json": json, "os": __import__("os")}
sys.argv = [sys.argv[0], "", ""]
exec(src[src.index("FIT = json.load"):src.index("d = ezdxf.readfile")], ns)
tr, R, cu, cm = ns["tr"], ns["R"], ns["cu"], ns["cm"]

G = "{http://www.opengis.net/gml}"
KINDS = {"RoofSurface": "roofs", "WallSurface": "walls", "GroundSurface": "grounds"}
# own buildings in model coordinates (house 9: x -0.14..9.05, y -13.14..0.14; annexe north of it)
OWN = (-3.0, 11.0, -15.0, 10.0)

out = []
for f in TILES:
    for _, el in ET.iterparse(f, events=("end",)):
        if el.tag.rsplit("}", 1)[-1] != "Building" or "/building/" not in el.tag:
            continue
        B = el.tag[:el.tag.index("}") + 1]                  # CityGML 1.0 or 2.0
        surf = {"roofs": [], "walls": [], "grounds": []}
        for kind, key in KINDS.items():
            for s in el.iter(B + kind):
                for pl in s.iter(G + "posList"):
                    v = np.array(pl.text.split(), float).reshape(-1, 3)
                    if len(v) > 1 and np.allclose(v[0], v[-1]):
                        v = v[:-1]                       # gml rings repeat the first point
                    if len(v) >= 3:
                        surf[key].append(v)
        el.clear()
        allp = np.vstack([p for k in surf.values() for p in k]) if any(surf.values()) else None
        if allp is None:
            continue
        c = allp[:, :2].mean(0)
        if abs(c[0] - cu[0]) > HALF or abs(c[1] - cu[1]) > HALF:
            continue
        mc = R @ (c - cu) + cm
        own = OWN[0] < mc[0] < OWN[1] and OWN[2] < mc[1] < OWN[3]
        out.append({"own": bool(own), "eave_min": round(float(min(p[:, 2].min() for p in surf["roofs"])) if surf["roofs"] else 0, 2),
                    "ridge": round(float(allp[:, 2].max()), 2),
                    **{k: [[tr(x, y, z) for x, y, z in p] for p in v] for k, v in surf.items()}})
json.dump({"source": "LoD2 © Bayerische Vermessungsverwaltung (geodaten.bayern.de), CC BY 4.0", "buildings": out}, open(OUT, "w"))
own = [b for b in out if b["own"]]
print(f"LoD2: {len(out)} buildings within {HALF:.0f} m, {len(own)} own; own roofs: " +
      ", ".join(f"eave {b['eave_min']:.2f} ridge {b['ridge']:.2f} NHN ({len(b['roofs'])} faces)" for b in own))
