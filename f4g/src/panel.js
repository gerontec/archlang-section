// A panel (sheathing board, plywood, OSB) and what is cut out of it, as plain data: the contour, cutouts,
// grooves and holes in mm, x along the length, y across, origin at the lower left corner of the raw board,
// seen from the face that is machined. The exporters (src/f4g.js) and the drawing (src/panelsvg.js) read
// the result of planPanel(); nothing here knows about a machine.

const EPS = 1e-6, TAU = 2 * Math.PI;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const fail = (code, message) => { throw Object.assign(new Error(`${code}: ${message}`), { code }); };
const num = (v, what) => (Number.isFinite(v) ? v : fail("E_PANEL_NUMBER", `${what} must be a number, got ${JSON.stringify(v)}.`));

/** Sweep of an arc from a to b round c, positive counter-clockwise. */
export function sweep(s) {
  const a0 = Math.atan2(s.a.y - s.c.y, s.a.x - s.c.x), a1 = Math.atan2(s.b.y - s.c.y, s.b.x - s.c.x);
  let d = (a1 - a0) % TAU;
  if (s.ccw && d <= EPS) d += TAU;
  if (!s.ccw && d >= -EPS) d -= TAU;
  return d;
}
export const segLength = (s) => (s.c ? Math.abs(sweep(s)) * dist(s.a, s.c) : dist(s.a, s.b));
/** Point at the fraction t of a segment, and the unit direction of travel there. */
export function pointAt(s, t) {
  if (!s.c) { const L = dist(s.a, s.b); return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t, dx: (s.b.x - s.a.x) / L, dy: (s.b.y - s.a.y) / L }; }
  const r = dist(s.a, s.c), w = Math.atan2(s.a.y - s.c.y, s.a.x - s.c.x) + sweep(s) * t, k = s.ccw ? 1 : -1;
  return { x: s.c.x + r * Math.cos(w), y: s.c.y + r * Math.sin(w), dx: -k * Math.sin(w), dy: k * Math.cos(w) };
}
const reverse = (segs) => segs.map((s) => ({ ...s, a: s.b, b: s.a, ...(s.c ? { ccw: !s.ccw } : {}) })).reverse();

/** Points along segments, arcs in chords that leave the arc by at most `tol` mm. */
export function flatten(segs, tol = 0.02) {
  const out = [];
  for (const s of segs) {
    const n = s.c ? Math.max(2, Math.ceil(Math.abs(sweep(s)) / (2 * Math.acos(Math.max(0, 1 - tol / dist(s.a, s.c)))))) : 1;
    for (let i = 0; i < n; i++) out.push(pointAt(s, i / n));
  }
  out.push(segs.at(-1).b);
  return out.map(({ x, y }) => ({ x, y }));
}
export const areaOf = (pts) => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p.x * q.y - q.x * p.y; }, 0) / 2;
export const inside = (pts, p) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
};
export const toLine = (p, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
/** Distance of a point from a chain of points (a closed ring repeats its first point). */
export const toChain = (pts, p) => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, toLine(p, pts[i - 1], pts[i])); return d; };
const crosses = (a, b, c, d) => {
  const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < -EPS && o(c, d, a) * o(c, d, b) < -EPS;
};

/**
 * Vertices to segments. A vertex is [x, y] or { x, y }, with `r` for a rounded corner, or with
 * `arc: { c: [x, y], ccw }` when the way to this vertex is an arc round c.
 */
