# archlang-panel: panels and F4G programs (experimental)

Describe one panel (sheathing, plywood, chipboard, worktop) as JSON; get a shop drawing and an `.f4g` program for
F4Integrate, the software of Felder's Format4 CNC machining centres. MIT licence. Part of the archlang-section repository, not
part of [ArchLang](https://github.com/ChanMeng666/archlang) and not affiliated with Felder.

> **No program written here has run on a machine yet.** Load it into F4Integrate, check tools, clamping and depths, and run
> the simulation before anything is cut.

![Roof sheathing panel with hip, eyebrow dormer and cutouts](examples/out/hip-eyebrow.panel.png)

## Use it

Node 20 or newer; not on npm.

```sh
cd f4g
npm install
node src/cli.js examples/hip-eyebrow.json -o out/hip-eyebrow --png
npm test
```

This checks the panel and writes `out/hip-eyebrow.panel.svg` (and `.png`), the drawing, and `out/hip-eyebrow.f4g`, the program.

From code:

```js
import { planPanel, panelF4g, panelSvg, parseF4g } from "./src/index.js";
const panel = planPanel(config);            // checks, machining, notes; throws with a code such as E_PANEL_TOOL
const program = panelF4g(panel, { area: "A1", outfit: "Default" });
const svg = panelSvg(panel, { scale: 10 });
const { holes, paths, unknown } = parseF4g(program);
```

## Examples

| Example | What it shows |
|---|---|
| [`hip-eyebrow.json`](examples/hip-eyebrow.json) | roof sheathing: slanted hip, arc over an eyebrow dormer, round, turned and kidney-shaped cutouts, a groove, screw rows |
| [`worktop.json`](examples/worktop.json) | kitchen worktop: trimmed to the walls, cutouts for sink and hob, three passes, front edge left alone |
| [`washer-tower/`](examples/washer-tower/washer-tower.mjs) | a whole carcass: 18 panels with hinge and screw holes |

Programs and drawings are in `examples/out` and `examples/washer-tower/out`. The washer tower's script puts every panel in its
place and stops when two run into each other, a screw misses the middle of the part behind it, or a hinge cup and its mounting
plate do not meet. The cutout sizes and fittings are examples: take the makers' own figures.

![Washer tower](examples/washer-tower/out/washer-tower.png)

## The panel

Millimetres, seen from the machined face; x along the length, y across, origin at the raw board's lower left corner.

| Key | Meaning | Default |
|---|---|---|
| `name`, `material`, `density` | for the drawing; the density (kg/m³) gives the weight | |
| `length`, `width`, `thickness` | the raw board | required |
| `outline` | the finished contour | the raw board |
| `keepEdges` | do not cut where the outline lies on the raw board's own edge | `true` |
| `cutouts[]` | `label` and `outline`, or `circle: [x, y, diameter]` | |
| `grooves[]` | `label`, `path`, `depth`, `closed`; as wide as the groove cutter | |
| `holes[]` | `label`, `x`, `y`, `d`, `depth` (through without it) | |
| `screws[]` | rows of holes: `x` (one or a list), `step` (at most), `d`, `depth`, `from`, `to`, `edge` | `edge` 25 |
| `tools.contour`, `tools.groove` | `diameter`, `number`, `speed` (1/min), `feed` (mm/min), `step` (deepest pass) | 16 / 8 mm, `step` = diameter |
| `through` | how far through cuts go below the board | 0.5 |
| `lead` | run-in beside the contour | 5 |
| `web` | `W_PANEL_WEB` when less board than this is left between cuts | 20 |
| `f4g` | `area` (working area), `outfit` (tool outfit), as set up in F4Integrate | `A1`, `Default` |

A contour point is `[x, y]`, or `{ "x", "y" }` with `"r"` for a rounded corner, or with `"arc": { "c": [x, y], "ccw": true }`
when the way **to** this point is an arc round `c`.

Refused with a message: contours that cross themselves or each other or leave the board, places the cutter does not get into,
holes that are not wholly in the board. Sharp inner corners keep the cutter's radius (`N_PANEL_CORNER`).

## What the F4G file holds

Everything from above (`TOP`): holes, grooves, cutouts, the outline last. Contours run with `G41`, the cutter on the waste side.

| Line | Meaning | Known from |
|---|---|---|
| `[header]` … `[/header]` | board `l`, `h`, `t`, `isinch`, `area`, offsets, `outfit`, `comment` | samples, post |
| `G81X…Y…Z…D…` | hole by diameter; z = 0 is the board's top | samples, post |
| `G90G40G100T…X…Y…Z…S…` | start of a path with tool and spindle speed | post (samples: `G41G100X…Y…Z…`) |
| `G41G1…F…`, `G40G1…` | radius compensation on and off | post |
| `G2` / `G3` with `I…;1J…;1` | arc, centre absolute | samples (all 272 arcs fit only that) |
| `# TEXT` | comment | post |

Felder publishes no specification that we found. *Samples*: the 140 `.f4g` files [Wood Designer](https://wooddesigner.org/help-centre/felder-vitap-brema-integration-polyboard/) offers for PolyBoard (not included here). *Post*:
Autodesk's public post processor [Felder F4 Integrate](https://cam.autodesk.com/posts/post.php?name=felder%20f4%20integrate), read for the format; no code was taken from it. That feed is in mm/min
is our reading of it. `parseF4g` reads all 140 samples without an unknown line.

Not written: saw cuts (`G111`), bevels, other faces, edge drilling, nesting (`M21` / `M22`), holding tabs.
