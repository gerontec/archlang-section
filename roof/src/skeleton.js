// The roof over an orthogonal outline: one pitch for every eave or a pitch per eave, gables where the config says,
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
// Eaves of different pitch: `speeds[i]` is how far eave i's line moves inward (plan mm) per unit of run,
// tan(reference pitch) / tan(its pitch), so a steep eave moves slowly. The run stays the measure of
// height (eaves + run * tan(reference pitch)); an edge's own plan distance is run * speed. At a reflex
// corner an edge's line grows with its neighbour's speed; at a convex corner it only gets shorter. The
// faces must then cover the outline exactly: checked, and refused if they do not.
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

/**
 * The run at which edge e's moving line has passed over p: the L-infinity distance to the segment, with
 * every distance over the speed it is covered at (w: across the edge; wa, wb: along it past a and b,
 * 0 where the line does not grow).
 */
function distInf(p, e) {
  const s = dot(sub(p, e.a), e.dir), past = (d, w) => (d <= EPS ? 0 : w > 0 ? d / w : Infinity);
  return Math.max(Math.abs(dot(sub(p, e.a), e.n)) / e.w, past(-s, e.wa), past(s - e.len, e.wb));
}

/** The run at p: L-infinity distance to the nearest edge. */
function runAt(p, edges) {
  let d = Infinity;
  for (const e of edges) d = Math.min(d, distInf(p, e));
  return d;
}

/**
 * The face of eave edge e as a polygon in e's frame, [{ s, t }] (s along e from e.a, t the run), or null.
 * Exact: on the ray up from station s the run at which another edge's line overtakes is the largest of a
 * few functions linear in s, so between the crossings of all those lines the face's upper bound is
 * straight. It may jump at a crossing.
 */
