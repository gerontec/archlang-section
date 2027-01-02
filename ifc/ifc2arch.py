#!/usr/bin/env python3
"""IFC (2x3 or 4) -> ArchLang.

    python3 ifc2arch.py architect.ifc -o plan.arch              walls, openings, rooms, columns as a draft plan
    python3 ifc2arch.py plumber.ifc --services plumber.jsonl    pipes, ducts, cables, provisions for voids, one per line
    python3 ifc2arch.py any.ifc --report

ArchLang keeps no building services, so they go to a list beside the plan. What cannot be carried is reported by class
and count; nothing is dropped silently.
"""
import argparse
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.element as element
import ifcopenshell.util.placement as placement
import ifcopenshell.util.unit as unit
import lang
import numpy as np
from lang import t, word
from shapely.geometry import MultiPoint, Polygon
from shapely.ops import unary_union

SERVICES = {  # IFC class -> type in the list; subclasses (IFC4 segments) come with their parent
    "IfcFlowSegment": "segment", "IfcFlowFitting": "fitting", "IfcFlowTerminal": "terminal", "IfcFlowController": "controller",
    "IfcFlowMovingDevice": "device", "IfcFlowStorageDevice": "device", "IfcFlowTreatmentDevice": "device", "IfcEnergyConversionDevice": "device",
    "IfcDistributionControlElement": "control", "IfcDistributionChamberElement": "chamber",
}
MEDIUM = {"IfcPipeSegment": "pipe", "IfcDuctSegment": "duct", "IfcCableSegment": "cable", "IfcCableCarrierSegment": "cable_carrier"}
CARRIED = ("IfcWall", "IfcDoor", "IfcWindow", "IfcOpeningElement", "IfcColumn", "IfcChimney", "IfcSpace")
USES = set("bath bedroom circulation dining ensuite entry garage hall kitchen laundry living office storage utility wc".split())


