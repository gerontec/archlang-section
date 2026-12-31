#!/usr/bin/env python3
"""A list of pipes and void requests (JSON lines, as ifc2arch.py --services writes them) -> IFC4 discipline model.

    python3 services2ifc.py plan.arch plumbing.jsonl -o plumbing.ifc

Origin and storeys come from the plan, so the model lies over the one arch2ifc.py writes. Nothing of the building is in it.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import arch2ifc
from lang import add_option, t

CLASSES = {"pipe": ("IfcPipeSegment", "RIGIDSEGMENT"), "duct": ("IfcDuctSegment", "RIGIDSEGMENT"), "cable": ("IfcCableSegment", "CABLESEGMENT"),
           "cable_carrier": ("IfcCableCarrierSegment", "CABLETRAYSEGMENT")}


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
                self.row(storey, r)

    def row(self, storey, r):
        e, key = self.e, (r["type"], r["level"], r["id"])
        common = dict(GlobalId=self.guid(*key), Name=r["id"])
        flat = e("IfcAxis2Placement2D", Location=self.pt(0, 0))
        if r["type"] in CLASSES:
            a, b = ((p[0], -p[1], p[2]) for p in (r["from"], r["to"]))
            length = math.dist(a, b)
            z = [(q - p) / length for p, q in zip(a, b)]
            x = (0, 0, 1) if abs(z[2]) < 0.9 else (1, 0, 0)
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
        elif r["type"] == "void_request":
            lo, hi = r["min"], r["max"]
            size = [abs(q - p) for p, q in zip(lo, hi)]
            profile = e("IfcRectangleProfileDef", ProfileType="AREA", Position=flat, XDim=size[0], YDim=size[1])
            solid = e("IfcExtrudedAreaSolid", SweptArea=profile, Position=self.e("IfcAxis2Placement3D", Location=self.pt(0, 0, 0)), ExtrudedDirection=self.dir(0, 0, 1), Depth=size[2])
            at = ((lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, min(lo[2], hi[2]))
            product = e("IfcBuildingElementProxy", ObjectPlacement=self.place(storey.ObjectPlacement, at), Representation=self.shape([solid], "SweptSolid"), PredefinedType="PROVISIONFORVOID", **common)
        else:
            print(t(f"note: {r['id']} ({r['type']}) is not written", f"Hinweis: {r['id']} ({r['type']}) wird nicht geschrieben"), file=sys.stderr)
            return
        self.pset(product, "ArchLang_Service", {k: r[k] for k in ("status", "note", "for") if r.get(k)}, key)
        self.add(storey, product)
        if r.get("system"):
            self.systems.setdefault(r["system"], []).append(product)

    def run(self):
        self.systems = {}
        super().run()
        for name, items in self.systems.items():
            s = self.e("IfcDistributionSystem", GlobalId=self.guid("system", name), Name=name, PredefinedType="NOTDEFINED")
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
    print(f"{out}: {len(model.by_type('IfcFlowSegment'))} " + t("segments", "Leitungsstücke") + f", {len(model.by_type('IfcBuildingElementProxy'))} " + t("void requests", "Durchbruchsanfragen"))


if __name__ == "__main__":
    main()
