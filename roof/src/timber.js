// A timber as a bar with plane end cuts, birdsmouths and laps: its body as a closed polyhedron, and the cuts as BTLx wants them.
// Part coordinates as in BTLx: X along the bar, Y its height, Z = X x Y its width; reference side 1 is the face at Y = 0.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((x, i) => x - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const deg = (x) => (x * 180) / Math.PI;

/**
 * A plane cut as JackRafterCut on reference side 1 (BTLx 2.1 manual, p. 10; the example "cut" of design2machine.com).
 * p a point of the plane, n its normal pointing away from the timber that stays, both in part coordinates.
 */
export function planeCut(p, n, what) {
  const r = Math.hypot(n[0], n[2]);
  if (Math.abs(n[0]) < 1e-9) throw new Error(`${what}: a cut along the timber is no end cut.`);
  return { kind: "JackRafterCut", orient: n[0] < 0 ? "start" : "end", x: dot(n, p) / n[0], angle: deg(Math.acos(n[2] / r)), incl: deg(Math.atan2(r, n[1])), what };
}

/** The plane of a JackRafterCut of ours again: { p, n } in part coordinates, n pointing away from the timber. */
export function cutPlane(q) {
  const A = ((q.angle ?? 90) * Math.PI) / 180, I = (q.incl * Math.PI) / 180, s = q.orient === "start" ? -1 : 1;
  return { p: [q.x, 0, 0], n: [s * Math.sin(A) * Math.sin(I), Math.cos(I), Math.cos(A) * Math.sin(I)] };
}

/** Cut a closed polyhedron (faces as rings of points, seen from outside anticlockwise) at a plane; what lies along n goes. */
export function clip(faces, p, n) {
  const l = Math.hypot(...n), side = (q) => dot(n, sub(q, p)) / l, EPS = 1e-6;
  if (!faces.some((f) => f.some((q) => side(q) > EPS))) return faces;
  const out = [], open = [];
  for (const f of faces) {
    const ring = [], on = [];
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length], sa = side(a), sb = side(b);
      if (sa <= EPS) { ring.push(a); if (sa >= -EPS) on.push(a); }
      if ((sa < -EPS && sb > EPS) || (sa > EPS && sb < -EPS)) { const t = sa / (sa - sb), q = a.map((x, k) => x + t * (b[k] - x)); ring.push(q); on.push(q); }
    });
    if (ring.length < 3 || ring.every((q) => side(q) > -EPS)) continue;
    out.push(ring);
    if (on.length > 2) throw new Error("clip: a face is cut more than once.");
    if (on.length === 2) { const i = ring.indexOf(on[0]), j = ring.indexOf(on[1]); open.push((i + 1) % ring.length === j ? [on[1], on[0]] : [on[0], on[1]]); }
  }
  if (!open.length) return out;
  const near = (a, b) => Math.hypot(...sub(a, b)) < 1e-4, cap = [open[0][0]];
  for (let q = open[0][1], k = 0; !near(q, cap[0]); k++) {
    cap.push(q);
    const next = open.find((e) => near(e[0], q));
    if (!next || k > open.length) throw new Error("clip: the cut does not close.");
    q = next[1];
  }
  if (cap.length > 2) out.push(cap);
  return out;
}

/** The body of a part { L, b, h, procs } in part coordinates: faces as rings. */
export function partBody(part) {
  const { L, b, h } = part, low = [[0, 0]], high = [[0, h]];
  const of = (k) => part.procs.filter((q) => q.kind === k);
  // a birdsmouth in a plumb face and a seat, from the underside
  for (const q of of("BirdsMouth").sort((p, r) => p.root - r.root)) {
    const f = (i) => q.root + q.depth / Math.tan((i * Math.PI) / 180);
    low.push([f(q.incl2), 0], [q.root, q.depth], [f(q.incl1), 0]);
  }
  for (const q of of("Lap").sort((p, r) => p.x - r.x)) {
    if (q.x < 1e-6) high.pop();
    high.push(...(q.x < 1e-6 ? [] : [[q.x, h]]), [Math.max(0, q.x), h - q.depth], [Math.min(L, q.x + q.length), h - q.depth], ...(q.x + q.length > L - 1e-6 ? [] : [[q.x + q.length, h]]));
  }
  low.push([L, 0]);
  if (high.at(-1)[0] < L - 1e-6) high.push([L, h]);
  const ring = [...low, ...high.reverse()];
  let faces = [ring.map(([x, y]) => [x, y, b]), ring.map(([x, y]) => [x, y, 0]).reverse(),
    ...ring.map((q, i) => { const r = ring[(i + 1) % ring.length]; return [[...q, 0], [...r, 0], [...r, b], [...q, b]]; })];
  for (const q of of("JackRafterCut")) { const c = cutPlane(q); faces = clip(faces, c.p, c.n); }
  return faces;
}

