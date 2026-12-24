// The roof over an orthogonal outline: one pitch for every eave, gables where the config says,
// hips, valleys and ridges where the faces meet (the straight skeleton of the outline).
//
// For an outline whose edges all run along x or y, the eaves' lines move inward at the same speed
// and stay mitred, so the line of every eave at run t is the outline eroded by a square of half-side
// t. A point's run (its horizontal distance up the roof from the eaves) is therefore its L-infinity
// distance to the outline, d(p) = min over the edges of dist_inf(p, edge), and its height is
// eaves + d(p) * tan(pitch). The point belongs to the face of the edge whose perpendicular distance
// equals d(p): the edge whose moving line passes through p at that run. Two such edges: p lies on a
// ridge, hip or valley. Nothing is approximated, and a split (an eave line that meets a far wall of
// the outline) needs no special case.
//
// A gable edge does not move: its two neighbours are carried on outward (EXTEND), the outline is
// closed far away, and the faces are cut at the gable line afterwards.
//
// Plan coordinates as ArchLang's (mm, y down). Only orthogonal outlines; anything else throws.

const EPS = 1e-6;
const EXTEND = 1e6;

/** @typedef {{x:number,y:number}} P */

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k });

function signedArea(ring) {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Drop repeated and collinear points; the edge kinds follow the merged edges (the first of a run). */
function clean(ring, kinds) {
  const pts = [], ks = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    if (Math.hypot(q.x - p.x, q.y - p.y) < EPS) continue;
    pts.push(p); ks.push(kinds[i]);
  }
  for (let changed = true; changed && pts.length > 3;) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cr) < EPS) {
        const ip = (i - 1 + pts.length) % pts.length;
        if (ks[ip] !== ks[i]) throw new Error(`Roof outline: the edges either side of (${b.x}, ${b.y}) are collinear but of different kinds (${ks[ip]} / ${ks[i]}).`);
        pts.splice(i, 1); ks.splice(i, 1); changed = true; break;
      }
    }
  }
  return { pts, ks };
}

/** Edge records for a closed ring (any orientation): a, b, unit dir, inward normal n, length. */
function edgesOf(pts) {
  const ccwInYUp = signedArea(pts) < 0; // y down: a negative shoelace area is counter-clockwise on paper
  return pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    // inward normal: left of dir on paper for a counter-clockwise ring
    const n = ccwInYUp ? { x: dir.y, y: -dir.x } : { x: -dir.y, y: dir.x };
    return { i, a, b, dir, n, len };
  });
}

/** L-infinity distance from p to an axis-parallel segment. */
function distInf(p, e) {
  if (Math.abs(e.dir.y) < EPS) {
    const lo = Math.min(e.a.x, e.b.x), hi = Math.max(e.a.x, e.b.x);
    return Math.max(Math.abs(p.y - e.a.y), lo - p.x, p.x - hi, 0);
  }
  const lo = Math.min(e.a.y, e.b.y), hi = Math.max(e.a.y, e.b.y);
  return Math.max(Math.abs(p.x - e.a.x), lo - p.y, p.y - hi, 0);
}

/** The run at p: L-infinity distance to the nearest edge. */
function runAt(p, edges) {
  let d = Infinity;
  for (const e of edges) d = Math.min(d, distInf(p, e));
  return d;
}

/**
 * On the ray q(t) = p0 + t n from edge e (perpendicular distance t), the first t >= lo at which edge
 * f is nearer than t: dist_inf(q(t), f) < t. dist_inf(q(t), f) is a max of linear functions of t,
 * so the set where it is below t is one interval; returns its start, or Infinity.
 */
function overtake(p0, n, f, lo) {
  // the linear pieces a + b t of dist_inf(q(t), f): +-perp, the two along-excesses, 0
  const pieces = [];
  if (Math.abs(f.dir.y) < EPS) {
    const x1 = Math.min(f.a.x, f.b.x), x2 = Math.max(f.a.x, f.b.x);
    pieces.push([p0.y - f.a.y, n.y], [f.a.y - p0.y, -n.y], [x1 - p0.x, -n.x], [p0.x - x2, n.x]);
  } else {
    const y1 = Math.min(f.a.y, f.b.y), y2 = Math.max(f.a.y, f.b.y);
    pieces.push([p0.x - f.a.x, n.x], [f.a.x - p0.x, -n.x], [y1 - p0.y, -n.y], [p0.y - y2, n.y]);
  }
  pieces.push([0, 0]);
  // need, for every piece, a + (b - 1) t < 0
  let t1 = lo, t2 = Infinity;
  for (const [a, b] of pieces) {
    const c = b - 1;
    if (Math.abs(c) < EPS) { if (a >= -EPS) return Infinity; continue; }
    const r = -a / c;
    if (c > 0) t2 = Math.min(t2, r); else t1 = Math.max(t1, r);
  }
  return t2 - t1 > EPS ? t1 : Infinity;
}

