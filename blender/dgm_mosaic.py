"""Stack DGM1 GeoTIFF tiles (1 km, 1 m grid, EPSG:25832) into one array for dgm2json.py / bach2json.py.

The tiles are free: https://geodaten.bayern.de/opengeodata/ (DGM1, CC BY 4.0, Bayerische
Vermessungsverwaltung); one file per km, named <east km>_<north km>.tif.
usage: dgm_mosaic.py <out.npz> <tile.tif> [<tile.tif> ...]
"""
import sys

import numpy as np
from PIL import Image

tiles = []
for f in sys.argv[2:]:
    im = Image.open(f)
    x, y = im.tag_v2[33922][3], im.tag_v2[33922][4]          # upper-left corner
    tiles.append((x, y, np.array(im, dtype=np.float32)))
xs, ys = sorted({t[0] for t in tiles}), sorted({t[1] for t in tiles}, reverse=True)
n = tiles[0][2].shape[0]
a = np.full((n * len(ys), n * len(xs)), np.nan, np.float32)
for x, y, t in tiles:
    r, c = ys.index(y) * n, xs.index(x) * n
    a[r:r + n, c:c + n] = t
np.savez(sys.argv[1], a=a, x0=xs[0], y0=ys[0])
print(f"{len(tiles)} tiles -> {a.shape[1]} x {a.shape[0]} m")