class Reader:
    def __init__(self, path):
        self.path = str(path)
        self.f = ifcopenshell.open(self.path)
        self.mm = unit.calculate_unit_scale(self.f) * 1000
        self.settings = ifcopenshell.geom.settings()
        self.settings.set("use-world-coords", True)
        self.settings.set("disable-opening-subtractions", True)
        self.skipped, self.notes = Counter(), []
        self.levels = self.storeys()

    # --- geometry ------------------------------------------------------------------------------------------------
    def vertices(self, product):
        """World vertices in millimetres (IFC axes), or None without a body."""
        if not product.Representation:
            return None
        try:
            shape = ifcopenshell.geom.create_shape(self.settings, product)
        except RuntimeError:
            return None
        v = np.array(shape.geometry.verts).reshape(-1, 3) * 1000
        return v if len(v) else None

    def footprint(self, product):
        """Plan outline of a solid: the union of its faces seen from above."""
        try:
            g = ifcopenshell.geom.create_shape(self.settings, product).geometry
        except RuntimeError:
            return None
        v = np.array(g.verts).reshape(-1, 3)[:, :2] * 1000
        tri = [Polygon(v[list(g.faces[i:i + 3])]) for i in range(0, len(g.faces), 3)]
        merged = unary_union([t.buffer(0.01, join_style="mitre") for t in tri if t.area > 1])
        merged = merged.buffer(-0.01, join_style="mitre").simplify(0.5)
        return max(getattr(merged, "geoms", [merged]), key=lambda p: p.area) if not merged.is_empty else None

    def matrix(self, product):
        m = np.array(placement.get_local_placement(product.ObjectPlacement), dtype=float)
        m[:3, 3] *= self.mm
        return m

    # --- storeys -------------------------------------------------------------------------------------------------
    def storeys(self):
        rows = sorted(({"ifc": s, "z": self.matrix(s)[2, 3] if s.ObjectPlacement else (s.Elevation or 0) * self.mm} for s in self.f.by_type("IfcBuildingStorey")), key=lambda r: r["z"])
        if not rows:
            sys.exit("ifc2arch: " + t("the file has no IfcBuildingStorey", "die Datei enthält kein IfcBuildingStorey"))
        base = min(range(len(rows)), key=lambda i: abs(rows[i]["z"]))
        for i, r in enumerate(rows):
            own = self.own(r["ifc"], "ArchLang_Storey")
            r["level"] = own.get("Level", i - base)
            r["name"] = r["ifc"].LongName or r["ifc"].Name or f"Level {r['level']}"
            r["height"] = rows[i + 1]["z"] - r["z"] if i + 1 < len(rows) else own.get("StoreyHeight")
        return rows

    def level_of(self, product):
        for _ in range(8):
            if product is None:
                return None
            hit = next((r for r in self.levels if r["ifc"] == product), None)
            if hit:
                return hit
            product = element.get_container(product) or element.get_aggregate(product)
        return None

    def level_at(self, product, z):
        """The storey a product says it is in; without one, the storey its middle is in."""
        return self.level_of(product) or max((r for r in self.levels if r["z"] <= z + 1), key=lambda r: r["z"], default=self.levels[0])

    @staticmethod
    def own(product, name="ArchLang_Element"):
        return element.get_psets(product).get(name, {})

    # --- building ------------------------------------------------------------------------------------------------
    def wall(self, w):
        foot, verts = self.footprint(w), self.vertices(w)
        if foot is None:
            return None
        axis = self.axis_direction(w)
        if axis is None:
            box = list(foot.minimum_rotated_rectangle.exterior.coords)
            axis = max(((np.subtract(box[1], box[0])), np.subtract(box[2], box[1])), key=np.linalg.norm)
            axis = axis / np.linalg.norm(axis)
        n = np.array([-axis[1], axis[0]])
        pts = np.array(foot.exterior.coords)
        s, across = pts @ axis, pts @ n
        length, thick = np.ptp(s), np.ptp(across)
        own, level = self.own(w), self.level_at(w, verts[:, 2].mean())
        if "Thickness" in own and own.get("Category") and thick < own["Thickness"] + 1 and self.axis_direction(w) is not None:
            # our own wall: a thicker neighbour may have taken most of its body, the axis still says where it runs
            thick, mid = own["Thickness"], float(self.matrix(w)[:2, 3] @ n)
        elif thick < 1 or foot.area < 0.75 * length * thick:
            return None  # curved, or an L in one body
        else:
            mid = (across.min() + across.max()) / 2  # the centre of the body: the reference line may lie on a face
        common = element.get_psets(w).get("Pset_WallCommon", {})
        external = common.get("IsExternal")
        return {"ifc": w, "level": level, "a": axis * s.min() + n * mid, "b": axis * s.max() + n * mid, "t": round(float(thick), 1), "h": float(np.ptp(verts[:, 2])),
                "cat": own.get("Category") or ("exterior" if external else "partition"), "id": own.get("Id") or w.Name or "wall", "bearing": common.get("LoadBearing") is True,
                "material": own.get("Material")}

    def axis_direction(self, w):
        for rep in w.Representation.Representations if w.Representation else []:
            if rep.RepresentationIdentifier == "Axis" and len(rep.Items) == 1 and rep.Items[0].is_a("IfcPolyline") and len(rep.Items[0].Points) == 2:
                p, q = (np.array(c.Coordinates[:2], dtype=float) for c in rep.Items[0].Points)
                d = self.matrix(w)[:2, :2] @ (q - p)
                return d / np.linalg.norm(d)
        return None

    def openings(self, w):
        for rel in w["ifc"].HasOpenings or []:
            void = rel.RelatedOpeningElement
            v = self.vertices(void)
            if v is None:
                self.skipped["IfcOpeningElement " + t("without a shape", "ohne Geometrie")] += 1
                continue
            axis = (w["b"] - w["a"]) / np.linalg.norm(w["b"] - w["a"])
            s = (v[:, :2] - w["a"]) @ axis
            fill = next((r.RelatedBuildingElement for r in void.HasFillings or []), None)
            kind = "opening" if fill is None else {"IfcDoor": "door", "IfcWindow": "window"}.get(fill.is_a().replace("StandardCase", ""), "opening")
            out = {"kind": kind, "at": w["a"] + axis * (s.min() + s.max()) / 2, "width": float(np.ptp(s)), "sill": float(v[:, 2].min() - w["level"]["z"]),
                   "head": float(v[:, 2].max() - w["level"]["z"]), "id": (fill or void).Name or kind, "wall": w}
            if kind == "door":
                self.door(out, fill)
            if kind != "window" and out["sill"] > 20:
                if kind == "opening":  # a hatch or a duct hole, not a way through
                    self.notes.append(t(f"wall hole {void.Name or void.GlobalId} in {w['id']}: {out['width']:.0f} wide, from {out['sill']:.0f} to {out['head']:.0f} above the floor, not carried",
                                        f"Wandloch {void.Name or void.GlobalId} in {w['id']}: {out['width']:.0f} breit, von {out['sill']:.0f} bis {out['head']:.0f} über Boden, nicht übernommen"))
                    continue
            yield out

    def door(self, out, door):
        kind = getattr(door, "OperationType", None)
        if not kind:
            style = element.get_type(door)
            kind = getattr(style, "OperationType", None)
        kind = kind or ""
        out["door"] = self.own(door).get("Kind") or next((k for s, k in (("DOUBLE", "double"), ("SLIDING", "sliding"), ("FOLDING", "bifold"), ("ROLLINGUP", "garage")) if s in kind), "hinged")
        if kind.startswith(("SINGLE_SWING", "DOUBLE_DOOR_SINGLE")) and door.ObjectPlacement:
            m = self.matrix(door)  # x along the wall, the leaf opens towards +y; LEFT hinges on the side of x = 0
            left = "RIGHT" not in kind
            out["swing"], out["hinge_dir"] = m[:2, 1], -m[:2, 0] if left else m[:2, 0]

    def building(self):
        walls = []
        for w in self.f.by_type("IfcWall") + (self.f.by_type("IfcChimney") if self.f.schema != "IFC2X3" else []):
            if w.is_a("IfcChimney"):
                self.skipped["IfcChimney"] += 1
                continue
            got = self.wall(w)
            if got is None or got["level"] is None:
                self.skipped["IfcWall " + t("(curved, bent or without a shape)", "(gebogen, abgewinkelt oder ohne Geometrie)")] += 1
                self.notes.append(t(f"wall {w.Name or w.GlobalId}: not a straight wall, not carried", f"Wand {w.Name or w.GlobalId}: keine gerade Wand, nicht übernommen"))
                continue
            walls.append(got)
        self.join(walls)
        ways = [o for w in walls for o in self.openings(w)]
        rooms = [r for r in map(self.room, self.f.by_type("IfcSpace")) if r]
        for r in rooms:
            r["ring"] = r["outline"] or to_centrelines(r["ring"], [w for w in walls if w["level"] is r["level"]])
        columns = []
        for c in self.f.by_type("IfcColumn"):
            v = self.vertices(c)
            if v is None:
                self.skipped["IfcColumn " + t("without a shape", "ohne Geometrie")] += 1
                continue
            columns.append({"level": self.level_at(c, v[:, 2].mean()), "id": c.Name or "column", "lo": v[:, :2].min(0), "hi": v[:, :2].max(0)})
        services = {i for cls in SERVICES for i in self.ids(cls)}
        for p in self.f.by_type("IfcElement"):
            if p.id() not in services and not p.is_a("IfcElementAssembly") and not any(self.is_a(p, c) for c in CARRIED):
                self.skipped[p.is_a()] += 1
        return walls, ways, rooms, columns

    def is_a(self, p, cls):
        try:
            return p.is_a(cls)
        except RuntimeError:
            return False

    def ids(self, cls):
        try:
            return [p.id() for p in self.f.by_type(cls)]
        except RuntimeError:
            return []

    @staticmethod
    def join(walls):
        """BIM walls stop at each other's faces: run each end on to the centreline of the wall it meets."""
        for w in walls:
            u = (w["b"] - w["a"]) / np.linalg.norm(w["b"] - w["a"])
            for end in ("a", "b"):
                best = None
                for o in walls:
                    if o is w or o["level"] is not w["level"]:
                        continue
                    v = (o["b"] - o["a"]) / np.linalg.norm(o["b"] - o["a"])
                    cross = u[0] * v[1] - u[1] * v[0]
                    if abs(cross) < 0.05:
                        continue
                    r = o["a"] - w[end]
                    s = (r[0] * v[1] - r[1] * v[0]) / cross
                    along = float((w[end] + u * s - o["a"]) @ v)
                    if abs(s) <= (o["t"] + w["t"]) / 2 + 30 and -w["t"] / 2 - 30 <= along <= np.linalg.norm(o["b"] - o["a"]) + w["t"] / 2 + 30:
                        if best is None or abs(s) < abs(best):
                            best = s
                if best is not None:
                    w["new_" + end] = w[end] + u * best
        for w in walls:
            for end in ("a", "b"):
                w[end] = w.pop("new_" + end, w[end])

    def room(self, s):
        foot, level = self.footprint(s) if s.Representation else None, self.level_of(s)
        if foot is None or level is None:
            self.skipped["IfcSpace " + t("without a shape", "ohne Geometrie")] += 1
            return None
        own = self.own(s)
        return {"level": level, "id": s.Name or "room", "label": s.LongName or s.Name or "", "uses": [u for u in own.get("Uses", "").split() if u in USES], "ring": list(foot.exterior.coords)[:-1],
                "outline": self.outline(s) if own else None}

    def outline(self, s):
        """The room to the wall centrelines, which our own files state as FootPrint."""
        items = [i for rep in s.Representation.Representations if rep.RepresentationIdentifier == "FootPrint" for i in rep.Items]
        if len(items) != 1 or not items[0].is_a("IfcPolyline"):
            return None
        m = self.matrix(s)
        return [m[:2, :2] @ (np.array(p.Coordinates[:2]) * self.mm) + m[:2, 3] for p in items[0].Points[:-1]]

    # --- building services ---------------------------------------------------------------------------------------
    def services(self):
        rows, seen = [], set()
        for cls, kind in SERVICES.items():
            for i in self.ids(cls):
                if i not in seen:
                    seen.add(i)
                    rows.append(self.service(self.f.by_id(i), kind))
        for p in self.f.by_type("IfcBuildingElementProxy") + (self.f.by_type("IfcVirtualElement")):
            kind = str(getattr(p, "PredefinedType", None) or p.ObjectType or "").replace(" ", "").upper()
            if kind == "PROVISIONFORVOID" or (p.ObjectType or "").replace(" ", "").upper() == "PROVISIONFORVOID":
                rows.append(self.service(p, "void_request"))
        rows = [r for r in rows if r]
        return sorted(rows, key=lambda r: (r["level"], r["type"], r["id"], r["guid"]))

    def service(self, p, kind):
        v = self.vertices(p)
        if v is None:
            self.skipped[p.is_a() + " " + t("without a shape", "ohne Geometrie")] += 1
            return None
        level = self.level_at(p, v[:, 2].mean())
        systems = sorted({r.RelatingGroup.Name or r.RelatingGroup.is_a() for r in p.HasAssignments or [] if r.is_a("IfcRelAssignsToGroup") and r.RelatingGroup.is_a("IfcSystem")})
        row = {"id": p.Name or p.Tag or p.GlobalId, "type": MEDIUM.get(p.is_a(), kind) if kind == "segment" else kind, "ifc_class": p.is_a(), "level": level["level"], "system": systems[0] if systems else None}
        medium = sorted({r.RelatingGroup.PredefinedType for r in p.HasAssignments or [] if r.is_a("IfcRelAssignsToGroup") and r.RelatingGroup.is_a("IfcDistributionSystem") and r.RelatingGroup.PredefinedType} - {"NOTDEFINED", "USERDEFINED"})
        if medium:
            row["system_type"] = medium[0]
        own_type = getattr(p, "PredefinedType", None)
        if kind not in ("segment", "void_request") and own_type not in (None, "NOTDEFINED", "USERDEFINED"):
            row["predefined"] = own_type
        page = lambda q: [round(float(q[0]), 1), round(-float(q[1]), 1), round(float(q[2] - level["z"]), 1)]
        bent = self.bent(p) if kind == "segment" else None
        if bent:
            points, radius = bent
            row.update({"points": [page(q) for q in points], "length": round(sum(map(math.dist, points, points[1:])), 1), "diameter": round(2 * radius, 1)})
        elif kind == "segment":
            c = v.mean(0)
            axis = np.linalg.svd(np.unique(v.round(3), axis=0) - c)[2][0]
            solid = self.sweep(p)
            axis = solid if solid is not None else axis
            s = (v - c) @ axis
            off = (v - c) - np.outer(s, axis)
            mid = c + (off.min(0) + off.max(0)) / 2
            row.update({"from": page(mid + axis * s.min()), "to": page(mid + axis * s.max()), "length": round(float(np.ptp(s)), 1), **cross_section(v, axis)})
            dn = next((q["NominalDiameter"] for q in element.get_psets(p).values() if isinstance(q.get("NominalDiameter"), (int, float))), None)
            if dn:
                row["dn"] = round(dn * self.mm)
        else:
            row.update({"min": page([v[:, 0].min(), v[:, 1].max(), v[:, 2].min()]), "max": page([v[:, 0].max(), v[:, 1].min(), v[:, 2].max()])})
        row.update({k: v for k, v in self.own(p, "ArchLang_Service").items() if k in ("status", "for", "note")})
        row["guid"] = p.GlobalId
        return row

    def bent(self, p):
        """(points, radius) of a pipe swept along a polyline, in world axes."""
        items = [i for r in p.Representation.Representations if r.RepresentationIdentifier == "Body" for i in r.Items]
        if len(items) != 1 or not items[0].is_a("IfcSweptDiskSolid") or not items[0].Directrix.is_a("IfcPolyline"):
            return None
        m = self.matrix(p)
        return [(m @ [*(c * self.mm for c in q.Coordinates), 1])[:3] for q in items[0].Directrix.Points], items[0].Radius * self.mm

    def sweep(self, p):
        """Direction of a single extruded body in world axes; surer than the vertex cloud for a short pipe."""
        items = [i for r in p.Representation.Representations if r.RepresentationIdentifier == "Body" for i in r.Items]
        if len(items) != 1 or not items[0].is_a("IfcExtrudedAreaSolid"):
            return None
        d = np.array(items[0].ExtrudedDirection.DirectionRatios, dtype=float)
        if items[0].Position:
            d = np.array(placement.get_axis2placement(items[0].Position))[:3, :3] @ d
        d = self.matrix(p)[:3, :3] @ d
        return d / np.linalg.norm(d)