/** One face of an eave edge e, in e's frame (s along e from e.a, t up the roof): its bounds at s. */
function faceBounds(e, edges, s) {
  const lo = Math.max(0, -s, s - e.len);
  const p0 = add(e.a, e.dir, s);
  let hi = Infinity, by = null;
  for (const f of edges) {
    if (f === e) continue;
    const t = overtake(p0, e.n, f, lo);
    if (t < hi) { hi = t; by = f; }
  }
  return { lo, hi, by };
}

/** Sample a piecewise-linear function exactly: the kinks between a and b, found from the end slopes. */
function kinks(f, a, b, depth = 0) {
  const fa = f(a), fb = f(b), m = (a + b) / 2, fm = f(m);
  if (!Number.isFinite(fa) || !Number.isFinite(fb) || !Number.isFinite(fm)) return [];
  if (Math.abs(fm - (fa + fb) / 2) < 1e-4 || depth > 40 || b - a < 1e-3) return [];
  const h = Math.min(1e-3, (b - a) / 8);
  const sa = (f(a + h) - fa) / h, sb = (fb - f(b - h)) / h;
  let k = Math.abs(sa - sb) > 1e-9 ? (fb - fa - sb * (b - a)) / (sa - sb) + a : m;
  // the tangents' meeting point, if inside and the function really kinks there; else split in half
  if (!(k > a + 1e-6 && k < b - 1e-6) || Math.abs(f(k) - (fa + sa * (k - a))) > 1e-4) k = m;
  return [...kinks(f, a, k, depth + 1), k, ...kinks(f, k, b, depth + 1)];
}

/** The face of eave edge e as a polygon in e's frame: [{s, t}] round the face, or null. */
function faceOf(e, edges, verts) {
  // candidate s: every vertex's s, s +- t (its 45-degree lines) and pairwise midpoints, then refined
  const st = verts.map((v) => ({ s: dot(sub(v, e.a), e.dir), t: dot(sub(v, e.a), e.n) }));
  const span = e.len + 4 * Math.max(...st.map((v) => Math.abs(v.t))) + 10;
  const cand = new Set([0, e.len]);
  for (const v of st) { cand.add(v.s); cand.add(v.s + v.t); cand.add(v.s - v.t); }
  for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) {
    const a = st[i], b = st[j];
    for (const k of [a.t + b.t, a.t - b.t, -a.t + b.t, -a.t - b.t, 0]) cand.add((a.s + b.s + k) / 2);
  }
  let ss = [...cand].filter((s) => s > -span && s < span).sort((a, b) => a - b);
  const hiF = (s) => faceBounds(e, edges, s).hi, loF = (s) => Math.max(0, -s, s - e.len);
  const gap = (s) => Math.min(hiF(s), 1e9) - loF(s);
  // refine: kinks of hi and lo between candidates, and where the face opens or closes
  const more = [];
  for (let i = 0; i + 1 < ss.length; i++) {
    const a = ss[i], b = ss[i + 1];
    more.push(...kinks(hiF, a, b), ...kinks(loF, a, b));
    const ga = gap(a), gb = gap(b);
    if ((ga > EPS) !== (gb > EPS)) {
      // bisect for the opening/closing point, then snap with the kinks found there
      let l = a, r = b;
      for (let k = 0; k < 60; k++) { const m = (l + r) / 2; if ((gap(m) > EPS) === (ga > EPS)) l = m; else r = m; }
      more.push((l + r) / 2);
    }
  }
  ss = [...new Set([...ss, ...more])].sort((a, b) => a - b);
  // the face is where it has width: the run of candidates with a positive gap, plus the point either
  // side where it closes to nothing (a zero-width tail beyond a corner is no part of it)
  const g = ss.map((s) => (Number.isFinite(hiF(s)) ? gap(s) : -1));
  const first = g.findIndex((v) => v > 1e-3);
  if (first < 0) return null;
  let last = first;
  while (last + 1 < ss.length && g[last + 1] > 1e-3) last++;
  const s0 = first > 0 && g[first - 1] > -1e-3 ? ss[first - 1] : ss[first];
  const s1 = last + 1 < ss.length && g[last + 1] > -1e-3 ? ss[last + 1] : ss[last];
  const inside = ss.filter((s) => s >= s0 - EPS && s <= s1 + EPS);
  const upper = inside.map((s) => ({ s, t: hiF(s) }));
  const lower = inside.map((s) => ({ s, t: loF(s) })).reverse();
  const ring = [...upper, ...lower];
  return simplify(ring.map((p) => ({ s: p.s, t: Math.max(p.t, 0) })));
}

