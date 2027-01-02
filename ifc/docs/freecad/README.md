# To FreeCAD and back

`run.sh` exports ArchLang's example `two-storey.arch`, reads it in FreeCAD, draws two waste pipes there, exports them as their own IFC4 file and checks that file against the plan. Tried with FreeCAD 26.3, without a window.

![FreeCAD with the exported house and the two pipes drawn in FreeCAD, in red](two-storey.png)

## A real bathroom

[house.ifc](bathroom/house.ifc) and [services.ifc](bathroom/services.ifc): a house and the services of its ground-floor bathroom, both written by archlang-ifc: waste pipes (red), one floor heating circuit (orange), WC, cistern, shower channel and void requests (blue). Opened together in FreeCAD; the other rooms and storeys are hidden, and the colours are added.

![FreeCAD with the bathroom, its waste pipes and floor heating](bathroom/freecad.png)

It is a draft, not a planner's design. Some positions and heights are estimated; the notes on the elements say which. Names are in German.

The pictures: `DIR=out freecad show_two_storey.py` after `run.sh`, and `HOUSE=house.ifc SERVICES=services.ifc SHOT=picture.png freecad show.py` in `bathroom/`.
