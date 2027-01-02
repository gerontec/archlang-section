"""Round trip and planner's return: python3 -m unittest discover -s tests   (needs `npm install` in ifc/)"""
import json
import math
import subprocess
import sys
import tempfile
import unittest
import zipfile
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.guid
import ifcopenshell.util.shape
import ifcopenshell.validate
import numpy as np
from shapely.ops import unary_union

import arch2ifc
import ask
import bcf_file
import check_services
import ifc2arch
import joints
import services2ifc

DEMO = HERE.parent.parent / "example" / "demo.arch"

HOUSE = """plan "Notes" {
  units mm
  grid 1
  wall id=shell exterior thickness 240 load_bearing { (0,0) (6000,0) (6000,4000) (0,4000) close }
  wall id=mid partition thickness 100 { (3500,0) (3500,4000) }
  room id=a at (0,0) size 3500x4000 label "Küche" uses kitchen
  room id=b at (3500,0) size 2500x4000 label "Flur" uses hall
  door id=left at (3500,1000) width 800 wall mid hinge left swing in
  door id=right at (3500,3000) width 900 wall mid hinge right swing out head 2000
  door id=front double at (4700,0) width 1400 wall shell
  opening id=gap at (6000,2000) width 1100 wall shell
  window id=w at (1500,4000) width 1200 wall shell sill 850 head 2200
  column id=c at (1000,1000) size 200x300
}
"""


def regions(data):
    return [unary_union([arch2ifc.region(w["footprint"]) for w in l["walls"] if w["category"] != "chimney"]) for l in data["scene"]["levels"]]


def doors(data):
    """Every opening as drawn: middle, width, heights and where each leaf hangs and ends."""
    return [sorted((o["kind"], *(round(c / 1000) for c in (*o["centre"], o["width"], o["sill"], o["head"])),
                    tuple(sorted(tuple(round(c / 1000) for p in leaf for c in p) for leaf in o.get("leaves") or [])) if o.get("doorKind") == "hinged" else ()) for o in l["openings"]) for l in data["scene"]["levels"]]