function simplify(ring) {
  const out = [];
  for (const p of ring) {
    const q = out.at(-1);
    if (q && Math.abs(q.s - p.s) < 1e-3 && Math.abs(q.t - p.t) < 1e-3) continue;
    out.push(p);
  }
  if (out.length > 1 && Math.abs(out[0].s - out.at(-1).s) < 1e-3 && Math.abs(out[0].t - out.at(-1).t) < 1e-3) out.pop();
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
      const cr = (b.s - a.s) * (c.t - b.t) - (b.t - a.t) * (c.s - b.s);
      if (Math.abs(cr) < 1e-3) { out.splice(i, 1); changed = true; break; }
    }
  }
  return out;
}

/** Keep the part of a plan polygon on the side of the line (point o, normal n) where n.(p - o) >= 0. */
function clipHalf(poly, o, n) {
  const side = (p) => dot(sub(p, o), n);
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
    if (sa >= -EPS) out.push(a);
    if ((sa > EPS && sb < -EPS) || (sa < -EPS && sb > EPS)) {
      const k = sa / (sa - sb);
      out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, run: a.run + (b.run - a.run) * k });
    }
  }
  return out;
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/** Drop repeated points and points in line (in plan and in run) with their neighbours. */
function dropCollinear(poly) {
  const out = poly.filter((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return Math.hypot(p.x - q.x, p.y - q.y) > 1e-3 || Math.abs(p.run - q.run) > 1e-3;
  });
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
      const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      const lab = Math.hypot(b.x - a.x, b.y - a.y), lac = lab + Math.hypot(c.x - b.x, c.y - b.y);
      const runLine = lac > 0 ? a.run + ((c.run - a.run) * lab) / lac : a.run;
      if (Math.abs(cr) < 1e-2 && Math.abs(b.run - runLine) < 1e-3) { out.splice(i, 1); changed = true; break; }
    }
  }
  return out;
}

/**
 * The roof over an orthogonal outline.
 *
 * @param {P[]} ring     the eaves outline (plan mm), closed implicitly, either orientation
 * @param {("eave"|"gable")[]} kinds  one per edge, edge i from ring[i] to ring[i+1]
 * @returns {{ faces: {edge:number, kind:"eave", poly:(P&{run:number})[]}[],
 *             gables: {edge:number, poly:(P&{run:number})[]}[],
 *             lines: {kind:"ridge"|"hip"|"valley", a:P&{run:number}, b:P&{run:number}, faces:number[]}[],
 *             runAt:(p:P)=>number, edges:object[] }}
 *   `run`: the horizontal distance up the roof from the eaves (mm); height = eaves + run * tan(pitch).
 */