export function path(vertices, closed, what) {
  if (!Array.isArray(vertices) || vertices.length < (closed ? 3 : 2)) fail("E_PANEL_PATH", `${what}: too few points.`);
  const v = vertices.map((q, i) => {
    const o = Array.isArray(q) ? { x: q[0], y: q[1] } : q ?? {};
    num(o.x, `${what}, point ${i + 1} x`); num(o.y, `${what}, point ${i + 1} y`);
    return o;
  });
  const n = v.length, P = v.map(({ x, y }) => ({ x, y })), segs = [];
  if (!closed && v[0].arc) fail("E_PANEL_ARC", `${what}: the first point of an open path has no way to it.`);
  for (let i = closed ? 0 : 1; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], s = { a, b, end: i };
    if (dist(a, b) < 0.01) fail("E_PANEL_PATH", `${what}: points ${((i + n - 1) % n) + 1} and ${i + 1} are the same.`);
    if (v[i].arc) {
      const [x, y] = v[i].arc.c ?? [];
      s.c = { x: num(x, `${what}, arc centre x`), y: num(y, `${what}, arc centre y`) }; s.ccw = !!v[i].arc.ccw;
      if (Math.abs(dist(a, s.c) - dist(b, s.c)) > 0.05) fail("E_PANEL_ARC", `${what}: the arc to point ${i + 1} has its ends ${dist(a, s.c).toFixed(2)} and ${dist(b, s.c).toFixed(2)} mm from its centre.`);
    }
    segs.push(s);
  }
  // rounded corners between two straight lines
  const cut = segs.map(() => [0, 0]), arcs = new Map();
  segs.forEach((s, k) => {
    const r = v[s.end].r;
    if (!r) return;
    const m = closed ? (k + 1) % segs.length : k + 1, t = segs[m];
    if (!t) fail("E_PANEL_RADIUS", `${what}: the last point of an open path has no corner to round.`);
    if (s.c || t.c) fail("E_PANEL_RADIUS", `${what}: point ${s.end + 1} lies on an arc; r is for corners between straight lines.`);
    const A = pointAt(s, 0), B = pointAt(t, 0), turn = Math.atan2(A.dx * B.dy - A.dy * B.dx, A.dx * B.dx + A.dy * B.dy);
    if (Math.abs(turn) < 1e-4) return;
    const l = num(r, `${what}, r`) * Math.tan(Math.abs(turn) / 2), k1 = Math.sign(turn);
    const a = { x: s.b.x - A.dx * l, y: s.b.y - A.dy * l }, b = { x: s.b.x + B.dx * l, y: s.b.y + B.dy * l };
    cut[k][1] = l; cut[m][0] = l;
    arcs.set(k, { a, b, c: { x: a.x - A.dy * r * k1, y: a.y + A.dx * r * k1 }, ccw: turn > 0 });
  });
  const out = [];
  segs.forEach((s, k) => {
    const L = s.c ? Infinity : dist(s.a, s.b), [p, q] = cut[k];
    if (p + q > L + EPS) fail("E_PANEL_RADIUS", `${what}: the rounded corners do not fit on the ${L.toFixed(1)} mm side to point ${s.end + 1}.`);
    const a = p ? pointAt(s, p / L) : s.a, b = q ? pointAt(s, 1 - q / L) : s.b;
    if (L - p - q > 1e-4) out.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, ...(s.c ? { c: s.c, ccw: s.ccw } : {}) });
    if (arcs.has(k)) out.push(arcs.get(k));
  });
  return out;
}
const circle = (x, y, r) => [
  { a: { x: x + r, y }, b: { x: x - r, y }, c: { x, y }, ccw: true },
  { a: { x: x - r, y }, b: { x: x + r, y }, c: { x, y }, ccw: true },
];

/**
 * What a cutter of radius r cannot reach on the waste side of a contour. Sharp inner corners stay
 * rounded (returned); anything else that is too narrow is an error.
 */
function reach(segs, wasteLeft, r, what) {
  const k = wasteLeft ? 1 : -1, corners = [];
  segs.forEach((s, i) => {
    const t = segs[(i + 1) % segs.length], A = pointAt(s, 1), B = pointAt(t, 0);
    const turn = k * Math.atan2(A.dx * B.dy - A.dy * B.dx, A.dx * B.dx + A.dy * B.dy); // > 0: the waste side closes in
    if (turn > 0.02) corners.push({ x: s.b.x, y: s.b.y, left: r * Math.tan(Math.min(turn, 3.1) / 2) });
  });
  const pts = flatten(segs, 0.01);
  for (const s of segs) {
    const n = Math.max(4, Math.ceil(segLength(s) / 5));
    for (let i = 0; i < n; i++) {
      const p = pointAt(s, (i + 0.5) / n), c = { x: p.x - k * p.dy * r, y: p.y + k * p.dx * r };
      if (toChain(pts, c) < r - 0.05 && !corners.some((q) => dist(q, p) <= q.left + 0.1)) {
        fail("E_PANEL_TOOL", `${what}: a cutter of ${2 * r} mm does not get in at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}). Take a thinner cutter or a larger radius.`);
      }
    }
  }
  return corners;
}

/** Start of a contour: a point on it with room for the cutter `lead` mm clear of it on the waste side. */
function leadIn(segs, wasteLeft, r, lead, what) {
  const k = wasteLeft ? 1 : -1, pts = flatten(segs);
  const order = segs.map((s, i) => ({ s, i, l: segLength(s) })).sort((a, b) => !!a.s.c - !!b.s.c || b.l - a.l);
  for (const L of [lead, lead / 2, 1]) for (const { s, i } of order) {
    const p = pointAt(s, 0.5), from = { x: p.x - k * p.dy * (r + L), y: p.y + k * p.dx * (r + L) };
    if (toChain(pts, from) < r + Math.min(L, 1) - 0.05) continue;
    const at = { x: p.x, y: p.y };
    return { from, to: from, segs: [{ ...s, a: at }, ...segs.slice(i + 1), ...segs.slice(0, i), { ...s, b: at }] };
  }
  return fail("E_PANEL_TOOL", `${what}: no room to lead a cutter of ${2 * r} mm in.`);
}