def cross_section(v, axis):
    helper = np.array([0, 0, 1.0]) if abs(axis[2]) < 0.9 else np.array([1.0, 0, 0])
    a = np.cross(axis, helper)
    a /= np.linalg.norm(a)
    hull = MultiPoint(np.c_[v @ a, v @ np.cross(axis, a)]).convex_hull
    box = list(hull.minimum_rotated_rectangle.exterior.coords)
    w, h = sorted((math.dist(box[0], box[1]), math.dist(box[1], box[2])))
    if hull.area < 0.85 * w * h and h - w < 0.05 * h:  # a circle fills 79 % of its box
        return {"diameter": round(max(math.dist(p, q) for p in hull.exterior.coords for q in hull.exterior.coords), 1)}
    return {"width": round(h, 1), "height": round(w, 1)}


def to_centrelines(ring, walls):
    """A space ends at the wall faces, an ArchLang room at the centrelines: move each edge out by half its wall."""
    poly = Polygon(ring)
    if not poly.exterior.is_ccw:
        ring = ring[::-1]
    pts, lines = [np.array(p, dtype=float) for p in ring], []
    for a, b in zip(pts, pts[1:] + pts[:1]):
        L = np.linalg.norm(b - a)
        if L < 1:
            continue
        u = (b - a) / L
        out, shift = np.array([u[1], -u[0]]), 0
        for w in walls:
            v = (w["b"] - w["a"]) / np.linalg.norm(w["b"] - w["a"])
            d = float((w["a"] - a) @ out)
            if abs(u[0] * v[1] - u[1] * v[0]) > 0.01 or abs(d - w["t"] / 2) > 15:
                continue
            s = sorted(((w["a"] - a) @ u, (w["b"] - a) @ u))
            if min(s[1], L) - max(s[0], 0) > 0.3 * min(L, s[1] - s[0]) and d > shift:
                shift = d
        lines.append((a + out * shift, u))
    out = []
    for (p, u), (q, v) in zip(lines[-1:] + lines[:-1], lines):
        cross = u[0] * v[1] - u[1] * v[0]
        if abs(cross) < 0.01:
            out += [q] if abs((q - p) @ np.array([u[1], -u[0]])) < 1 else [p + u * float((q - p) @ u), q]
        else:
            r = q - p
            out.append(p + u * ((r[0] * v[1] - r[1] * v[0]) / cross))
    good = Polygon(out) if len(out) > 2 else None
    return out if good is not None and good.is_valid and good.area >= poly.area * 0.99 else ring


