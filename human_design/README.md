# Human design vs. optimizer: underfloor heating, ground floor of `example/haus.arch`

Seven heating circuits (Heizkreise) were laid on site on 2026-12-16 from a hand-made plan
(`# @fbh … via=… entry=…` in `example/haus.arch`). The photos show the result; the plans
below compare the hand-made routes with two solvers in this repository.

## On site (2026-12-16)

| | |
|---|---|
| ![](foto1.jpg) | **foto1** - the manifold (bottom) seen from the Stube: its spiral at the top, the bundle of the other six pairs labelled on the board (Wohnen W, Wohnen O, Zimmer SO, Schlafen, Bad) |
| ![](foto2.jpg) | **foto2** - Zimmer SO: four pipes come through the west wall mid-height (its two circuits), four run on along the wall foot (bedroom and bath) |
| ![](foto3.jpg) | **foto3** - living room at the window: spiral, and the parallel bundle towards opening D1 |
| ![](foto4.jpg) | **foto4** - living room at the partition to Zimmer SO, the pipes passing the wall (D1) |
| ![](foto5.jpg) | **foto5** - Zimmer SO, transit at the wall foot labelled "Schlafen, Schlafen, Bad, Bad" |
| ![](foto6.jpg) | **foto6** - Zimmer SO east wall: four pipes to D2 into the bedroom |
| ![](foto7.jpg) | **foto7** - bedroom: bifilar spiral; at the top two pipes run on to the bath (D3) |

The installer followed the plan closely: same manifold, same openings D1-D3, same order of rooms,
bifilar spirals everywhere. The only visible deviation: the four pipes for Zimmer SO come through
the wall on their own instead of in the shared opening D1.

## Hand vs. `optimizer.py` (v1) vs. `optimizer2.py` (v2)

![hand | v1 | v2](vergleich_hand_v1_v2.png)

*left: the hand-made plan (= what was laid) · middle: v1, same openings, routes by the solver ·
right: v2, the solver places the openings itself (O1-O4)*

| | given | connection pipes | pipe total | transit through rooms mostly off | circuit lengths |
|---|---|---:|---:|---:|---:|
| hand-made (laid) | everything | 106 m | 544 m | 20 m | 59-93 m |
| v1 `optimizer.py` | manifold + openings D1-D3 + archway | 97 m | 536 m | 20 m | 58-93 m |
| v2 `optimizer2.py` | manifold + archway; openings free | 72 m | 538 m | 18 m | 65-94 m |
| lower bound | each circuit alone, no lanes | 85 m | | | |

(The lower bound holds for the openings D1-D3; v2 is below it because it moves the openings.)

**v1** routes on a 50 mm grid by Dijkstra over (cell, heading): corners, runs through the open
room, under furniture and through rooms that are mostly off (`mode="aus"`, `"selten an"`) cost
extra; every pair then blocks a 130 mm lane. It lands almost exactly on the human routes: with
the openings fixed, the human plan was already close to optimal (9 m of 540 m).

**v2** adds a recursive branch-and-bound over the tree of openings (which wall, where; a new
opening costs 3 m of pair route, an existing archway nothing), 177 000 nodes in 2 s, and then
lets v1 route through them. It cuts the connection pipes by a third, mainly with a new opening
O1 (740 mm, 12 pipes) right below the manifold instead of the detour through the archway, and
O2 at the north end of the living room / Zimmer SO wall instead of mid-wall. Its total pipe is no
shorter, because the spirals get a little longer where the routes enter differently.

What the solvers do **not** see: which walls may be opened (O1 cuts a 740 mm slot into the wall
Stube | living room), cost of core drilling vs. pipe, and the people laying it. On this house the
openings were already drilled; v2 is for the next storey.

## Run

`<base>` is the level's export without extension (arch_export.py writes it, e.g. `haus_arch.L0`):

```
python3 optimizer.py  example/haus.arch <base>      # v1: openings given
python3 optimizer2.py example/haus.arch <base>      # v2: openings chosen by the solver
```
