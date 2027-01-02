# IFC for ArchLang

**English** · [Deutsch](README.de.md)

Writes an ArchLang plan as IFC4 and reads IFC files (2x3 and 4) back: the building as an `.arch` draft, the building services as a list. Checks where pipes go through walls and floors.

> archlang-ifc is an independent community package. It is not part of ArchLang and is not reviewed by ArchLang's maintainers. It checks no compliance with any code or standard.

![A two-storey house exported as IFC4 and opened in Bonsai: the whole house, the ground floor and the first floor.](https://raw.githubusercontent.com/gerontec/archlang-section/main/ifc/docs/two-storey.png)

*ArchLang's example [two-storey.arch](https://github.com/ChanMeng666/archlang/blob/main/examples/two-storey.arch), written by `archlang-ifc export two-storey.arch -o two-storey.ifc`, opened in Bonsai (Blender). The colours are added for the picture; the file carries none.*

```sh
npm install -g archlang-ifc
pip install ifcopenshell shapely numpy

archlang-ifc export house.arch -o house.ifc   # hand the plan out
archlang-ifc import plumber.ifc --services plumber.jsonl   # read a planner's work back
archlang-ifc check house.arch plumber.jsonl --min-fall 2   # check crossings and fall
archlang-ifc ask house.arch plumber.jsonl -o requests.bcf   # void requests for structure and timber to decide
archlang-ifc check house.arch plumber.jsonl --answers answered.bcf   # with their decisions
archlang-ifc services house.arch plumber.jsonl -o draft.ifc   # a pipe list as an IFC discipline model
archlang-ifc mep house.arch -o draft.jsonl   # the plumbing archlang-mep designs, as such a list
archlang-ifc import architect.ifc -o draft.arch   # someone else's building as a draft
archlang-ifc import any.ifc --report   # only count what is inside
```

The tools are Python (IfcOpenShell) and Node (ArchLang); the npm package brings one command for both.

From a checkout of the repository, run the `.py` files directly instead: `arch2ifc.py` (export), `ifc2arch.py` (import), `services2ifc.py` (services), `check_services.py` (check), `ask.py` (ask). Another Python, for example from a virtual environment: `ARCHLANG_PYTHON=/path/to/venv/bin/python`.

Messages in English or German: `--lang en|de`, otherwise from the system language.

## Why

A single house can easily have seven offices working on it: architecture, heating/ventilation/plumbing, electrics, structure, timber construction, interior, lighting. Each has its own software, and everything has to come together at the structural engineer and the timber builder. Often all that arrives there is a riser diagram, from which somebody has to make real pipes.

There will not be one program for all of them. What is needed is a common language between the programs, and it exists: IFC. So this module does not invent another format; it connects ArchLang to the one in use.

## The standard

**IFC** (Industry Foundation Classes) is the open, vendor-neutral data model for buildings, maintained by [buildingSMART](https://technical.buildingsmart.org/standards/ifc/) and standardised as **ISO 16739-1**.

| | |
|---|---|
| IFC 2x3 | older, still widespread: read |
| **IFC4** (ISO 16739-1:2018) | read and **written** |
| IFC 4.3 (ISO 16739-1:2024) | mainly adds transport and infrastructure: not tested |
| IFC5 | in development |

An IFC file holds building elements, not lines: a wall knows that it is a wall, which storey it stands in and which opening sits in it. Every element has a globally unique identifier, the `GlobalId`. The file is text according to ISO 10303-21 (STEP).

Two companion standards from buildingSMART belong to the workflow. **BCF** carries questions about an element together with the camera view: 2.1 is written, 2.1 and 3.0 are read. **IDS** states in checkable form what a delivery must contain; it is **not built in yet**.

## Feedback: how the planners' work comes back

**The rule:** everyone changes only their own model. The architect hands out the plan, the planner returns a **discipline model**. Nobody writes into anybody else's file.

**It is discussed in 3D.** Whether a pipe runs through a beam cannot be seen on a floor plan, let alone on a riser diagram. Because all models share one origin, they can be laid over each other in an IFC viewer, showing the whole house with every trade.

![The architect exports house.arch as house.ifc; planners return their own trade as IFC; all models are overlaid in 3D and every crossing is checked; structure and timber decide; the architect changes the plan.](https://raw.githubusercontent.com/gerontec/archlang-section/main/ifc/docs/concept.svg)

| Step | Who | What | State |
|---|---|---|---|
| 1. Hand out | architect | `house.ifc` from the plan, as a reference | ✅ |
| 2. Plan | planner | in their own software; origin and storeys stay | their software |
| 3. Return | planner | `plumber.ifc`: only their own elements in 3D, with provisions for voids (`ProvisionForVoid`) | their software |
| 4. Look | everyone | the models overlaid in 3D | any IFC viewer that loads several models |
| 5. Read in | architect | pipes and requests as a list, measured in plan coordinates | ✅ |
| 6. Check | program | pipe against wall and floor, missing voids, fall | ✅ |
| 7. Decide | structure, timber | approve or reject each request in the BCF file | ✅ question and answer |
| 8. Next round | architect | change the plan, hand it out again | ✅ identifiers stay |

**Why step 8 matters:** the `GlobalId` is made from the plan's name, the storey and the element's id. The same wall keeps it in every issue, so the planner's program can tell what is new, changed or gone. For that, walls and doors need an `id=` of their own in the plan; names given automatically can shift. The plan's name must stay the same too.

**What 3D does not replace:** IFC does not turn a riser diagram into pipes. The planner has to route them in space and deliver them as 3D bodies. Without bodies there is nothing to read, and the program says so.

### What the check says

```
Sink      wall kz            at [7052, 5650, 485]   requested (D1)
Stack     floor of level 0   at [3750, 5750, 0]     open (hole)
OldPipe   wall aw            at [750, 5296, 2244]   existing pipe
Shower    wall t1            at [3521, 7800, 2300]  MISSING
```

*Open*: the plan already has an opening there. *Requested*: the planner proposed the void; nothing is decided yet. *Existing*: the pipe is already in place (`"status": "existing"`). *MISSING*: a pipe through the wall without a request; the program then ends with exit code 1. Walls of category `prewall` (or `vorwand`) are made for pipes and do not count.

Pipes that overlap without being joined are reported as a *CLASH*, also with exit code 1. Pipes that meet end to end, or end on another pipe, count as joined, whatever their system: a hot pipe drawn into a cold one is not found. Insulation is not considered.

Not checked: furniture, stairs, beams and columns. **A beam that is not in the plan is not found.**

### Who decides, and how the answer comes back

`ask` writes a [BCF](https://technical.buildingsmart.org/standards/bcf/) file with one topic per void request. Load it beside the IFC files in a program that reads BCF: each topic brings a camera in front of the crossing and selects the pipe, the request and the wall or floor. A pipe without a request becomes a topic too, for its planner.

Whoever decides sets the topic's status to `Approved` or `Rejected`. If the program has neither, a comment of just that word does. Then the check knows:

```
$ archlang-ifc check house.arch plumber.jsonl --answers answered.bcf
Sink      wall kz            at [7052, 5650, 485]   approved (D1); Engineer 2026-02-03; only with a sleeve
Shower    wall t1            at [3521, 7800, 2300]  REJECTED (D3); Engineer 2026-02-03; beam above
```

- **Nothing is approved by accident.** `Closed` or "approved if moved" is no decision. If status and comment disagree, the request stays open.
- **An approval covers this box only.** If the planner moves or resizes the request, it has to be asked again; the check says that the old answer no longer fits.
- **Several offices:** give all their files to `--answers`. One rejection rejects; an approval needs every file that asks about the void.
- `ask ... --answers answered.bcf` leaves out what is decided already.
- The program does not check who answered. The name in the file is what the other program wrote there.
- The approved void still has to be drawn in the plan by the architect; after that the crossing is *open*.

### One line of the list

```json
{"id":"AW-1","type":"pipe","ifc_class":"IfcPipeSegment","level":0,"system":"Waste water","from":[1000,2000,500],"to":[1000,-1000,440],"length":3000.6,"diameter":110,"guid":"…"}
```

Millimetres in ArchLang's plan coordinates (y points down), heights above the storey's floor. Fittings, devices and void requests (`void_request`) are given as a box, `min` and `max`. Optional: `system_type` (IFC's name of the medium, such as `SEWAGE`, `DOMESTICCOLDWATER`), and for devices `ifc_class` and `predefined`.

A pipe bent out of one length, such as a floor heating loop, has `points` (three or more) instead of `from` and `to`. It becomes one `IfcPipeSegment` (`FLEXIBLESEGMENT`) with its length and without fittings at the bends.

### Fittings and connections

Where pipes of one system meet, `services` writes an `IfcPipeFitting` (`BEND`, `JUNCTION` or `TRANSITION`) and connects the ports, so that another program can follow the run. The fitting's body is a ball that marks the joint; it is not a product with real dimensions. A list that already contains fittings, such as one read from a planner's IFC file, gets no others.

### Plumbing from archlang-mep

[archlang-mep](https://github.com/bytesCaleb/archlang-mep) designs services on a plan, in 2D. `archlang-ifc mep` turns its plumbing into a list with heights, which `services` and `check` then take. It has to be installed as well: `npm install archlang-mep`.

- Taken from its design: routes, sizes, falls, drain depths and outlet heights.
- **Assumed here, and noted on each piece:** the layers in the ceiling, the water main 450 mm deep, the ground 150 mm below the floor (`--ground`). Diameters are nominal sizes.
- Left out and reported: water heater, vents, sewer connection, and drains its rule set does not size. In the example plan only `nz` sizes them.
- One storey at a time (`--level`), plumbing only, no electrical services.

## What is carried

| ArchLang | IFC | back to `.arch` |
|---|---|---|
| wall | one `IfcWall` per straight segment, with axis and layer | ✅ straight walls, corners joined again |
| door, window, opening | `IfcOpeningElement` with `IfcDoor` / `IfcWindow`, swing and heights | ✅ |
| room | `IfcSpace` with net area | ✅ |
| column | `IfcColumn` | ✅ as a rectangle |
| `load_bearing` | `Pset_WallCommon.LoadBearing` | ✅ |
| chimney, slab, stair, roof, furniture, railing, terrain | the matching class with a 3D body | no, reported |

Please note:

- **Slab thicknesses are assumed** (archlang-3d's default), because the plan states none. A roof is written only if the plan has one.
- `LoadBearing` is the author's note, not a structural proof. Without the note the property is left out rather than claiming "not load-bearing".
- A building read from IFC is a **draft to check**. What does not fit is reported by class and count.
- Survey coordinates are moved to the origin when a building is read; the offset is in the head of the `.arch`. The services list is not moved.

## Test

```sh
python3 -m unittest discover -s tests
```

Covers the round trip (wall areas, openings with their swing, rooms), wall volume, the IFC schema, stable identifiers, reading a plumbing model in IFC 2x3 and IFC4, the way list → IFC → list, the check of crossings, fittings with their connections, clashes, the example plan of archlang-mep, and BCF questions and answers. The BCF files were also checked against the official 2.1 schemas and read with an independent library. The module has not been tried with planners' own software yet.

An independent package, not part of ArchLang and not reviewed by ArchLang's maintainers. It checks no compliance with any code or standard and replaces no planner. MIT licence.