export function roofSkeleton(ring, kinds) {
  if (ring.length !== kinds.length) throw new Error(`Roof outline has ${ring.length} edges but ${kinds.length} edge kinds.`);
  for (const k of kinds) if (k !== "eave" && k !== "gable") throw new Error(`Unknown roof edge kind "${k}" (eave or gable).`);
  const { pts, ks } = clean(ring.map((p) => ({ x: p.x, y: p.y })), kinds);
  const orig = edgesOf(pts);
  for (const e of orig) {
    if (Math.abs(e.dir.x) > EPS && Math.abs(e.dir.y) > EPS) {
      throw new Error(`Roof outline edge ${e.i} from (${e.a.x}, ${e.a.y}) to (${e.b.x}, ${e.b.y}) is not along x or y: only orthogonal outlines so far.`);
    }
  }
  if (!ks.includes("eave")) throw new Error("Roof outline: no eave edge.");

  // carry each gable's neighbours on outward and close the outline far away
  const work = pts.map((p) => ({ ...p }));
  const gableLines = [];
  for (const [i, k] of ks.entries()) {
    if (k !== "gable") continue;
    const e = orig[i];
    const prev = orig[(i - 1 + orig.length) % orig.length], next = orig[(i + 1) % orig.length];
    if (ks[prev.i] === "gable" || ks[next.i] === "gable") throw new Error(`Roof outline: two gables meet at edge ${i}; a gable needs an eave either side.`);
    // the neighbours must run into the gable at right angles, from the inside (a gable at a convex corner pair)
    if (Math.abs(dot(prev.dir, e.dir)) > EPS || Math.abs(dot(next.dir, e.dir)) > EPS || dot(prev.dir, next.dir) > -1 + EPS) {
      throw new Error(`Roof outline: gable edge ${i} must stand between two eaves that run into it at right angles from the same side.`);
    }
    const out = { x: -e.n.x, y: -e.n.y };
    work[i] = add(pts[i], out, EXTEND);
    work[(i + 1) % pts.length] = add(pts[(i + 1) % pts.length], out, EXTEND);
    gableLines.push({ edge: i, o: e.a, n: e.n, a: e.a, b: e.b });
  }
  const edges = edgesOf(work);
  const run = (p) => runAt(p, edges);

  const faces = [];
  for (const e of edges) {
    if (ks[e.i] !== "eave") continue;
    const st = faceOf(e, edges, work);
    if (!st) continue;
    let poly = st.map((q) => ({ ...add(add(e.a, e.dir, q.s), e.n, q.t), run: q.t }));
    for (const g of gableLines) poly = clipHalf(poly, g.o, g.n);
    if (poly.length < 3) continue;
    poly = dropCollinear(poly.map((p) => ({ x: r3(p.x), y: r3(p.y), run: r3(p.run) })));
    faces.push({ edge: e.i, kind: "eave", poly });
  }

  // the lines between faces: every face edge off the eaves and off a gable, once
  const lines = new Map();
  const onGable = (a, b) => gableLines.some((g) => Math.abs(dot(sub(a, g.o), g.n)) < 1e-3 && Math.abs(dot(sub(b, g.o), g.n)) < 1e-3);
  for (const f of faces) {
    for (let i = 0; i < f.poly.length; i++) {
      const a = f.poly[i], b = f.poly[(i + 1) % f.poly.length];
      if (a.run < 1e-3 && b.run < 1e-3) continue; // the eave
      if (onGable(a, b)) continue;
      const key = [a, b].map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).sort().join("|");
      if (lines.has(key)) { lines.get(key).faces.push(f.edge); continue; }
      // ridge: level; hip: a crest (the run falls either side); valley: a trough
      let kind;
      if (Math.abs(a.run - b.run) < 1e-3) kind = "ridge";
      else {
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d, h = 1;
        const rm = run(m), r1 = run({ x: m.x + nx * h, y: m.y + ny * h }), r2 = run({ x: m.x - nx * h, y: m.y - ny * h });
        kind = r1 < rm - 1e-6 && r2 < rm - 1e-6 ? "hip" : "valley";
      }
      lines.set(key, { kind, a, b, faces: [f.edge] });
    }
  }

  // gable walls: the triangle (or trapezoid) under each gable, from the faces' points on its line
  const gables = gableLines.map((g) => {
    const on = faces.flatMap((f) => f.poly).filter((p) => Math.abs(dot(sub(p, g.o), g.n)) < 1e-3);
    const u = sub(g.b, g.a), len = Math.hypot(u.x, u.y), d = { x: u.x / len, y: u.y / len };
    const uniq = [...new Map(on.map((p) => [`${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.run)}`, p])).values()];
    uniq.sort((p, q) => dot(sub(p, g.a), d) - dot(sub(q, g.a), d));
    return { edge: g.edge, poly: uniq };
  });

  return { faces, gables, lines: [...lines.values()], runAt: run, edges: orig.map((e) => ({ ...e, kind: ks[e.i] })) };
}
