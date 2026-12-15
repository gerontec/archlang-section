# archlang-roof-frame

A timber roof frame for [ArchLang](https://github.com/ChanMeng666/archlang) plans: the ridge
beam, rafters on a fixed clear spacing, and the headers round everything that passes through the
roof. The German carpenter calls the one at the chimney the *Kaminwechsel*. The package draws a
framing plan and writes a cut list.

> **Not a structural design and not a structural check.** Sections, spacing and pitch are what
> you give it; nothing is sized, loaded or verified. Have the frame designed by a carpenter or a
> structural engineer. archlang-roof-frame is an independent community package. It is not part of
> ArchLang and is not reviewed by ArchLang's maintainers.

![Framing plan of the example house](https://raw.githubusercontent.com/gerontec/archlang-section/main/roof-frame/docs/framing-plan.png)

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

Lengths are along the slope, without the plumb and seat cuts at ridge and eaves.

## Use it

```sh
npm install archlang-roof-frame @chanmeng666/archlang
npx archlang-roof-frame plan.arch --config plan.roof-frame.json -o out/plan --png
```

```js
import { readFileSync } from "node:fs";
import { planFrame, nodeWorld, frameSvg, cutListCsv } from "archlang-roof-frame";

const frame = planFrame(readFileSync("plan.arch", "utf8"), config, { world: nodeWorld("plan.arch") });
frame.notes;    // [{ code, message }]
frame.members;  // ridge, rafter, rafter-cut, header
frameSvg(frame);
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
| `roof` | Index of the level's roof, when there is more than one across the ridge |

Until ArchLang has a roof window of its own, roof windows are given here.

## Limits

- A gable roof: two slopes and one straight ridge. The ridge may sit off centre and each
  slope may have its own pitch (an asymmetric gable, see `examples/haus_nord.roof-frame.json`).
  The eaves edges are the roof outline's edges, so an off-centre ridge gives two eaves heights.
  A roof outline that is not a rectangle is framed over its bounding box (with a warning). No hips, valleys,
  dormers, purlins or collar ties yet.
- Openings are rectangles in plan. A chimney is the bounding box of its `wall … chimney` ring.

## Example

The plan in [`../example/haus.arch`](../example/haus.arch) has a gable roof at 26° with its ridge
along y at x 4455. With [`examples/haus.roof-frame.json`](examples/haus.roof-frame.json) the
frame has 20 rafters a slope. The chimney cuts one rafter and is trimmed over two bays. The three
roof windows are 680 wide and each lies in one bay. `npm run example` writes it to `out/`.

The second house in the same plan (Haus Nord, roof on level 1) has an asymmetric gable: its ridge
lies 3230 east of the west face, so at 26° both sides the east slope is 7390 long in plan, the
west one 4350, and the eaves come out 3.6 m and 2.2 m below the ridge
([`examples/haus_nord.roof-frame.json`](examples/haus_nord.roof-frame.json)). The other house's
chimney stands on the same level but outside this roof and is left out.

![Framing plan of the asymmetric gable](https://raw.githubusercontent.com/gerontec/archlang-section/main/roof-frame/docs/framing-plan-asymmetric.png)

## License

MIT
