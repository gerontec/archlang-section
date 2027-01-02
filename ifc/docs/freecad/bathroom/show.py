# FreeCAD: house and services of the bathroom together, other storeys hidden. HOUSE=, SERVICES=, optional SHOT=file.png
import FreeCAD, FreeCADGui as G, os, traceback
from PySide import QtCore
E=os.environ
def paint(v,c,lines=True):
    m=FreeCAD.Material(); m.DiffuseColor=c; m.AmbientColor=tuple(x*.5 for x in c); v.ShapeAppearance=(m,); v.LineColor=c; v.PointColor=c; v.LineWidth=2
    v.DisplayMode="Flat Lines" if lines else "Shaded"
def go():
    try:
        from nativeifc import ifc_import
        G.setLocale("English"); G.activateWorkbench("NoneWorkbench"); d=FreeCAD.newDocument("Bad"); d.Label="Bad"
        for f in (E["HOUSE"],E["SERVICES"]): ifc_import.insert(f,d.Name,strategy=2,shapemode=0,switchwb=False,silent=True,singledoc=False)
        d.recompute(); near=FreeCAD.BoundBox(6150,-4050,-500,9100,200,2700); n=0
        for o in d.Objects:
            k=getattr(o,"IfcClass",None) or getattr(o,"Class",""); v=o.ViewObject; s=getattr(o,"Shape",None)
            if s is None or s.isNull() or not hasattr(v,"ShapeColor"): continue
            b=s.BoundBox
            pipe=k in("IfcPipeSegment","IfcPipeFitting","IfcSanitaryTerminal","IfcWasteTerminal","IfcBuildingElementProxy")
            v.Visibility=pipe or (k not in("IfcSpace","IfcGeographicElement","IfcSlab","IfcRoof","IfcCovering") and b.ZMin>-450 and b.ZMax<2750 and near.isInside(b.Center))
            if k=="IfcWall": v.Transparency=80
            if k=="IfcFurniture": v.Transparency=40
            if pipe:
                n+=1; heat="HK5" in o.Label; col=(.95,.5,.05) if heat else (.8,.1,.1) if k.startswith("IfcPipe") else (.2,.4,.8)
                if heat and not "Bad" in o.Label: v.Visibility=False
                if k=="IfcBuildingElementProxy": v.Transparency=70
            if v.Visibility and k!="IfcWall" and "Shaded" in v.listDisplayModes(): v.DisplayMode="Shaded"
            if k=="IfcWall" and v.Visibility: print("WALL",o.Label,[round(x) for x in (b.XMin,b.YMin,b.ZMin,b.XMax,b.YMax,b.ZMax)])
            if pipe: paint(v,col,k.startswith("IfcPipe"))
            if k=="IfcDoor": v.Visibility=False
            if v.Visibility: G.Selection.addSelection(o)
        print("SERVICES",n,"OBJECTS",len(d.Objects))
        if E.get("SHOT"): w=G.getMainWindow(); w.resize(1600,1000); w.move(0,0)
        av=G.ActiveDocument.ActiveView; av.setCameraOrientation(FreeCAD.Rotation(FreeCAD.Vector(0,0,1),-35).multiply(FreeCAD.Rotation(FreeCAD.Vector(1,0,0),48)))
        QtCore.QTimer.singleShot(4000,done)
    except Exception: traceback.print_exc()
def done():
    G.SendMsgToActiveView("ViewSelection"); G.Selection.clearSelection(); G.updateGui(); QtCore.QTimer.singleShot(3000,snap)
def snap():
    if E.get("SHOT"): os.system("import -window root "+E["SHOT"]); print("SHOT"); os._exit(0)
QtCore.QTimer.singleShot(4000,go)
