# archlang-roof: every input and output

A reference of everything the tool reads and writes. The [README](../README.md) explains how each
part works; this page lists the names. German: [PARAMETER.de.md](PARAMETER.de.md).

Inputs come from three places:

1. **the command line** (or the JavaScript API);
2. **the plan** (`.arch`, read through ArchLang's `resolvePlan`);
3. **the config** (`--config x.roof.json`): one of three roof types, picked by the top-level key.

| Config | Roof type | Section below |
| --- | --- | --- |
| no `polygonRoof` / `leanTo` key | gable roof (Satteldach), with purlins, dormers, PV | [Gable roof](#gable-roof) |
| `"polygonRoof": { … }` | hipped roof, cross gables, valleys over an orthogonal outline | [Polygon roof](#polygon-roof) |
| `"leanTo": { … }` | lean-to roof round a corner (veranda) | [Lean-to roof](#lean-to-roof) |

Lengths are in **mm**, loads in **kN** and **kN/m²**, stresses in **N/mm²**, angles in **degrees**. Plan
coordinates are the plan's x and y (y down the page).

## Command line

```sh
npx archlang-roof <plan.arch> --config <x.roof.json> [-o out/prefix] [--scale 50] [--png]
                  [--dormer <side>] [--dormer-type shed|gable] [--no-design] [--btlx]
```

| Argument | Meaning | Default |
| --- | --- | --- |
| `<plan.arch>` | The ArchLang plan | required |
| `--config` | The roof config (JSON) | required |
| `-o` | Prefix of every file written | the plan's name, in the current folder |
| `--scale` | Scale of the framing plan, 1:n | 50 |
| `--png` | Also write a PNG beside each SVG | off |
| `--dormer <side>` | Gable roof: a dormer in the middle of that slope (W/E or N/S) | none |
| `--dormer-type` | `shed` (Schleppgaube) or `gable` (Giebelgaube) | `shed` |
| `--no-design` | Ignore the config's `design` block; sections as given | off |
| `--mesh` | Polygon roof: also write the roof as one closed solid | off |
| `--btlx` | Also write the BTLx file (gable and lean-to roof) | off |

## What the plan gives

| Plan element | Used for |
| --- | --- |
| `roof polygon …` / `roof overhang …` on the config's `level` | the eaves outline (unless the config gives `outline`) |
| `wall … exterior` | eaves walls and gable walls: where rafters and ridge beams bear |
| `wall … chimney` | chimneys: openings through the roof |
| `column` | gable roof: supports under the ridge beam; polygon roof with `chimneysFromColumns`: chimneys |
| every storey's walls under a support | polygon roof: what carries a point load down, the masonry check |
| `outdoor … balcony` with `rail` | `balconyPv` |
| `roof … status existing` | an existing roof (BTLx exports only new parts) |
| `# @roof edges=… pitch=… eaves=…` | `polygonRoof`: eave or verge per edge of the plan's `roof polygon`, the pitch and the outline's height, where ArchLang refuses them (a valley) |
| `# @roof ridge=… t=…`, `# @ground …` | `facadePv`: roof and ground height on the facade |

## Gable roof

### Geometry and timber

| Key | Meaning | Default |
| --- | --- | --- |
| `level` | The storey whose roof and chimneys are used | top storey |
| `roof` | Index of the level's roof, when there are several | 0 |
| `ridge.axis`, `ridge.at` | Ridge along `x` or `y`, at this coordinate of the other axis | the plan's roof, else required |
| `pitch` | Degrees; one number, or one per side `{ "W": 26, "E": 32 }` | the plan's roof, else required |
| `ridgeBeam.width`, `.depth` | Ridge beam section | given or designed |
| `rafter.width`, `.depth`, `.clear` | Rafter section and clear spacing between rafters | `clear` 680 |
| `align` | Along the ridge: the middle of one bay | none |
| `chimneyClearance` | Gap round a chimney to the timber | 60 |
| `roofWindows[]` | `label`, `side`, `at`, `across`, `width`, `length`, `status`; the plan's `roof_window`s are added | none |
| `dormer`, `dormers` | `side`, `type`, `at`/`length` or `from`/`to`, `pitch`, `top`, `width`, `overhang`, `front`, `status`, `pv`; `dormers: "auto"` reads them off the plan | none |
| `purlins[]` | `side`, `at`, `supports`, `from`, `to`, `label`, `width`, `depth`, `search` | none |
| `fireWalls[]` | `v`, `thickness`, `what`, or just the centre line | none |
| `joints` | `{ "maxLength": … }` or `false` | 18000 glulam, 13000 solid |
| `# @dormer` in the plan, `dormerFrame` | A gable dormer written in the .arch file: `# @dormer <up/down/left/right> <from> <to> ridge <n> pitch <deg> [overhang] [front] [status] [label]`; `dormerFrame` = `frame` for it | none |
| `dormers[].frame` | Gable dormer placed by `at`/`length`: `true`, or sizes `[width, height]` for `rafter`, `ridge`, `side`, `post`, `rail`, `sill`, `valley`, and `spacing`, `notch`, `lower` (opening to the wall plate's axis), `material`. Its timbers with all cuts; a small `top` gives height for the window | none |
| `eavesBoarding` | Boards over the open eaves up to the wall's outer face: `thickness`, `cover`, `profile`, `material`; `notch: true` lets the rafters in so that the boards lie flush, `verge: true` boards the verges too | none |
| `buildUp` | `exposed`, `layers[{ name, thickness, load }]`, `screwRd` | none |
| `roofStatus` | `new` or `existing` | from the plan, else `new` |
| `against` | `{ plan, config }`: the roof that stands, to compare with | none |

### Design (`design`)

| Key | Meaning | Default |
| --- | --- | --- |
| `snow.zone`, `snow.altitude` | German snow zone (1, 1a, 2, 2a, 3) and altitude in m | required, or `snow.sk` |
| `snow.sk` | Ground snow load directly, kN/m² | from zone and altitude |
| `g` | Permanent load per m² of roof surface | 1.0 |
| `pvLoad` | Extra load on slopes with PV | 0.15 |
| `serviceClass` | 1, 2 or 3 (EN 1995-1-1) | 1 |
| `rafterMaterial`, `ridgeMaterial` | `C24`, `GL24c`, `GL28c` or `GL24h`; `ridgeMaterial` also as a list: the first that carries ridge beam and purlins | C24, GL24h |
| `solidMaxDepth` | Deepest solid timber with a list of materials, mm | 280 (ASSUMED) |
| `wallPlates` | Sizes the wall plates as beams: `spacing` (posts in the eaves wall), `width` (at least), `material`; with the cantilever past the gables | none; 2500, 120, C24 |
| `eaves.lo`, `eaves.hi`, `ridgeSupports` | Supports, instead of those read from the plan | from the plan |
| `select` | `false`: check the given sections, do not pick | pick |
| `search` | Support search: `maxSupports`, `keep`, `beamPerM3`, `costs { exterior, partition, column }`, per beam `maxDepth`, `candidates`, `forbid` | off |
| `posts` | Posts under the ridge beam and the purlins, sized with their buckling: `plate` (required), `width`, `gables`, `braces`, below | none |

### Posts and head braces (`design.posts`)

For a barn or a hall: a flat purlin roof on posts with head braces (*Kopfbänder*). Example: `examples/barn`.

| Key | Meaning | Default |
| --- | --- | --- |
| `plate` | Height of the wall plate's top above the posts' foot, mm. The posts' heights follow from it and the pitch | required |
| `width` | Square posts of this section; else the smallest that passes, 120 to 300 | picked |
| `gables` | `true`: posts in the gable walls too. Else a beam bears on every exterior wall it crosses, without a post | `false` |
| `braces` | `true`, or `{ reach, drop, width, joint, slip }`: head braces from every post to both sides, none into the overhang | none |
| `braces.reach`, `.drop` | From the post's axis along the beam, and down from the beam's underside, mm; 30 to 60° | 1000, as `reach` |
| `braces.width` | Square braces of this section; else the smallest that passes, 100 to 200 | picked |
| `braces.joint` | How far a brace joint gives, kN/mm | 30 (ASSUMED) |
| `braces.slip` | How far a brace joint slips before it presses, mm, a load case of its own (then 100 kN/mm); 0: none. From tests on the *abgestirnter Zapfen* ([H. Koch, Kassel 2011](https://d-nb.info/1018055118/34)) | 2.5 |

`against` is refused with posts, `design.search` with braces. Not reckoned: wind (`W_WIND_UPLIFT` on roofs below 25°), pegs, the
timber left ahead of a notch, a *liegender Stuhl* (raking posts that keep the floor free).

### BTLx (`btlx`, with `--btlx`)

`ridgeTop` or `roofTop`, `ridgeJoint` (`butt` / `birdsmouth`), `trimmers: "double"` (two rafters side by side), `supports: true` (wall plates and ridge posts too), `birdsmouth { depth, plate }` or `false`,
`status`, `exportExisting`.

### PV

| Key | Meaning |
| --- | --- |
| `pv[]` | per slope: `side`, `module { length, width, wp }`, `orientation`, `columns`, `rows`, `along { from, to }`, `margins { eaves, ridge, verge, opening, chimney, fireWall }`, `firstRow { below, gap }`, `lanes[{ from, towards }]`, `slide`, `lift`, `fireWalls` |
| `dormer.pv`, `dormers.pv` | modules on a dormer's roof; `margins { ridge, eaves, valley, front }` |
| `balconyPv` | `side`, `module`, `orientation`, `count`, `tilt`, `margin`, `gap`, `levels` |
| `facadePv` | `side`, `module`, `orientation`, `margins { edge, roof, opening, ground }`; or a list |

## Polygon roof

`"polygonRoof": { … }`: one pitch, or one per eave, over an orthogonal outline; ridges, hips and valleys from its straight
skeleton.

### Geometry and timber

| Key | Meaning | Default |
| --- | --- | --- |
| `level` | The storey the roof stands on (its walls carry it) | top storey |
| `roof` | Index of the level's `roof polygon`, when `outline` is not given | 0 |
| `outline` | Eaves outline `[[x, y], …]`, orthogonal | the plan's `roof polygon`; without one the storey's closed exterior wall, its outer face moved out by `design.overhang` (`I_OUTLINE_WALLS`) |
| `edges` | One per outline edge: `eave` or `gable`, edge i from point i to i+1; or `"auto"`: the simplest roof form, below | the plan's roof when it declares its slopes, else `"auto"` |
| `pitch` | Degrees, every eave the same; or a list, one per outline edge (needs `edges` as a list): degrees, an exact slope `{ rise, run }`, `null` for a gable | the plan's roof when it declares its slopes (`I_ROOF_PLAN`), else `"rooms"` (see `headroom`), which needs `ridgeHeight` or `eaves` |
| `ridges` | `"level"`: every ridge at the height of the highest. The tool steepens the eaves of each lower ridge; the eaves' height stays (`I_RIDGES_LEVEL` names the pitches). With `edges: "auto"` the forms are weighed that way | none |
| `thickness` | Vertical thickness of the 3D solid (`--mesh`), mm | 200 |
| `eaves` | Height of the eaves line (top of the rafters at the outline, i.e. at the tip of the overhang) above the level's floor | from `ridgeHeight`, else the plan's roof, else 0 with `W_NO_EAVES_HEIGHT` |
| `ridgeHeight` | The highest ridge above the level's floor as the planner gives it, top of the rafters, mm. **It comes first:** the eaves' height follows from it and the pitch; an `eaves` that says otherwise by more than 50 mm is overruled (`W_RIDGE_HEIGHT`). `"pitch": "rooms"` keeps the ridge too. Without `ridges: "level"` a narrower wing's ridge stays lower | none |
| `headroom` | Clear height at the edges of the attic rooms, floor to the underside of the rafters, mm. **`"pitch": "rooms"`** takes the pitch from it: the half degree at which one can just stand at the lowest room edge, starting from `ridgeHeight` or `eaves` (one of them is needed). With a pitch in degrees it is only checked (`W_HEADROOM`). Rooms are the plan's `room`s on the storey whose `uses` are not only storage, circulation and the like | 1950 with `"rooms"` (ASSUMED), else no check |
| `rafter.width`, `.depth`, `.clear` | Rafter section and clear spacing | 100, 200, 680 |
| `ridgeBeam`, `hipRafter`, `valleyRafter` | `{ width, depth }` sections (start values when designed) | 160/240, 120/240, 120/240 |
| `minJack` | Jacks shorter than this along the slope are left out | 300 |
| `openings[]` | Plan rectangles through the roof: `label`, `kind` (`chimney` / `window`), `at [x, y]` (corner), `size [w, h]` | none |
| `chimneyClearance` | Gap round a chimney to the timber | 50 |
| `chimneysFromColumns` | `true`: the plan's `column`s on `level` are chimneys (plans that draw stacks as columns) | `false` |
| `design` | The preliminary design, below | none (`W_NO_DESIGN`) |

The plan's `wall … chimney` rings on `level` are openings too, without any config.

**`"edges": "auto"`** (also when `edges` is left out): the tool tries every way of making the edges eaves
and gables that the skeleton accepts (no two gables side by side, each gable between two eaves at right
angles) and takes the simplest. Score: each hip and valley 10 (a heavy rafter, compound cuts,
flashing), each ridge 3, each roof face 1, plus 0.2 per m² of gable wall to build up (width² / 4 · tan
pitch); on a tie the fewer gables. A rectangle gets a gable roof with its gables on the short sides; an L
or T a cross gable with gables at the wings' ends. The note `I_EDGES_AUTO` names the form taken.

### Design (`polygonRoof.design`)

| Key | Meaning | Default |
| --- | --- | --- |
| `snow.zone`, `snow.altitude` | German snow zone and altitude in m: s_k after DIN EN 1991-1-3/NA | required, or `sk` |
| `sk` | Ground snow load, kN/m² | from zone and altitude |
| `frame` | `"auto"` and `"simple"`: the old way, slender middle purlins on posts, as before glulam, see below; `"ridge"`: (glulam) ridge beams from gable to gable, only when asked for. CLI: `--simple` overrides `"ridge"` | `"auto"` |
| `postSpacing` | `"simple"` only: longest purlin span, mm | 3000 |
| `stockLength` | `"simple"` only: longest purlin timber to be had, mm; longer purlins are spliced over a post | 8000 (ASSUMED) |
| `purlinAt` | `"simple"` only: the middle purlin between eave (0) and ridge (1) | beside a drive-through under the ridge, else the attic's partitions, else 0.6 |
| `purlinSize`, `postSize` | `"simple"` only: purlins `[width, depth]` and the side of the square posts, mm, checked instead of picked | pick |
| `g` | Permanent load per m² of roof surface (covering, battens, insulation, rafters) | 1.0 |
| `overhang` | Wall plate inside the eaves line, plan, along the rafter. A value that does not fit the walls gives `W_OVERHANG` | measured from the outline to the walls' outer face (`I_OVERHANG`), else 500 |
| `material` | Rafters, headers, trimmers | `C24` |
| `beams` | Ridge beams, hip and valley rafters | `GL24h` |
| `serviceClass` | 1, 2 or 3 | 1 |
| `search` | `false`: check the given sections instead of picking | pick |
| `posts` | `[[x, y], …]` extra supports under the ridge beams | none |
| `freeEnds` | `[[x, y], …]` ridge-beam ends with no support | none |
| `maxPoints` | How many of the largest point loads to report | 4 |
| `masonry.fk` | Characteristic compressive strength of the walls, N/mm² | 2.5 (old solid brick, lime mortar, ASSUMED) |
| `masonry.gammaM` | Partial factor of the masonry | 2.5 |

Snow on the roof is s = μ1 · s_k (μ1 from the pitch), no drift. ULS 1.35 G + 1.5 S, snow short-term.
Supports, unless `posts` / `freeEnds` say otherwise: a ridge beam rests on every exterior wall of `level`
that crosses it (the gables) and runs on past them as a cantilever; an end inside the roof gets a post.

**`"frame": "simple"`**, also `"auto"` or left out (purlin roof on standing posts): no ridge beam. The rafters rest on the wall plate and one middle purlin
per roof face and lean on each other at the ridge. Purlins, hip and valley rafters are solid timber (`material`), the
posts are checked for buckling. Read from the plan: the purlin line (an attic partition along the eave), the gable walls as supports,
bearing walls below from 200 mm (a post goes there first), and stairs, doors and openings (no post there). Every post
says what it stands on: `wall`, `floor` (floor beams, with the walls either side), `ground` (lowest storey) or `outside` (under the
overhang). **Not checked:** the floor beams under the posts, the ties' nailing and the struts.

Rules from the carpentry manual (TM 5-460, 1960, par. 45, 50, 53, 14):

- a collar tie at the middle purlins holds every rafter pair; the rafters stand opposite each other at the ridge. The pair cannot
  spread, so a rafter bends as a beam on wall plate, purlin and ridge; the tie is checked in tension (`ties`)
- rafters with none opposite (at a valley, hip or chimney) are taken as cantilevers past the purlin and get a stronger section (`I_RAFTER_UNTIED`)
- headers and trimmers are always at least doubled
- floor beams run with the rafters from bearing wall to bearing wall; where two wings cross, the shorter way. Light partitions
  under them are named, not counted as supports
- purlins longer than `stockLength` are spliced over a post or wall, with no bending through the joint (`I_PURLIN_SPLICE`)

## Lean-to roof

`"leanTo": { … }`

| Key | Meaning |
| --- | --- |
| `level` | The storey with the `roof polygon` |
| `wall` | The wall line it hangs on, `[[x, y], …]` |
| `high`, `low` | Height of the high edge (at the wall) and of the eaves |
| `posts` | `"auto"`, or the plan's `column`s |
| `postSpacing`, `postSize` | Largest span between auto posts; post section `[b, h]` |
| `rafter { width, centres }`, `hip { width }`, `eaveBeam { width }`, `ledger { width, depth }` | Sections |
| `design` | As for the gable roof, plus `snow.drift { h, b1, upperPitch }` (drift against the house) |

## Outputs

### Files

| File | When | Content |
| --- | --- | --- |
| `<prefix>.frame.svg` (`.png`) | always | Framing plan: roof lines, every member, openings, legend, loads and sections |
| `<prefix>.frame.json` | always | Everything computed, below |
| `<prefix>.cutlist.csv` | always | Cut list: type/kind, section, length, count (polygon roof also total metres) |
| `<prefix>.delta.csv` | polygon roof with `design` | Load points of the old way against glulam ridge beams: every point, and the sums per gable, inside, overhang, eaves (E_d in kN) |
| `<prefix>.design.md` | gable / lean-to with `design` | Design report for the structural engineer |
| `<prefix>.roof.obj` | `--mesh` | The polygon roof as a closed solid, metres, y up; the same in `mesh { positions, triangles }` (mm, z up) of `frame.json` |
| `<prefix>.btlx` | `--btlx` | BTLx 2.1.0 parts for joinery software |
| `<prefix>.hardware.csv` | `--btlx` | Hangers, anchors, bearings per item |
| `<prefix>.demolish.csv` | `against` | What of the standing frame goes |
| `<prefix>.pv.svg` (`.png`), `<prefix>.pv.csv` | PV keys | PV plan; one row per module: side, row, col, plan rectangle, slope distances, Wp |
| `<prefix>.facade-<side>.svg` | `facadePv` | Facade elevation with the modules |

Each run also prints the notes on the console; a code starting `E_` stops the run.

### `frame.json` of a polygon roof

| Field | Content |
| --- | --- |
| `type` | `"polygon"` |
| `level`, `pitch`, `eaves` | As configured (`eaves` also when it follows from `ridgeHeight`; `datum` `floor` or `eaves` says what heights count from, `levelName` the storey); `pitch` is a list per edge (`null` at a gable) with different pitches |
| `outline` | `[{ x, y }]` |
| `edges` | `[{ from, to, kind }]`, `kind` `eave` / `gable` |
| `walls` | The bearing walls under the roof, from the plan: `level`, `id`, `t` (mm), `exterior`, centre line `a`, `b`. Dashed on the framing plan, with the bearings of purlins and ridge beams marked |
| `faces` | `[{ eave, poly }]`: each roof face, `eave` the index of its edge |
| `gables` | `[{ edge, poly }]`: the gable triangles |
| `lines` | `[{ a, b, kind }]`: ridges, hips and valleys |
| `openings` | `[{ label, kind, x0, y0, x1, y1 }]`, the clearance included |
| `members` | Every timber member, below |
| `notes` | `[{ code, message }]` |
| `design` | With `design`: below |

**Members.** `kind` is one of `ridge beam`, `hip rafter`, `valley rafter`, `rafter`, `hip jack`, `valley
jack`, `cripple jack` (each also `…, cut` when an opening cuts it), `header`.

| Field | Content |
| --- | --- |
| `a`, `b` | End points `{ x, y, z }`; `z` above the eaves line |
| `planLength`, `length` | Length in plan and along the member |
| `width`, `depth` | Section (as designed) |
| `label` | Ridge beams `F…`, hips `G…`, valleys `K…`, headers `W…` |
| `face` | Index of the roof face (rafters, jacks, headers) |
| `top`, `bottom` | What the rafter ends on: `eave`, `ridge`, `hip`, `valley`, `gable`, `header` |
| `headerLow`, `headerHigh` | The opening whose header a cut piece ends on |
| `trimmer` | `true`: a whole rafter beside an opening that carries its headers |
| `opening`, `edge`, `trimmers` | Header: its opening, `low` or `high` edge, the trimmers' positions |
| `eta` | Utilisation (designed members) |

**`design`.**

| Field | Content |
| --- | --- |
| `sk`, `s`, `mu1`, `g` | Ground snow, snow on the roof, shape coefficient, permanent load |
| `pitch`, `spacing` | Pitch; rafter centres in mm |
| `areaPlan`, `areaSurface`, `gablePlan` | Roof area in plan and along the slope, gable area, m² |
| `totals { G, S, Ed }` | The whole roof's loads, kN; `Ed` = 1.35 G + 1.5 S |
| `perArea { g, s, ed }` | The same per m² of plan (different pitches: `mu1`, `s`, `perArea` of the slope with the most snow) |
| `byPitch[]` | Different pitches only: `mu1`, `s`, `g`, `ed` per `pitch` |
| `rafters { section, material, eta, count }` | The rafter section for all rafters and jacks |
| `hipsValleys[]` | `label`, `kind`, `section`, `material`, `eta`, `plan` (plan length, m) |
| `ridgeBeams[]` | `label`, `section`, `material`, `eta`, `spans` (support positions along it, m) |
| `headers[]` | `label`, `opening`, `section`, `material`, `eta`, `span` |
| `trimmers[]` | `at`, `times` (1 single, 2 doubled, 3 tripled), `section`, `eta` |
| `wallPlate { G, S, Ed }` | Line load on the eaves walls, kN/m (the largest rafter foot) |
| `masonry { fk, fd }` | Masonry strength used, N/mm² |
| `supports[]` | Every ridge-beam support, fields below |
| `feet[]` | The hip and valley rafters' feet on the eaves walls, same fields |
| `maxPoints[]` | The `maxPoints` largest of `supports` and `feet`, largest first, with their height `z`; members that end at one place are one point with their sum (`F2 + F4`). Labelled in kN on the framing plan |
| `delta` | Both ways of framing are always reckoned, whichever is drawn. Each `old` (purlins on posts), `modern` (glulam ridge beams) and `delta` = old minus modern, E_d in kN: `max` largest point, `count` number, `groups[]` sums by place (`gable <edge>`, `inside`, `overhang`, `eaves` = eaves walls with the hip and valley feet), `sum`, `points[]` per place (closer than 300 mm counts as one). `frames.old` / `frames.modern`: the sections of both |
| `fails` | Members that do not pass with the largest section |
| `unplaced` | Rafter reactions with nothing found to take them (should be 0) |

A load point (`supports`, `feet`, `maxPoints`):

| Field | Content |
| --- | --- |
| `at { x, y }` | Plan position |
| `under` | The member that puts the load there (`F3`, `G1`, …) |
| `on` | `wall` (a gable wall), `post` (needs a post), `eave` (a hip or valley foot) |
| `G`, `S`, `Ed` | Characteristic permanent and snow load, design load, kN |
| `below` | `[{ level, wall }]` from the roof's storey down: the wall under the point on each storey (`id thickness exterior`), or `null` |
| `bearing`, `etaBearing` | Bearing stress under the member on the top wall, N/mm², and its ratio to f_d |
| `warning` | Set when some storey has no wall under it: the load needs a beam (Abfangung) |

### Notes of a polygon roof

| Code | Meaning |
| --- | --- |
| `I_EDGES_AUTO` | `edges "auto"`: the roof form taken and why |
| `I_ROOF_PLAN` | Pitch, edges and eaves height taken from the plan's roof |
| `W_ROOF_PLAN` | The config's pitch or eaves differ from the plan's roof (the config comes first), or the plan's slopes cannot be read |
| `I_PASSAGE` | A drive-through between two gates (2.40 m or wider) facing each other in opposite exterior walls: its width, the clear height under the purlins, no post in it |
| `W_PASSAGE` | The drive-through is lower than its gates, has no room beside it, or `purlinAt` puts a purlin over it |
| `I_POST_ON_GROUND` | Posts on the lowest storey: each needs a footing, not designed |
| `I_POLYGON_ROOF` | Faces, ridges, hips, valleys, gables, pitch |
| `I_SHORT_JACKS` | Jacks shorter than `minJack` left out |
| `I_OPENINGS` | The openings found |
| `N_CHIMNEY_TRIMMED`, `N_OPENING_TRIMMED` | An opening cuts rafters; headers onto the trimmers |
| `W_NO_RAFTER_BESIDE` | No whole rafter on one side of an opening: no headers |
| `W_HEADER_OFF_TRIMMER` | A header would lie past a trimmer's end (a short jack): not placed |
| `W_NO_EAVES_HEIGHT` | Neither `eaves` nor `ridgeHeight` given: heights are above the eaves line |
| `W_RIDGE_HEIGHT` | `eaves` does not fit `ridgeHeight`: the ridge comes first, the eaves line is moved |
| `I_HEIGHTS` | Eaves line and every ridge above the floor |
| `I_OUTLINE_WALLS` | No roof drawn: the outline comes from the exterior walls |
| `I_OVERHANG`, `W_OVERHANG` | The overhang measured at the eaves; the given one does not fit the walls |
| `I_PITCH_ROOMS` | The pitch taken from the attic rooms, and the room that decided it |
| `I_HEADROOM`, `W_HEADROOM` | Clear height at the lowest edge of each attic room; less than `headroom` |
| `I_DESIGN` | Loads and sections picked |
| `I_MAX_POINTS` | The largest point loads |
| `I_LOAD_DELTA` | Load points of the old way / glulam, and their difference |
| `I_NO_DELTA` | The other way of framing could not be reckoned, so no difference |
| `W_SUPPORT_NO_WALL` | A support with no wall under it on some storey |
| `W_MASONRY_BEARING` | Bearing stress over f_d: a padstone (Auflagerbank) |
| `W_DESIGN_FAILS` | A member fails even with the largest section |
| `W_NO_DESIGN` | No `design` block: sections as given |

### `frame.json` of a gable roof

`axis`, `ridge`, `pitch`, `box { u0, u1, v0, v1 }`, `centres`, `lines` (rafter centre lines), `members`
(`type`, `label`, `side`, `section`, `u0`, `u1`, `v0`, `v1`, `length`; u across, v along the ridge),
`openings` (`label`, `kind`, `side`, `status`, `u0`…`v1`, `cuts`, `between`, `fits`, `headers`), `notes`,
`design` (`basis`, `slopes`, `rafter`, `trimmers`, `headers`, `dormers`, `ridge`, `purlins`, `plates`,
`notes`), `roofStatus`, `level`, `levelName`, `ring`, `cutList`, `pv`. The README's sections explain each.

`design.posts` (with `design.posts`): `plate`, `joint`, `slip`, `lines[]`, one per beam: `beam`, `section`, `height`, `clear` (below the
braces), `eta`, `ok`, `items[]` (`v`, `G`, `S`, `design`, `H`, `M`, `lifted`, `check`) and `braces` (`section`, `length`, `notch`,
`eta`, `ok`, `items[]` with `v`, `to`, `G`, `S`, `design`, `slack`). Loads at the posts' foot, kN. Members `post` and `brace`.

### JavaScript API

```js
import { planFrame, planPolygonRoof, planLeanTo, nodeWorld } from "archlang-roof";
const frame = planFrame(source, config, { world: nodeWorld("plan.arch") }); // the frame.json object
const poly = planPolygonRoof(source, { polygonRoof: { … } }, { world: nodeWorld("plan.arch") });
```

`planFrame` is the gable roof. `planPolygonRoof(source, config)` the polygon roof (`source` may be `null`
when the config gives `outline`), `planLeanTo` the lean-to roof; the command line picks one by the config's key.
