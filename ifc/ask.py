#!/usr/bin/env python3
"""Void requests -> BCF topics, for structure and timber to decide in their own software.

    python3 ask.py plan.arch plumbing.jsonl -o requests.bcf [--answers answered.bcf]

One topic per request, one per crossing without a request. Each brings a camera and selects the pipe, the request and the wall
or floor it goes through, by the GlobalIds of the IFC files. The answer is the topic's status, Approved or Rejected;
check_services.py --answers reads it. With --answers, what is decided is not asked again.
"""
import argparse
import datetime
import json
import math
import sys
from pathlib import Path

import arch2ifc
import bcf_file
import check_services
import services2ifc
from lang import add_option, t
from shapely.geometry import Point


def unit(v):
    n = math.sqrt(sum(c * c for c in v))
    return tuple(c / n for c in v)


def camera(target, way):
    """Standing 1.8 m before the target (metres), looking along `way`."""
    way = unit(way)
    side = unit((way[1], -way[0], 0))
    up = (side[1] * way[2], -side[0] * way[2], side[0] * way[1] - side[1] * way[0])
    return tuple(c - 1.8 * w for c, w in zip(target, way)), way, up


class Asker:
    def __init__(self, data, rows, discipline):
        self.data, self.rows = data, rows
        self.house = arch2ifc.Writer(data)
        self.house.run()
        own = services2ifc.Services(data, rows, discipline)
        self.guids = [r.get("guid") or own.guid(r["type"], r["level"], r["id"]) for r in rows]
        self.zero = {}
        for s in self.house.f.by_type("IfcBuildingStorey"):
            level = next(p.NominalValue.wrappedValue for d in s.IsDefinedBy for p in d.RelatingPropertyDefinition.HasProperties if p.Name == "Level")
            self.zero[level] = s
        self.bearing = {(i["level"], w["id"]) for i in data["info"] for w in i["walls"] if w["load_bearing"]}

    def host(self, f):
        """GlobalId of the wall segment or floor slab a crossing goes through."""
        storey = self.zero[f["storey"]]
        if f["kind"] == "floor":
            return [p.GlobalId for r in storey.ContainsElements for p in r.RelatedElements if p.is_a("IfcSlab") and p.PredefinedType == "FLOOR"]
        spot = Point(f["at"][0], -f["at"][1])
        pieces = self.house.segments.get((f["storey"], f["through"]), [])
        return [min(pieces, key=lambda p: p[1].distance(spot))[0]] if pieces else []

    def view(self, f, level, at):
        target = (at[0] / 1e3, -at[1] / 1e3, (self.zero[level].Elevation + at[2]) / 1e3)
        way = (1, 1, -1)
        if f and f["kind"] == "floor" and any(s.Elevation < self.zero[f["storey"]].Elevation for s in self.zero.values()):
            way = (0.6, 0.6, 1)  # from below, where the beams are
        elif f and f["kind"] == "wall":
            r = self.rows[f["row"]]
            dx, dy = r["to"][0] - r["from"][0], r["from"][1] - r["to"][1]
            if math.hypot(dx, dy) > 1:
                dx, dy = unit((dx, dy))
                way = (dx, dy, -0.25)
        return camera(target, way)

    def place(self, f):
        if f["kind"] == "floor":
            return f["through"]
        note = t(" (load-bearing according to the plan)", " (laut Plan tragend)") if (f["storey"], f["through"]) in self.bearing else ""
        return t(f"wall {f['through']}", f"Wand {f['through']}") + note

    def pipe(self, f):
        r = self.rows[f["row"]]
        size = f"DN {r['dn']:g}" if r.get("dn") else f"{r['diameter']:g} mm" if r.get("diameter") else f"{r.get('width', 0):g} x {r.get('height', 0):g} mm"
        return f"{r['id']} ({', '.join(filter(None, (r.get('system'), size)))})"

    def topics(self, answers):
        found, plan = check_services.check(self.data, self.rows), self.house.name
        out = {}
        for i, r in enumerate(self.rows):
            guid = bcf_file.request_key(plan, r) if r["type"] == "void_request" else None
            if guid is None or guid in out or answers.get(guid, {}).get("decision"):
                continue
            mine = [f for f in found if f["request"] == i]
            size = " x ".join(f"{abs(b - a):.0f}" for a, b in zip(r["min"], r["max"]))
            middle = [round((a + b) / 2) for a, b in zip(r["min"], r["max"])]
            lines = [t(f"Through: {p}", f"Durch: {p}") for p in dict.fromkeys(map(self.place, mine))]
            lines.append(t("Pipes: ", "Leitungen: ") + (", ".join(dict.fromkeys(map(self.pipe, mine))) or t("none goes through this request", "keine geht durch diese Anfrage")))
            lines.append(t(f"Size: {size} mm (x, y, height)", f"Größe: {size} mm (x, y, Höhe)"))
            lines.append(t(f"Middle: x {middle[0]}, y {middle[1]} mm in the plan, {middle[2]} mm above the floor of level {r['level']}", f"Mitte: x {middle[0]}, y {middle[1]} mm im Plan, {middle[2]} mm über dem Boden von Geschoss {r['level']}"))
            lines += [r["note"]] if r.get("note") else []
            lines.append(t("Please set the status to Approved or Rejected. If your program has neither, write a comment of just that word.",
                           "Bitte den Status auf Approved (freigegeben) oder Rejected (abgelehnt) setzen. Kennt das Programm beides nicht, einen Kommentar nur mit diesem Wort schreiben."))
            parts = [self.guids[i]] + [self.guids[f["row"]] for f in mine] + [g for f in mine for g in self.host(f)]
            out[guid] = {"guid": guid, "type": bcf_file.TYPES[0], "title": t(f"{r['id']}: void approved?", f"{r['id']}: Durchbruch freigeben?"), "description": "\n".join(lines),
                         "components": list(dict.fromkeys(parts)), "camera": self.view(mine[0] if mine else None, r["level"], middle)}
        for f in found:
            if f["state"] != "missing":
                continue
            guid = bcf_file.key(plan, "missing", f["level"], f["id"], f["storey"], f["kind"], f["through"], *f["at"])
            out[guid] = {"guid": guid, "type": bcf_file.TYPES[1], "title": t(f"{f['id']}: no void requested", f"{f['id']}: Durchbruch fehlt"),
                         "description": t(f"{self.pipe(f)} goes through {self.place(f)}, but there is neither an opening in the plan nor a request. Please request a void or route the pipe elsewhere.",
                                          f"{self.pipe(f)} geht durch: {self.place(f)}. Dort ist weder eine Öffnung im Plan noch eine Anfrage. Bitte einen Durchbruch anfragen oder die Leitung anders führen."),
                         "components": [self.guids[f["row"]], *self.host(f)], "camera": self.view(f, f["level"], f["at"])}
        for n, topic in enumerate(out.values(), 1):
            topic["index"] = n
        return list(out.values())


