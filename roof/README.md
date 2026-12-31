# archlang-roof

**English** · [Deutsch](https://github.com/gerontec/archlang-section/blob/main/roof/README.de.md)

The roof of an [ArchLang](https://github.com/ChanMeng666/archlang) plan: a timber roof frame and the
layout of PV modules on it.

A timber roof frame for [ArchLang](https://github.com/ChanMeng666/archlang) plans: the ridge
beam, rafters on a fixed clear spacing, and the headers round everything that passes through the
roof. The German carpenter calls the one at the chimney the *Kaminwechsel*. The package draws a
framing plan and writes a cut list. Given the site's snow load zone and altitude, it also makes a
**preliminary design** (*Vorbemessung*): it picks the rafter, ridge beam and header sections and
writes a report with the loads, utilisations and support reactions for the structural engineer.
Optionally it adds a dormer to one slope, in two variants: a shed dormer or a gable dormer, in the
middle of the slope or at a chosen place along the ridge.

> **A preliminary design, not a structural proof; not an electrical or fire-safety design.** The
> design covers snow and permanent loads only (no wind, no drifts) and leaves out connections,
> bearing pressure, axial forces, stability and fire; the PV layout knows no fixings, strings or
> yields. A structural engineer checks and signs the frame, a solar installer the PV system.
>
> **It does not check compliance with any code or standard.** The preliminary design uses formulas
> and values from EN 1995-1-1 and its German National Annex to propose sections; a utilisation below
> 100 % in the report does not mean that the roof complies with them.
>
> archlang-roof is an independent community package. It is not part of ArchLang and is not reviewed
> by ArchLang's maintainers.

![Framing plan of the example house](https://raw.githubusercontent.com/gerontec/archlang-section/main/roof/docs/framing-plan.png)

Every input and output parameter: [docs/PARAMETERS.md](docs/PARAMETERS.md). What is new:
[release notes](https://github.com/gerontec/archlang-section/blob/main/roof/CHANGELOG.md).

> **New in 0.16.0:** a polygon roof with a `design` block is framed the old way by default, with slender
> purlins on posts and collar ties instead of glulam ridge beams. The tool always reckons both and writes the difference
> of their load points. `"design": { "frame": "ridge" }` keeps the ridge beams.

## Roof types

The tool handles **four roof types** and **two kinds of dormer**:

| Roof type | What the tool lays out | Mode |
| --- | --- | --- |
| **Gable roof** (purlin roof), symmetric or with an off-centre ridge and a pitch per side | ridge beam, purlins, rafters, trimmers round chimneys and roof windows, PV layout | `planFrame` |
| **Shed roof** (lean-to) against one wall | rafters, wall ledger, eave beam, posts | `leanTo` |
| **Lean-to round corners**, several faces round the building's corners (e.g. a veranda along two walls) | also hips on the bisectors, jack rafters with compound cuts, eave beams mitred | `leanTo` |
| **Polygon roof**: one pitch, or one per eave, over an orthogonal outline (an L, T or U house), each edge an eave or a gable: hipped roofs, cross gables, valleys | ridges, hips and valleys where the faces meet, purlins on posts with collar ties (default with a design) or glulam ridge beams, the difference of their load points, hip and valley rafters, rafters with hip and valley jacks; openings (chimneys, roof windows) with headers and trimmers; preliminary design, roof loads, supports and masonry read from the plan, the largest point loads; framing plan and cut list (no BTLx or dormers yet) | `polygonRoof` |

| Dormer (in a gable roof) | |
| --- | --- |
| **Shed dormer** | `--dormer <side>` |
| **Gable dormer** | `--dormer <side> --dormer-type gable` |

Every roof type gets a preliminary design to EN 1995, a cut list and BTLx. The gable roof also gets the
comparison with the existing roof (`against`) and the search for supports. For a lean-to roof the tool
can place the posts itself. **Not yet** supported: mansard and flat roofs, roofs on outlines that are not
orthogonal; for the polygon roof also BTLx and dormers.

## What it does

ArchLang draws a roof as its eaves outline only (`roof polygon …` or `roof overhang …`). It has
no pitch, ridge or structure. This package reads that outline and the plan's chimneys
(`wall … chimney`) from the resolved plan, the public `resolvePlan`. A small config gives the
rest: ridge line, pitch, sections, spacing and roof windows. From these it lays out:

- the **ridge beam** along the ridge, from verge to verge;
- the **rafters** on both slopes, from the ridge beam to the eaves edge, at a **clear spacing**
  (e.g. 680 between the rafters, 780 centres). The grid is laid out so that one bay is centred
  on `align`, typically a roof window's centre line;
- the **headers** (*Wechsel*) at the upper and lower edge of each opening, spanning between the
  whole rafters either side. A chimney (with its clearance, 60 by default) cuts the rafters it
  meets; the cut pieces are carried by the headers. A roof window **as wide as the clear
  spacing**, set in one bay, cuts no rafter and needs only its two short headers. The notes say
  which openings could avoid a cut.

Outputs, for `-o out/haus`:

| File | What it is |
| --- | --- |
| `haus.frame.svg` (`.png` with `--png`) | Framing plan at 1:50 over the storey's walls, legend and cut list |
| `haus.frame.json` | Every member (type, section, plan rectangle, length along the slope), the openings, the notes |
| `haus.cutlist.csv` | Type, section, length (rounded up to 10 mm), count |
| `haus.pv.svg` (`.png` with `--png`) | With PV fields: the PV layout plan, at the finest scale that fits A3 (see [PV](#pv)) |
| `haus.pv.csv` | With PV fields: each module's side, row, column, plan rectangle and slope distances |
| `haus.design.md` | With a `design` block: the preliminary design for the structural engineer |
| `haus.btlx` | With `--btlx`: the members as BTLx 2.1.0 parts for joinery software and machines (rudimentary, see below) |

Lengths are along the slope, without the plumb and seat cuts at ridge and eaves.

## Use it

```sh
npm install archlang-roof @chanmeng666/archlang
npx archlang-roof plan.arch --config plan.roof.json -o out/plan --png
npx archlang-roof plan.arch --config plan.roof.json -o out/plan --dormer E   # with a shed dormer
npx archlang-roof plan.arch --config plan.roof.json -o out/plan --dormer E --dormer-type gable   # with a gable dormer
```

`--no-design` ignores the config's `design` block and keeps the sections as given.

```js
import { readFileSync } from "node:fs";
import { planFrame, nodeWorld, frameSvg, pvSvg, cutListCsv } from "archlang-roof";

const frame = planFrame(readFileSync("plan.arch", "utf8"), config, { world: nodeWorld("plan.arch") });
frame.notes;    // [{ code, message }]
frame.members;  // ridge, rafter, rafter-cut, header
frameSvg(frame);
pvSvg(frame);   // with PV fields; { scale: 100 } sets the scale
cutListCsv(frame.cutList);
```

`layoutFrame` takes plain numbers instead of a plan, for use without ArchLang.

## Config

```json
{
  "level": 2,
  "ridge": { "axis": "y", "at": 4455 },
  "pitch": 26,
  "ridgeBeam": { "width": 160, "depth": 240 },
  "rafter": { "width": 100, "depth": 200, "clear": 680 },
  "align": 10345,
  "chimneyClearance": 60,
  "roofWindows": [
    { "label": "bedroom", "side": "E", "at": 10345, "across": 7470, "width": 680, "length": 1180 }
  ]
}
```

| Key | Meaning |
| --- | --- |
| `level` | The storey whose `roof` and chimneys are used (default: the top one) |
| `ridge.axis`, `ridge.at` | The ridge runs along `x` or `y`, at this coordinate of the other axis |
| `pitch` | Roof pitch in degrees: one number for both slopes, or one per side (`{ "W": 26, "E": 32 }`) |
| `ridgeBeam`, `rafter` | Sections in mm; `rafter.clear` is the clear spacing between rafters |
| `align` | Along the ridge: the middle of one bay |
| `chimneyClearance` | Gap round a chimney's outer face, mm (default 60) |
| `roofWindows` | `at` along the ridge (centre), `across` the plan position of its centre, `width`, `length` along the slope, `side` (W/E or N/S, default from `across`) |
| `dormers` | Several dormers, a list beside or instead of `dormer`: `[{ "label": "flat 7", "side": "S", "from": 3550, "to": 6550, "type": "shed", "top": 2300 }]`, each placed by the outer faces of its cheeks along the ridge (`from`/`to`; the rafters it meets are cut and trimmed onto the whole rafters either side) or like `dormer` by `at`/`length`; `type`, `pitch`, `top`, `status` as for `dormer`. **`"auto"`** (or `{ "auto": true, "type": "shed", "top": 2300 }`) reads them off the plan: per slope the knee line is where most habitable rooms end towards the eaves, and wherever a habitable room (not storage or circulation) reaches at least 300 past it out to the eaves wall, there is a dormer, its outer faces those of the walls beside it. Without any dormer config the found ones are only suggested (`N_DORMER_CANDIDATES`). Notes flag dormers that overlap and a purlin that runs through one |
| `joints` | Joints in new ridge beams and purlins longer than the stock length: `{ "maxLength": 13000 }` (default 18000 for glulam, 13000 for solid timber), `false` for none. The fewest pieces, each jointed over a support (both ends bear on it; bearing and connector per engineer), each piece designed on its own; none in an existing roof or a kept existing beam |
| `roof` | Index of the level's roof, when there is more than one across the ridge |
| `buildUp` | The roof build-up above the rafters, e.g. exposed rafters with an over-rafter insulation: `{ "exposed": true, "layers": [{ "name": "boarding", "thickness": 24, "load": 0.12 }, …], "screwRd": 2.0 }` (mm, kN/m² of roof surface, from the rafters up). Gives `g` (layers plus the rafters), the skin's height over the rafters, visible quality, and the down-slope force for the screws through the insulation (spacing when `screwRd`, the manufacturer's design value per screw, is given) |
| `purlins` | Purlins (*Mittelpfetten*) for long rafters: `[{ "side": "W", "at": 1230, "supports": [-8490, 0] }]`, the purlin's axis `at` across the ridge, `supports` along it (walls or posts, `what` names them); optional `from`/`to`, `label`, and `width`/`depth` without a `design` block |
| `fireWalls` | Fire walls (*Brandwände*) across the ridge: `[{ "v": 17060, "thickness": 500, "what": "party wall 6/6a" }]` or just the centre line `[17060]` (300 thick), `v` along the ridge. No member runs across one: the ridge beam and the purlins end at its faces and bear there, each piece designed on its own; a rafter sits flush against each face, and notes flag a wider bay beside it, an opening or PV modules over it. Not yet with `design.search`. It does not check the fire code itself (how far the wall rises above the roof, distances) |

Ridge, pitch and roof windows (`roof_window`) come from the plan where its roof declares them; the config comes first. Eaves boards (`eavesBoarding`) and wall
plates (`design.wallPlates`): see [PARAMETERS.md](docs/PARAMETERS.md).

## BTLx export

`--btlx` writes the frame as [BTLx](https://www.design2machine.com/btlx/index.html) 2.1.0, the
open exchange format of design2machine that joinery software and machines read. It validates
against the official schema. It is **rudimentary**:

- every member (ridge beam, purlins, rafters, cut rafters, headers) is one part with its section,
  grade and its position in the project (x = plan x, y = −plan y, z up; `btlx.ridgeTop` in the
  config is the height of the rafters' top at the ridge line, default 0, or `btlx.roofTop` the
  skin's height there, less the `buildUp`); with `buildUp.exposed` every part is marked visible quality;
- the rafters get their end cuts (`JackRafterCut`): plumb at the eaves edge and at the ridge beam,
  square where they end at a header. A widened trimming rafter is one part of that width;
- a **birdsmouth** (`BirdsMouth`) over every support a rafter crosses: the wall plates (not parts
  themselves: `btlx.birdsmouth.plate` wide, default 140, centred on the eaves walls from the design)
  and the purlins. Plumb cut at the support's downslope face, level seat on its top; its depth is
  at most the seat across the whole support and at most `btlx.birdsmouth.depth` perpendicular to
  the rafter (default h/4). A purlin's top sits at the seat. `"birdsmouth": false` leaves them out;
- the **ridge joint** is selectable, `btlx.ridgeJoint`:
  - `"butt"` (default): the rafters end at the ridge beam's side face with a plumb cut, their top
    flush with its top edge (hung on hangers);
  - `"birdsmouth"`: the rafters run over the ridge beam to the ridge line, are notched onto it and
    meet the opposite rafter with a plumb ridge cut; the beam sits lower, its top at the seat;
- **only what is to be made**: a new roof is exported whole; in an existing one (`roof … status
  existing` in the plan, ArchLang with ChanMeng666/archlang#1906, or `"roofStatus": "existing"` in the
  config) the ridge beam, purlins and rafters stay, and only the new members go out: the headers of
  new openings (a window with `"status": "new"`, a dormer), a **doubling** beside an existing
  trimming rafter that needs more width, and a gable dormer's ridge purlin. Rafters cut for a new
  opening are marked `modified` (cut on site). Every part carries its status (`Package`,
  `UserAttribute Status`); `btlx.exportExisting: true` writes all parts;
- the **hardware** the new members need, per part (`UserAttribute Hardware`), in the project's
  attributes and in `<prefix>.hardware.csv`: joist hangers for headers, for the rafters cut at a new
  header and (butt ridge joint) for rafters at the ridge beam, a rafter anchor per birdsmouth, the
  bearings of a new beam, the fixings of a doubling. Types and sizes follow the sections; the
  engineer picks the products;
- no laps, tenons, drillings or fixings, no dormer rafters, cheeks or foot purlins, no battens.

```json
"roofStatus": "existing",
"roofWindows": [{ "label": "bedroom", "status": "new", … }],
"btlx": { "roofTop": 8780, "ridgeJoint": "butt", "birdsmouth": { "depth": 40, "plate": 160 }, "exportExisting": false }
```

A real project to check, with all its exports (framing plans, cut lists, design reports, BTLx with
birdsmouths): [`examples/haus9_9a`](https://github.com/gerontec/archlang-section/tree/main/roof/examples/haus9_9a).
Carpenters and developers: please report what your software makes of it.

Example: [`examples/haus.btlx`](examples/haus.btlx), from `example/haus.arch` with
[`examples/haus.roof.json`](examples/haus.roof.json):
`npx archlang-roof ../example/haus.arch --config examples/haus.roof.json -o out/haus --btlx`.

The birdsmouths follow the BTLx 2.1 manual (BirdsMouth: reference point at the notch's root,
Inclination1 = the seat, Inclination2 = the plumb face, both from +X). Open the file in a BTLx viewer and let the carpenter's software complete it before anything is cut.
Hundegger's own BVN/BVX formats are not published; their machines also read BTLx.

## The carpenter's file against ours (compare)

```sh
npx archlang-roof compare out/haus.btlx carpenter.btlx -o out/changes.csv
```

```
changed  2 x rafter: section 100 x 220 -> 100 x 240 (no. 4, 5)
changed  1 x purlin: moved x 0, y 0, height -40 (no. 2)
gone     1 x header 100 x 220, 1200 long (no. 31)
new      1 x Pfosten 120 x 120, 2300 long (no. 88)
27 the same, 3 changed, 1 gone, 1 new
```

The carpenter's software exports BTLx again after its work; this shows what became different. The plan and its config stay the original: take over what you agree
with there and run the design again.

- **By place, not by number.** Other programs renumber timbers, turn them end for end or pick another reference side. A project moved as a whole is recognised
  and taken out; one that is turned is not. A timber that is far from its place is found by its number and name.
- Compared: section, length, place, slope, grade, and per kind of processing its count and greatest depth. Changes of place are in plan axes (x to the right,
  y down the page). `--tol` sets the mm of place and length that count as the same (default 2).
- **Not compared:** the other parameters of a processing (a birdsmouth moved along the rafter), hardware, and whether the change carries the load.
- A program that writes a birdsmouth as another processing (a lap, say) shows up as a change of processings.
- Exit code 0: the same, 1: differences, 2: a file cannot be read. The old BTL text format is not read.

Tried on public files written by cadwork 3d and COMPAS Timber for reading and axes; a file that went out from here and came back from a carpenter's program has not been tried yet.

## Existing and new (against)

With `against` the tool also lays out the roof that stands, from the as-built plan and its own config,
and compares the two frames member by member by geometry:

```json
"against": { "plan": "../bestand/haus.arch", "config": "haus9a_bestand.roof.json" }
```

A member on the same line under the same plane (within 50 mm) stays (`existing`); one partly covered
keeps that part and gets a new piece (`extension`, a splice in the hardware); the rest is new; what of
the standing frame no new member keeps is listed in `<prefix>.demolish.csv`. An existing ridge beam or
purlin under the new plane becomes the new roof's purlin on that slope by itself (`reuse`, default on).
If its section does not carry, the tool puts posts under it until it does; with `"verified": true` in
the existing roof's config (checked by an engineer) it compares the new load with the one the beam
carries today instead, and keeps it without posts when the new load is no greater. The BTLx, cut list
and hardware then hold only what is to be made.

## Polygon roof (hips and valleys)

For a house that is not one rectangle: give the eaves outline and, for each of its edges, `eave` or
`gable`. Every eave gets the same pitch, or `pitch` lists one per edge; the faces meet in ridges, hips and valleys, as the straight
skeleton of the outline gives them. The outline must run along x and y (orthogonal); a gable must stand
between two eaves that run into it at right angles.

```json
{ "polygonRoof": {
    "outline": [[-500, 4550], [14650, 4550], [14650, 11575], [9000, 11575], [9000, 17150], [-500, 17150]],
    "edges": ["eave", "gable", "eave", "eave", "gable", "eave"],
    "pitch": 45, "eaves": 800,
    "rafter": { "width": 100, "depth": 200, "clear": 680 },
    "hipRafter": { "width": 120, "depth": 260 }, "valleyRafter": { "width": 120, "depth": 260 },
    "ridgeBeam": { "width": 160, "depth": 240 } } }
```

`"edges": "auto"` (or no `edges`) lets the tool pick the simplest roof form itself: fewest hips and valleys,
then the smallest gable walls (see [docs/PARAMETERS.md](docs/PARAMETERS.md#polygon-roof)).
`"ridges": "level"` brings every ridge to the height of the highest: the tool works out the steeper pitch of
the narrower wings, so that ridges meet without a step. `--mesh` writes the roof as one closed solid for 3D.
Without `outline` the tool takes the plan's `roof polygon …` on `level` (ArchLang draws an L outline, but
refuses `edges` on it: it builds hips only, no valleys), and without one the exterior walls and the overhang.
Without `pitch`, `edges` or `eaves` the plan's roof gives them when it declares its slopes; otherwise the attic rooms set the
pitch: just steep enough to stand at their edges. Two gates facing each other make a drive-through, kept clear of posts. Edge i runs from point i to point i+1. `eaves` is
the height of the eaves line above the level's floor; `minJack` (default 300) drops shorter jacks.

**Two ways of framing it.** With a `design` block, `design.frame` chooses the frame that is drawn:

| `design.frame` | Frame |
| --- | --- |
| left out, `"auto"` or `"simple"` | the old way: slender C24 purlins on posts, a collar tie on every pair of opposed rafters, struts, no ridge beam |
| `"ridge"` | glulam ridge beams from gable to gable |

Both are always reckoned. `<prefix>.delta.csv` and `design.delta` in the JSON hold the difference of their load points,
one by one and summed per gable, inside, overhang and eaves: the old way brings more, smaller loads down inside the house,
the ridge beams fewer, larger ones onto the gables. Rules and settings:
[docs/PARAMETERS.md](docs/PARAMETERS.md#polygon-roof).

How it works: on an orthogonal outline the eave lines move inward at one speed and stay mitred, so a point's
run up the roof is its L-infinity distance to the outline, and it lies on the face of the edge whose
perpendicular distance equals that run. A gable's two neighbours are carried on outward and the faces cut at
the gable line. Ridges, hips and valleys come out exactly, splits included.

Writes `<prefix>.frame.svg` (roof plan with ridge, hip and valley lines, ridge heights and every rafter),
`<prefix>.frame.json` (faces, lines and members with 3D end points) and `<prefix>.cutlist.csv`, with a design also `<prefix>.delta.csv`. Rafters on
each face stand at the clear spacing along its eave: a common rafter runs from the eave to the ridge, a hip
jack to a hip, a valley jack from a valley to the ridge, a cripple jack from a valley to a hip.

## Lean-to roof (veranda)

A config with `leanTo` frames a shed roof against the house instead, wrapped round its corners in
faces of one pitch, with a hip where two faces meet (Pultdach über Eck), e.g. over a veranda. The
outline is the plan's `roof polygon` on that level; the config gives the wall line it hangs on:

```json
"leanTo": {
  "level": 0,
  "wall": [[-140, 12740], [-140, 13140], [5040, 13140]],
  "high": 3000, "low": 2500,
  "posts": "auto", "postSpacing": 3000, "postSize": [120, 120],
  "rafter": { "width": 80, "centres": 750 }, "hip": { "width": 120 },
  "eaveBeam": { "width": 120 }, "ledger": { "width": 100, "depth": 160 }
}
```

Outline edges on the wall line are the high edge, edges touching it are verges, the rest eaves:
one face each, hips on the bisectors up to the wall. The frame: ledgers on the wall, eave beams on
posts (mitred at the hips' feet), rafters to the wall, jack rafters to the hips (compound cut), hips
backed into the faces. `posts: "auto"` places the posts itself (each hip's foot, each verge end, and
between them no span over `postSpacing`; a post on a wall starts at its top), otherwise the plan's
`column`s. With `design`: rafters, hips and eave beams picked, posts checked for buckling, the
ledgers' anchor force; `design.snow.drift { h, b1, upperPitch }` adds drift against the house
(EN 1991-1-3 5.3.6). Writes the same files as a gable roof (`--btlx`: every member a part).

## Preliminary design

Add a `design` block and the sections are picked, not given:

```json
"design": {
  "snow": { "zone": "3", "altitude": 681 },
  "g": 1.0,
  "pvLoad": 0.15,
  "serviceClass": 1
}
```

| Key | Meaning |
| --- | --- |
| `snow.zone`, `snow.altitude` | German snow load zone (1, 1a, 2, 2a, 3) and the site's altitude in m: s_k after DIN EN 1991-1-3/NA. Or `snow.sk` in kN/m² directly (other countries) |
| `g` | Permanent load in kN/m² of roof surface: covering, battens, insulation, lining and the rafters (default 1.0) |
| `pvLoad` | Extra kN/m² on slopes that carry PV (default 0.15) |
| `serviceClass` | 1, 2 or 3 (EN 1995-1-1), default 1 |
| `rafterMaterial`, `ridgeMaterial` | `C24` or `GL24h` (defaults C24 and GL24h) |
| `eaves`, `ridgeSupports` | Override the supports read from the plan: `eaves.lo` / `eaves.hi` (u of the wall plates), `ridgeSupports` (v of each support, or `{ "v": …, "what": "north wall", "bearing": 240 }`, `bearing` its width along the beam, else read from the plan's wall or column at that place) |
| `select` | `false` checks the configured sections instead of picking them |
| `search` | Find the supports of the ridge beam (unless `ridgeSupports` is given) and of every purlin without `supports`, see below |

### Support search

With `design.search` the tool picks the supports of the ridge beam and of the purlins itself:
which of the candidate supports along a beam's line to use, so that the beam plus its supports
cost least. Candidates are the walls across the line (exterior walls at `costs.exterior`, default
0, other walls at `costs.partition`, default 500, for a post on them), the plan's columns on it
(`costs.column`, default 0), and those given in the config.

```json
"design": {
  "search": {
    "maxSupports": 4, "keep": 3, "beamPerM3": 1200,
    "ridge": {
      "maxDepth": 400,
      "candidates": [{ "v": -8800, "what": "steel column outside the north wall, footing", "cost": 2500 }],
      "forbid": [{ "from": -5200, "to": -2600, "why": "no wall under it in the garage" }]
    }
  }
},
"purlins": [{ "side": "W", "at": 1230, "search": { "candidates": [{ "v": 0, "what": "north wall Haus" }] } }]
```

The search is recursive and depth-first over the candidates in their order along the line
(branch and bound). Every set of two or more supports is designed in full (continuous beam, the
smallest section within `maxDepth` that passes); the cost is the supports' costs plus the beam's
volume times `beamPerM3`. A branch stops when

1. its cost so far plus the cheapest beam reaches the `keep`-th best solution (bound);
2. the first support lies so far in that the overhang fails for the deepest section allowed;
3. the gap to the next candidate fails for the deepest section even with the most favourable
   continuity (|M| ≥ qL²/16, V ≥ qL/2), since every later candidate only widens it;
4. it has `maxSupports` supports.

A config candidate replaces a plan one within 50 mm; `forbid` drops candidates in a zone (a room
below with nothing to carry a post, a door, a parking space). The `keep` best sets go to the note
`N_SEARCH` and to the report; the first is used. When no set carries the beam the run stops with an
error naming the candidates. The plan says nothing of what stands below the roof's level, so a
partition that carries nothing further down needs a `forbid` or a higher cost.

How it works:

- **Supports from the plan.** The rafters bear on the eaves walls (the longest exterior wall
  parallel to the ridge on each side, at its centre line) and on the ridge beam. The ridge beam
  bears on the exterior walls across it (the gables) and on every `column` standing on its line.
- **Loads.** Snow s = μ1 · s_k (μ1 from the pitch) on the plan area, the permanent load on the
  roof surface. ULS combinations 1.35 G and 1.35 G + 1.5 S with kmod for permanent and for snow
  (short-term up to 1000 m, medium-term above); γ_M = 1.3.
- **Members.** Each rafter is a beam on its plan run, with the eaves overhang as a cantilever;
  the ridge beam is a continuous beam over its supports, loaded by the rafters of both slopes and
  its own weight. Rafters cut by an opening hand their load to the headers, the headers to the
  rafters beside the opening (the trimming rafters); where these rafters hand the ridge beam more
  or less than a regular one, the difference goes on it as a point load.
- **Checks** (EN 1995-1-1 with DIN EN 1995-1-1/NA): bending and shear, and the deflections
  w_inst,Q ≤ l/300, w_fin − w_G,inst ≤ l/200, w_net,fin ≤ l/300 for every span and cantilever.
  An end that stays within its support (half the wall or post past its axis) is bearing, not a
  cantilever, and gets no deflection check.
- **Purlins.** A purlin makes every rafter of its slope a beam over two fields (wall plate,
  purlin, ridge beam). The purlin is a level beam over its supports, loaded by a regular rafter's
  reaction on it and its own weight, and picked like the ridge beam; its supports' reactions are
  in the report.
- **Picking.** The rafter depth (its width stays, so the grid does), the smallest glulam ridge beam,
  and for each header the rafter section if it passes, else the smallest that does. A trimming
  rafter that needs more width is reported (e.g. doubled). The frame is then laid out again with
  the sections picked.
- **Report.** `design.md`: basis, loads per slope, the sections with their utilisations, the
  checks in detail, and the support reactions: line loads on the eaves walls, point loads on the
  gables and posts, for the load path down to the foundations.

### Posts and head braces

`design.posts` sizes the posts under the ridge beam and the purlins, and with `"braces": true` stiffens them with head braces
(*Kopfbänder*), as in a big barn with a flat purlin roof of about 20°:

```json
"design": { "snow": { "zone": "3", "altitude": 700 }, "ridgeMaterial": "C24", "ridgeSupports": [0, 5000, 10000],
            "posts": { "plate": 4500, "braces": { "reach": 1200 } } }
```

`plate` is the height of the wall plate above the posts' foot. The braces shorten the beam's spans: in a barn of 14 × 30 m with
posts every 5 m under 3.9 kN/m² of ground snow the middle purlins go from 160/520 to 240/360 in C24. Beam, posts and braces are
reckoned as one plane frame. Braces and post heads press but do not pull; what is not known (how far the joints slip and give, how firmly
the building holds the frame along the ridge) is reckoned both ways, and the worst counts. Posts are checked for buckling with the bending
from unbalanced braces, for the section left between the notches and for the beam's bearing; braces for buckling and their front
notches. The CLI also writes `<prefix>.posts.svg`, every beam seen from the side. Try it:

```sh
archlang-roof examples/barn/barn.arch -c examples/barn/barn.roof.json -o out/barn --png
```

**Wind is not reckoned, and on a roof this flat with wide overhangs it matters** (`W_WIND_UPLIFT`): the frame must be tied down.
Not covered: a *liegender Stuhl* (raking posts that keep the floor free), braces across the ridge, pegs, the timber ahead of a
notch. Posts and braces are in the cut list, not in the BTLx.

### Dormers

`--dormer W` (or `"dormer": { "side": "W" }` in the config) puts a shed dormer (*Schleppgaube*) in
the middle of that slope. Its length is about a third of the house's longer side (the largest
closed exterior wall), rounded to whole rafter bays and centred on the house. Its front wall
stands over the eaves wall, its top meets the roof `top` (plan, default 1000) below the ridge
beam; `pitch` is its roof pitch (default 15°, ASSUMED), `length` overrides the third and `at`
(along the ridge) the centre: the bays nearest to it are taken. The
opening is trimmed like any other; with a `design` block its roof loads the upper header and its
front wall the eaves wall. The dormer's own framing (front wall, cheeks, dormer rafters) is not
designed. A roof window or PV field on the same slope is reported as a clash.

`--dormer-type gable` (or `"type": "gable"`) makes it a gable dormer (*Giebelgaube*) instead: a
level ridge purlin square to the main ridge, from the front wall to the upper header, carries
half the dormer roof's width and is sized; it puts its reaction as a point load on the upper
header. The dormer's eaves sit on foot purlins on the cheeks, which stand on the trimming rafters
(a line load over the eaves' length, up to where the eaves meet the main roof; the valleys and
jack rafters behind are not designed). Default pitch 20°.

## PV

Each entry of `pv` fills one slope with modules, row by row from the eaves (or from just below a
roof window) up to the ridge:

```json
"pv": [{
  "side": "W",
  "module": { "length": 1767, "width": 1041, "wp": 410 },
  "orientation": "portrait",
  "columns": 7,
  "along": { "from": "chimney dgkamin", "to": 14340 },
  "margins": { "verge": 150, "opening": 300, "ridge": 300 },
  "firstRow": { "below": "room west (existing)", "gap": 250 },
  "lanes": [{ "from": "room west (existing)", "towards": "N" }]
}]
```

| Key | Meaning |
| --- | --- |
| `module` | Length, width (mm) and Wp |
| `orientation` | `portrait` (long side up the slope, default) or `landscape` |
| `columns` | Modules a row; default as many as fit |
| `along.from`, `along.to` | The stretch along the ridge: a coordinate, or an opening's label (its far edge) |
| `margins` | `eaves`, `ridge`, `verge`, `opening` (round roof windows), `chimney` (on top of the chimney's own clearance, default 0), `fireWall` (off a fire wall's faces, default 500) |
| `firstRow.below` | Start the first row just below this roof window, `gap` under it, instead of at the eaves margin |
| `lanes` | Keep a maintenance lane: in the rows beside an opening, no modules `towards` N/S/E/W of it |
| `rows` | At most this many rows |
| `slide` | `false` to keep the field centred; by default it slides along the ridge, within the verge margin, to the position that keeps the most modules |
| `lift` | Height of the modules over the roof (for 3D use), default 120 |
| `fireWalls` | `false` to lay one field over the `fireWalls`; by default a fire wall across the field splits it into one field a stretch (`part`), `margins.fireWall` off the wall's faces (not with `columns`). The distance itself is the fire code's to set, not checked |

**On a dormer.** `"pv": {}` in a `dormer` (or an entry of `dormers`, or beside `"auto": true` for all
of them) lays modules on the dormer's own roof, both faces of a gable dormer:

```json
"dormers": { "auto": true, "type": "gable", "pitch": 15, "top": 2300, "width": 3360, "overhang": 0,
             "pv": { "module": { "length": 1722, "width": 1134, "wp": 430 }, "margins": { "ridge": 15, "eaves": 0 } } }
```

`width` beside `"auto": true` is the dormers' width over the cheeks as built, where the plan shows
another one (their centres stay). `overhang` is the dormer roof's reach past the cheeks, `front` past the front wall over the eaves wall
(default 300 and as `overhang`, ASSUMED). The modules stay inside the dormer roof, clear of the valleys:
`margins` `ridge` 50, `eaves` 50, `valley` 100, `front` 100; `orientation` is the one that takes more
modules unless given. The field on the main slope keeps off a dormer roof whose `overhang` is given or
assumed this way, and the dormer is designed with `design.pvLoad` on it.

**On balcony railings.** `balconyPv` hangs modules upright on the railings of the plan's balconies, on
every storey: each `outdoor … balcony` whose `rail` has the side asked for (a loggia without a railing
there is passed over).

```json
"balconyPv": { "side": "S", "count": 1, "module": { "length": 1722, "width": 1134, "wp": 430 } }
```

`side` N/S/E/W (S = the plan's `bottom`), `orientation` `landscape` (default) or `portrait`, `count` a
balcony (default 1; fewer where it is too narrow, with a warning), `tilt` 90, `margin` 50 to the
railing's ends, `gap` 20, `levels` to restrict the storeys. The PV plan draws them as a line at the
railing with a table row a storey, `haus.pv.csv` lists them. A module that is the barrier itself needs
its approval as one; that is not checked.

**On a whole facade.** `facadePv` clads the outer wall on one side with upright modules:

```json
"facadePv": { "side": "E", "module": { "length": 1722, "width": 1134, "wp": 430 } }
```

The dimensions come from the plan: the wall storey by storey, the storey heights, the windows and doors
with sill and head, balconies on that side, and the plan's `# @roof ridge=12030 t=300` (top of the roof at
the ridge and its thickness) and `# @ground -1350` (one side: `# @ground -1020 side=E`), mm over the floor
of level 0. The layout is the tool's own search: rows or columns, landscape and portrait mixed, the wall
cut in parts where that takes more modules, and the rest filled. `margins` `edge` 200, `roof` 200,
`opening` 150, `ground` 300; `orientation` restricts it to one; a list gives several facades.
`haus.facade-E.svg` (`.png`) is the elevation, numbered part.number as in `haus.pv.csv`, whose slope
columns then hold the heights. Fixings, wind and fire safety are not checked.

Modules within the margins of a roof window or chimney are left out. The notes give the rows, the
count and the kWp. The example's field (17 modules: 7 / 3 / 7 round a roof window, a lane north of
it) is drawn under the rafters in the framing plan above.

`haus.pv.svg` is a plan of its own: the modules numbered row.column as in `haus.pv.csv`, the openings,
fire walls and ridge, a dimension chain along each eaves, and a table of the fields with their rows,
kWp and margins. Openings are numbered, with a list below, where their names would not fit.

![PV layout plan of the example house](https://raw.githubusercontent.com/gerontec/archlang-section/main/roof/docs/pv-plan.png)

## Limits

- A gable roof: two slopes and one straight ridge. The ridge may sit off centre and each
  slope may have its own pitch (an asymmetric gable, see `examples/haus_nord.roof.json`).
  The eaves edges are the roof outline's edges, so an off-centre ridge gives two eaves heights.
  A roof outline that is not a rectangle is framed over its bounding box (with a warning). No hips, valleys,
  collar ties yet; one dormer a roof (shed or gable), in whole rafter bays.
- The design is a preliminary one: no wind, drifted or exceptional snow, axial forces,
  connections, bearing pressure and buckling of posts (both only with `design.posts`), stability of the ridge beam or fire. The end
  rafters and those beside openings are taken with the regular rafter's load width.
- Openings are rectangles in plan. A chimney is the bounding box of its `wall … chimney` ring.
- PV: one rectangular grid a slope, the same module throughout.

## Example

The plan in [`../example/haus.arch`](../example/haus.arch) has a gable roof at 26° with its ridge
along y at x 4455. With [`examples/haus.roof.json`](examples/haus.roof.json) the
frame has 20 rafters a slope. The chimney cuts one rafter and is trimmed over two bays. The four
roof windows are 680 wide and each lies in one bay. `npm run example` writes it to `out/`.

With the site in Lenggries (snow load zone 3, 681 m: s_k = 3.71 kN/m²) the preliminary design
picks rafters 100/220 C24 and a ridge beam 200/360 GL24h on the two gable walls and the two
posts in the attic (the busier post carries 129 kN design load); the two rafters beside the
chimney need 150 width (doubled). With `--dormer E` the dormer is 4580 clear (6 bays, a third of
the 13.28 m house), its upper header 120/320 GL24h, the rafters beside it 300 wide, the ridge
beam 160/520, and it clashes with the bath's roof window.

The second house in the same plan (Haus Nord, roof on level 1) has an asymmetric gable: its ridge
lies 3230 east of the west face, so at 26° both sides the east slope is 7390 long in plan, the
west one 4350, and the eaves come out 3.6 m and 2.2 m below the ridge
([`examples/haus_nord.roof.json`](examples/haus_nord.roof.json)). The other house's
chimney stands on the same level but outside this roof and is left out.

![Framing plan of the asymmetric gable](https://raw.githubusercontent.com/gerontec/archlang-section/main/roof/docs/framing-plan-asymmetric.png)

## License

MIT
