#!/usr/bin/env python3
"""ArchLang plan -> IFC4.

    python3 arch2ifc.py plan.arch -o plan.ifc

Geometry comes from archlang-3d (arch_facts.mjs), so walls are joined as the plan draws them. Every straight wall
segment becomes one IfcWall. GlobalIds are derived from plan name, storey and element id: a second export of a changed
plan keeps the ids of everything that is still there.
"""
import argparse
import json
import math
import subprocess
import sys
import uuid
from pathlib import Path

import ifcopenshell
import ifcopenshell.guid
from lang import add_option, t
from shapely import set_precision
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
NAMESPACE = uuid.UUID("6f0c2a52-52b4-5d0e-9a53-0d5b1f3c7a11")
MM = 1000.0  # micrometres per millimetre
SLAB = 200.0
NORTH = {"up": 0, "right": 90, "down": 180, "left": 270}

DOOR_OPERATION = {
    "double": "DOUBLE_DOOR_SINGLE_SWING", "sliding": "SLIDING_TO_LEFT", "barn": "SLIDING_TO_LEFT",
    "pocket": "SLIDING_TO_LEFT", "glazed_sliding": "SLIDING_TO_LEFT", "bifold": "FOLDING_TO_LEFT",
    "garage": "ROLLINGUP",
}
# mesh node kind -> (IFC class, PredefinedType)
MESHED = {
    "slab": ("IfcSlab", "FLOOR"), "roof": ("IfcRoof", "NOTDEFINED"), "stair": ("IfcStair", "NOTDEFINED"),
    "column": ("IfcColumn", "COLUMN"), "furniture": ("IfcFurniture", "NOTDEFINED"),
    "floor": ("IfcCovering", "FLOORING"), "fence": ("IfcRailing", "NOTDEFINED"),
    "outdoor": ("IfcSlab", "USERDEFINED"),
}


def facts(plan):
    run = subprocess.run(["node", str(HERE / "arch_facts.mjs"), str(plan)], capture_output=True, text=True)
    if run.returncode:
        sys.exit(f"arch2ifc: {run.stderr.strip()}")
    data = json.loads(run.stdout)
    for w in data["warnings"]:
        print("archlang-3d:", w, file=sys.stderr)
    return data


def xy(p):
    """Scene point (micrometres, y down the page) -> millimetres, y up."""
    return (p[0] / MM, -p[1] / MM)


def region(polygons):
    return unary_union([Polygon([xy(p) for p in q["outer"]], [[xy(p) for p in h] for h in q.get("holes", [])]) for q in polygons])


def parts_of(geometry, min_area=1.0):
    geoms = getattr(geometry, "geoms", [geometry])
    return [g for g in geoms if g.geom_type == "Polygon" and g.area > min_area]


def tidy(polygon):
    """Without the steps of a thousandth of a millimetre that splitting leaves at corners: fast geometry kernels
    (Bonsai's default) do not cut openings into such a wall."""
    return [g.simplify(0) for g in parts_of(set_precision(polygon, 0.01))]


def split_wall(footprint, points, closed, thickness):
    """One region per centreline segment; a corner goes to the segment that reaches it first. Nothing is lost."""
    pts = points + ([points[0]] if closed else [])
    segments = [(a, b) for a, b in zip(pts, pts[1:]) if math.dist(a, b) > 1]
    if len(segments) < 2:
        return [(segments[0] if segments else None, footprint)]
    rest, out = footprint, []
    half = thickness / 2 + 0.001
    for a, b in segments:
        band = LineString([a, b]).buffer(half, cap_style="square")
        out.append([(a, b), rest.intersection(band)])
        rest = rest.difference(band)
    for bit in parts_of(rest):  # unusual joints: to the nearest segment
        near = min(out, key=lambda o: LineString(o[0]).distance(bit))
        near[1] = near[1].union(bit)
    return [(s, r) for s, r in out if r.area > 1]