class Names:
    def __init__(self):
        self.used = set()

    def __call__(self, text, kind):
        base = re.sub(r"\W+", "_", str(text), flags=re.ASCII).strip("_") or kind
        if not base[0].isalpha():
            base = f"{kind}_{base}"
        name, n = base, 2
        while name in self.used:
            name, n = f"{base}_{n}", n + 1
        self.used.add(name)
        return name


def chains(walls):
    """Walls of one make that meet end to end in a corner of two become one polyline, so ArchLang joins the corner."""
    key = lambda w: (w["cat"], w["t"], round(w["h"]), w["bearing"], w["material"])
    node = lambda p: (round(float(p[0]) / 2), round(float(p[1]) / 2))
    at = defaultdict(list)
    for w in walls:
        at[(key(w), node(w["a"]))].append(w)
        at[(key(w), node(w["b"]))].append(w)
    todo, out = {id(w): w for w in walls}, []
    while todo:
        _, w = todo.popitem()
        line, members = [w["a"], w["b"]], [w]
        for front in (False, True):
            while True:
                tip = line[0] if front else line[-1]
                near = at[(key(w), node(tip))]
                nxt = [o for o in near if id(o) in todo]
                if len(near) != 2 or not nxt:
                    break
                o = nxt[0]
                del todo[id(o)]
                far = o["b"] if node(o["a"]) == node(tip) else o["a"]
                line.insert(0, far) if front else line.append(far)
                members.append(o)
        closed = len(line) > 3 and node(line[0]) == node(line[-1])
        out.append((line[:-1] if closed else line, closed, members))
    return sorted(out, key=lambda c: min(m["ifc"].id() for m in c[2]))


