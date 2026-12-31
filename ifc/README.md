# IFC for ArchLang

**English** · [Deutsch](README.de.md)

Writes an ArchLang plan as IFC4 and reads IFC files (2x3 and 4) back: the building as an `.arch` draft, the building services as a list. Checks where pipes go through walls and floors.

```sh
npm install -g archlang-ifc
pip install ifcopenshell shapely numpy

archlang-ifc export house.arch -o house.ifc   # hand the plan out
archlang-ifc import plumber.ifc --services plumber.jsonl   # read a planner's work back
archlang-ifc check house.arch plumber.jsonl --min-fall 2   # check crossings and fall
archlang-ifc services house.arch plumber.jsonl -o draft.ifc   # a pipe list as an IFC discipline model
archlang-ifc import architect.ifc -o draft.arch   # someone else's building as a draft
archlang-ifc import any.ifc --report   # only count what is inside
```

The tools are Python (IfcOpenShell) and Node (ArchLang); the npm package brings one command for both.

From a checkout of the repository, run the `.py` files directly instead: `arch2ifc.py` (export), `ifc2arch.py` (import), `services2ifc.py` (services), `check_services.py` (check). Another Python, for example from a virtual environment: `ARCHLANG_PYTHON=/path/to/venv/bin/python`.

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

Two companion standards from buildingSMART belong to the workflow but are **not built in yet**: **BCF** carries questions about an element together with the camera view, and **IDS** states in checkable form what a delivery must contain.

## Feedback: how the planners' work comes back

**The rule:** everyone changes only their own model. The architect hands out the plan, the planner returns a **discipline model**. Nobody writes into anybody else's file.

**It is discussed in 3D.** Whether a pipe runs through a beam cannot be seen on a floor plan, let alone on a riser diagram. Because all models share one origin, they can be laid over each other in an IFC viewer, showing the whole house with every trade.

```
 house.arch ──arch2ifc──▶ house.ifc ─────────▶ planner
     ▲                       │                 works in their own software
     │                       ▼                       │
     │               3D: all models    ◀── plumber.ifc (their trade only)
     │                  overlaid                     │
     │                       │                   ifc2arch
     │                       ▼                       ▼
     └── architect ◀──── decision ◀────────── plumber.jsonl
         changes plan    structure, timber     (pipes, requests)
```

| Step | Who | What | State |
|---|---|---|---|
| 1. Hand out | architect | `house.ifc` from the plan, as a reference | ✅ |
| 2. Plan | planner | in their own software; origin and storeys stay | their software |
| 3. Return | planner | `plumber.ifc`: only their own elements in 3D, with provisions for voids (`ProvisionForVoid`) | their software |
| 4. Look | everyone | the models overlaid in 3D | any IFC viewer that loads several models |
| 5. Read in | architect | pipes and requests as a list, measured in plan coordinates | ✅ |
| 6. Check | program | pipe against wall and floor, missing voids, fall | ✅ |
| 7. Decide | structure, timber | approve or reject each request, answer by BCF | planned |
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

Not checked: pipe against pipe, furniture, stairs, beams and columns. **A beam that is not in the plan is not found.**

### One line of the list

```json
{"id":"AW-1","type":"pipe","ifc_class":"IfcPipeSegment","level":0,"system":"Waste water","from":[1000,2000,500],"to":[1000,-1000,440],"length":3000.6,"diameter":110,"guid":"…"}
```

Millimetres in ArchLang's plan coordinates (y points down), heights above the storey's floor. Fittings, devices and void requests (`void_request`) are given as a box, `min` and `max`.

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

Covers the round trip (wall areas, openings with their swing, rooms), wall volume, the IFC schema, stable identifiers, reading a plumbing model in IFC 2x3 and IFC4, the way list → IFC → list, and the check of crossings. The module has not been tried with planners' own software yet.

An independent package, not part of ArchLang. It checks no compliance with any code or standard and replaces no planner. MIT licence.
