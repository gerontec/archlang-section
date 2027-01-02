"""FreeCAD as the planner: two waste pipes as their own IFC4 model: OUT=plumber.ifc freecadcmd pipes_out.py"""
import os

import Arch
import Draft
import FreeCAD
from FreeCAD import Vector
from importers import exportIFC

doc = FreeCAD.newDocument("plumber")


def pipe(name, a, b, diameter):
    p = Arch.makePipe(Draft.make_line(Vector(*a), Vector(*b)), diameter=diameter, name=name)
    p.Label, p.IfcType = name, "Pipe Segment"
    return p


floor = Arch.makeFloor([
    pipe("Waste", (5000, -6000, 300), (5000, -8000, 260), 110),  # out through the south wall
    pipe("Stack", (3500, -6500, -500), (3500, -6500, 2600), 110),  # through the ground floor
])
floor.Label = "Ground floor"
site = Arch.makeSite([Arch.makeBuilding([floor])])
doc.recompute()
exportIFC.export([site], os.environ["OUT"])