def main():
    ap = argparse.ArgumentParser(description=t("Write void requests as BCF topics", "Durchbruchsanfragen als BCF-Themen schreiben"))
    ap.add_argument("plan")
    ap.add_argument("services", help=t("the list from the planner's IFC", "die Liste aus dem IFC des Fachplaners"))
    ap.add_argument("-o", "--out")
    ap.add_argument("--answers", nargs="+", default=[], metavar="BCF", help=t("answered files: leave out what is decided", "beantwortete Dateien: Entschiedenes weglassen"))
    ap.add_argument("--author", default="archlang-ifc", help=t("who asks, written into the file", "wer fragt, steht in der Datei"))
    add_option(ap)
    a = ap.parse_args()
    out = Path(a.out) if a.out else Path(a.services).with_suffix(".bcf")
    if out.exists() and out.resolve() in {Path(p).resolve() for p in a.answers}:
        ap.error(t(f"{out} holds the answers; write to another file", f"{out} enthält die Antworten; bitte in eine andere Datei schreiben"))
    asker = Asker(arch2ifc.facts(a.plan), services2ifc.read(a.services), Path(a.services).stem)
    topics = asker.topics(bcf_file.merge(map(bcf_file.read, a.answers)))
    bcf_file.write(out, asker.house.name, topics, a.author, datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
    n = sum(p["type"] == bcf_file.TYPES[0] for p in topics)
    print(f"{out}: " + t(f"{n} void requests to decide, {len(topics) - n} missing voids", f"{n} Durchbrüche zu entscheiden, {len(topics) - n} fehlende Anfragen"))


if __name__ == "__main__":
    main()
