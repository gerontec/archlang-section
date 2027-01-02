"""Where the pieces of a pipe list meet, and where they run into each other. Lengths in millimetres, heights from the project's zero."""
import math

TOUCH = 2.0


def sub(a, b):
    return [p - q for p, q in zip(a, b)]


def unit(v):
    n = math.hypot(*v) or 1.0
    return [c / n for c in v]


def radius(r):
    """Half the size across; for a duct half the smaller side, so that a clash found is one."""
    return (r["diameter"] if "diameter" in r else min(r.get("width", 0), r.get("height", 0))) / 2


def straight(rows):
    """(row index, row) for every straight piece; a pipe bent out of one length has `points` and gives one piece per side."""
    for i, r in enumerate(rows):
        if "points" in r:
            for a, b in zip(r["points"], r["points"][1:]):
                yield i, {**r, "from": a, "to": b}
        elif "from" in r:
            yield i, r


def pieces(rows, base):
    """[(row index, start, end, radius)] in project coordinates, y up as in IFC."""
    return [(i, (r["from"][0], -r["from"][1], r["from"][2] + base[r["level"]]), (r["to"][0], -r["to"][1], r["to"][2] + base[r["level"]]), radius(r)) for i, r in straight(rows)]


def nearest(p, a, b):
    """The point of the line a-b nearest to p, and its share of the way."""
    d = sub(b, a)
    n = sum(c * c for c in d)
    f = max(0.0, min(1.0, sum(u * v for u, v in zip(sub(p, a), d)) / n)) if n else 0.0
    return [u + v * f for u, v in zip(a, d)], f


def joints(rows, base, loose=False):
    """Pipes of one system that meet: [{"at", "ends": [(row, "from"|"to")], "through": [row], "kind", "radius"}].

    kind: BEND (two ends at an angle), TRANSITION (straight on, another size), JUNCTION (three or more ways), None (straight on).
    loose: also across systems and over the gap a fitting of a planner's model fills; for the clash check."""
    segs = [s for s in pieces(rows, base) if rows[s[0]]["type"] == "pipe"]
    system = lambda i: None if loose else rows[i].get("system")
    near = lambda r, s: r + s if loose else max(TOUCH, r, s)
    groups = []
    first, last = {s[0]: n for n, s in reversed(list(enumerate(segs)))}, {s[0]: n for n, s in enumerate(segs)}
    for n, (i, a, b, r) in enumerate(segs):
        for name, p, q in (("from", a, b), ("to", b, a)):
            if n != (first if name == "from" else last)[i]:
                continue  # a bend within one pipe is no joint
            end = (i, name, p, unit(sub(q, p)), r)
            g = next((g for g in groups if system(g[0][0]) == system(i) and all(e[0] != i for e in g) and math.dist(g[0][2], p) <= near(r, g[0][4])), None)
            g.append(end) if g else groups.append([end])
    out = []
    for g in groups:
        at, members = g[0][2], {e[0] for e in g}
        through = []
        for i, a, b, r in segs:
            if i in members or system(i) != system(g[0][0]):
                continue
            p, f = nearest(at, a, b)
            if 0 < f < 1 and math.dist(p, at) <= max(TOUCH, r) + (TOUCH if loose else 0):
                through += [i] * (i not in through)
        ways = len(g) + 2 * len(through)
        if ways < 2:
            continue
        sizes = {e[4] for e in g}
        if ways > 2:
            kind = "JUNCTION"
        elif sum(u * v for u, v in zip(g[0][3], g[1][3])) > -math.cos(math.radians(3)):
            kind = "BEND"
        else:
            kind = "TRANSITION" if len(sizes) > 1 else None
        rs = [r for i, _, _, r in segs if i in members or i in through]
        out.append({"at": at, "ends": [(e[0], e[1]) for e in g], "through": through, "kind": kind, "radius": max(rs)})
    return out


def between(a, b, c, d):
    """Shortest distance between the lines a-b and c-d, with the two points."""
    u, v, w = sub(b, a), sub(d, c), sub(a, c)
    uu, uv, vv, uw, vw = (sum(p * q for p, q in zip(x, y)) for x, y in ((u, u), (u, v), (v, v), (u, w), (v, w)))
    best = []
    den = uu * vv - uv * uv
    if den > 1e-9 * max(uu * vv, 1):
        s, t = (uv * vw - vv * uw) / den, (uu * vw - uv * uw) / den
        if 0 <= s <= 1 and 0 <= t <= 1:
            best.append(([p + q * s for p, q in zip(a, u)], [p + q * t for p, q in zip(c, v)]))
    best += [(list(p), nearest(p, c, d)[0]) for p in (a, b)] + [(nearest(p, a, b)[0], list(p)) for p in (c, d)]
    p, q = min(best, key=lambda x: math.dist(*x))
    return math.dist(p, q), p, q


def clashes(rows, base):
    """Pieces whose bodies overlap although they are not joined: [(row, row, point, overlap)]. Two existing pipes are left alone."""
    there = lambda i: str(rows[i].get("status", "")).lower().startswith(("existing", "bestand"))
    joined = set()
    for j in joints(rows, base, loose=True):
        m = [e[0] for e in j["ends"]] + j["through"]
        joined |= {frozenset((p, q)) for p in m for q in m if p != q}
    segs, out = pieces(rows, base), []
    for n, (i, a, b, r) in enumerate(segs):
        for k, c, d, s in segs[n + 1:]:
            if i == k or frozenset((i, k)) in joined or (there(i) and there(k)):
                continue
            if any(max(a[x], b[x]) + r < min(c[x], d[x]) - s or max(c[x], d[x]) + s < min(a[x], b[x]) - r for x in range(3)):
                continue
            gap, p, q = between(a, b, c, d)
            if gap < r + s - 1:
                out.append((i, k, [(u + v) / 2 for u, v in zip(p, q)], r + s - gap))
    return out