function faceOf(e, edges) {
  // for edge f: the conditions a0 + a1 s + b t < 0 under which f's line has passed the ray's point first
  const conds = edges.filter((f) => f !== e).map((f) => {
    const o = sub(e.a, f.a), d0 = dot(o, f.n), d1 = dot(e.dir, f.n), dt = dot(e.n, f.n) * e.w;
    const s0 = dot(o, f.dir), s1 = dot(e.dir, f.dir), st = dot(e.n, f.dir) * e.w;
    const past = (a0, a1, b, w) => (w > 0 ? [a0 / w, a1 / w, b / w - 1] : [a0, a1, b]); // w 0: that end does not grow
    return [
      [d0 / f.w, d1 / f.w, dt / f.w - 1], [-d0 / f.w, -d1 / f.w, -dt / f.w - 1],
      past(-s0, -s1, -st, f.wa), past(s0 - f.len, s1, st, f.wb),
    ];
  });
  // the run at which an edge's line reaches the station s of e's line (0 between its ends)
  const reach = (f, s0) => {
    const s = s0 + dot(sub(e.a, f.a), e.dir);
    return Math.max(0, s < 0 ? (f.wa > 0 ? -s / f.wa : Infinity) : 0, s > f.len ? (f.wb > 0 ? (s - f.len) / f.wb : Infinity) : 0);
  };
  // edges in one line with e (the two shoulders of a T) make one plane: a station is the first one's there
  const twins = edges.filter((f) => f !== e && f.eave && Math.abs(f.w - e.w) < 1e-12 && dot(f.n, e.n) > 1 - EPS && Math.abs(dot(sub(f.a, e.a), e.n)) < EPS);
  const lo = (s) => { const t = reach(e, s); return twins.some((f) => reach(f, s) < t) ? Infinity : t; };
  const hi = (s) => {
    let best = Infinity;
    for (const cs of conds) {
      let t1 = lo(s), t2 = Infinity;
      for (const [a0, a1, b] of cs) {
        const a = a0 + a1 * s;
        if (Math.abs(b) < 1e-9) { if (a >= -EPS) t2 = -Infinity; continue; }
        if (b > 0) t2 = Math.min(t2, -a / b); else t1 = Math.max(t1, -a / b);
      }
      if (t2 - t1 > EPS) best = Math.min(best, t1);
    }
    return best;
  };
  const L = [[0, 0]]; // t = q + m s
  const cuts = [0, e.len];
  if (e.wa > 0) L.push([0, -1 / e.wa]);
  if (e.wb > 0) L.push([-e.len / e.wb, 1 / e.wb]);
  for (const f of twins) {
    const o = dot(sub(f.a, e.a), e.dir);
    cuts.push(o, o + f.len);
    if (f.wa > 0) L.push([o / f.wa, -1 / f.wa]);
    if (f.wb > 0) L.push([-(o + f.len) / f.wb, 1 / f.wb]);
  }
  for (const [a0, a1, b] of conds.flat()) {
    if (Math.abs(b) >= 1e-9) L.push([-a0 / b, -a1 / b]);
    else if (Math.abs(a1) > 1e-9) cuts.push(-a0 / a1);
  }
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const m = L[i][1] - L[j][1];
    if (Math.abs(m) > 1e-9) cuts.push((L[j][0] - L[i][0]) / m);
  }
  const ss = cuts.sort((a, b) => a - b).filter((s, i, a) => !i || s - a[i - 1] > 1e-4);
  // the strips with width, the bounds at both their sides carried on from inside
  let strips = [];
  for (let i = 0; i + 1 < ss.length; i++) {
    const a = ss[i], b = ss[i + 1], p = a + (b - a) / 4, q = b - (b - a) / 4;
    const [lp, lq, hp, hq] = [lo(p), lo(q), hi(p), hi(q)];
    if (![lp, lq, hp, hq].every(Number.isFinite) || Math.max(hp - lp, hq - lq) < 1e-3) continue;
    const ends = (u, v) => [u - (v - u) / 2, v + (v - u) / 2];
    strips.push({ a, b, lo: ends(lp, lq), hi: ends(hp, hq) });
  }
  // a face stands on its eave: the run of strips over it; anything apart lies outside the outline
  let i0 = strips.findIndex((k) => k.b > EPS && k.a < e.len - EPS), i1 = i0;
  if (i0 < 0) return null;
  while (i0 > 0 && strips[i0].a - strips[i0 - 1].b < 1e-3) i0--;
  while (i1 + 1 < strips.length && strips[i1 + 1].a - strips[i1].b < 1e-3) i1++;
  strips = strips.slice(i0, i1 + 1);
  const upper = strips.flatMap((k) => [{ s: k.a, t: k.hi[0] }, { s: k.b, t: k.hi[1] }]);
  const lower = strips.flatMap((k) => [{ s: k.a, t: k.lo[0] }, { s: k.b, t: k.lo[1] }]).reverse();
  return simplify([...upper, ...lower].map((p) => ({ s: p.s, t: Math.max(p.t, 0) })));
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
 * @param {number[]} [speeds]  one per edge: plan mm its line moves inward per mm of run (default 1 everywhere;
 *                       a gable's is ignored)
 * @returns {{ faces: {edge:number, kind:"eave", poly:(P&{run:number})[]}[],
 *             gables: {edge:number, poly:(P&{run:number})[]}[],
 *             lines: {kind:"ridge"|"hip"|"valley", a:P&{run:number}, b:P&{run:number}, faces:number[]}[],
 *             runAt:(p:P)=>number, edges:object[] }}
 *   `run`: the horizontal distance up the roof from the eaves (mm); height = eaves + run * tan(pitch).
 */
export function roofSkeleton(ring, kinds, speeds) {
  if (ring.length !== kinds.length) throw new Error(`Roof outline has ${ring.length} edges but ${kinds.length} edge kinds.`);
  for (const k of kinds) if (k !== "eave" && k !== "gable") throw new Error(`Unknown roof edge kind "${k}" (eave or gable).`);
  if (speeds && (speeds.length !== ring.length || speeds.some((w, i) => kinds[i] === "eave" && !(w > 0)))) throw new Error("Roof outline: speeds must give a positive number for every eave.");
  // the speed travels with the kind, so that only edges alike in both are merged
  const cl = clean(ring.map((p) => ({ x: p.x, y: p.y })), kinds.map((k, i) => (speeds && k === "eave" ? `${k} ${speeds[i]}` : k)));
  const pts = cl.pts, ks = cl.ks.map((k) => k.split(" ")[0]), ws = cl.ks.map((k) => Number(k.split(" ")[1] ?? 1));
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
  for (const [i, e] of edges.entries()) {
    const n = edges.length, pv = (i - 1 + n) % n, nx = (i + 1) % n;
    e.w = ws[i]; e.eave = ks[i] === "eave";
    // it grows past an end only at a reflex corner: the neighbour runs away on the outer side
    e.wa = dot(edges[pv].dir, e.n) > EPS ? ws[pv] : 0;
    e.wb = dot(edges[nx].dir, e.n) < -EPS ? ws[nx] : 0;
  }
  const run = (p) => runAt(p, edges);

  const faces = [];
  for (const e of edges) {
    if (ks[e.i] !== "eave") continue;
    const st = faceOf(e, edges);
    if (!st) continue;
    let poly = st.map((q) => ({ ...add(add(e.a, e.dir, q.s), e.n, q.t * e.w), run: q.t }));
    for (const g of gableLines) poly = clipHalf(poly, g.o, g.n);
    if (poly.length < 3) continue;
    poly = dropCollinear(poly.map((p) => ({ x: r3(p.x), y: r3(p.y), run: r3(p.run) })));
    faces.push({ edge: e.i, kind: "eave", poly });
  }

  {
    const got = faces.reduce((s, f) => s + Math.abs(signedArea(f.poly)), 0), want = Math.abs(signedArea(pts));
    if (Math.abs(got - want) > Math.max(100, want * 1e-6)) throw new Error(`Roof outline: the faces cover ${(got / 1e6).toFixed(3)} m2 of the outline's ${(want / 1e6).toFixed(3)} m2; this combination of outline and pitches is not supported.`);
  }

  // the lines between faces: every face edge off the eaves and off a gable, once
  const lines = new Map();
  const onGable = (a, b) => gableLines.some((g) => Math.abs(dot(sub(a, g.o), g.n)) < 1e-3 && Math.abs(dot(sub(b, g.o), g.n)) < 1e-3);
  // a face's edge can end in the middle of its neighbour's (the ridge of a T over the seam of its two
  // shoulders): cut every edge at the corners on it, so that both sides have the same pieces
  const corners = faces.flatMap((f) => f.poly);
  const pieces = (a, b) => {
    const u = sub(b, a), len = Math.hypot(u.x, u.y), d = { x: u.x / len, y: u.y / len };
    const on = corners.map((p) => ({ p, t: dot(sub(p, a), d), o: Math.abs(dot(sub(p, a), { x: -d.y, y: d.x })), r: p.run }))
      .filter((q) => q.o < 0.01 && q.t > 1 && q.t < len - 1 && Math.abs(a.run + ((b.run - a.run) * q.t) / len - q.r) < 0.01).sort((p, q) => p.t - q.t)
      .filter((q, i, l) => !i || q.t - l[i - 1].t > 1).map((q) => q.p);
    return [a, ...on, b].slice(1).map((p, i) => [[a, ...on][i], p]);
  };
  for (const f of faces) {
    for (const [a, b] of f.poly.flatMap((p, i) => pieces(p, f.poly[(i + 1) % f.poly.length]))) {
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

  const plane = (i) => edges.findIndex((q) => q.eave && Math.abs(q.w - edges[i].w) < 1e-12 && dot(q.n, edges[i].n) > 1 - EPS && Math.abs(dot(sub(q.a, edges[i].a), edges[i].n)) < EPS);
  // the seam between two eaves in one line is no hip or valley: one plane
  for (const [k, l] of lines) {
    if (l.faces.length > 1 && plane(l.faces[0]) === plane(l.faces[1])) lines.delete(k);
  }
  // and the pieces of one line between the same two planes are one again
  const whole = [...lines.values()];
  const planes = (l) => [...new Set(l.faces.map(plane))].sort((p, q) => p - q).join();
  const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 1;
  for (let i = 0; i < whole.length; i++) {
    for (let j = i + 1; j < whole.length; j++) {
      const l = whole[i], m = whole[j];
      if (l.kind !== m.kind || planes(l) !== planes(m)) continue;
      const at = [l.a, l.b].find((p) => near(p, m.a) || near(p, m.b));
      if (!at) continue;
      const p = at === l.a ? l.b : l.a, q = near(at, m.a) ? m.b : m.a, u = sub(q, p), v = sub(at, p);
      if (Math.abs(u.x * v.y - u.y * v.x) / Math.hypot(u.x, u.y) > 0.01) continue;
      whole.splice(j, 1);
      whole[i] = { ...l, ...(at === l.a ? { a: q } : { b: q }), faces: [...new Set([...l.faces, ...m.faces])] };
      j = i; // the longer line may reach another piece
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

  return { faces, gables, lines: whole, runAt: run, edges: orig.map((e) => ({ ...e, kind: ks[e.i], speed: ws[e.i] })) };
}
