# archlang-section

Rudimentary building sections (Schnitte) for [ArchLang](https://github.com/ChanMeng666/archlang) floor plans.

ArchLang (1.60 as pinned here) draws floor plans only — heights are a datum that "draws nothing", and sections/elevations
are planned upstream for a later `archlang3d` package. Until then this tool reads what ArchLang itself
exports (Plan JSON per storey and `describe --json`) and draws a vertical section along an axis-aligned
cut line as **SVG, PNG and DXF**. The ArchLang package is not modified.

![Schnitt A-A of the demo plan](example/demo_schnitt_A.png)

`example/haus.arch` is a real three-storey plan (Keller/EG/OG, identical floor plan) whose slab build-ups are not measured yet, so its sections show the red TODO slabs.

## Install

```sh
git clone https://github.com/gerontec/archlang-section && cd archlang-section
npm install                      # ArchLang (@chanmeng666/archlang)
pip install --user ezdxf cairosvg
```

`example/haus.arch` uses `site { datum … terrain { … } }`, which is on ArchLang `main` but not yet
in the npm release 1.74.1 (until the next release, `lint` there stops at `datum`). Build `main`
and install it without touching `package.json`:

```sh
git clone https://github.com/ChanMeng666/archlang && cd archlang && npm ci && npm run build && npm pack
cd ../archlang-section && npm install --no-save ../archlang/chanmeng666-archlang-*.tgz
```

## Use

```sh
./arch_section.py example/haus.arch            # all @section lines
./arch_section.py plan.arch --section A -o out/ --scale 50 --no-dxf
# demo.arch and haus_winders.arch use `landing … winders <n>` (ArchLang 1.60 or later, as pinned):
./arch_section.py example/demo.arch
# a local build instead of the pinned package:
ARCHLANG_CLI=/path/to/archlang/dist/cli.js ./arch_section.py example/demo.arch
```

Output: `<plan>_schnitt_<name>.svg|png|dxf` next to the plan (or in `-o`). The SVG is to scale (default 1:50).
Set `ARCHLANG_DIR` to use an ArchLang install in another directory.

Every section sheet carries a footer with the command that made it (absolute paths);
`--footer TEXT` replaces the command, `--no-footer` drops the line.

### Export every sheet at once

```sh
./arch_export.py example/haus.arch -o ~/Dokumente/Plan/archlang
```

Writes the plan copy, the floor plans of every level (`<plan>_arch.L<n>.svg|png|pdf|dxf`,
ArchLang `compile`) and all sections. Each SVG/PNG/PDF sheet gets a footer at the bottom:
`created by: <this command>   →   <sheet file>`, so a printout says how to rebuild it
(stamped onto ArchLang's output afterwards; the npm package is untouched; DXF has no sheet,
no footer). Needs Pillow, pypdf and reportlab besides the section requirements.

## Directives

Section data lives in **comments** of the `.arch` file, so ArchLang still compiles it unchanged:

| Directive | Meaning |
|---|---|
| `# @section A x=4300 look east` | cut along x = 4300 mm, looking east (`x=` needs east/west, `y=` north/south) |
| `# @floor 0 Fliesen:15 Estrich:65 Trittschall:30 Stahlbeton:180 Putz:15` | floor build-up **on** level 0, top → bottom, mm; quote names with spaces: `"Holzbalken mit Daemmung":200` |
| `# @floor -1 …` / `# @floor <top+1> …` | lowest level = ground slab; one above the top storey = top ceiling |
| `# @ground -300` | terrain line, mm relative to the datum |
| `# @datum 0` | level whose finished floor is ±0,00 (default 0) |
| `# @stairwell closed` | keep the slab above a cut stair (default: open) |
| `# @stair tr goings 9 1` | goings per flight of stair `tr` (default: shared by run); risers = goings + winders + 1 |

A level without `@floor` gets an assumed 250 mm slab, drawn red and marked TODO.

## What it draws

* walls cut by the line, thickness from `walls from rooms` (exterior / partition / `between … thickness`)
* doors as gaps with lintel, windows with sill, head and glazing (`sill` / `head` from the plan)
* slabs layer by layer, hatched by material keyword (Beton, Estrich, Dämmung, Holz, Putz, …)
* level marks OK FFB (finished floor) and OK RFB (top of the first structural layer), ±0,00 at the datum
* clear height (LH) per room, overall dimension, terrain line
* stairs, constructed as a draftsman does it in 2D:
  * **every riser the same height**: the storey height in risers of at most 180 mm (2660 mm → 15 × 177)
  * every tread an area in plan: rectangles in a flight, on a quarter-turn landing with
    `winders <n>` the winder fan of ArchLang (equal angles θ = k·90°/n from the inner corner, so a tread
    edge meets the far side at W·tan θ, then W·cot θ)
  * **cut**: each tread area on the cut line, from its soffit to its tread, hatched as concrete with
    wide edges; the winders come out with their real, unequal goings and a curved soffit
  * **view**: the stair behind the cut plane, edges facing the viewer only, hidden edges removed
    (thin lines); the part in front of the cut is left out
  * goings: winders as planned, a level landing one, the flights share the rest by run, or as
    written with `# @stair <id> goings 9 1` (one count per flight)
  * `winders` needs ArchLang 1.60 or later (released; see `example/haus_winders.arch`,
    `example/poc_winders.png`); a local build runs with `ARCHLANG_CLI=/path/to/archlang/dist/cli.js`

Storey height (finished floor to finished floor) comes from ArchLang's `level … height`; clear height is
storey height minus the `@floor` build-up of the level above.

## Quarter-turn stair on its own

`stair_quarter_turn.py` draws one quarter-turn stair from storey height, riser count, stair width and
the two run lengths: plan with walking line, developments of the walking line and of the inner
stringer, and sections A (looking east) and B (looking south) at 1:50. All risers are equal, all goings
on the walking line are equal, and the treads are tapered gradually over the winding zone
(inner stringer τ(σ) = σ − π·w/2 · (3u² − 2u³)). Defaults are the house in `example/haus.arch`.

```sh
./stair_quarter_turn.py --height 2660 --width 1000 --run1 2700 --run2 560 --straight 9 -o treppe
```

## Outside cellar stair

`outside_stair.py` constructs a straight cellar stair outside the house with its sunken forecourt and retaining wall.
Flight, paving and wall are drawn in the plan; the heights come from

```
# @stair ka outside ground=-1530 rim=-1400 goings=5 pit=kat wall=kaw
```

(`ground` = terrain at the head of the flight, `rim` = highest terrain along the wall, mm relative to the datum). It
computes risers, going and `2h + a`, draws a section along the flight and one across the forecourt, and writes the solids
for a 3D model (`--json`). In the building sections such a stair climbs to the ground, not to the next floor.

```sh
./outside_stair.py plan.arch --stair ka -o out/ --json stairs.json
```

## Stair check before drawing

`arch_export.py` first runs `stair_check.py plan.arch`, which puts every quarter-turn stair with
`winders` through the construction of `stair_quarter_turn.py`: storey height, flight width, both
runs and the riser count come from the plan (`describe --json`, `# @stair goings`, else risers of
at most 180 mm). numpy computes the variants from 3 to 6 tapered steps, with run 2 as drawn and
with run 2 = 0 (the winding ends at the stair eye, the arrival floor is the last tread), and
prints riser/going, 2h + a, the winding zone over its minimum, the smallest inner going and the
largest outer going; the authored variant is marked `*`. Complaints (zone too short, inner going
under 100 mm, 2h + a outside 590 to 650) are advisory; `--strict` turns them into exit 1.

```sh
./stair_check.py example/haus_winders.arch --min-winders 3 --max-winders 6 --inner-min 100
```

## Rough structural check (statik.py)

`statik.py` is a back-of-the-envelope check (in German) for a ridge beam carried by gable walls and
intermediate posts, written to understand orders of magnitude before talking to a structural engineer.
**It is not a structural proof.** It computes the ground snow load by zone and altitude (DIN EN 1991-1-3/NA),
the roof's dead load, the post reactions of the ridge beam as a continuous beam, punching of the slab
under the post (EC2, no shear reinforcement), cross-grain compression in the beam at the post head, and
the bearing pressure on two hall walls. Wind, drifts, roof windows, PV, slab bending and post buckling
are not included.

```
./statik.py --selftest
./statik.py --hoehe 680 --breite 9.19 --laenge 13.0 --stuetzen-pos 5.835 8.845 \
            --sparren-b 0.10 --sparren-h 0.20 --sparren-abstand 0.78 --wand1 0.13 --wand2 0.28
./statik.py --help
```

## Limits

Only what the cut plane hits — nothing behind it is projected except the cut stair, no roofs, axis-aligned cuts only,
rooms/walls from `walls from rooms` (authored `wall` statements are not read),
and the cut line is not drawn in the floor plan (ArchLang has no element for it).

## IFC export and import

[ifc/](ifc/README.md) ([deutsch](ifc/README.de.md)) writes a plan as IFC4, reads IFC files back (the building as an .arch draft, pipes and void requests as a list) and checks where pipes go through walls and floors.

## Blender scene

[blender/](blender/README.md): the example house in Blender on a survey plus the public
DGM1 of the Bavarian survey office (CC BY 4.0), with contours and a stream derived from it.

## License

MIT, see [LICENSE](LICENSE). ArchLang itself is a separate project under its own license.