class Writer:
    def __init__(self, data):
        self.data, self.scene = data, data["scene"]
        self.name = self.scene["meta"].get("name") or "Plan"
        self.info = {i["level"]: i for i in data["info"]}
        self.f = ifcopenshell.file(schema="IFC4")
        self.contained, self.materials, self.used, self.segments = {}, {}, set(), {}
        self.setup()

    # --- small helpers -------------------------------------------------------------------------------------------
    def e(self, cls, *args, **kw):
        return self.f.create_entity(cls, *args, **kw)

    def guid(self, *key):
        text = "/".join(str(k) for k in (self.name, *key))
        n = 2
        while text in self.used:
            text = "/".join(str(k) for k in (self.name, *key, n))
            n += 1
        self.used.add(text)
        return ifcopenshell.guid.compress(uuid.uuid5(NAMESPACE, text).hex)

    def pt(self, *c):
        return self.e("IfcCartesianPoint", Coordinates=[round(float(v), 4) for v in c])

    def dir(self, *c):
        return self.e("IfcDirection", DirectionRatios=[float(v) for v in c])

    def place(self, parent, origin=(0, 0, 0), x=(1, 0)):
        axis = self.e("IfcAxis2Placement3D", Location=self.pt(*origin), Axis=self.dir(0, 0, 1), RefDirection=self.dir(x[0], x[1], 0))
        return self.e("IfcLocalPlacement", PlacementRelTo=parent, RelativePlacement=axis)

    def ring(self, coords):
        pts = [self.pt(*c) for c in list(coords)[:-1]]
        return self.e("IfcPolyline", Points=pts + [pts[0]])

    def extrusion(self, polygon, z, height):
        outer = self.ring(polygon.exterior.coords)
        if polygon.interiors:
            profile = self.e("IfcArbitraryProfileDefWithVoids", ProfileType="AREA", OuterCurve=outer, InnerCurves=[self.ring(r.coords) for r in polygon.interiors])
        else:
            profile = self.e("IfcArbitraryClosedProfileDef", ProfileType="AREA", OuterCurve=outer)
        pos = self.e("IfcAxis2Placement3D", Location=self.pt(0, 0, z))
        return self.e("IfcExtrudedAreaSolid", SweptArea=profile, Position=pos, ExtrudedDirection=self.dir(0, 0, 1), Depth=float(height))

    def shape(self, items, kind, axis=None):
        reps = []
        if axis:
            reps.append(self.e("IfcShapeRepresentation", ContextOfItems=self.axis_ctx, RepresentationIdentifier="Axis", RepresentationType="Curve2D", Items=[axis]))
        reps.append(self.e("IfcShapeRepresentation", ContextOfItems=self.body, RepresentationIdentifier="Body", RepresentationType=kind, Items=items))
        return self.e("IfcProductDefinitionShape", Representations=reps)

    def faces(self, shells, to_local):
        """Closed triangle shells of archlang-3d (x, up, page y) in micrometres."""
        items = []
        for s in shells:
            p = s["positions"]
            pts = [to_local(p[i] / MM, -p[i + 2] / MM, p[i + 1] / MM) for i in range(0, len(p), 3)]
            tri = s["indices"]
            coords = self.e("IfcCartesianPointList3D", CoordList=[[round(c, 3) for c in q] for q in pts])
            items.append(self.e("IfcTriangulatedFaceSet", Coordinates=coords, Closed=True, CoordIndex=[[tri[i] + 1, tri[i + 1] + 1, tri[i + 2] + 1] for i in range(0, len(tri), 3)]))
        return items

    def pset(self, product, name, values, key):
        types = {bool: "IfcBoolean", str: "IfcLabel", float: "IfcReal", int: "IfcInteger"}
        props = [self.e("IfcPropertySingleValue", Name=k, NominalValue=self.e(types[type(v)], v)) for k, v in values.items() if v is not None]
        if props:
            s = self.e("IfcPropertySet", GlobalId=self.guid(*key, name), Name=name, HasProperties=props)
            self.e("IfcRelDefinesByProperties", GlobalId=self.guid(*key, name, "rel"), RelatedObjects=[product], RelatingPropertyDefinition=s)

    # --- project and storeys -------------------------------------------------------------------------------------
    def setup(self):
        e = self.e
        self.f.header.file_description.description = ("ViewDefinition [DesignTransferView_V1.0]",)
        self.f.header.file_name.name = self.name
        origin = e("IfcAxis2Placement3D", Location=self.pt(0, 0, 0))
        north = self.scene["meta"].get("north", "up")
        bearing = math.radians(NORTH.get(north, north) if isinstance(north, (str, int, float)) else 0)
        ctx = e("IfcGeometricRepresentationContext", ContextType="Model", CoordinateSpaceDimension=3, Precision=1e-3, WorldCoordinateSystem=origin, TrueNorth=self.dir(math.sin(bearing), math.cos(bearing)))
        sub = dict(ContextType="Model", ParentContext=ctx, TargetView="MODEL_VIEW")
        self.body = e("IfcGeometricRepresentationSubContext", ContextIdentifier="Body", **sub)
        self.plan_ctx = e("IfcGeometricRepresentationSubContext", ContextIdentifier="FootPrint", **{**sub, "TargetView": "PLAN_VIEW"})
        self.axis_ctx = e("IfcGeometricRepresentationSubContext", ContextIdentifier="Axis", **{**sub, "TargetView": "GRAPH_VIEW"})
        units = [e("IfcSIUnit", UnitType="LENGTHUNIT", Prefix="MILLI", Name="METRE"), e("IfcSIUnit", UnitType="AREAUNIT", Name="SQUARE_METRE"),
                 e("IfcSIUnit", UnitType="VOLUMEUNIT", Name="CUBIC_METRE"), e("IfcSIUnit", UnitType="PLANEANGLEUNIT", Name="RADIAN")]
        self.project = e("IfcProject", GlobalId=self.guid("project"), Name=self.name, RepresentationContexts=[ctx], UnitsInContext=e("IfcUnitAssignment", Units=units))
        self.site = e("IfcSite", GlobalId=self.guid("site"), Name="Site", ObjectPlacement=self.place(None), CompositionType="ELEMENT")
        self.building = e("IfcBuilding", GlobalId=self.guid("building"), Name=self.name, ObjectPlacement=self.place(self.site.ObjectPlacement), CompositionType="ELEMENT")
        self.aggregate(self.project, [self.site])
        self.aggregate(self.site, [self.building])

    def aggregate(self, parent, children):
        if children:
            self.e("IfcRelAggregates", GlobalId=self.guid("aggregates", parent.GlobalId), RelatingObject=parent, RelatedObjects=children)

    def material(self, name, thickness=None):
        key = (name, thickness)
        if key not in self.materials:
            base = self.materials.get((name, None))
            if base is None:
                base = self.materials[(name, None)] = self.e("IfcMaterial", Name=name)
            if thickness is None:
                return base
            layer = self.e("IfcMaterialLayer", Material=base, LayerThickness=float(thickness))
            self.materials[key] = self.e("IfcMaterialLayerSet", MaterialLayers=[layer], LayerSetName=f"{name} {thickness:g}")
        return self.materials[key]

    # --- elements ------------------------------------------------------------------------------------------------
    def run(self):
        levels = sorted(self.scene["levels"], key=lambda l: l["elevation"])
        zero = next((l for l in levels if l["level"] == 0), levels[0])["elevation"]
        storeys = []
        for l in levels:
            z = (l["elevation"] - zero) / MM
            s = self.e("IfcBuildingStorey", GlobalId=self.guid("storey", l["level"]), Name=l.get("name") or f"Level {l['level']}",
                       ObjectPlacement=self.place(self.building.ObjectPlacement, (0, 0, z)), CompositionType="ELEMENT", Elevation=float(z))
            self.pset(s, "ArchLang_Storey", {"Level": l["level"], "StoreyHeight": l["storeyHeight"] / MM}, ("storey", l["level"]))
            storeys.append(s)
            self.storey(l, s)
        self.aggregate(self.building, storeys)
        for s, items in self.contained.items():
            self.e("IfcRelContainedInSpatialStructure", GlobalId=self.guid("contains", s), RelatedElements=items, RelatingStructure=self.f.by_guid(s))
        return self.f

    def add(self, storey, product):
        self.contained.setdefault(storey.GlobalId, []).append(product)
        return product

    def storey(self, l, storey):
        info = self.info.get(l["level"], {"rooms": [], "walls": []})
        nodes = [n for n in self.data["nodes"] if n["level"] == l["level"]]
        hosts, solid = {}, []
        for w in l["walls"]:
            solid.append(region(w["footprint"]))
            hosts[w["id"]] = self.wall(l, storey, w, next((i for i in info["walls"] if i["id"] == w["id"]), None), solid[-1])
        for o in l["openings"]:
            self.opening(l, storey, o, hosts, [n for n in nodes if n["id"] == o["id"] and n["kind"] == o["kind"]])
        self.spaces(l, storey, info["rooms"], unary_union(solid))
        groups = {}
        for n in nodes:
            if n["kind"] == "roof" and n["id"] not in {r["id"] for r in l.get("roofs", [])}:
                continue  # the preview's stand-in lid: the plan states no roof, so none is handed over
            if n["kind"] in MESHED:
                groups.setdefault((n["kind"], n["id"]), []).append(n)
        for (kind, eid), ns in groups.items():
            self.meshed(l, storey, kind, eid, ns)

    def wall(self, l, storey, w, info, footprint):
        level, thick, h = l["level"], w["thickness"] / MM, w["height"] / MM
        points = [(p[0], -p[1]) for p in info["points"]] if info else []
        whole = w["category"] == "chimney" or not points or info["curved"]
        pieces = [(None, footprint)] if whole else split_wall(footprint, points, info["closed"], thick)
        out = []
        for k, (axis, area) in enumerate(pieces, 1):
            wid = w["id"] if len(pieces) == 1 else f"{w['id']}#{k}"
            key = ("wall", level, wid)
            here = self.segments.setdefault((level, w["id"]), [])
            if axis:
                (ax, ay), (bx, by) = axis
                length = math.dist(*axis)
                ux, uy = (bx - ax) / length, (by - ay) / length
                line = self.e("IfcPolyline", Points=[self.pt(0, 0), self.pt(length, 0)])
            else:
                ax, ay, ux, uy, line = 0, 0, 1, 0, None
            local = lambda x, y, ax=ax, ay=ay, ux=ux, uy=uy: ((x - ax) * ux + (y - ay) * uy, -(x - ax) * uy + (y - ay) * ux)
            flat = [Polygon([local(*c) for c in p.exterior.coords], [[local(*c) for c in r.coords] for r in p.interiors]) for p in parts_of(area)]
            flat = [g for p in flat for g in tidy(p)]
            common = dict(GlobalId=self.guid(*key), Name=wid, ObjectType=w["category"], Tag=wid, ObjectPlacement=self.place(storey.ObjectPlacement, (ax, ay, 0), (ux, uy)),
                          Representation=self.shape([self.extrusion(p, 0, h) for p in flat], "SweptSolid", line))
            here.append((common["GlobalId"], area))
            exterior = w["category"] == "exterior"
            if w["category"] == "chimney":
                product = self.e("IfcChimney", PredefinedType="NOTDEFINED", **common)
                pset = "Pset_ChimneyCommon"
            else:
                product = self.e("IfcWall", PredefinedType={"exterior": "SOLIDWALL", "partition": "PARTITIONING"}.get(w["category"], "NOTDEFINED"), **common)
                pset = "Pset_WallCommon"
            # load_bearing is the author's note; without it nothing is claimed (no LoadBearing=false)
            self.pset(product, pset, {"IsExternal": exterior, "LoadBearing": True if info and info["load_bearing"] else None}, key)
            self.pset(product, "ArchLang_Element", {"Id": w["id"], "Segment": k, "Category": w["category"], "Thickness": thick, "Height": h, "Material": w["material"]}, key)
            material = "unspecified" if w["material"] in ("poche", "none") else w["material"]
            select = self.material(material)
            if axis:
                select = self.e("IfcMaterialLayerSetUsage", ForLayerSet=self.material(material, thick), LayerSetDirection="AXIS2", DirectionSense="POSITIVE", OffsetFromReferenceLine=-thick / 2)
            self.e("IfcRelAssociatesMaterial", GlobalId=self.guid(*key, "material"), RelatedObjects=[product], RelatingMaterial=select)
            out.append((self.add(storey, product), axis, area))
        return out

    def opening(self, l, storey, o, hosts, nodes):
        level, key = l["level"], (o["kind"], l["level"], o["id"])
        cut = Polygon([xy(p) for p in o["cut"]])
        centre = Point(xy(o["centre"]))
        wall, axis, _ = min(hosts[o["host"]], key=lambda h: LineString(h[1]).distance(centre) if h[1] else h[2].distance(centre))
        (px, py), (qx, qy) = xy(o["jambs"][0]), xy(o["jambs"][1])
        width = math.dist((px, py), (qx, qy))
        sill, head = o["sill"] / MM, o["head"] / MM
        # Door frame as IFC defines it: x along the wall from the left jamb, the leaf opens towards +y.
        hinge_left = True
        x = ((qx - px) / width, (qy - py) / width)
        if o.get("leaves"):
            h, far, end = (xy(p) for p in o["leaves"][0])
            y = ((end[0] - h[0]), (end[1] - h[1]))
            n = math.hypot(*y) or 1
            x = (y[1] / n, -y[0] / n)
            hinge_left = (far[0] - h[0]) * x[0] + (far[1] - h[1]) * x[1] > 0
        ox, oy = min(((px, py), (qx, qy)), key=lambda p: p[0] * x[0] + p[1] * x[1])
        local = lambda a, b: ((a - ox) * x[0] + (b - oy) * x[1], -(a - ox) * x[1] + (b - oy) * x[0])
        flat = Polygon([local(*c) for c in cut.exterior.coords])
        if axis:  # 10 mm through both faces, so that no skin is left
            x0, y0, x1, y1 = flat.bounds
            flat = Polygon([(x0, y0 - 10), (x1, y0 - 10), (x1, y1 + 10), (x0, y1 + 10)])
        placement = self.place(storey.ObjectPlacement, (ox, oy, sill), x)
        void = self.e("IfcOpeningElement", GlobalId=self.guid(*key, "void"), Name=o["id"], Tag=o["id"], ObjectPlacement=placement, PredefinedType="OPENING",
                      Representation=self.shape([self.extrusion(flat, 0, head - sill)], "SweptSolid"))
        self.e("IfcRelVoidsElement", GlobalId=self.guid(*key, "voids"), RelatingBuildingElement=wall, RelatedOpeningElement=void)
        if o["kind"] == "opening":
            return
        elevation = l["elevation"] / MM
        items = self.faces([s for n in nodes for s in n["shells"]], lambda a, b, c: (*local(a, b), c - elevation - sill))
        common = dict(GlobalId=self.guid(*key), Name=o["id"], Tag=o["id"], ObjectPlacement=self.place(placement_parent(placement), (ox, oy, sill), x), OverallHeight=head - sill, OverallWidth=width)
        if items:
            common["Representation"] = self.shape(items, "Tessellation")
        if o["kind"] == "door":
            kind = o.get("doorKind", "hinged")
            operation = DOOR_OPERATION.get(kind) or ("SINGLE_SWING_LEFT" if hinge_left else "SINGLE_SWING_RIGHT")
            product = self.e("IfcDoor", PredefinedType="DOOR", OperationType=operation, **common)
        else:
            kind = o.get("windowKind")
            product = self.e("IfcWindow", PredefinedType="WINDOW", **common)
        external = wall.ObjectType == "exterior"
        self.pset(product, "Pset_DoorCommon" if o["kind"] == "door" else "Pset_WindowCommon", {"IsExternal": external}, key)
        self.pset(product, "ArchLang_Element", {"Id": o["id"], "Kind": kind, "Sill": sill, "Head": head}, key)
        self.e("IfcRelFillsElement", GlobalId=self.guid(*key, "fills"), RelatingOpeningElement=void, RelatedBuildingElement=product)
        self.add(storey, product)

    def spaces(self, l, storey, rooms, walls):
        height = max(l["storeyHeight"] / MM - SLAB, 1)
        labels = {r["id"]: r for r in rooms}
        out = []
        for fl in l["floors"]:
            gross = region([fl["polygon"]])
            net = parts_of(gross.difference(walls), 1000)
            if not net:
                continue
            room, key = labels.get(fl["id"], {}), ("space", l["level"], fl["id"])
            s = self.e("IfcSpace", GlobalId=self.guid(*key), Name=fl["id"], LongName=room.get("label") or fl["id"], ObjectPlacement=self.place(storey.ObjectPlacement),
                       Representation=self.shape([self.extrusion(p, 0, height) for p in net], "SweptSolid"), CompositionType="ELEMENT", PredefinedType="INTERNAL")
            # the room as the plan states it, to the wall centrelines; the body above is the clear room
            outline = [self.ring([c[:2] for c in p.exterior.coords]) for p in parts_of(gross)]
            s.Representation.Representations = (*s.Representation.Representations, self.e("IfcShapeRepresentation", ContextOfItems=self.plan_ctx, RepresentationIdentifier="FootPrint", RepresentationType="Curve2D", Items=outline))
            area = self.e("IfcQuantityArea", Name="NetFloorArea", AreaValue=round(sum(p.area for p in net) / 1e6, 4))
            q = self.e("IfcElementQuantity", GlobalId=self.guid(*key, "qto"), Name="Qto_SpaceBaseQuantities", Quantities=[area])
            self.e("IfcRelDefinesByProperties", GlobalId=self.guid(*key, "qto", "rel"), RelatedObjects=[s], RelatingPropertyDefinition=q)
            self.pset(s, "ArchLang_Element", {"Id": fl["id"], "Uses": " ".join(room.get("uses", [])) or None}, key)
            out.append(s)
        self.aggregate(storey, out)

    def meshed(self, l, storey, kind, eid, nodes):
        cls, predefined = MESHED[kind]
        surface = nodes[0]["extras"].get("surface")
        if surface == "terrain":
            cls, predefined = "IfcGeographicElement", "TERRAIN"
        elevation, key = l["elevation"] / MM, (kind, l["level"], eid)
        items = self.faces([s for n in nodes for s in n["shells"]], lambda a, b, c: (a, b, c - elevation))
        if not items:
            return
        kw = dict(GlobalId=self.guid(*key), Name=eid, Tag=eid, ObjectPlacement=self.place(storey.ObjectPlacement), PredefinedType=predefined, Representation=self.shape(items, "Tessellation"))
        what = surface or nodes[0]["extras"].get("category") or nodes[0]["extras"].get("style")
        if what or predefined == "USERDEFINED":
            kw["ObjectType"] = str(what or kind)
        self.pset(self.add(storey, self.e(cls, **kw)), "ArchLang_Element", {"Id": eid, "Kind": kind}, key)


