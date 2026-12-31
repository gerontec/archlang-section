# Release notes: archlang-roof

## 0.22.0 (2026-12-31)

- New: `archlang-roof compare ours.btlx theirs.btlx [-o changes.csv]` lists what a carpenter's program changed: timbers that are new, gone, or differ in
  section, length, place, slope, grade or processings. Timbers are known by where they lie, so renumbered, turned or moved files compare too.

## 0.21.0 (2026-12-31)

- New: a polygon roof with a valley can stand in the plan: `roof polygon …` with `# @roof edges=eave,verge,… pitch=45 eaves=100` beside it
  (ArchLang refuses a valley). The config then has no outline, edges, pitch or height.
- New: gable dormers written in the plan: `# @dormer down 4150 5850 ridge 3780 pitch 28 overhang 300 front 300` (ArchLang's own `dormer` is a shed
  dormer). The plan says where, `dormerFrame` in the config with which timbers.
- New: `dormers[].frame` builds a gable dormer as timbers that can be cut: a front frame on the wall plate, purlins that bear at both ends, valley
  boards on the main rafters, jack rafters with their skew cuts, studs of the cheeks; checked, in the cut list, the plan and the BTLx.
- New: `eavesBoarding.notch` lets the rafters in for the boards, `eavesBoarding.verge` boards the verges too; the weakened rafters are checked.
- New: `btlx.trimmers: "double"` writes trimming rafters as two rafters side by side, `btlx.supports` writes wall plates and the ridge beam's posts.
- New: `--btlx` also writes `<out>.timbers.json`, every timber as a closed body.
- Changed: both wall plates get the same section where the larger one does for both.

## 0.20.1 (2026-12-31)

**Posts under a ridge beam from 0.20.0 or earlier: check their length again.**

- Fixed: the height of posts under a ridge beam was reckoned with the beam's width asked for, not the width picked. A beam picked wider made its
  posts too long: by 21 mm at 240 instead of 160 and 28 degrees.