export function bodyVolume(faces) {
  let v = 0;
  for (const f of faces) for (let i = 1; i < f.length - 1; i++) v += dot(f[0], cross(f[i], f[i + 1])) / 6;
  return v;
}

/**
 * A bar from its axis system in space: O the point at X = 0, Y = 0 in the middle of its width, X and Y unit vectors, b x h,
 * `from`/`to` a first guess of its ends along X (longer than the timber), cuts [{ p, n, what }] and birdsmouths
 * [{ face: point where the plumb face meets the underside, t, a (its slope in degrees), what }] in space.
 * Returns { L, b, h, origin, X, Y, procs } with X = 0 at the timber's first corner.
 */
export function bar({ O, X, Y, b, h, from, to, cuts = [], mouths = [] }) {
  const Z = cross(X, Y), o0 = O.map((x, i) => x + from * X[i] - (b / 2) * Z[i]);
  const inPart = (p) => { const q = sub(p, o0); return [dot(q, X), dot(q, Y), dot(q, Z)]; };
  const procs = [];
  let part = { L: to - from, b, h, procs };
  for (const c of cuts) {
    const q = planeCut(inPart(c.p), [dot(c.n, X), dot(c.n, Y), dot(c.n, Z)], c.what), pl = cutPlane(q);
    // a plane that does not meet the timber as cut so far is no cut
    if (partBody(part).some((f) => f.some((v) => dot(pl.n, sub(v, pl.p)) > 0.05))) procs.push(q);
  }
  for (const m of mouths) {
    const a = (m.a * Math.PI) / 180, x = inPart(m.face)[0];
    procs.push({ kind: "BirdsMouth", x, root: x + m.t * Math.sin(a), t: m.t, depth: m.t * Math.cos(a), incl1: m.a, incl2: 90 + m.a, what: m.what });
  }
  // a cut that leaves the timber as the others do is none
  for (const q of [...procs]) {
    const rest = procs.filter((r) => r !== q);
    if (q.kind === "JackRafterCut" && Math.abs(bodyVolume(partBody({ ...part, procs: rest })) - bodyVolume(partBody(part))) < 100) procs.splice(0, procs.length, ...rest);
  }
  const xs = partBody(part).flat().map((q) => q[0]), x0 = Math.min(...xs);
  for (const q of procs) { q.x -= x0; if (q.root !== undefined) q.root -= x0; }
  part = { L: Math.max(...xs) - x0, b, h, origin: o0.map((x, i) => x + x0 * X[i]), X, Y, procs };
  return part;
}

/** The body in space: { vertices, faces }, corners that meet are one, faces seen from outside anticlockwise. */
export function placedBody(part) {
  const Z = cross(part.X, part.Y), vertices = [], seen = new Map(), faces = [];
  for (const f of partBody(part)) {
    const ring = [];
    for (const [x, y, z] of f) {
      const p = part.origin.map((o, i) => o + x * part.X[i] + y * part.Y[i] + z * Z[i]), k = p.map((c) => Math.round(c * 100)).join();
      if (!seen.has(k)) { seen.set(k, vertices.length); vertices.push(p.map((c) => Math.round(c * 1000) / 1000)); }
      if (ring.at(-1) !== seen.get(k) && ring[0] !== seen.get(k)) ring.push(seen.get(k));
    }
    if (ring.length > 2) faces.push(ring);
  }
  return { vertices, faces };
}
