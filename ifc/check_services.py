#!/usr/bin/env python3
"""Where do the pipes of a list go through the building?

    python3 check_services.py plan.arch plumbing.jsonl [--min-fall 2] [--answers answered.bcf]

Each segment is followed through walls and floors. A crossing is "open" (the plan has an opening or void there), "existing"
(the pipe is there already: status "existing" or "Bestand"), "requested" (a void_request covers it) or "missing" (exit code 1). Walls of category `vorwand` or `prewall` are made for pipes and do
not count. A request answers nothing by itself: structure and timber decide, in the BCF file ask.py writes. With --answers a
requested crossing becomes "approved" or "rejected" (exit code 1). Pipes that overlap without being joined are a clash (exit code 1).
"""
import argparse
import json
import math
import sys
from pathlib import Path

import arch2ifc
import bcf_file
import joints
from lang import add_option, t
from shapely.geometry import LineString, Point

PREWALL = {"vorwand", "prewall"}
STEP = 10.0
SUPPLY = {"DOMESTICCOLDWATER", "DOMESTICHOTWATER", "WATERSUPPLY", "HEATING", "GAS", "FIREPROTECTION", "VENT"}  # need no fall


def whole(wall, drawn):
    """The wall with the ends a thicker neighbour, perhaps a low prewall, took over at a joint: a pipe has to pass them too."""
    foot = arch2ifc.region(wall["footprint"])
    if not drawn or drawn["curved"]:
        return foot
    pts = [(x, -y) for x, y in drawn["points"]]
    return foot.union(LineString(pts + pts[:1] if drawn["closed"] else pts).buffer(wall["thickness"] / 2e3, cap_style="flat", join_style="mitre"))


def building(data):
    out = []
    drawn = {i["level"]: {w["id"]: w for w in i["walls"]} for i in data["info"]}
    for l in data["scene"]["levels"]:
        z = l["elevation"] / 1e3
        cuts = {}
        for o in l["openings"]:
            cuts.setdefault(o["host"], []).append((o["id"], arch2ifc.region([{"outer": o["cut"]}]), z + o["sill"] / 1e3, z + o["head"] / 1e3))
        walls = [(w["id"], whole(w, drawn[l["level"]].get(w["id"])), z, z + w["height"] / 1e3, cuts.get(w["id"], [])) for w in l["walls"] if w["category"].lower() not in PREWALL]
        voids = [(v["id"], v["at"], v["size"]) for v in l["voids"] if "size" in v]
        voids = [(i, arch2ifc.region([{"outer": [at, [at[0] + s["w"], at[1]], [at[0] + s["w"], at[1] + s["h"]], [at[0], at[1] + s["h"]]]}])) for i, at, s in voids]
        slab = arch2ifc.region([{"outer": r} for r in l["footprint"]])
        out.append({"level": l["level"], "z": z, "walls": walls, "voids": voids, "slab": slab})
    return out


