"""FreeCAD reads the exported house and lists what arrived: IFC=house.ifc freecadcmd house_in.py"""
import collections
import os

import FreeCAD
from nativeifc import ifc_import

doc = FreeCAD.newDocument("house")
ifc_import.insert(os.environ["IFC"], doc.Name, strategy=2, shapemode=0, switchwb=False, silent=True, singledoc=False)
doc.recompute()
count, broken = collections.Counter(), []
for o in doc.Objects:
    kind = getattr(o, "IfcClass", None) or getattr(o, "Class", None) or o.TypeId
    count[kind] += 1
    shape = getattr(o, "Shape", None)
    if shape is not None and not shape.isNull() and not shape.isValid():
        broken.append(o.Label)
print("FREECAD", ".".join(FreeCAD.Version()[:3]), dict(count), "broken bodies:", broken)