class RoundTrip(unittest.TestCase):
    def go(self, plan):
        tmp = Path(tempfile.mkdtemp())
        model = arch2ifc.convert(plan)
        model.write(str(tmp / "a.ifc"))
        body, _ = ifc2arch.write_arch(ifc2arch.Reader(tmp / "a.ifc"), "Back")
        (tmp / "back.arch").write_text(body, encoding="utf-8")
        return model, arch2ifc.facts(plan), arch2ifc.facts(tmp / "back.arch"), body

    def same(self, plan):
        model, before, after, body = self.go(plan)
        for a, b in zip(regions(before), regions(after), strict=True):
            self.assertLess(a.symmetric_difference(b).area / a.area, 0.001)
        self.assertEqual(doors(before), doors(after))
        for a, b in zip(before["scene"]["levels"], after["scene"]["levels"], strict=True):
            size = lambda l: sorted((f["id"], round(arch2ifc.region([f["polygon"]]).area / 1e4)) for f in l["floors"])
            self.assertEqual(size(a), size(b))
        return model, before, body

    def test_demo(self):
        model, data, _ = self.same(DEMO)
        self.assertEqual([round(s.Elevation) for s in model.by_type("IfcBuildingStorey")], [-2600, 0, 2850])
        self.assertEqual(len(model.by_type("IfcSpace")), sum(len(l["floors"]) for l in data["scene"]["levels"]))
        self.assertEqual(len(model.by_type("IfcRoof")), 0)  # the plan states none

    def test_annotations_and_swings(self):
        plan = Path(tempfile.mkdtemp()) / "notes.arch"
        plan.write_text(HOUSE, encoding="utf-8")
        model, _, body = self.same(plan)
        self.assertIn("load_bearing", body)
        self.assertIn('label "Küche" uses kitchen', body)
        self.assertIn("column id=c at (1000,1000) size 200x300", body)
        self.assertEqual({d.Name: d.OperationType for d in model.by_type("IfcDoor")}["front"], "DOUBLE_DOOR_SINGLE_SWING")

    def test_rooms_of_other_programs(self):
        """Without our FootPrint the clear rooms are grown to the wall centrelines."""
        path = Path(tempfile.mkdtemp()) / "a.ifc"
        model = arch2ifc.convert(DEMO)
        for s in model.by_type("IfcSpace"):
            s.Representation.Representations = [r for r in s.Representation.Representations if r.RepresentationIdentifier == "Body"]
        model.write(str(path))
        _, _, rooms, _ = ifc2arch.Reader(path).building()
        want = {f["id"]: arch2ifc.region([f["polygon"]]).area for f in arch2ifc.facts(DEMO)["scene"]["levels"][0]["floors"]}
        for r in rooms:
            self.assertAlmostEqual(ifc2arch.Polygon(r["ring"]).area / want[r["id"]], 1, delta=0.001)

    def test_messages_in_german(self):
        run = lambda *a: subprocess.run([sys.executable, str(HERE.parent / "ifc2arch.py"), *a], capture_output=True, text=True).stdout
        self.assertIn("Eine IFC-Datei in ArchLang einlesen", run("--lang", "de", "-h"))
        self.assertIn("Read an IFC file into ArchLang", run("--lang", "en", "-h"))

    def test_wall_volume(self):
        """The cut IFC walls hold the volume the plan gives: no lost corner, no double one."""
        model, data = arch2ifc.convert(DEMO), arch2ifc.facts(DEMO)
        s = ifcopenshell.geom.settings()
        got = 0
        for w in model.by_type("IfcWall"):
            g = ifcopenshell.geom.create_shape(s, w).geometry
            v, f = np.array(g.verts).reshape(-1, 3), np.array(g.faces).reshape(-1, 3)
            got += np.einsum("ij,ij->i", v[f[:, 0]], np.cross(v[f[:, 1]], v[f[:, 2]])).sum() / 6
        want = 0
        for l in data["scene"]["levels"]:
            want += sum(arch2ifc.region(w["footprint"]).area * w["height"] / 1e3 for w in l["walls"])
            want -= sum(arch2ifc.region([{"outer": o["cut"]}]).area * (o["head"] - o["sill"]) / 1e3 for o in l["openings"])
        self.assertAlmostEqual(got, want / 1e9, delta=want / 1e9 * 1e-3)

    def test_openings_are_cut_by_every_kernel(self):
        """Bonsai opens files with the hybrid kernel; steps of 0.001 mm in a wall made it leave the openings out."""
        house = Path(tempfile.mkdtemp()) / "notes.arch"
        house.write_text(HOUSE, encoding="utf-8")
        for plan in (DEMO, house):
            model = arch2ifc.convert(plan)
            for wall in model.by_type("IfcWall"):
                volumes = [ifcopenshell.util.shape.get_volume(ifcopenshell.geom.create_shape(ifcopenshell.geom.settings(), wall, geometry_library=k).geometry)
                           for k in ("opencascade", "hybrid-cgal-simple-opencascade")]
                self.assertAlmostEqual(*volumes, places=4, msg=f"{plan.name} {wall.Name}")

    def test_schema_and_stable_ids(self):
        a, b = arch2ifc.convert(DEMO), arch2ifc.convert(DEMO)
        log = ifcopenshell.validate.json_logger()
        ifcopenshell.validate.validate(a, log)
        self.assertEqual(log.statements, [])
        ids = lambda m: [r.GlobalId for r in m.by_type("IfcRoot")]
        self.assertEqual(ids(a), ids(b))
        self.assertEqual(max(Counter(ids(a)).values()), 1)