def check(data, rows):
    levels = building(data)
    base = {l["level"]: l["z"] for l in levels}
    lost = sorted({str(r["level"]) for r in rows if r["level"] not in base})
    if lost:
        sys.exit("check_services: " + t(f"the plan has no level {', '.join(lost)}; it has {sorted(base)}", f"der Plan hat kein Geschoss {', '.join(lost)}; vorhanden: {sorted(base)}"))
    up = lambda r, p: (p[0], -p[1], p[2] + base[r["level"]])
    requests = [(i, *map(lambda c: (min(c), max(c)), zip(up(r, r["min"]), up(r, r["max"])))) for i, r in enumerate(rows) if r["type"] == "void_request"]
    found = []
    for row, r in joints.straight(rows):
        a, b = up(r, r["from"]), up(r, r["to"])
        radius = r.get("diameter", max(r.get("width", 0), r.get("height", 0))) / 2
        length = math.dist(a, b)
        n = max(1, math.ceil(length / STEP))
        points = [tuple(p + (q - p) * i / n for p, q in zip(a, b)) for i in range(n + 1)]

        def asked(ps):
            # the middle of the crossing decides, with room for the pipe across its direction
            m = ps[len(ps) // 2]
            u = [abs(q - p) / length for p, q in zip(a, b)]
            for index, *box in requests:
                if all(lo - 1 <= c - radius * math.sqrt(max(0, 1 - k * k)) and c + radius * math.sqrt(max(0, 1 - k * k)) <= hi + 1 for c, k, (lo, hi) in zip(m, u, box)):
                    return index
            return None

        def add(kind, what, ps, storey, opened=None):
            index = asked(ps)
            last = next((f for f in reversed(found) if kind == "wall" and f["row"] == row and f["through"] == what and math.dist(f["end"], ps[0]) < 1), None)
            name = None if index is None else rows[index]["id"]
            now = {"id": r["id"], "kind": kind, "through": what, "level": r["level"], "storey": storey, "row": row, "request": index, "length": round(math.dist(ps[0], ps[-1])), "at": [round(ps[len(ps) // 2][0]), round(-ps[len(ps) // 2][1]), round(ps[len(ps) // 2][2] - base[r["level"]])],
                          "state": "open" if opened else "existing" if str(r.get("status", "")).lower().startswith(("existing", "bestand")) else "requested" if index is not None else "missing", "by": opened or name, "end": ps[-1]}
            if last:  # a bent pipe, still in the same wall: one crossing, as good as its worst piece
                rank = ["missing", "requested", "existing", "open"].index
                last.update(now if rank(now["state"]) < rank(last["state"]) else {"end": ps[-1]}, length=last["length"] + now["length"])
            else:
                found.append(now)

        path = LineString([a[:2], b[:2]]) if math.dist(a[:2], b[:2]) > 1 else Point(a[:2])
        for l in levels:
            for wid, foot, z0, z1, cuts in l["walls"]:
                if not foot.intersects(path.buffer(radius)):
                    continue
                run = []
                for p in points + [None]:
                    inside = p is not None and z0 <= p[2] < z1 and foot.intersects(Point(p[:2]).buffer(max(radius - 1, 0.1)))
                    if inside:
                        run.append(p)
                    elif run:
                        m = run[len(run) // 2]
                        gap = next((c[0] for c in cuts if c[1].buffer(1).contains(Point(m[:2])) and c[2] <= m[2] - radius and m[2] + radius <= c[3]), None)
                        add("wall", wid, run, l["level"], gap)
                        run = []
            if min(a[2], b[2]) < l["z"] - 1 and max(a[2], b[2]) > l["z"] + 1:
                f = (l["z"] - a[2]) / (b[2] - a[2])
                m = tuple(p + (q - p) * f for p, q in zip(a, b))
                spot = Point(m[:2]).buffer(radius)
                if l["slab"].intersects(spot):
                    add("floor", t(f"floor of level {l['level']}", f"Decke unter Geschoss {l['level']}"), [m], l["level"], next((i for i, v in l["voids"] if v.buffer(1).contains(spot)), None))
    for f in found:
        del f["end"]
    return found


def decide(found, rows, plan, answers):
    """Put the decisions on the requested crossings; return the topics that fit no request any more."""
    for f in found:
        if f["state"] == "requested":
            a = answers.get(bcf_file.request_key(plan, rows[f["request"]]), {})
            f["state"] = a.get("decision") or "requested"
            f["answer"] = a or None
    current = {bcf_file.request_key(plan, r) for r in rows if r["type"] == "void_request"}
    return [a for g, a in answers.items() if g not in current and a["decision"]]


def falls(rows, least):
    """Flat runs: the fall from `from` to `to` in per cent; steep ones are drops."""
    out = []
    for r in rows:
        if r["type"] == "pipe" and "from" in r and r.get("system_type") not in SUPPLY:
            (x, y, z), (u, v, w) = r["from"], r["to"]
            run = math.dist((x, y), (u, v))
            if run > abs(z - w) and round((z - w) / run * 100, 1) < least:
                out.append((r["id"], round((z - w) / run * 100, 1)))
    return out


def said(answer):
    if not answer:
        return ""
    parts = [" ".join(filter(None, (answer["by"], answer["date"]))) if answer["decision"] else "", answer["comment"].replace("\n", " ")]
    if answer["unclear"]:
        parts.append(t("status and comment disagree", "Status und Kommentar widersprechen sich"))
    return "".join(f"; {p}" for p in parts if p)


def main():
    ap = argparse.ArgumentParser(description=t("Find where pipes go through walls and floors", "Finden, wo Leitungen durch Wände und Decken gehen"))
    ap.add_argument("plan")
    ap.add_argument("services")
    ap.add_argument("--min-fall", type=float, help=t("also list pipes with less fall, per cent (`from` is upstream)", "auch Rohre mit weniger Gefälle nennen, Prozent (`from` liegt oben)"))
    ap.add_argument("--answers", nargs="+", default=[], metavar="BCF", help=t("BCF files with the decisions; one rejection rejects, an approval needs every file that asks", "BCF-Dateien mit den Entscheidungen; eine Ablehnung genügt, eine Freigabe braucht jede Datei, die danach fragt"))
    ap.add_argument("--json", action="store_true")
    add_option(ap)
    a = ap.parse_args()
    rows = [json.loads(s) for s in Path(a.services).read_text(encoding="utf-8").splitlines() if s.strip()]
    data = arch2ifc.facts(a.plan)
    found = check(data, rows)
    stale = decide(found, rows, data["scene"]["meta"].get("name") or "Plan", bcf_file.merge(map(bcf_file.read, a.answers)))
    base = {l["level"]: l["elevation"] / 1e3 for l in data["scene"]["levels"]}
    hits = [{"id": rows[i]["id"], "kind": "clash", "with": rows[k]["id"], "level": rows[i]["level"], "at": [round(p[0]), round(-p[1]), round(p[2] - base[rows[i]["level"]])], "overlap": round(o), "state": "clash"} for i, k, p, o in joints.clashes(rows, base)]
    if a.json:
        print(json.dumps(found + hits, ensure_ascii=False, indent=1))
    else:
        words = {"open": t("open", "offen im Plan"), "existing": t("existing pipe", "Bestand"), "requested": t("requested", "angefragt"), "approved": t("approved", "freigegeben"), "rejected": t("REJECTED", "ABGELEHNT"), "missing": t("MISSING", "FEHLT")}
        for f in found:
            what = f["through"] if f["kind"] == "floor" else t(f"wall {f['through']}", f"Wand {f['through']}")
            print(f"{f['id']:<16} {what:<26} {t('at', 'bei')} {f['at']}  {words[f['state']]}" + (f" ({f['by']})" if f["by"] else "") + said(f.get("answer")))
        for h in hits:
            print(f"{h['id']:<16} {t('pipe', 'Leitung') + ' ' + h['with']:<26} {t('at', 'bei')} {h['at']}  " + t(f"CLASH, {h['overlap']} mm overlap", f"KOLLISION, {h['overlap']} mm Überschneidung"))
        for pid, fall in falls(rows, a.min_fall) if a.min_fall else []:
            print(t(f"{pid}: fall {fall} %", f"{pid}: Gefälle {fall} %"))
        for s in stale:
            print(t(f"answer no longer fits: {s['title']} (request changed or gone, ask again)", f"Antwort passt nicht mehr: {s['title']} (Anfrage geändert oder weg, neu fragen)"))
        lost = sum(f["state"] == "missing" for f in found)
        print(t(f"{len(found)} crossings, {lost} without an opening or a request", f"{len(found)} Durchdringungen, {lost} ohne Öffnung oder Anfrage") + (t(f"; {len(hits)} clashes between pipes", f"; {len(hits)} Kollisionen zwischen Leitungen") if hits else ""))
    sys.exit(bool(hits) or any(f["state"] in ("missing", "rejected") for f in found))


if __name__ == "__main__":
    main()
