# archlang-roof for Python

A thin wrapper round the npm package [archlang-roof](https://www.npmjs.com/package/archlang-roof): it runs
the Node tool and hands back what it wrote as Python objects. Nothing is computed twice, so the results
are the npm version's. Needs **Node.js ≥ 20** on the PATH; the first run fetches the npm package through
`npx`.

```python
from archlang_roof import roof

r = roof("haus.arch", {
    "polygonRoof": {
        "level": 2, "pitch": 45, "eaves": 800, "edges": "auto",
        "design": {"snow": {"zone": "3", "altitude": 705}, "g": 1.0},
    }
}, out="out/haus", png=True)

r.edges                       # ['eave', 'gable', 'eave', 'eave', 'gable', 'eave']: the form "auto" took
r.design["totals"]            # {'G': 225, 'S': 249, 'Ed': 678}  (kN)
for p in r.max_points:        # the four largest point loads, with the walls below
    print(p["under"], p["on"], p["Ed"], p.get("bearing"), p.get("warning", ""))
r.load_delta["max"]           # purlins on posts / glulam ridge beams: {'old': ..., 'modern': ..., 'delta': ...}
r.warnings                    # [{'code': 'W_SUPPORT_NO_WALL', 'message': ...}, ...]
r.cut_list()                  # cutlist.csv as dicts
r.files["frame.svg"]          # Path of every file written, by suffix
```

`roof(plan, config, *, out=None, png=False, btlx=False, mesh=False, simple=False, design=True,
scale=None, dormer=None, dormer_type=None, cli=None, timeout=600)`: `config` is a dict or a path to a JSON file; the keyword
arguments are the command line's. Every config key and output field: the npm package's
[parameter reference](https://github.com/gerontec/archlang-section/blob/main/roof/docs/PARAMETERS.md)
(German: [PARAMETER.de.md](https://github.com/gerontec/archlang-section/blob/main/roof/docs/PARAMETER.de.md)).

`Roof` has `frame` (the whole `frame.json`), `kind` (`polygon` / `gable` / `leanTo`), `notes`, `warnings`,
`design`, `members`, `max_points`, `load_delta`, `edges`, `cut_list()`, `files`, `prefix`. A plan or config the tool
refuses raises `RoofError` with its message (`.stderr` holds all of it).

Which tool runs: `cli=` (a path to `src/cli.js`, or a command), else the environment variable
`ARCHLANG_ROOF_CLI`, else `archlang-roof` on the PATH (`npm install -g archlang-roof`), else
`npx --yes archlang-roof@0.16.1`.

**New in 0.16.1** (with the npm package 0.16.1): a polygon roof with a `design` block is framed the old way by default,
with slender purlins on posts instead of glulam ridge beams; `"design": {"frame": "ridge"}` keeps the ridge beams.
Both are always reckoned, `load_delta` is the difference of their load points. See the
[release notes](https://github.com/gerontec/archlang-section/blob/main/roof/CHANGELOG.md).

From the shell: `python -m archlang_roof haus.arch haus.roof.json -o out/haus` prints the totals, the
largest point loads, their difference between the two ways of framing and the warnings as JSON.

A preliminary design, not a structural proof: to be checked by a structural engineer.