class PlannerReturns(unittest.TestCase):
    """A plumber's own model comes back: metres, IFC names, no ArchLang properties."""

    def model(self, schema):
        f = ifcopenshell.file(schema=schema)
        e, new = f.create_entity, ifcopenshell.guid.new
        owner = {}
        if schema == "IFC2X3":
            who = e("IfcPersonAndOrganization", ThePerson=e("IfcPerson", FamilyName="P"), TheOrganization=e("IfcOrganization", Name="O"))
            app = e("IfcApplication", ApplicationDeveloper=who.TheOrganization, Version="1", ApplicationFullName="A", ApplicationIdentifier="A")
            owner = {"OwnerHistory": e("IfcOwnerHistory", OwningUser=who, OwningApplication=app, ChangeAction="ADDED", CreationDate=0)}
        pt = lambda *c: e("IfcCartesianPoint", Coordinates=[float(v) for v in c])
        d = lambda *c: e("IfcDirection", DirectionRatios=[float(v) for v in c])
        ax = lambda p, z=(0, 0, 1), x=(1, 0, 0): e("IfcAxis2Placement3D", Location=pt(*p), Axis=d(*z), RefDirection=d(*x))
        ctx = e("IfcGeometricRepresentationContext", ContextType="Model", CoordinateSpaceDimension=3, Precision=1e-5, WorldCoordinateSystem=ax((0, 0, 0)))
        units = e("IfcUnitAssignment", Units=[e("IfcSIUnit", UnitType="LENGTHUNIT", Name="METRE"), e("IfcSIUnit", UnitType="PLANEANGLEUNIT", Name="RADIAN")])
        project = e("IfcProject", GlobalId=new(), Name="Sanitär", RepresentationContexts=[ctx], UnitsInContext=units, **owner)
        floors = [e("IfcBuildingStorey", GlobalId=new(), Name=n, Elevation=z, CompositionType="ELEMENT", ObjectPlacement=e("IfcLocalPlacement", RelativePlacement=ax((0, 0, z))), **owner) for n, z in (("EG", 0.0), ("OG", 2.85))]
        e("IfcRelAggregates", GlobalId=new(), RelatingObject=project, RelatedObjects=floors, **owner)

        def body(profile, origin, axis, length):
            solid = e("IfcExtrudedAreaSolid", SweptArea=profile, Position=ax(origin, axis, (1, 0, 0) if abs(axis[0]) < 0.9 else (0, 1, 0)), ExtrudedDirection=d(0, 0, 1), Depth=length)
            return e("IfcProductDefinitionShape", Representations=[e("IfcShapeRepresentation", ContextOfItems=ctx, RepresentationIdentifier="Body", RepresentationType="SweptSolid", Items=[solid])])

        flat = e("IfcAxis2Placement2D", Location=pt(0, 0))
        circle = e("IfcCircleProfileDef", ProfileType="AREA", Position=flat, Radius=0.055)
        box = e("IfcRectangleProfileDef", ProfileType="AREA", Position=flat, XDim=0.3, YDim=0.15)
        put = lambda i: e("IfcLocalPlacement", PlacementRelTo=floors[i].ObjectPlacement, RelativePlacement=ax((0, 0, 0)))
        pipe_cls, duct_cls = ("IfcPipeSegment", "IfcDuctSegment") if schema != "IFC2X3" else ("IfcFlowSegment", "IfcFlowSegment")
        slope = math.hypot(1, 0.02)
        items = [e(pipe_cls, GlobalId=new(), Name="AW-1", ObjectPlacement=put(0), Representation=body(circle, (1, -2, 0.5), (0, 1 / slope, -0.02 / slope), 3 * slope), **owner),
                 e(pipe_cls, GlobalId=new(), Name="AW-short", ObjectPlacement=put(0), Representation=body(circle, (2, -2, 0.0), (0, 0, 1), 0.05), **owner)]
        upper = [e(duct_cls, GlobalId=new(), Name="ZU-1", ObjectPlacement=put(1), Representation=body(box, (0, -1, 2.5), (1, 0, 0), 4.0), **owner)]
        void = dict(GlobalId=new(), Name="D-07", ObjectPlacement=put(0), Representation=body(box, (1, 0, 0.4), (0, 0, 1), 0.2), **owner)
        items.append(e("IfcBuildingElementProxy", ObjectType="ProvisionForVoid", **void) if schema == "IFC2X3" else e("IfcBuildingElementProxy", PredefinedType="PROVISIONFORVOID", **void))
        for s, group in zip(floors, (items, upper)):
            e("IfcRelContainedInSpatialStructure", GlobalId=new(), RelatedElements=group, RelatingStructure=s, **owner)
        system = e("IfcSystem", GlobalId=new(), Name="Schmutzwasser", **owner)
        e("IfcRelAssignsToGroup", GlobalId=new(), RelatedObjects=items[:2], RelatingGroup=system, **owner)
        path = Path(tempfile.mkdtemp()) / "plumber.ifc"
        f.write(str(path))
        return path

    def check(self, schema):
        rows = {r["id"]: r for r in ifc2arch.Reader(self.model(schema)).services()}
        self.assertEqual(set(rows), {"AW-1", "AW-short", "ZU-1", "D-07"})
        pipe = rows["AW-1"]
        self.assertEqual((pipe["level"], pipe["system"]), (0, "Schmutzwasser"))
        self.assertAlmostEqual(pipe["diameter"], 110, delta=1.5)
        ends = sorted([pipe["from"], pipe["to"]], key=lambda p: -p[1])
        np.testing.assert_allclose(ends, [[1000, 2000, 500], [1000, -1000, 440]], atol=2)  # page axes: y down
        self.assertAlmostEqual(rows["AW-short"]["length"], 50, delta=1)
        self.assertEqual((rows["ZU-1"]["level"], rows["ZU-1"]["width"], rows["ZU-1"]["height"]), (1, 300, 150))
        self.assertEqual((rows["D-07"]["type"], rows["D-07"]["min"], rows["D-07"]["max"]), ("void_request", [850, -75, 400], [1150, 75, 600]))
        json.dumps(list(rows.values()))

    def test_list_to_ifc_and_check(self):
        """Our own list survives the way through IFC, and the check tells open, requested, existing and missing apart."""
        tmp = Path(tempfile.mkdtemp())
        (tmp / "h.arch").write_text(HOUSE, encoding="utf-8")
        pipe = lambda i, a, b, **k: {"id": i, "type": "pipe", "level": 0, "system": "S", "from": a, "to": b, "diameter": 50, **k}
        rows = [pipe("asked", [3000, 2000, 500], [4000, 2000, 480]), pipe("lost", [3000, 2300, 500], [4000, 2300, 480]), pipe("door", [3000, 1000, 500], [4000, 1000, 480]),
                pipe("old", [5000, 3500, 300], [7000, 3500, 260], status="existing"), pipe("clear", [500, 500, 100], [3000, 500, 50]),
                {"id": "V1", "type": "void_request", "level": 0, "min": [3450, 1950, 430], "max": [3550, 2050, 560], "for": "asked"}]
        data = arch2ifc.facts(tmp / "h.arch")
        with self.assertRaises(SystemExit):  # a storey the plan does not have
            services2ifc.Services(data, [{**rows[0], "level": 7}], "S")
        for r in rows:
            r["level"] = data["scene"]["levels"][0]["level"]
        model = services2ifc.Services(data, rows, "S").run()
        log = ifcopenshell.validate.json_logger()
        ifcopenshell.validate.validate(model, log)
        self.assertEqual(log.statements, [])
        model.write(str(tmp / "s.ifc"))
        back = ifc2arch.Reader(tmp / "s.ifc").services()
        was = {r["id"]: r for r in rows}
        for r in back:
            for k in ("from", "to", "min", "max"):
                if k in was[r["id"]]:
                    np.testing.assert_allclose(r[k], was[r["id"]][k], atol=0.2, err_msg=r["id"])
        self.assertEqual({f["id"]: f["state"] for f in check_services.check(data, back)}, {"asked": "requested", "lost": "missing", "door": "open", "old": "existing"})
        self.assertEqual(len(check_services.falls(back, 2)), 0)
        self.assertEqual(len(check_services.falls(back, 2.5)), 5)

    def test_unknown_level_is_named(self):
        """Other programs count storeys from 0; a plan may start at 1."""
        with self.assertRaisesRegex(SystemExit, "99"):
            check_services.check(arch2ifc.facts(DEMO), [{"id": "P", "type": "pipe", "level": 99, "from": [0, 0, 0], "to": [1000, 0, 0], "diameter": 100}])

    def test_low_prewall_does_not_hide_a_wall(self):
        """A thick low prewall takes over the end of the wall it meets; the pipe in it still has to pass that wall."""
        tmp = Path(tempfile.mkdtemp())
        (tmp / "h.arch").write_text(HOUSE.replace("  room id=a", "  wall id=pre prewall thickness 250 height 880 { (140,245) (3440,245) }\n  room id=a"), encoding="utf-8")
        data = arch2ifc.facts(tmp / "h.arch")
        row = {"id": "sink", "type": "pipe", "level": data["scene"]["levels"][0]["level"], "from": [4500, 200, 500], "to": [1000, 200, 430], "diameter": 50}
        self.assertEqual([(f["through"], f["state"]) for f in check_services.check(data, [row])], [("mid", "missing")])

    def test_ifc4(self):
        self.check("IFC4")

    def test_ifc2x3(self):
        self.check("IFC2X3")


