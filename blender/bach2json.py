"""Trace a narrow stream channel in the DGM1 (thalweg) and add it to dgm.json as "stream".

Starts at the deepest narrow cut on the cross profile through house 9 and follows it row by row
(1 m) north and south: the lowest cell within +-3 m of the last position that lies at least 0.4 m
below the ground 4 m to either side. Water surface = bed + WATER m, smoothed along the course.
usage: bach2json.py <mosaic.npz> <dgm.json> [start easting, UTM] [water depth m]
"""
import json
import sys

import numpy as np

NPZ, DGMJ = sys.argv[1:3]
E0 = float(sys.argv[3]) if len(sys.argv) > 3 and sys.argv[3] else None         # default: stream_easting in site_fit.json
WATER = float(sys.argv[4]) if len(sys.argv) > 4 else 0.30
m = np.load(NPZ)
a, x0, y0 = m["a"].astype(float), float(m["x0"]), float(m["y0"])
src = open(__file__.replace("bach2json.py", "site2json.py")).read()
ns = {"np": np, "math": __import__("math"), "sys": sys, "json": json, "os": __import__("os")}
sys.argv = [sys.argv[0], "", ""]
exec(src[src.index("FIT = json.load"):src.index("d = ezdxf.readfile")], ns)
tr, cu = ns["tr"], ns["cu"]
E0 = E0 if E0 is not None else ns["FIT"]["stream_easting"]
HALF = 130


def cut(r, c):
    """depth of cell (r, c) below the lower of the two banks 4 m away"""
    return min(a[r, c - 4], a[r, c + 4]) - a[r, c]


r0 = int(y0 - cu[1])
c = int(E0 - x0)
c = max(range(c - 6, c + 7), key=lambda k: cut(r0, k))
course = {}
for step in (-1, 1):                      # -1 = north (row up), +1 = south
    cc, r = c, r0
    while abs((y0 - r) - cu[1]) <= HALF:
        k = min(range(cc - 3, cc + 4), key=lambda j: a[r, j])
        if cut(r, k) < 0.4:
            break                         # channel lost (culvert, bridge, flat)
        course[r], cc = k, k
        r += step
rows = sorted(course)
bed = np.array([a[r, course[r]] for r in rows])
# water level must not rise downstream; smooth over 5 m
lvl = np.convolve(np.pad(bed, 2, mode="edge"), np.ones(5) / 5, mode="valid") + WATER
pts = [tr(x0 + course[r] + 0.5, y0 - r - 0.5, z) for r, z in zip(rows, lvl)]
d = json.load(open(DGMJ))
d["stream"] = pts
json.dump(d, open(DGMJ, "w"))
print(f"stream {len(pts)} m traced, bed {bed.min():.2f}..{bed.max():.2f} NHN (flows {'south' if bed[0] > bed[-1] else 'north'}), "
      f"depth below banks {np.mean([cut(r, course[r]) for r in rows]):.2f} m on average")