/**
 * The parts of a clockwise outline that do not lie on the raw board's own edges, each with a straight run
 * in and out beyond the board. null when nothing lies on an edge: then the outline is cut all round.
 */
function trims(segs, length, width, r, lead) {
  const on = (s) => !s.c && [["x", 0], ["x", length], ["y", 0], ["y", width]].some(([k, v]) => Math.abs(s.a[k] - v) < 0.01 && Math.abs(s.b[k] - v) < 0.01);
  const first = segs.findIndex(on);
  if (first < 0) return null;
  const runs = [], e = r + lead;
  let cur = null;
  for (const s of [...segs.slice(first), ...segs.slice(0, first)]) {
    if (on(s)) { cur = null; continue; }
    if (cur) cur.push(s); else runs.push((cur = [s]));
  }
  return runs.map((g) => {
    const A = pointAt(g[0], 0), B = pointAt(g.at(-1), 1);
    const a = { x: A.x - A.dx * e, y: A.y - A.dy * e }, b = { x: B.x + B.dx * e, y: B.y + B.dy * e };
    return { from: { x: a.x - A.dy * e, y: a.y + A.dx * e }, to: { x: b.x - B.dy * e, y: b.y + B.dx * e },
      segs: [{ a, b: { x: A.x, y: A.y } }, ...g, { a: { x: B.x, y: B.y }, b }] };
  });
}

/** Depths of the passes down to `depth`, none deeper than `step`. */
const passes = (depth, step) => { const n = Math.max(1, Math.ceil(depth / step - EPS)); return Array.from({ length: n }, (_, i) => (depth * (i + 1)) / n); };

const DEFAULT_TOOLS = { contour: { diameter: 16 }, groove: { diameter: 8 } };

/**
 * Check a panel and work out its machining.
 * @param {object} p see README.md: { name, length, width, thickness, material, outline, cutouts, grooves, holes, screws, tools, through, lead, web }
 * @returns {object} { name, length, width, thickness, outline, cutouts, grooves, holes, tools, through, passes, area, weight, notes }
 */