class Joints(unittest.TestCase):
    """Fittings, ports and clashes."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        (self.tmp / "h.arch").write_text(HOUSE, encoding="utf-8")
        self.data = arch2ifc.facts(self.tmp / "h.arch")
        self.level = self.data["scene"]["levels"][0]["level"]

    def pipe(self, i, a, b, d=100, **k):
        return {"id": i, "type": "pipe", "level": self.level, "system": "S", "system_type": "SEWAGE", "from": a, "to": b, "diameter": d, **k}

    def net(self):
        return [self.pipe("down", [500, 500, 900], [500, 500, 300]), self.pipe("run", [500, 500, 300], [3000, 500, 250]),
                self.pipe("branch", [1500, 1500, 300], [1500, 500, 280], 50), self.pipe("slim", [3000, 500, 250], [3300, 500, 244], 70)]

    def test_kinds(self):
        base = {self.level: 0}
        self.assertEqual(Counter(j["kind"] for j in joints.joints(self.net(), base)), {"BEND": 1, "JUNCTION": 1, "TRANSITION": 1})
        self.assertEqual(joints.clashes(self.net(), base), [])

    def test_clash(self):
        base = {self.level: 0}
        cross = self.pipe("water", [2000, 0, 310], [2000, 1000, 310], 20, system="W")
        above = self.pipe("above", [2200, 0, 400], [2200, 1000, 400], 20, system="W")
        hits = joints.clashes(self.net() + [cross, above], base)
        self.assertEqual([(i, k) for i, k, _, _ in hits], [(1, 4)])
        np.testing.assert_allclose(hits[0][2][:2], [2000, -500], atol=1)
        old = [{**r, "status": "existing"} for r in self.net() + [cross]]
        self.assertEqual(joints.clashes(old, base), [])
        # a branch that ends at the skin of the other pipe, as planners draw it, is joined
        skin = self.pipe("skin", [2000, 1500, 270], [2000, 550, 270], 50, system="other")
        self.assertEqual(joints.clashes(self.net() + [skin], base), [])

    def test_bent_pipe(self):
        """One length of pipe: no fittings at its bends, joined at its ends, read back with its points."""
        points = [[500, 2500, 50], [3000, 2500, 50], [3000, 2000, 50], [1000, 2000, 50]]
        rows = [{"id": "loop", "type": "pipe", "level": self.level, "system": "H", "system_type": "HEATING", "points": points, "diameter": 17},
                self.pipe("feed", [500, 1500, 50], [500, 2500, 50], 17, system="H", system_type="HEATING")]
        base = {self.level: 0}
        self.assertEqual([(j["kind"], j["ends"]) for j in joints.joints(rows, base)], [("BEND", [(0, "from"), (1, "to")])])
        self.assertEqual(joints.clashes(rows, base), [])
        cross = self.pipe("waste", [2000, 1800, 50], [2000, 2200, 50], 50)
        self.assertEqual([(i, k) for i, k, _, _ in joints.clashes(rows + [cross], base)], [(0, 2)])
        model = services2ifc.Services(self.data, rows, "H").run()
        log = ifcopenshell.validate.json_logger()
        ifcopenshell.validate.validate(model, log, express_rules=True)
        self.assertEqual(log.statements, [])
        model.write(str(self.tmp / "h.ifc"))
        back = next(r for r in ifc2arch.Reader(self.tmp / "h.ifc").services() if r["id"] == "loop")
        np.testing.assert_allclose(back["points"], points, atol=0.1)
        self.assertEqual((back["length"], back["diameter"], back["system_type"]), (5000, 17, "HEATING"))
        through = {**rows[0], "points": [[1000, 1000, 500], [1000, 1500, 500], [6000, 1500, 500]]}
        corner = {**rows[0], "points": [[2000, 1000, 500], [3520, 1000, 500], [3540, 1300, 500], [5000, 1300, 500]]}  # bends inside the wall
        self.assertEqual([f["through"] for f in check_services.check(self.data, [corner])].count("mid"), 1)
        self.assertIn(("loop", "mid"), [(f["id"], f["through"]) for f in check_services.check(self.data, [through])])

    def test_fittings_in_the_model(self):
        model = services2ifc.Services(self.data, self.net(), "S").run()
        log = ifcopenshell.validate.json_logger()
        ifcopenshell.validate.validate(model, log, express_rules=True)
        self.assertEqual(log.statements, [])
        self.assertEqual(Counter(f.PredefinedType for f in model.by_type("IfcPipeFitting")), {"BEND": 1, "JUNCTION": 1, "TRANSITION": 1})
        self.assertEqual([s.PredefinedType for s in model.by_type("IfcDistributionSystem")], ["SEWAGE"])
        self.assertEqual(len(model.by_type("IfcRelConnectsPorts")), 6)
        for rel in model.by_type("IfcRelConnectsPorts"):  # both ports of a connection lie on the same spot
            a, b = (ifcopenshell.util.placement.get_local_placement(p.ObjectPlacement)[:3, 3] for p in (rel.RelatingPort, rel.RelatedPort))
            np.testing.assert_allclose(a, b, atol=0.01)
        model.write(str(self.tmp / "s.ifc"))
        back = ifc2arch.Reader(self.tmp / "s.ifc").services()
        bend = next(r for r in back if r.get("predefined") == "BEND")
        np.testing.assert_allclose(np.mean([bend["min"], bend["max"]], axis=0), [500, 500, 300], atol=1.5)
        self.assertAlmostEqual(bend["max"][0] - bend["min"][0], 115, delta=3)
        self.assertEqual({r["system_type"] for r in back}, {"SEWAGE"})
        again = services2ifc.Services(self.data, back, "S").run()  # a list with its own fittings gets no second set
        self.assertEqual(len(again.by_type("IfcPipeFitting")), 3)

    def test_mep(self):
        """The design of archlang-mep becomes pipes with heights: a network that holds together and falls."""
        ifc = HERE.parent
        plan = ifc / "node_modules" / "archlang-mep" / "examples" / "auckland-home.arch"
        if not plan.exists():
            self.skipTest("archlang-mep is not installed")
        run = subprocess.run(["node", str(ifc / "cli.js"), "mep", str(plan), "--lang", "en"], capture_output=True, text=True, check=True)
        rows = [json.loads(s) for s in run.stdout.splitlines()]
        self.assertEqual(len({r["id"] for r in rows}), len(rows))
        data = arch2ifc.facts(plan)
        base = {l["level"]: 0 for l in data["scene"]["levels"]}
        self.assertEqual(check_services.falls(rows, 1.6), [])
        self.assertEqual([(rows[i]["id"], rows[k]["id"]) for i, k, _, _ in joints.clashes(rows, base)], [])
        self.assertIn("vent", run.stderr)
        model = services2ifc.Services(data, rows, "mep").run()
        log = ifcopenshell.validate.json_logger()
        ifcopenshell.validate.validate(model, log)
        self.assertEqual(log.statements, [])
        self.assertEqual({s.PredefinedType for s in model.by_type("IfcDistributionSystem")}, {"SEWAGE", "DOMESTICCOLDWATER", "DOMESTICHOTWATER"})


class Decisions(unittest.TestCase):
    """Requests go out as BCF, the answers come back in the check."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        (self.tmp / "h.arch").write_text(HOUSE, encoding="utf-8")
        self.data = arch2ifc.facts(self.tmp / "h.arch")
        level = self.data["scene"]["levels"][0]["level"]
        pipe = lambda i, y: {"id": i, "type": "pipe", "level": level, "system": "S", "from": [3000, y, 500], "to": [4000, y, 480], "diameter": 50}
        void = lambda i, y: {"id": i, "type": "void_request", "level": level, "min": [3450, y - 50, 430], "max": [3550, y + 50, 560]}
        self.rows = [pipe("sink", 2000), pipe("bath", 2300), pipe("lost", 1700), void("V1", 2000), void("V2", 2300)]
        self.bcf = self.tmp / "ask.bcf"
        self.topics = self.ask(self.rows)

    def ask(self, rows, answers=None):
        topics = ask.Asker(self.data, rows, "S").topics(answers or {})
        bcf_file.write(self.bcf, "Notes", topics, "tester", "2026-01-02T03:04:05Z")
        return topics

    def answer(self, edits):
        """What the engineer's program does: same topics, another status or a comment."""
        out = self.tmp / "answered.bcf"
        with zipfile.ZipFile(self.bcf) as a, zipfile.ZipFile(out, "w") as b:
            for n in a.namelist():
                s = a.read(n).decode()
                for topic in self.topics:
                    status, comment = edits.get(topic["title"][:2], (None, None))
                    if n == f"{topic['guid']}/markup.bcf":
                        s = s.replace('TopicStatus="Open"', f'TopicStatus="{status or "Open"}"')
                        if status:
                            s = s.replace("<Description>", "<ModifiedDate>2026-02-03T00:00:00Z</ModifiedDate><ModifiedAuthor>engineer</ModifiedAuthor><Description>")
                        if comment:
                            s = s.replace("<Viewpoints", f'<Comment Guid="{bcf_file.key(n)}"><Date>2026-02-04T00:00:00Z</Date><Author>engineer</Author><Comment>{comment}</Comment></Comment><Viewpoints')
                b.writestr(n, s)
        return bcf_file.read(out)

    def states(self, rows, answers):
        found = check_services.check(self.data, rows)
        stale = check_services.decide(found, rows, "Notes", answers)
        return {f["id"]: f["state"] for f in found}, [s["title"][:2] for s in stale]

    def test_topics(self):
        self.assertEqual([p["type"] for p in self.topics], ["Void request", "Void request", "Missing void"])
        house = {e.GlobalId: e for e in arch2ifc.Writer(self.data).run().by_type("IfcElement")}
        trade = {e.GlobalId: e for e in services2ifc.Services(self.data, self.rows, "S").run().by_type("IfcElement")}
        names = [sorted((house.get(g) or trade[g]).Name for g in p["components"]) for p in self.topics]
        self.assertEqual(names, [["V1", "mid", "sink"], ["V2", "bath", "mid"], ["lost", "mid"]])
        eye, way, up = map(np.array, self.topics[0]["camera"])
        np.testing.assert_allclose(eye + 1.8 * way, [3.5, -2.0, 0.495], atol=1e-6)  # IFC axes, metres
        self.assertAlmostEqual(float(way @ up), 0)
        self.assertGreater(up[2], 0)
        self.assertEqual({a["decision"] for a in bcf_file.read(self.bcf).values()}, {None})

    def test_answers(self):
        self.assertEqual(self.states(self.rows, {}), ({"sink": "requested", "bath": "requested", "lost": "missing"}, []))
        said = self.answer({"V1": ("Approved", "only with a sleeve"), "V2": (None, "Abgelehnt.")})
        self.assertEqual(self.states(self.rows, said)[0], {"sink": "approved", "bath": "rejected", "lost": "missing"})
        first = said[self.topics[0]["guid"]]
        self.assertEqual((first["by"], first["date"], first["comment"]), ("engineer", "2026-02-03", "only with a sleeve"))
        self.assertEqual([p["title"][:4] for p in self.ask(self.rows, said)], ["lost"])  # decided: not asked again

    def test_only_a_clear_word_decides(self):
        for status, comment in (("Closed", None), (None, "not approved"), (None, "approved if moved"), ("Approved", "rejected")):
            self.assertEqual(self.states(self.rows, self.answer({"V1": (status, comment)}))[0]["sink"], "requested", (status, comment))

    def test_moved_request_loses_its_approval(self):
        said = self.answer({"V1": ("Approved", None)})
        moved = json.loads(json.dumps(self.rows))
        moved[3]["max"][2] += 40
        states, stale = self.states(moved, said)
        self.assertEqual((states["sink"], stale), ("requested", ["V1"]))

    def test_several_offices(self):
        yes, no, quiet = self.answer({"V1": ("Approved", None)}), self.answer({"V1": ("Rejected", None)}), self.answer({})
        for files, state in (((yes, yes), "approved"), ((yes, no), "rejected"), ((no, yes), "rejected"), ((yes, quiet), "requested"), ((quiet, yes), "requested")):
            self.assertEqual(self.states(self.rows, bcf_file.merge(files))[0]["sink"], state)


if __name__ == "__main__":
    unittest.main()