- Python package 0.20.1 ([PyPI](https://pypi.org/project/archlang-roof/)): runs npm 0.20.1.

## 0.20.0 (2026-12-31)

Gable roof: a purlin roof with wall plates and eaves boards, more of it read from the plan.

- New, gable roof: ridge line, pitch and roof windows (`roof_window`) come from the plan where its roof declares them; the config still comes first.
- New: `design.ridgeMaterial` may be a list, e.g. `["C24", "GL24c", "GL28c"]`: the first that carries the ridge beam and the purlins (solid
  timber up to `design.solidMaxDepth`, 280). GL24c and GL28c added to the timbers.
- New: `design.wallPlates` `{ spacing, width, material }` sizes the wall plates as beams on posts in the wall, with the cantilever past the gables.
- New: `eavesBoarding` `{ thickness, cover, profile }`: rows, metres, area and a check of the boards over the open eaves.
- Framing plan: a dormer's own roof with its valleys, where its `overhang` is given.
- Fixed: posts under a ridge beam the rafters are notched over (`btlx.ridgeJoint: "birdsmouth"`) came out too long by about the rafters' depth.
- Fixed: the BTLx names the timber grade the design used, no longer always GL24h for beams.
- New, purlins on posts: `design.purlinSize` `[width, depth]` and `design.postSize` (square) give the sections instead of
  having them picked; they are checked. Beside a drive-through the line moves out so that larger timbers leave it clear.
- Python package 0.20.0 ([PyPI](https://pypi.org/project/archlang-roof/)): runs npm 0.20.0.

## 0.19.0 (2026-12-26)

Polygon roof: the plan says more, the config less.

- New: `pitch`, `edges` and `eaves` left out of `polygonRoof` come from the plan's own roof when it declares its slopes
  (`ridge x|y pitch …` or `edges eave|verge … pitch …`), measured at the outline (`I_ROOF_PLAN`). What the config gives comes
  first; `W_ROOF_PLAN` names a pitch or eaves height that differs, and a roof whose slopes cannot be read (a single slope, an
  edge against a wall, eaves at different heights).
- **Changed:** without `pitch` such a plan's pitch is taken, not the one the attic rooms need; write `"pitch": "rooms"` for
  that. Without `edges` its gables are taken, not the simplest form; write `"edges": "auto"` for that.
- New, purlins on posts: two gates (2.40 m or wider) facing each other in opposite exterior walls are a drive-through. No post
  stands in it: along the ridge the purlins and their posts go along its sides, across the ridge a post stands on either
  side. `I_PASSAGE` gives its width and the clear height under the purlins, `W_PASSAGE` says when it is lower than the gates
  or `purlinAt` puts a purlin over it; `design.passages` in `frame.json`.
- Changed: posts on a building's lowest storey have `stands: "ground"` (`I_POST_ON_GROUND`: a footing each, not designed),
  no longer `"floor"`.
- Python package 0.19.0 ([PyPI](https://pypi.org/project/archlang-roof/)): runs npm 0.19.0; new `Roof.passages`. Fixed:
  `Roof.posts` raised an error on a polygon roof with purlins on posts; it now lists its posts.

## 0.18.1 (2026-12-26)

Head braces: joints that slip. **Barns designed with `braces` in 0.18.0 should be run again: their beams can come out too small.**

- Changed: `design.posts.braces` is also reckoned with joints that slip before they press, 2.5 mm each, then 100 kN/mm; the
  worst case counts. 0.18.0 took the braces as helping from the first load on. In `examples/barn` the middle purlins go from
  200/280 to 240/320, the ridge beam from 180/240 to 180/320. Without `braces` nothing changes.
- New key `braces.slip` (mm, default 2.5, 0 for none); `design.posts.slip` in `frame.json`, and `design.md` names it.
- The figures are the upper slip and the mean stiffness from tests on another brace joint, the *abgestirnter Zapfen*
  ([H. Koch, Universität Kassel 2011](https://d-nb.info/1018055118/34)): a guide for the notched joints here, not a proof.
- Python package 0.18.1 ([PyPI](https://pypi.org/project/archlang-roof/)): runs npm 0.18.1 (0.17.0 and 0.18.0 had none of their own);
  new `Roof.posts`, the posts and head braces per beam.

## 0.18.0 (2026-12-26)

Gable roof: big barns with a flat purlin roof (about 20°).

- `design.posts`: the posts under the ridge beam and the purlins are sized (buckling, the beam's bearing on them), their heights
  from the wall plate and the pitch. `braces` adds head braces (*Kopfbänder*): beam, posts and braces reckoned as one plane
  frame in which braces press but never pull; braces checked for buckling and their front notches. The beams get smaller.
  (Too small where the brace joints slip: see 0.18.1.)
- New drawing `<prefix>.posts.svg`; posts and braces in the framing plan, the cut list and `design.md`. Not in the BTLx.
- `W_WIND_UPLIFT` with `design.posts` on roofs below 25°: wind is still not reckoned.
- Example `examples/barn`: 14 × 30 m, 20°, overhang 1.5 m.
- Fixed: a beam longer than its stock length could be jointed over the last support before its end, which left a piece on one support and
  stopped with an error. Joints now leave every piece two supports.
- Fixed: purlins are sorted behind the ridge beam in the cut list; `W_DESIGN_PURLIN` names the purlin's own material.
- Python package: 0.16.4 still fetches npm 0.16.4 by itself. With `npm install -g archlang-roof@0.18.0` it runs this version; the
  drawing is `files["posts.svg"]`.

## 0.17.0 (2026-12-25)

Polygon roof: less to type in, more read from the plan. A plan, the ridge height and the snow data are now enough.

- `outline` may be left out without a `roof polygon` in the plan: the storey's closed exterior wall and the overhang give it
  (`I_OUTLINE_WALLS`).
- `pitch` may be left out: the attic rooms set it, as with `"rooms"`.
- Changed: without `design.overhang` the overhang is measured from the outline to the walls (`I_OVERHANG`) instead of taken as
  500 mm; loads and sections can differ where it is not 500. A given one that does not fit the walls gives `W_OVERHANG`.
- Fixed: with `"pitch": "rooms"` a plan that does not compile is reported as such, not as one without habitable rooms.

## 0.16.4 (2026-12-25)

- Changed: a ridge height given by the planner comes first. With both `ridgeHeight` and `eaves` the eaves line now follows
  from the ridge, and `W_RIDGE_HEIGHT` names the `eaves` it overrules; 0.16.3 kept `eaves` and only warned.
- Python package 0.16.4 ([PyPI](https://pypi.org/project/archlang-roof/)): runs npm 0.16.4; new `Roof.headroom`, the clear
  height at the edges of the attic rooms.

## 0.16.3 (2026-12-25)

- Polygon roof: `ridgeHeight`, the highest ridge as measured above the storey's floor. The eaves' height follows from it; if
  `eaves` is given too, `W_RIDGE_HEIGHT` says when the two do not fit together, so an assumed eaves height no longer
  passes unnoticed. `I_HEIGHTS` lists the eaves line and every ridge.
- Polygon roof: `"pitch": "rooms"`. The attic rooms set the pitch, as a carpenter would: just steep enough to stand at their
  edges (`headroom`, default 1950 mm, assumed). `I_HEADROOM` always names the clear height at each attic room's lowest edge.
- The framing plan says what its heights count from (the floor of which storey, or the eaves).
- Fixed: a short rafter stub between a chimney and a valley was left hanging on a header past its trimmer.

## 0.16.2 (2026-12-25)

- The framing plan of the polygon roof shows the bearing walls below as dashed hidden edges, taken from the plan (the roof's
  storey and the one below it), and marks where purlins and ridge beams lie on them. `walls` in `<prefix>.frame.json`
  holds the walls.

## 0.16.1 (2026-12-25)

- The framing plans (SVG) of the polygon and the lean-to roof are labelled in English, with decimal points; they were in
  German up to 0.16.0.
- Release notes in English only.
- Python package 0.16.1 ([PyPI](https://pypi.org/project/archlang-roof/)): runs npm 0.16.1; new `mesh=` and `simple=`
  arguments, `Roof.load_delta`, and the same on the command line. Needs Node.js 20 or later, as the npm package does.

## 0.16.0 (2026-12-25)

Everything here concerns the **polygon roof** (`polygonRoof`); gable and lean-to roofs
are reckoned as before.

### Changed: this can alter your results

- **The old way of building is now the default.** With a `design` block and no `design.frame` (or `"auto"`), the tool
  frames the roof with slender solid purlins on posts, collar ties and struts, as before glulam. Up to 0.15.0 it drew
  glulam ridge beams. To keep those, set `"design": { "frame": "ridge" }`.
- Without a `design` block nothing changes: ridge beams with the sections given.

### New

- **Purlins on posts** (`design.frame: "simple"`, CLI `--simple`): purlins, posts, hips, valleys and rafters sized in C24.
  Purlins and posts line up with the attic's partitions where the plan has them. The rules follow the carpentry manual
  TM 5-460 (1960):
  - a collar tie on every pair of opposed rafters, checked in tension; rafters with none opposite get their own
    stronger section
  - headers and trimmers round openings always at least doubled
  - floor beams under the posts taken from bearing wall to bearing wall, along the rafters
  - purlins longer than `stockLength` (default 8000 mm, assumed) spliced over a post or wall
  - further settings: `postSpacing`, `purlinAt`
- **Both ways reckoned, with the difference of the load points.** Whichever frame is drawn, the tool also reckons the other
  one. `design.delta` in `<prefix>.frame.json` and the new `<prefix>.delta.csv` hold every load point and the sums per
  gable, inside, overhang and eaves; the note `I_LOAD_DELTA` sums it up. An example is under the 3D view of
  [House 3](https://gerontec.github.io/archlang-houses/house-3/) ("Remove roof covering").
- **A pitch per eave**: `pitch` may be a list, one value per edge; snow and dead load follow each slope.
- **`"ridges": "level"`** brings every ridge to one height by steepening the narrower wings.
- **`--mesh`** writes the roof as one closed solid for a 3D view (`<prefix>.roof.obj`, `mesh` in the JSON).
- The largest point loads are labelled in kN on the framing plan; members that end at one place count as one point.

### Fixed

- Overlapping faces over collinear eaves (T and U outlines), and the main ridge of a T counted twice.
- The feet of hip and valley rafters are looked up where they cross the wall, not at the tip of the eaves.

### Known gaps

- The clearance to a chimney is checked for rafters, headers and trimmers, not yet for purlins.
- Not checked: the floor beams under the posts, the nailing of the collar ties, the struts, wind.

As always a preliminary design, not a structural proof.

## 0.15.0 (2026-12-24)

- Polygon roof: hips and valleys over an orthogonal outline, `edges: "auto"`, openings with headers and trimmers.
- Its preliminary design, with supports and the masonry below read from the plan, and the largest point loads.
- Parameter reference in English and German.

Older versions: see the [commits](https://github.com/gerontec/archlang-section/commits/main/roof).