def text(s):
    return re.sub(r'["{}\\\r\n]', " ", str(s)).strip()


def write_arch(reader, name):
    walls, ways, rooms, columns = reader.building()
    used = [r for r in reader.levels if any(x["level"] is r for x in walls + rooms + columns)]
    if not used:
        sys.exit("ifc2arch: " + t("no wall, room or column to write", "keine Wand, kein Raum und keine Stütze zum Schreiben"))
    corners = np.array([p for w in walls for p in (w["a"], w["b"])] or [c["lo"] for c in columns] or [p for r in rooms for p in r["ring"]])
    # surveyed coordinates are kilometres off the page: bring those, and only those, to the origin
    shift = np.array([corners[:, 0].min(), corners[:, 1].max()]).round() if np.abs(corners).max() > 1e6 else np.zeros(2)
    num = lambda v: f"{round(float(v), 1) + 0:g}" if abs(v) < 1e5 else str(round(float(v)))
    pt = lambda p: f"({num(p[0] - shift[0])},{num(-(p[1] - shift[1]))})"
    lines = ["# " + t(f"From {text(Path(reader.path).name)} by ifc2arch.py: a draft to check.", f"Aus {text(Path(reader.path).name)} mit ifc2arch.py: ein Entwurf zum Prüfen.")]
    if shift.any():
        lines.append("# " + t(f"Origin moved by ({shift[0]:.0f}, {shift[1]:.0f}) mm (IFC east, north).", f"Nullpunkt verschoben um ({shift[0]:.0f}, {shift[1]:.0f}) mm (IFC Ost, Nord)."))
    lines += [f'plan "{text(name)}" {{', "  units mm", "  grid 1"]
    if any(r["level"] == 0 for r in used):
        lines.append("  datum level 0")
    for r in used:
        ids = Names()
        lines.append(f'\n  level {r["level"]} "{text(r["name"])}"' + (f' height {num(r["height"])}' if r["height"] else "") + " {")
        for c in (c for c in rooms if c["level"] is r):
            lines.append(f'    room id={ids(c["id"], "room")} polygon {" ".join(map(pt, c["ring"]))} label "{text(c["label"])}"' + (f' uses {" ".join(c["uses"])}' if c["uses"] else ""))
        named = {}
        for line, closed, members in chains([w for w in walls if w["level"] is r]):
            m = members[0]
            wid = ids(m["id"], "wall")
            direction = {id(w): segment_direction(w, line, closed) for w in members}
            named.update({id(w): (wid, direction[id(w)]) for w in members})
            cat = re.sub(r"\W+", "_", m["cat"], flags=re.ASCII)
            extra = f' material {m["material"]}' if m["material"] and m["material"] not in ("poche", "unspecified") else ""
            if r["height"] is None or abs(m["h"] - r["height"]) > 1:
                extra += f' height {num(m["h"])}'
            lines.append(f'    wall id={wid} {cat} thickness {num(m["t"])}{extra}{" load_bearing" if m["bearing"] else ""} {{ {" ".join(map(pt, line))}{" close" if closed else ""} }}')
        for o in (o for o in ways if o["wall"]["level"] is r):
            wid, u = named[id(o["wall"])]
            s = f'    {o["kind"]} id={ids(o["id"], o["kind"])} '
            if o["kind"] == "door" and o["door"] != "hinged":
                s += o["door"] + " "
            s += f'at {pt(o["at"])} width {num(o["width"])} wall {wid}'
            if "swing" in o:
                if o["door"] == "hinged":
                    s += f' hinge near {"end" if o["hinge_dir"] @ u > 0 else "start"}'
                right = np.array([u[1], -u[0]])  # right-hand side of travel: the same on the page and in IFC
                s += f' swing {"in" if o["swing"] @ right > 0 else "out"}'
            if o["kind"] == "window":
                s += f' sill {num(max(o["sill"], 0))}'
            lines.append(s + f' head {num(o["head"])}')
        for c in (c for c in columns if c["level"] is r):
            w, h = c["hi"] - c["lo"]
            lines.append(f'    column id={ids(c["id"], "column")} at {pt((c["lo"][0], c["hi"][1]))} size {num(w)}x{num(h)}')
        lines.append("  }")
    return "\n".join(lines + ["}", ""]), {"levels": len(used), "walls": len(walls), "rooms": len(rooms), "columns": len(columns), **Counter(o["kind"] + "s" for o in ways)}