export function planPanel(p) {
  const notes = [], note = (code, message) => notes.push({ code, message });
  const [length, width, t] = ["length", "width", "thickness"].map((k) => (num(p[k], k) > 0 ? p[k] : fail("E_PANEL_NUMBER", `${k} must be positive.`)));
  const tools = { contour: { ...DEFAULT_TOOLS.contour, ...p.tools?.contour }, groove: { ...DEFAULT_TOOLS.groove, ...p.tools?.groove } };
  for (const [k, q] of Object.entries(tools)) if (!(q.diameter > 0)) fail("E_PANEL_NUMBER", `tools.${k}.diameter must be positive.`);
  const r = tools.contour.diameter / 2, through = p.through ?? 0.5, lead = p.lead ?? 5, web = p.web ?? 20;
  if (!(through >= 0) || !(lead > 0)) fail("E_PANEL_NUMBER", "through must be 0 or more, lead positive.");
  for (const q of Object.values(tools)) if (!((q.step ??= q.diameter) > 0)) fail("E_PANEL_NUMBER", "a tool's step must be positive.");

  // outer contour clockwise, cutouts counter-clockwise: the waste is on the left of the travel each time,
  // so the cutter runs with G41 (climb milling with a spindle that turns clockwise)
  const make = (segs, label, outer) => {
    let ring = flatten(segs);
    for (let i = 1; i < ring.length; i++) for (let j = i + 2; j < ring.length; j++) {
      if (crosses(ring[i - 1], ring[i], ring[j - 1], ring[j])) fail("E_PANEL_PATH", `${label} crosses itself near (${ring[i].x.toFixed(1)}, ${ring[i].y.toFixed(1)}).`);
    }
    if (areaOf(ring.slice(0, -1)) > 0 === outer) { segs = reverse(segs); ring = flatten(segs); }
    const corners = reach(segs, true, r, label);
    const runs = (outer && p.keepEdges !== false && trims(segs, length, width, r, lead)) || [leadIn(segs, true, r, lead, label)];
    if (corners.length) note("N_PANEL_CORNER", `${label}: ${corners.length} sharp inner corner(s) keep the cutter's radius of ${r} mm.`);
    return { label, segs, runs, ring, corners };
  };
  const outline = make(path(p.outline ?? [[0, 0], [length, 0], [length, width], [0, width]], true, "outline"), "outline", true);
  if (outline.ring.some((q) => q.x < -0.01 || q.y < -0.01 || q.x > length + 0.01 || q.y > width + 0.01)) fail("E_PANEL_OUTSIDE", `outline: goes beyond the raw board of ${length} x ${width} mm.`);
  const cutouts = (p.cutouts ?? []).map((c, i) => {
    const label = c.label ?? `cutout ${i + 1}`;
    if (c.circle) { const [x, y, d] = c.circle.map((q) => num(q, `${label}, circle`)); if (!(d > 0)) fail("E_PANEL_NUMBER", `${label}: diameter must be positive.`); return make(circle(x, y, d / 2), label, false); }
    return make(path(c.outline, true, label), label, false);
  });
  cutouts.forEach((c, i) => {
    if (!c.ring.every((q) => inside(outline.ring, q))) fail("E_PANEL_OUTSIDE", `${c.label}: not wholly inside the outline.`);
    for (const o of [outline, ...cutouts.slice(0, i)]) {
      if (o !== outline && (inside(o.ring, c.ring[0]) || inside(c.ring, o.ring[0]) || c.ring.some((q) => inside(o.ring, q)))) fail("E_PANEL_OVERLAP", `${c.label} and ${o.label} overlap.`);
      const w = Math.min(...c.ring.map((q) => toChain(o.ring, q)), ...o.ring.map((q) => toChain(c.ring, q)));
      if (w < web) note("W_PANEL_WEB", `${c.label}: only ${w.toFixed(1)} mm of board left to ${o.label}.`);
    }
  });
  const rings = [outline, ...cutouts];
  const inBoard = (q) => inside(outline.ring, q) && !cutouts.some((c) => inside(c.ring, q));
  const clear = (q) => Math.min(...rings.map((c) => toChain(c.ring, q)));

  const grooves = (p.grooves ?? []).map((g, i) => {
    const label = g.label ?? `groove ${i + 1}`, segs = path(g.path, !!g.closed, label), depth = num(g.depth, `${label}, depth`);
    if (!(depth > 0) || depth >= t) fail("E_PANEL_DEPTH", `${label}: depth ${depth} mm in a board of ${t} mm.`);
    return { label, segs, depth, closed: !!g.closed, width: tools.groove.diameter, passes: passes(depth, tools.groove.step), line: flatten(segs) };
  });

  const holes = [];
  const hole = (x, y, d, depth, label) => {
    if (!(num(d, `${label}, d`) > 0)) fail("E_PANEL_NUMBER", `${label}: d must be positive.`);
    if (depth !== undefined && (!(num(depth, `${label}, depth`) > 0) || depth > t)) fail("E_PANEL_DEPTH", `${label}: depth ${depth} mm in a board of ${t} mm.`);
    const blind = depth !== undefined && depth < t;
    holes.push({ x, y, d, depth: blind ? depth : t, through: !blind, label });
  };
  for (const [i, h] of (p.holes ?? []).entries()) {
    const label = h.label ?? `hole ${i + 1}`, q = { x: num(h.x, `${label}, x`), y: num(h.y, `${label}, y`) };
    if (!inBoard(q) || clear(q) < h.d / 2) fail("E_PANEL_OUTSIDE", `${label} at (${q.x}, ${q.y}) is not wholly in the board.`);
    hole(q.x, q.y, h.d, h.depth, label);
  }
  // screw rows along the rafters: a hole is left out where the board, a groove or another hole is too near
  let skipped = 0;
  for (const [i, s] of (p.screws ?? []).entries()) {
    const label = s.label ?? `screws ${i + 1}`, edge = s.edge ?? 25, step = num(s.step, `${label}, step`);
    if (!(step > 0)) fail("E_PANEL_NUMBER", `${label}: step must be positive.`);
    const a = s.from ?? edge, b = s.to ?? width - edge, n = Math.max(1, Math.ceil((b - a) / step - EPS));
    for (const x of [].concat(s.x)) for (let k = 0; k <= n; k++) {
      const q = { x: num(x, `${label}, x`), y: a + ((b - a) * k) / n };
      const free = inBoard(q) && clear(q) >= edge - EPS && grooves.every((g) => toChain(g.line, q) >= g.width / 2 + s.d) && holes.every((h) => dist(h, q) >= h.d / 2 + s.d / 2 + 5);
      if (free) hole(q.x, q.y, s.d, s.depth, label); else skipped++;
    }
  }
  if (skipped) note("N_PANEL_SCREWS", `${skipped} screw hole(s) left out: outside the board, or too near an edge, a groove or another hole.`);
  const area = (Math.abs(areaOf(outline.ring.slice(0, -1))) - cutouts.reduce((s, c) => s + Math.abs(areaOf(c.ring.slice(0, -1))), 0)) / 1e6;
  return { name: p.name ?? "panel", material: p.material, length, width, thickness: t, through, tools, passes: passes(t + through, tools.contour.step), outline, cutouts, grooves, holes, area,
    ...(p.density ? { weight: (area * t * p.density) / 1000 } : {}), notes };
}
