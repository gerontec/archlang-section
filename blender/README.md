# Blender scene: house, annexe, survey terrain, public DGM1, stream, LoD2 buildings

Builds the 3D scene of `example/haus.arch` in Blender (with the Bonsai add-on) from the ArchLang
GLB, and puts it on the terrain.

| Script | Does |
|---|---|
| `build3d.sh` | builds the GLBs with `archlang3d` (house and annexe separately until ChanMeng666/archlang#1580 is merged) |
| `site2json.py` | surveyor's DXF (UTM 32N, m ü. NHN) → `site.json` in model coordinates: rigid fit on the four cadastral corners of the house |
| `dgm_mosaic.py` | stacks DGM1 tiles (GeoTIFF, 1 km each) into one array |
| `dgm2json.py` | DGM1 around the survey → `dgm.json`: terrain mesh (cells under the survey left out, the survey wins), contours every 0.5 m (major every 1 m) computed from the DGM1, parcel and building lines draped on it |
| `bach2json.py` | traces the stream west of the plot in the DGM1 (thalweg of the channel) and adds a water level |
| `lod2json.py` | LoD2 building models (CityGML 1.0/2.0) around the site → `lod2.json`: neighbours with walls and roofs; for the houses drawn in ArchLang only the roof and the walls above the model's top (knee wall, gables) |
| `haus_blender.py`, `site_blender.py`, `cams.py` | assemble the scene: GLBs, underfloor heating, arch, terrain, stream, cameras (incl. plans at 1:1000 and 1:500 on A4) |

## Data sources

- **Terrain model DGM1** (1 m grid): © Bayerische Vermessungsverwaltung,
  [geodaten.bayern.de/opengeodata](https://geodaten.bayern.de/opengeodata/), licence
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The contours, the stream course and
  its water level are derived from it here (changed: smoothed 3 × 3, traced); they are not
  official data. Renders that show the DGM1 need the credit
  "Geländemodell: Bayerische Vermessungsverwaltung, CC BY 4.0".
- **Building models LoD2** (roofs from airborne laser scanning, footprints from the cadastre):
  © Bayerische Vermessungsverwaltung, [geodaten.bayern.de/opengeodata](https://geodaten.bayern.de/opengeodata/),
  licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed here: transformed to
  the model's frame; on the own houses cut at the top of the ArchLang model. Credit:
  "Gebäudemodelle: Bayerische Vermessungsverwaltung, CC BY 4.0".
- **Survey** (terrain, contours, parcel lines, retaining wall): a private surveyor's DXF, not in
  this repository.
- No data file is committed: the DXF, the DGM1 and LoD2 tiles, `site.json`, `dgm.json`, GLBs and `.blend`
  stay local.

## Site position

The scripts carry no coordinates of the site. They read `site_fit.json` (or `$SITE_FIT`), which
is ignored by git:

```json
{"utm_corners_sw_se_ne_nw": [[E, N], [E, N], [E, N], [E, N]],
 "ffb_nhn": 0.0, "stream_easting": 0.0}
```

## Run

```sh
python3 dgm_mosaic.py dgm1.npz <tile>.tif <tile>.tif
python3 site2json.py survey.dxf site.json
python3 dgm2json.py dgm1.npz survey.dxf site.json dgm.json
python3 bach2json.py dgm1.npz dgm.json "" 0.50
python3 lod2json.py lod2.json <tile>.gml <tile>.gml
# then in Blender (/config is the container's folder): exec haus_blender.py
```
