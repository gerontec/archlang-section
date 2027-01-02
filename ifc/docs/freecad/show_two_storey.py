import FreeCAD, FreeCADGui as G, os, traceback
from PySide import QtCore, QtWidgets
O=os.environ["DIR"]
def paint(v,c,lines=True):
    m=FreeCAD.Material(); m.DiffuseColor=c; m.AmbientColor=tuple(x*.5 for x in c); v.ShapeAppearance=(m,); v.LineColor=c; v.PointColor=c; v.LineWidth=2
    v.DisplayMode="Flat Lines" if lines else "Shaded"
def go():
    try:
        from nativeifc import ifc_import
        G.setLocale("English"); G.activateWorkbench("NoneWorkbench"); d=FreeCAD.newDocument("house"); d.Label="two-storey + plumber"
        for f in ("two-storey.ifc","plumber.ifc"): ifc_import.insert(O+"/"+f,d.Name,strategy=2,shapemode=0,switchwb=False,silent=True,singledoc=False)
        d.recompute()
        for o in d.Objects:
            k=getattr(o,"IfcClass",None) or getattr(o,"Class",""); v=o.ViewObject
            if not hasattr(v,"ShapeColor"): continue
            if k=="IfcSpace": v.Visibility=False
            if k in("IfcWall","IfcSlab"): v.Transparency=70
            if k=="IfcRoof": v.Visibility=False
            if k not in("IfcWall","IfcSlab","IfcRoof") and "Shaded" in v.listDisplayModes(): v.DisplayMode="Shaded"
            if k=="IfcPipeSegment": paint(v,(.85,.1,.1)); print("PIPE",o.Label,o.Shape.BoundBox)
        w=G.getMainWindow(); w.resize(1600,1000); w.move(0,0)
        av=G.ActiveDocument.ActiveView; av.setAnimationEnabled(False) if hasattr(av,"setAnimationEnabled") else None
        av.viewIsometric(); G.SendMsgToActiveView("ViewFit")
        QtCore.QTimer.singleShot(5000,done)
    except Exception: traceback.print_exc(); os._exit(1)
def done():
    G.SendMsgToActiveView("ViewFit"); G.updateGui()
    os.system("import -window root "+O+"/shot.png"); print("SHOT"); os._exit(0)
QtCore.QTimer.singleShot(4000,go)
