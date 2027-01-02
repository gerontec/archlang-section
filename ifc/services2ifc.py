#!/usr/bin/env python3
"""A list of pipes and void requests (JSON lines, as ifc2arch.py --services writes them) -> IFC4 discipline model.

    python3 services2ifc.py plan.arch plumbing.jsonl -o plumbing.ifc

Origin and storeys come from the plan, so the model lies over the one arch2ifc.py writes. Nothing of the building is in it.
Where pipes of one system meet, a fitting (bend, junction, transition) is written and the ports are connected, so other
programs can follow the run. Its body is a ball that marks the place, not a product. A list that brings its own fittings keeps those.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import ifcopenshell.util.placement

import arch2ifc
import joints
from lang import add_option, t

CLASSES = {"pipe": ("IfcPipeSegment", "RIGIDSEGMENT"), "duct": ("IfcDuctSegment", "RIGIDSEGMENT"), "cable": ("IfcCableSegment", "CABLESEGMENT"),
           "cable_carrier": ("IfcCableCarrierSegment", "CABLETRAYSEGMENT")}


# type -> (IFC class, PredefinedType) of a thing given as a box; a row may name its own pair with ifc_class and predefined
BOXES = {"fitting": ("IfcPipeFitting", "NOTDEFINED"), "terminal": ("IfcWasteTerminal", "NOTDEFINED"), "controller": ("IfcValve", "NOTDEFINED"),
         "appliance": ("IfcElectricAppliance", "NOTDEFINED"), "chamber": ("IfcDistributionChamberElement", "NOTDEFINED")}
ALLOWED = {"IfcPipeFitting", "IfcWasteTerminal", "IfcSanitaryTerminal", "IfcValve", "IfcFlowMeter", "IfcElectricAppliance", "IfcDistributionChamberElement", "IfcTank"}


def read(path):
    return [json.loads(line) for line in Path(path).read_text(encoding="utf-8").splitlines() if line.strip()]


class Services(arch2ifc.Writer):
    def __init__(self, data, rows, name):
        self.rows, self.discipline = rows, name
        known = {l["level"] for l in data["scene"]["levels"]}
        lost = sorted({str(r["level"]) for r in rows} - {str(k) for k in known})
        if lost:
            sys.exit("services2ifc: " + t(f"the plan has no level {', '.join(lost)}; it has {sorted(known)}", f"der Plan hat kein Geschoss {', '.join(lost)}; vorhanden: {sorted(known)}"))
        super().__init__(data)

    def guid(self, *key):
        return super().guid("services", self.discipline, *key)

    def storey(self, l, storey):
        for r in self.rows:
            if r["level"] == l["level"]:
                self.home[id(r)] = storey
                self.row(storey, r)
        if l["elevation"] == max(x["elevation"] for x in self.data["scene"]["levels"]):  # every storey's pipes are there, the storeys' contents are not written yet
            self.connect()

    def row(self, storey, r):
        e, key = self.e, (r["type"], r["level"], r["id"])
        common = dict(GlobalId=self.guid(*key), Name=r["id"])
        flat = e("IfcAxis2Placement2D", Location=self.pt(0, 0))
        if "points" in r and r["type"] in CLASSES and "diameter" in r:  # one length of pipe, bent: no fittings in it
            a, *_ = pts = [(p[0], -p[1], p[2]) for p in r["points"]]
            line = e("IfcPolyline", Points=[self.pt(*(q - p for p, q in zip(a, b))) for b in pts])
            solid = e("IfcSweptDiskSolid", Directrix=line, Radius=r["diameter"] / 2)
            cls, kind = CLASSES[r["type"]]
            product = e(cls, ObjectPlacement=self.place(storey.ObjectPlacement, a), Representation=self.shape([solid], "AdvancedSweptSolid"), PredefinedType="FLEXIBLESEGMENT" if r["type"] in ("pipe", "duct") else kind, **common)
            q = e("IfcQuantityLength", Name="Length", LengthValue=sum(map(math.dist, pts, pts[1:])))
            q = e("IfcElementQuantity", GlobalId=self.guid(*key, "length"), Name=f"Qto_{cls[3:]}BaseQuantities", Quantities=[q])
            e("IfcRelDefinesByProperties", GlobalId=self.guid(*key, "length", "rel"), RelatedObjects=[product], RelatingPropertyDefinition=q)
        elif r["type"] in CLASSES:
            if math.dist(r["from"], r["to"]) < 1:
                print(t(f"note: {r['id']} has no length and is not written", f"Hinweis: {r['id']} hat keine Länge und wird nicht geschrieben"), file=sys.stderr)
                return
            a, b = ((p[0], -p[1], p[2]) for p in (r["from"], r["to"]))
            length = math.dist(a, b)
            z = [(q - p) / length for p, q in zip(a, b)]
            x = (0, 0, 1) if abs(z[2]) < 0.9 else (1, 0, 0)
            x = joints.unit([p - q * sum(u * v for u, v in zip(x, z)) for p, q in zip(x, z)])  # square to the axis: not every reader makes it so
            axis = e("IfcAxis2Placement3D", Location=self.pt(*a), Axis=self.dir(*z), RefDirection=self.dir(*x))
            if "diameter" in r:
                profile = e("IfcCircleProfileDef", ProfileType="AREA", Position=flat, Radius=r["diameter"] / 2)
            else:  # the taller side of a duct stands upright: local x points up
                profile = e("IfcRectangleProfileDef", ProfileType="AREA", Position=flat, XDim=float(r["height"]), YDim=float(r["width"]))
            solid = e("IfcExtrudedAreaSolid", SweptArea=profile, Position=self.e("IfcAxis2Placement3D", Location=self.pt(0, 0, 0)), ExtrudedDirection=self.dir(0, 0, 1), Depth=length)
            cls, kind = CLASSES[r["type"]]
            product = e(cls, ObjectPlacement=e("IfcLocalPlacement", PlacementRelTo=storey.ObjectPlacement, RelativePlacement=axis), Representation=self.shape([solid], "SweptSolid"), PredefinedType=kind, **common)
            if r.get("dn"):
                s = e("IfcPropertySingleValue", Name="NominalDiameter", NominalValue=e("IfcPositiveLengthMeasure", float(r["dn"])))
                p = e("IfcPropertySet", GlobalId=self.guid(*key, "size"), Name="Pset_PipeSegmentTypeCommon", HasProperties=[s])
                e("IfcRelDefinesByProperties", GlobalId=self.guid(*key, "size", "rel"), RelatedObjects=[product], RelatingPropertyDefinition=p)
        elif (r["type"] == "void_request" or r["type"] in BOXES) and "min" in r:
            lo, hi = r["min"], r["max"]
            size = [abs(q - p) for p, q in zip(lo, hi)]
            profile = e("IfcRectangleProfileDef", ProfileType="AREA", Position=flat, XDim=size[0], YDim=size[1])
            solid = e("IfcExtrudedAreaSolid", SweptArea=profile, Position=self.e("IfcAxis2Placement3D", Location=self.pt(0, 0, 0)), ExtrudedDirection=self.dir(0, 0, 1), Depth=size[2])
            at = ((lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, min(lo[2], hi[2]))
            product = e("IfcBuildingElementProxy", ObjectPlacement=self.place(storey.ObjectPlacement, at), Representation=self.shape([solid], "SweptSolid"), PredefinedType="PROVISIONFORVOID", **common) if r["type"] == "void_request" else self.device(r, ObjectPlacement=self.place(storey.ObjectPlacement, at), Representation=self.shape([solid], "SweptSolid"), **common)
        else:
            print(t(f"note: {r['id']} ({r['type']}) is not written", f"Hinweis: {r['id']} ({r['type']}) wird nicht geschrieben"), file=sys.stderr)
            return
        self.pset(product, "ArchLang_Service", {k: r[k] for k in ("status", "note", "for") if r.get(k)}, key)
        self.add(storey, product)
        self.made[id(r)] = product
        if r.get("system"):
            self.systems.setdefault(r["system"], []).append(product)

    def device(self, r, **kw):
        cls, kind = BOXES[r["type"]]
        if r.get("ifc_class", cls) in ALLOWED | {cls}:
            cls, kind = r.get("ifc_class", cls), r.get("predefined", kind)
        try:
            return self.e(cls, PredefinedType=kind, **kw)
        except (RuntimeError, TypeError, ValueError):
            sys.exit("services2ifc: " + t(f"{r['id']}: {cls} has no type {r.get('predefined')}", f"{r['id']}: {cls} kennt keinen Typ {r.get('predefined')}"))

    def ball(self, radius):
        """Half a disc turned once round: every program reads a revolved solid."""
        e = self.e
        arc = e("IfcTrimmedCurve", BasisCurve=e("IfcCircle", Position=e("IfcAxis2Placement2D", Location=self.pt(0, 0)), Radius=radius), Trim1=[self.pt(0, -radius)], Trim2=[self.pt(0, radius)], SenseAgreement=True, MasterRepresentation="CARTESIAN")
        line = e("IfcPolyline", Points=[self.pt(0, radius), self.pt(0, -radius)])
        edge = e("IfcCompositeCurve", Segments=[e("IfcCompositeCurveSegment", Transition="CONTINUOUS", SameSense=True, ParentCurve=c) for c in (arc, line)], SelfIntersect=False)
        profile = e("IfcArbitraryClosedProfileDef", ProfileType="AREA", OuterCurve=edge)
        axis = e("IfcAxis1Placement", Location=self.pt(0, 0, 0), Axis=self.dir(0, 1, 0))
        return e("IfcRevolvedAreaSolid", SweptArea=profile, Position=e("IfcAxis2Placement3D", Location=self.pt(0, 0, 0)), Axis=axis, Angle=2 * math.pi)

    def port(self, product, key, at, flow):
        """A connection point on a product; `at` in project coordinates."""
        local = ifcopenshell.util.placement.get_local_placement(product.ObjectPlacement)
        d = [p - local[i][3] for i, p in enumerate(at)]
        inside = [sum(local[j][i] * d[j] for j in range(3)) for i in range(3)]
        p = self.e("IfcDistributionPort", GlobalId=self.guid("port", *key), Name=str(key[-1]), ObjectPlacement=self.place(product.ObjectPlacement, inside), FlowDirection=flow, PredefinedType="PIPE")
        self.ports.setdefault(product.id(), (product, []))[1].append(p)
        return p

    def connect(self):
        levels = sorted(self.data["scene"]["levels"], key=lambda l: l["elevation"])
        zero = next((l for l in levels if l["level"] == 0), levels[0])["elevation"]  # as Writer.run places the storeys
        base = {l["level"]: (l["elevation"] - zero) / 1e3 for l in levels}
        given = any(r["type"] == "fitting" for r in self.rows)
        for j in joints.joints(self.rows, base):
            ends = [(self.rows[i], side) for i, side in j["ends"]]
            members = ends + [(self.rows[i], "through") for i in j["through"]]
            if any(id(r) not in self.made for r, _ in members):
                continue
            names = sorted(f"{r['level']}/{r['id']}/{side}" for r, side in members)
            flow = {"from": "SINK", "to": "SOURCE", "through": "SOURCEANDSINK"}
            mine = [self.port(self.made[id(r)], ("pipe", *names, f"{r['id']} {side}"), j["at"], flow[side]) for r, side in members]
            if j["kind"] and not given:
                first = max((r for r, _ in members), key=lambda r: (r["level"], r["id"]))
                storey = self.home[id(first)]
                at = (*j["at"][:2], j["at"][2] - base[first["level"]])
                label = {"BEND": t("Bend", "Bogen"), "JUNCTION": t("Junction", "Abzweig"), "TRANSITION": t("Transition", "Übergang")}[j["kind"]]
                f = self.e("IfcPipeFitting", GlobalId=self.guid("fitting", *names), Name=f"{label} " + " / ".join(dict.fromkeys(r["id"] for r, _ in members)), PredefinedType=j["kind"],
                           ObjectPlacement=self.place(storey.ObjectPlacement, at), Representation=self.shape([self.ball(j["radius"] * 1.15)], "SweptSolid"))
                old = all(str(r.get("status", "")).lower().startswith(("existing", "bestand")) for r, _ in members)
                self.pset(f, "ArchLang_Service", {"status": first["status"] if old else None, "note": t("marks the joint, not a product", "markiert die Verbindung, kein Produkt")}, ("fitting", *names))
                self.add(storey, f)
                if first.get("system"):
                    self.systems[first["system"]].append(f)
                theirs = [self.port(f, ("fitting", *names, f"{r['id']} {side}"), j["at"], "SOURCEANDSINK") for r, side in members]
                pairs = list(zip(mine, theirs))
            else:
                pairs = list(zip(mine, mine[1:]))[:1]
            for a, b in pairs:
                self.e("IfcRelConnectsPorts", GlobalId=self.guid("ports", a.GlobalId, b.GlobalId), RelatingPort=a, RelatedPort=b)
        for product, ports in self.ports.values():
            self.e("IfcRelNests", GlobalId=self.guid("nests", product.GlobalId), RelatingObject=product, RelatedObjects=ports)

    def run(self):
        self.systems, self.made, self.ports, self.home = {}, {}, {}, {}
        kinds = {r["system"]: r["system_type"] for r in self.rows if r.get("system") and r.get("system_type")}
        super().run()
        for name, items in self.systems.items():
            s = self.e("IfcDistributionSystem", GlobalId=self.guid("system", name), Name=name, PredefinedType=kinds.get(name, "NOTDEFINED"))
            self.e("IfcRelAssignsToGroup", GlobalId=self.guid("system", name, "rel"), RelatedObjects=items, RelatingGroup=s)
            self.e("IfcRelServicesBuildings", GlobalId=self.guid("system", name, "serves"), RelatingSystem=s, RelatedBuildings=[self.building])
        return self.f


def main():
    ap = argparse.ArgumentParser(description=t("Write pipes and void requests as an IFC4 discipline model", "Leitungen und Durchbruchsanfragen als IFC4-Teilmodell schreiben"))
    ap.add_argument("plan", help=t("the .arch file, for origin and storeys", "die .arch-Datei, für Nullpunkt und Geschosse"))
    ap.add_argument("services", help=t("the list, one JSON object per line", "die Liste, ein JSON-Objekt je Zeile"))
    ap.add_argument("-o", "--out")
    add_option(ap)
    a = ap.parse_args()
    out = Path(a.out) if a.out else Path(a.services).with_suffix(".ifc")
    rows = read(a.services)
    model = Services(arch2ifc.facts(a.plan), rows, Path(a.services).stem).run()
    model.write(str(out))
    print(f"{out}: {len(model.by_type('IfcFlowSegment'))} " + t("segments", "Leitungsstücke") + f", {len(model.by_type('IfcFlowFitting'))} " + t("fittings", "Formstücke") + f", {len(model.by_type('IfcBuildingElementProxy'))} " + t("void requests", "Durchbruchsanfragen"))


if __name__ == "__main__":
    main()
