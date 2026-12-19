# Haus 9 + 9a: a real roof to check

**English** · [Deutsch](README.de.md)

A real project, published so that developers and carpenters can check what archlang-roof makes of
it: two existing houses in Lenggries (Bavaria, snow load zone 3, 681 m) brought under one roof.
Haus 9 keeps its gable roof (26°, ridge x 4455) and gets a gable dormer on the east slope; Haus 9a
(the northern house) takes the same roof planes and the same rafter grid, with a purlin on the west
side and a steel column under the ridge beam north of the house.

Everything here is generated from the files in this folder; nothing is edited by hand.

| Input | |
| --- | --- |
| `haus.arch` (imports `haus_nord.arch`, `haus_nord_eg.arch`) | The ArchLang plan of both houses |
| `haus9.roof.json`, `haus9a.roof.json` | Roof config: ridge, pitch, grid, roof windows, PV, design, build-up, BTLx |

| Output (per house) | |
| --- | --- |
| `*.frame.svg` / `.png` | Framing plan 1:50 with legend and cut list |
| `*.frame.json` | Every member with its coordinates |
| `*.cutlist.csv` | Cut list |
| `*.design.md` | Preliminary design (EN 1995-1-1 with German NA): loads, sections, checks, support reactions |
| `*.btlx` | BTLx 2.1.0: parts, positions, end cuts, birdsmouths on wall plates and purlin |
| `*.hardware.csv` | Hardware the new members need (joist hangers, rafter anchors, bearings) |
| `haus9.pv.csv` | PV layout of Haus 9 |

Haus 9's roof is existing (`"roofStatus": "existing"`): its BTLx holds only what is to be made for
the new gable dormer (two headers, two doublings beside the trimming rafters, the dormer's ridge
purlin); Haus 9a's roof is new and goes out whole.

Ridge joint: rafters hung at the ridge beam (`"ridgeJoint": "butt"`), plumb cut at its side face,
top flush with its top edge (hangers). Birdsmouths on the wall plates (width 140 assumed) and on
purlin W of Haus 9a, depth h/4.

Reproduce:

```sh
cd roof/examples/haus9_9a
node ../../src/cli.js haus.arch --config haus9.roof.json  -o haus9  --btlx --png
node ../../src/cli.js haus.arch --config haus9a.roof.json -o haus9a --btlx --png
```

**What to check, and please report** (a GitHub issue in
[gerontec/archlang-section](https://github.com/gerontec/archlang-section/issues), label "roof"):

- Does your joinery software or BTLx viewer read the `.btlx` files, and do the rafters' end cuts
  and birdsmouths come out where the framing plan puts them?
- Are the sections in `*.design.md` plausible for the loads given?
- Anything a carpenter would build differently.

A preliminary design, not a structural proof: a structural engineer checks and signs the frame,
the carpenter checks the BTLx before anything is cut. Assumptions are marked ASSUMED in the configs.