def segment_direction(w, line, closed):
    pts = line + (line[:1] if closed else [])
    mid = (w["a"] + w["b"]) / 2
    a, b = min(zip(pts, pts[1:]), key=lambda s: np.linalg.norm((s[0] + s[1]) / 2 - mid))
    return (b - a) / np.linalg.norm(b - a)


def main():
    ap = argparse.ArgumentParser(description=t("Read an IFC file into ArchLang", "Eine IFC-Datei in ArchLang einlesen"))
    ap.add_argument("ifc")
    ap.add_argument("-o", "--out", help=t("write the building as an .arch draft", "das Gebäude als .arch-Entwurf schreiben"))
    ap.add_argument("--services", help=t("write pipes, ducts, cables and provisions for voids as JSON lines", "Rohre, Kanäle, Kabel und Durchbruchsvorschläge als JSON-Zeilen schreiben"))
    ap.add_argument("--report", action="store_true", help=t("only count what is in the file", "nur zählen, was in der Datei steht"))
    lang.add_option(ap)
    a = ap.parse_args()
    if not (a.out or a.services or a.report):
        ap.error(t("give -o, --services or --report", "-o, --services oder --report angeben"))
    reader = Reader(a.ifc)
    if a.report:
        for cls, n in sorted(Counter(p.is_a() for p in reader.f.by_type("IfcProduct")).items()):
            print(f"{n:6d}  {cls}")
    if a.out:
        project = reader.f.by_type("IfcProject")[0]
        body, counts = write_arch(reader, project.Name or project.LongName or Path(a.ifc).stem)
        Path(a.out).write_text(body, encoding="utf-8")
        print(f"{a.out}: " + ", ".join(f"{n} {word(k)}" for k, n in counts.items()))
    if a.services:
        rows = reader.services()
        Path(a.services).write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
        print(f"{a.services}: " + (", ".join(f"{n} {word(k)}" for k, n in sorted(Counter(r["type"] for r in rows).items())) or t("nothing found", "nichts gefunden")))
    for note in reader.notes:
        print(t("note:", "Hinweis:"), note, file=sys.stderr)
    if reader.skipped:
        print(t("not carried: ", "nicht übernommen: ") + ", ".join(f"{n} {k}" for k, n in sorted(reader.skipped.items())), file=sys.stderr)


if __name__ == "__main__":
    main()
