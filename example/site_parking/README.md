# Site plan: parking bays, aisle and utility trench

A real WEG division plan (Aufteilungsplan) for a three-house lot. The plan shows 34 open parking bays, a
border garage, the shared driving aisle and a planned utility trench from the garage to one house. It
tests two features on ArchLang `main` (2026-12-12, 1.73.0 + main at 561f8719e, not yet published):

- `route ... service` with `show route service` (ChanMeng666/archlang#1382, PR #1465): the trench, 9,73 m
- `schedule outdoor` grouped by `zone` (ChanMeng666/archlang#1383, PR #1464): one zone per owner unit,
  plus the aisle as common property (Gemeinschaftseigentum)

All words on the sheet are English (ArchLang defaults, labels translated from the German original).

Frame: x = s, measured along the south boundary from its west end. y = -t, where t is measured
perpendicular to the boundary into the lot. Both are in mm. ArchLang's y axis points down the page,
so y = -t gives `north up` with east on the right, as on a map. The trench therefore runs
(60900,-9000) (60900,-13500) (57400,-13500) (57400,-15230): the points from #1382 with y negated.
(A first version used y = t with `north down`, which drew the site mirrored.)

The `.arch` file is generated from the project's Python sheet (matplotlib/ezdxf, kept private), so
both sheets share one geometry. Rendered with

    node archlang/dist/cli.js compile Baltenstr6_6a_6b_parking.arch -f svg|pdf|png|dxf

The author of ArchLang may use this plan (source and renderings), for example as a test case or an example.