def placement_parent(placement):
    return placement.PlacementRelTo


def convert(plan):
    data = facts(plan)
    slab = next((a["value"] for a in data["assumptions"] if a.get("field") == "thickness_mm" and a.get("kind") == "slab"), None)
    if isinstance(slab, (int, float)):
        global SLAB
        SLAB = float(slab)
    return Writer(data).run()


def main():
    ap = argparse.ArgumentParser(description=t("Write an ArchLang plan as IFC4", "Einen ArchLang-Plan als IFC4 schreiben"))
    ap.add_argument("plan", help=t("the .arch file", "die .arch-Datei"))
    ap.add_argument("-o", "--out", help=t("the .ifc file (default: beside the plan)", "die .ifc-Datei (Vorgabe: neben dem Plan)"))
    add_option(ap)
    a = ap.parse_args()
    out = Path(a.out) if a.out else Path(a.plan).with_suffix(".ifc")
    model = convert(a.plan)
    model.write(str(out))
    names = {"IfcBuildingStorey": ("storeys", "Geschosse"), "IfcWall": ("walls", "Wände"), "IfcDoor": ("doors", "Türen"), "IfcWindow": ("windows", "Fenster"),
             "IfcSpace": ("rooms", "Räume"), "IfcSlab": ("slabs", "Platten"), "IfcStair": ("stairs", "Treppen"), "IfcColumn": ("columns", "Stützen"), "IfcRoof": ("roofs", "Dächer")}
    print(f"{out}: " + ", ".join(f"{len(model.by_type(n))} {t(*w)}" for n, w in names.items()))
    print(t(f"assumed, not in the plan: floor slabs {SLAB:g} mm thick", f"angenommen, steht nicht im Plan: Decken {SLAB:g} mm dick"), file=sys.stderr)


if __name__ == "__main__":
    main()
