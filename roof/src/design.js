// Preliminary design (Vorbemessung) of a gable roof's timber frame: loads from the site (snow zone
// and altitude, DIN EN 1991-1-3/NA), the rafters as beams over the eaves support (wall plate) and
// the ridge beam, the ridge beam over its supports (gable walls, posts), the headers round
// openings and the rafters that carry them. It picks the smallest section from a list that passes
// bending, shear and deflection after EN 1995-1-1 with the German National Annex, and reports the
// support reactions for the load path.
//
// A pre-dimensioning for the talk with the structural engineer, NOT a structural proof: no wind,
// no drifts, no axial forces in the rafters, no connections, no bearing pressure, no stability of
// the ridge beam (assumed braced by the rafters), no fire. The engineer checks and signs.
//
// Units inside: kN, m, kN/m, kNm; sections in mm; strengths in N/mm2. Pure: no ArchLang import.

import { searchSupports } from "./search.js";
import { splitAtFireWalls } from "./layout.js";

// German snow load zones (DIN EN 1991-1-3/NA): ground snow load
// sk = factor * (c1 + c2 * ((A + 140) / 760)^2), at least min (kN/m2), A = altitude in m
export const SNOW_ZONES = {
  "1": { c1: 0.19, c2: 0.91, factor: 1.0, min: 0.65 },
  "1a": { c1: 0.19, c2: 0.91, factor: 1.25, min: 0.81 },
  "2": { c1: 0.25, c2: 1.91, factor: 1.0, min: 0.85 },
  "2a": { c1: 0.25, c2: 1.91, factor: 1.25, min: 1.06 },
  "3": { c1: 0.31, c2: 2.91, factor: 1.0, min: 1.1 },
};

// strength classes: EN 338 (solid timber) and EN 14080 (glulam); kcr after DIN EN 1995-1-1/NA
export const MATERIALS = {
  C24: { name: "C24", fmk: 24, fvk: 4.0, E0mean: 11000, weight: 4.2, kcr: 2.0 / 4.0, glulam: false },
  GL24h: { name: "GL24h", fmk: 24, fvk: 3.5, E0mean: 11500, weight: 4.2, kcr: 2.5 / 3.5, glulam: true },
};

const GAMMA_M = 1.3;
const GAMMA_G = 1.35, GAMMA_Q = 1.5;
// kmod and kdef by service class (1, 2, 3)
const KMOD = { 1: { permanent: 0.6, medium: 0.8, short: 0.9 }, 2: { permanent: 0.6, medium: 0.8, short: 0.9 }, 3: { permanent: 0.5, medium: 0.65, short: 0.7 } };
const KDEF = { 1: 0.6, 2: 0.8, 3: 2.0 };

const RAFTER_DEPTHS = [120, 140, 160, 180, 200, 220, 240, 260, 280, 300];
const RIDGE_WIDTHS = [120, 140, 160, 180, 200, 240];
const RIDGE_DEPTHS = [200, 240, 280, 320, 360, 400, 440, 480, 520, 560, 600];

/** Ground snow load sk (kN/m2) for a German zone and altitude in m. */
export function groundSnow(zone, altitude) {
  const z = SNOW_ZONES[String(zone)];
  if (!z) throw new Error(`unknown snow load zone ${zone} (one of ${Object.keys(SNOW_ZONES).join(", ")})`);
  return Math.max(z.min, z.factor * (z.c1 + z.c2 * ((altitude + 140) / 760) ** 2));
}

/** Shape coefficient mu1 of a pitched roof (EN 1991-1-3 Table 5.2), snow free to slide off. */
export function shapeCoefficient(pitch) {
  if (pitch <= 30) return 0.8;
  if (pitch < 60) return (0.8 * (60 - pitch)) / 30;
  return 0;
}

/**
 * A straight beam on point supports, by finite elements (Euler-Bernoulli, EI = 1).
 * Loads point down (positive), deflection down is positive. Returns the deflection (to be
 * divided by the real EI), the moments (sagging positive) and shears at the nodes, and the
 * support reactions (upward positive), found by statics from the left end.
 *
 * @param {object} o
 * @param {number} o.x0  left end (m)
 * @param {number} o.x1  right end (m)
 * @param {number[]} o.supports  positions of the supports (m)
 * @param {{x0:number,x1:number,q:number}[]} [o.uniform]  distributed loads (kN/m)
 * @param {{x:number,P:number}[]} [o.points]  point loads (kN)
 * @param {number} [o.h]  element length (m)
 */
export function beam(o) {
  const uniform = o.uniform ?? [], points = o.points ?? [], h = o.h ?? 0.05;
  const brk = [o.x0, o.x1, ...o.supports, ...uniform.flatMap((u) => [u.x0, u.x1]), ...points.map((p) => p.x)]
    .filter((x) => x >= o.x0 - 1e-9 && x <= o.x1 + 1e-9);
  const keys = [...new Set(brk.map((x) => Math.round(x * 1e6) / 1e6))].sort((a, b) => a - b);
  const xs = [];
  for (let i = 0; i < keys.length - 1; i++) {
    const n = Math.max(1, Math.ceil((keys[i + 1] - keys[i]) / h));
    for (let k = 0; k < n; k++) xs.push(keys[i] + ((keys[i + 1] - keys[i]) * k) / n);
  }
  xs.push(keys.at(-1));
  const N = xs.length, n = 2 * N, B = 3; // half bandwidth
  const K = Array.from({ length: n }, () => new Float64Array(2 * B + 1));
  const F = new Float64Array(n);
  const add = (i, j, v) => { K[i][j - i + B] += v; };
  const qAt = (x) => uniform.reduce((s, u) => s + (x > u.x0 && x < u.x1 ? u.q : 0), 0);
  for (let e = 0; e < N - 1; e++) {
    const L = xs[e + 1] - xs[e];
    const k = [[12, 6 * L, -12, 6 * L], [6 * L, 4 * L * L, -6 * L, 2 * L * L], [-12, -6 * L, 12, -6 * L], [6 * L, 2 * L * L, -6 * L, 4 * L * L]];
    const d = [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3];
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) add(d[a], d[b], k[a][b] / L ** 3);
    const q = qAt((xs[e] + xs[e + 1]) / 2);
    const fe = [q * L / 2, q * L * L / 12, q * L / 2, -q * L * L / 12];
    for (let a = 0; a < 4; a++) F[d[a]] += fe[a];
  }
  const nodeOf = (x) => xs.reduce((best, xi, i) => (Math.abs(xi - x) < Math.abs(xs[best] - x) ? i : best), 0);
  for (const p of points) F[2 * nodeOf(p.x)] += p.P;
  const PEN = 1e14;
  const sup = o.supports.map(nodeOf);
  for (const s of sup) add(2 * s, 2 * s, PEN);
  // banded Gaussian elimination (symmetric positive definite, no pivoting)
  for (let i = 0; i < n; i++) {
    const piv = K[i][B];
    for (let r = i + 1; r <= Math.min(n - 1, i + B); r++) {
      const f = K[r][i - r + B] / piv;
      if (f === 0) continue;
      for (let c = i; c <= Math.min(n - 1, i + B); c++) K[r][c - r + B] -= f * K[i][c - i + B];
      F[r] -= f * F[i];
    }
  }
  const u = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = F[i];
    for (let c = i + 1; c <= Math.min(n - 1, i + B); c++) s -= K[i][c - i + B] * u[c];
    u[i] = s / K[i][B];
  }
  const w = xs.map((_, i) => u[2 * i]);
  // reactions by statics, so that they balance the loads exactly: solve the support reactions
  // from the FE deflection at the supports (penalty) and correct the last two by equilibrium
  const R = sup.map((s) => PEN * w[s]);
  const total = uniform.reduce((s, q) => s + q.q * (Math.min(q.x1, o.x1) - Math.max(q.x0, o.x0)), 0) + points.reduce((s, p) => s + p.P, 0);
  const sumR = R.reduce((a, b) => a + b, 0);
  if (R.length) R[R.length - 1] += total - sumR; // rounding of the penalty method
  const reactions = o.supports.map((x, i) => ({ x, R: R[i] }));
  // internal forces at x, from the left end: left-hand limit when side < 0
  const cut = (x, side) => {
    let V = 0, M = 0;
    const left = (xi) => (side < 0 ? xi < x - 1e-9 : xi <= x + 1e-9);
    for (const r of reactions) if (left(r.x)) { V += r.R; M += r.R * (x - r.x); }
    for (const p of points) if (left(p.x)) { V -= p.P; M -= p.P * (x - p.x); }
    for (const q of uniform) {
      const a = Math.max(q.x0, o.x0), b = Math.min(q.x1, x);
      if (b > a) { V -= q.q * (b - a); M -= q.q * (b - a) * (x - (a + b) / 2); }
    }
    return { V, M };
  };
  const M = xs.map((x) => cut(x, 1).M);
  const V = xs.map((x) => Math.max(Math.abs(cut(x, -1).V), Math.abs(cut(x, 1).V)));
  return { x: xs, w, M, V, reactions };
}

/** Linear combination of beam results: sum of factor * result, node by node. */
function combine(parts) {
  const base = parts[0][1];
  const z = (k) => base[k].map((_, i) => parts.reduce((s, [f, r]) => s + f * r[k][i], 0));
  return { x: base.x, M: z("M"), w: z("w"), V: z("V"), reactions: base.reactions.map((r, i) => ({ x: r.x, R: parts.reduce((s, [f, p]) => s + f * p.reactions[i].R, 0) })) };
}

const maxAbs = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** kh (size factor) after EN 1995-1-1 3.2 / 3.3, h in mm. */
function kh(mat, h) {
  if (mat.glulam) return h < 600 ? Math.min((600 / h) ** 0.1, 1.1) : 1;
  return h < 150 ? Math.min((150 / h) ** 0.2, 1.3) : 1;
}

/**
 * Check one member: ULS bending and shear for 1.35 G and 1.35 G + 1.5 S, SLS deflections after
 * DIN EN 1995-1-1/NA for each span and cantilever.
 *
 * @param {object} m
 * @param {{b:number,h:number}} m.section  mm
 * @param {object} m.mat  one of MATERIALS
 * @param {object} m.G  beam() result for the permanent loads (characteristic)
 * @param {object} m.S  beam() result for snow (characteristic)
 * @param {number[]} m.supports  m
 * @param {number} m.cos  1 for a level beam; cos(pitch) for a rafter modelled on its plan run
 * @param {object} m.env  { serviceClass, snowDuration, psi2 }
 * @param {{x:number,half:number}[]} [m.bearing]  half the width of the supports, m: an end no further
 *   past its support's axis than that lies on the support and is no free cantilever (no SLS check there)
 */
export function checkMember(m) {
  const { b, h } = m.section, mat = m.mat, c = m.cos ?? 1;
  const W = (b * h * h) / 6; // mm3
  const I = (b * h ** 3) / 12 * 1e-12; // m4
  const EI = mat.E0mean * 1000 * I * c * c; // kNm2, on the plan run (see designRoof)
  const km = KMOD[m.env.serviceClass];
  const combos = [
    { name: "1.35 G", parts: [[GAMMA_G, m.G]], kmod: km.permanent },
    { name: "1.35 G + 1.5 S", parts: [[GAMMA_G, m.G], [GAMMA_Q, m.S]], kmod: km[m.env.snowDuration] },
  ];
  const uls = combos.map((co) => {
    const r = combine(co.parts);
    const Md = maxAbs(r.M), Vd = maxAbs(r.V) * c; // shear across the member
    const sigma = (Md * 1e6) / W, tau = (1.5 * Vd * 1e3) / (mat.kcr * b * h);
    const fmd = (co.kmod * kh(mat, h) * mat.fmk) / GAMMA_M, fvd = (co.kmod * mat.fvk) / GAMMA_M;
    return { combo: co.name, kmod: co.kmod, Md, Vd, sigma, fmd, tau, fvd, eta_m: sigma / fmd, eta_v: tau / fvd };
  });
  // SLS per span: between neighbouring supports, and the free ends
  const sup = [...m.supports].sort((a, b) => a - b);
  const xs = m.G.x;
  const segs = [], onSupport = [];
  const rests = (x, end) => (m.bearing ?? []).some((q) => Math.abs(q.x - x) < 1.5e-3 && Math.abs(end - x) <= q.half + 1e-6);
  if (xs[0] < sup[0] - 1e-6) (rests(sup[0], xs[0]) ? onSupport : segs).push({ a: xs[0], b: sup[0], cantilever: true });
  for (let i = 0; i < sup.length - 1; i++) segs.push({ a: sup[i], b: sup[i + 1], cantilever: false });
  if (xs.at(-1) > sup.at(-1) + 1e-6) (rests(sup.at(-1), xs.at(-1)) ? onSupport : segs).push({ a: sup.at(-1), b: xs.at(-1), cantilever: true });
  const kdef = KDEF[m.env.serviceClass], psi2 = m.env.psi2;
  const sls = segs.map((s) => {
    const inSeg = (i) => xs[i] >= s.a - 1e-9 && xs[i] <= s.b + 1e-9;
    const wmax = (r) => r.w.reduce((mx, v, i) => (inSeg(i) ? Math.max(mx, Math.abs(v)) : mx), 0) / EI * 1000; // mm
    const wG = wmax(m.G), wQ = wmax(m.S);
    const l = ((s.b - s.a) / c) * 1000 * (s.cantilever ? 2 : 1); // mm, along the member; 2 l for a cantilever
    const wInstQ = wQ, wFinMinusG = wG * kdef + wQ * (1 + psi2 * kdef), wNetFin = (wG + psi2 * wQ) * (1 + kdef);
    return {
      span: [s.a, s.b], cantilever: s.cantilever, l: Math.round(l),
      wG, wQ, wInstQ, wFinMinusG, wNetFin,
      eta: Math.max(wInstQ / (l / 300), wFinMinusG / (l / 200), wNetFin / (l / 300)),
    };
  });
  const eta = Math.max(...uls.map((u) => Math.max(u.eta_m, u.eta_v)), ...sls.map((s) => s.eta));
  return { section: { b, h }, material: mat.name, uls, sls, ...(onSupport.length ? { onSupport: onSupport.map((s) => [s.a, s.b]) } : {}), eta, ok: eta <= 1 + 1e-9 };
}

/**
 * Supports of the frame read from the plan: the wall plates (the longest exterior wall parallel to
 * the ridge on each side), and under the ridge beam the exterior walls across it (gables) and the
 * columns standing on its line. All in the frame's local u/v (mm). `bearing(u)`: half the width of
 * every exterior wall and column a member along the ridge at u crosses; `eavesHalf`: of the eaves walls.
 */
export function planSupports(ir, axis, ridge, ridgeWidth) {
  const L = (p) => (axis === "y" ? { u: p.x, v: p.y } : { u: p.y, v: p.x });
  const segs = [];
  for (const w of ir.walls.filter((w) => w.category === "exterior")) {
    const pts = w.points.map(L);
    const n = w.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) segs.push([pts[i], pts[(i + 1) % pts.length], (w.thickness ?? 0) / 2]);
  }
  const along = segs.filter(([a, b]) => Math.abs(a.u - b.u) < 1).map(([a, b, half]) => ({ u: a.u, len: Math.abs(b.v - a.v), half }));
  const pick = (cands) => cands.sort((p, q) => q.len - p.len)[0];
  const wallLo = pick(along.filter((s) => s.u < ridge)), wallHi = pick(along.filter((s) => s.u > ridge));
  const eaves = { lo: wallLo?.u, hi: wallHi?.u }, eavesHalf = { lo: wallLo?.half ?? 0, hi: wallHi?.half ?? 0 };
  const gables = segs.filter(([a, b]) => Math.abs(a.v - b.v) < 1 && Math.min(a.u, b.u) <= ridge && ridge <= Math.max(a.u, b.u)).map(([a]) => ({ v: a.v, what: "gable wall" }));
  const cols = [], posts = [];
  for (const e of ir.elements.filter((e) => e.kind === "column")) {
    const sz = e.size ?? { w: 0, h: 0 };
    const cx = e.at.x + sz.w / 2, cy = e.at.y + sz.h / 2;
    const p = L({ x: cx, y: cy });
    const half = (axis === "y" ? sz.w : sz.h) / 2;
    posts.push({ u: p.u, v: p.v, halfU: half, half: (axis === "y" ? sz.h : sz.w) / 2 });
    if (Math.abs(p.u - ridge) <= half + ridgeWidth / 2) cols.push({ v: p.v, what: `post ${e.id ?? ""}`.trim(), size: sz });
  }
  const ridgeSupports = [...gables, ...cols].sort((a, b) => a.v - b.v)
    .filter((s, i, arr) => i === 0 || Math.abs(s.v - arr[i - 1].v) > 1);
  const bearing = (u) => [
    ...segs.filter(([a, b]) => Math.abs(a.v - b.v) < 1 && Math.min(a.u, b.u) <= u && u <= Math.max(a.u, b.u)).map(([a, , half]) => ({ v: a.v, half })),
    ...posts.filter((q) => Math.abs(q.u - u) <= q.halfU + ridgeWidth / 2),
  ].map(({ v, half }) => ({ x: v / 1000, half: half / 1000 }));
  return { eaves, eavesHalf, ridgeSupports, bearing };
}

/**
 * Design the frame laid out by layoutFrame.
 *
 * @param {object} frame   layoutFrame() result (members, lines, openings, box, ridge, pitch, axis)
 * @param {object} cfg     the config's `design` block: snow {zone, altitude} or {sk}, g (kN/m2 of
 *                         roof surface, rafters included), pvLoad (kN/m2, on slopes with PV),
 *                         serviceClass, rafterMaterial, ridgeMaterial, eaves {lo, hi} and
 *                         ridgeSupports [v] to override the plan, select (default true)
 * @param {object} supports  planSupports() result
 * @param {object} sizes   { rafter: {width, depth}, ridgeBeam: {width, depth} } as configured
 * @param {string[]} pvSides  sides that carry PV
 */
export function designRoof(frame, cfg, supports, sizes, pvSides = []) {
  const notes = [];
  const { box, ridge, axis } = frame;
  const [sLo, sHi] = axis === "y" ? ["W", "E"] : ["N", "S"];
  const pitchOf = (sd) => (typeof frame.pitch === "number" ? frame.pitch : frame.pitch[sd]);
  const serviceClass = cfg.serviceClass ?? 1;
  const altitude = cfg.snow?.altitude;
  const sk = cfg.snow?.sk ?? groundSnow(cfg.snow?.zone ?? "3", altitude ?? 0);
  if (cfg.snow?.sk === undefined && altitude === undefined) throw new Error("design.snow needs { zone, altitude } or { sk }.");
  const high = (altitude ?? 0) > 1000;
  const env = { serviceClass, snowDuration: high ? "medium" : "short", psi2: high ? 0.2 : 0 };
  const g = cfg.g ?? 1.0, pvLoad = cfg.pvLoad ?? 0.15;
  const mR = MATERIALS[cfg.rafterMaterial ?? "C24"], mB = MATERIALS[cfg.ridgeMaterial ?? "GL24h"];
  const e = frame.centres / 1000; // rafter centres, m

  const eavesU = { [sLo]: cfg.eaves?.lo ?? supports.eaves.lo, [sHi]: cfg.eaves?.hi ?? supports.eaves.hi };
  for (const sd of [sLo, sHi]) if (eavesU[sd] === undefined) throw new Error(`no eaves support on side ${sd}: the plan has no exterior wall parallel to the ridge there (set design.eaves).`);
  const search = cfg.search ? { maxSupports: 4, keep: 3, beamPerM3: 1200, ...cfg.search, costs: { exterior: 0, column: 0, partition: 500, ...cfg.search.costs } } : null;
  const searchRidge = search && !cfg.ridgeSupports;
  let ridgeSup = cfg.ridgeSupports ? cfg.ridgeSupports.map((v) => (typeof v === "number" ? { v, what: "given" } : { v: v.v, what: v.what ?? "given" })) : supports.ridgeSupports;
  // the supports' widths: the plan's walls and columns on the line, and a `bearing` given in the config
  const bearingAt = (u, given) => [...(supports.bearing?.(u) ?? []), ...(given ?? []).filter((s) => s?.bearing).map((s) => ({ x: s.v / 1000, half: s.bearing / 2000 }))];
  const ridgeBearing = bearingAt(ridge, [...(cfg.ridgeSupports ?? []), ...(cfg.search?.ridge?.candidates ?? [])]);
  if (!searchRidge && ridgeSup.length < 2) throw new Error("the ridge beam needs at least two supports (gable walls or posts on its line), or set design.ridgeSupports.");

  // per slope: plan run from the eaves edge (x = 0) to the ridge line
  const slopes = [sLo, sHi].map((sd) => {
    const lo = sd === sLo;
    const eavesEdge = lo ? box.u0 : box.u1;
    const X = (u) => Math.abs(u - eavesEdge) / 1000;
    const alpha = pitchOf(sd), cos = Math.cos((alpha * Math.PI) / 180);
    const mu = shapeCoefficient(alpha), s = mu * sk;
    const gArea = g + (pvSides.includes(sd) ? pvLoad : 0);
    // purlins (Mittelpfetten) on this slope: intermediate supports of every rafter
    const purl = (cfg.purlins ?? []).filter((p) => p.side === sd).map((p) => X(p.at));
    const xp = X(eavesU[sd]), xr = X(ridge);
    for (const x of purl) if (!(x > Math.min(xp, xr) && x < Math.max(xp, xr))) throw new Error(`purlin on ${sd} must lie between the eaves wall and the ridge.`);
    const sups = [...new Set([xp, ...purl, xr].map((x) => Math.round(x * 1e6) / 1e6))].sort((a, b) => a - b);
    // the rafter's end on the wall plate; an eaves wall given in the config has no known width
    const half = (lo ? cfg.eaves?.lo : cfg.eaves?.hi) === undefined ? (supports.eavesHalf?.[lo ? "lo" : "hi"] ?? 0) / 1000 : 0;
    return { side: sd, X, cos, alpha, mu, s, gArea, xp, xr, purl, bearing: [{ x: xp, half }], sups, gh: (gArea / cos) * e, sh: s * e };
  });

  // a rafter: uniform loads on its plan run, optional point loads (kN) from headers
  // extra: point loads { G, S } and optional partial uniform loads { UG, US } ({x0, x1, q})
  const rafterBeam = (sl, extra = { G: [], S: [] }, range = [0, sl.xr], sups = sl.sups, q = { G: sl.gh, S: sl.sh }) => ({
    G: beam({ x0: range[0], x1: range[1], supports: sups, uniform: [{ x0: range[0], x1: range[1], q: q.G }, ...(extra.UG ?? [])], points: extra.G }),
    S: beam({ x0: range[0], x1: range[1], supports: sups, uniform: [{ x0: range[0], x1: range[1], q: q.S }, ...(extra.US ?? [])], points: extra.S }),
  });
  const pickRafter = (cases) => {
    for (const h of RAFTER_DEPTHS) {
      const r = cases.map(([sl, bm]) => checkMember({ section: { b: sizes.rafter.width, h }, mat: mR, ...bm, supports: bm.supports, bearing: sl.bearing, cos: sl.cos, env }));
      if (r.every((x) => x.ok)) return { h, results: r };
    }
    return null;
  };

  // regular rafters
  const regular = slopes.map((sl) => ({ sl, bm: { ...rafterBeam(sl), supports: sl.sups } }));
  const select = cfg.select !== false;
  let rafterH = sizes.rafter.depth;
  const chosen = select ? pickRafter(regular.map((r) => [r.sl, r.bm])) : null;
  if (select) {
    if (chosen) rafterH = chosen.h;
    else notes.push({ code: "W_DESIGN_RAFTER", message: `no rafter ${sizes.rafter.width} wide up to ${RAFTER_DEPTHS.at(-1)} deep passes; kept ${rafterH}. Closer spacing, a purlin or a wider section needed.` });
  }
  const rafterSec = { b: sizes.rafter.width, h: rafterH };
  const rafterChecks = regular.map((r) => ({ side: r.sl.side, ...checkMember({ section: rafterSec, mat: mR, ...r.bm, bearing: r.sl.bearing, cos: r.sl.cos, env }), reactions: { G: r.bm.G.reactions, S: r.bm.S.reactions } }));

  // headers and the rafters that carry them
  const headers = [], trimmers = new Map(); // key side|line -> {sl, line, G:[], S:[]}
  // a regular rafter's reaction on the ridge beam (kN), and the corrections for the rafters at
  // openings (cut ones hand on less, trimming ones more) as point loads on the ridge beam
  const regularRidge = (side, lc) => {
    const r = rafterChecks.find((q) => q.side === side), sl = slopes.find((q) => q.side === side);
    return r.reactions[lc].find((q) => Math.abs(q.x - sl.xr) < 1e-6).R;
  };
  const ridgePoints = { G: [], S: [] };
  const dormers = [];
  // a header: the rafter section if it passes, else the smallest that does, first as wide C24
  // at the rafter depth (it sits between the rafters), then deeper glulam (hangs below them)
  const pickHeader = (bm, sups) => {
    const tries = [
      [mR, rafterSec],
      ...[120, 140, 160, 200, 240].filter((b) => b > rafterSec.b).map((b) => [mR, { b, h: rafterSec.h }]),
      ...RIDGE_WIDTHS.flatMap((b) => RIDGE_DEPTHS.filter((h) => h >= rafterSec.h).map((h) => [mB, { b, h }])).sort((p, q) => p[1].b * p[1].h - q[1].b * q[1].h),
    ];
    let last;
    for (const [mat, sec] of tries) {
      last = checkMember({ section: sec, mat, ...bm, supports: sups, cos: 1, env });
      if (last.ok) return { ...last, deeper: sec.h > rafterSec.h };
    }
    return { ...last, deeper: true };
  };
  // shed dormer: its roof (pitch op.dormerPitch) spans from the front wall over the eaves support
  // to the upper header; each carries half. Load per metre of dormer length (kN/m).
  // gable dormer (Giebelgaube, purlin roof): a ridge purlin from the front wall to the upper
  // header carries half of the dormer roof's width; the foot purlins on the cheeks a quarter each,
  // over the eaves' length (front to where the eave meets the main roof); the triangle round the
  // ridge's origin goes with the ridge purlin. The ridge purlin is sized here.
  const dormerLoad = (op, sl) => {
    const gable = op.dormerType === "gable";
    const beta = op.dormerPitch ?? (gable ? 20 : 15), cb = Math.cos((beta * Math.PI) / 180);
    const xTop = Math.max(...op.headers.map((hh) => sl.X((hh.u0 + hh.u1) / 2)));
    const run = Math.max(0, xTop - sl.xp);
    const gD = (cfg.dormerG ?? g) + (op.pv ? pvLoad : 0), sD = shapeCoefficient(beta) * sk;
    const qa = { G: gD / cb, S: sD };                       // per m2 of plan
    if (!gable) return { type: "shed", pitch: beta, run, G: qa.G * run / 2, S: qa.S * run / 2 };
    const B = (op.v1 - op.v0) / 1000;                       // dormer width (between the trimming rafters)
    const dx = (B / 2) * Math.tan((beta * Math.PI) / 180) / Math.tan((sl.alpha * Math.PI) / 180);
    const eaveLen = Math.max(0, run - dx);                  // front .. where the eave meets the main roof
    const purlinQ = { G: qa.G * B / 2, S: qa.S * B / 2 };   // kN/m on the ridge purlin
    const bm = { G: beam({ x0: 0, x1: run, supports: [0, run], uniform: [{ x0: 0, x1: run, q: purlinQ.G }] }),
                 S: beam({ x0: 0, x1: run, supports: [0, run], uniform: [{ x0: 0, x1: run, q: purlinQ.S }] }) };
    return {
      type: "gable", pitch: beta, run, width: B, eaveLen,
      P: { G: purlinQ.G * run / 2, S: purlinQ.S * run / 2 },             // on the upper header's middle
      cheek: { G: qa.G * B / 4, S: qa.S * B / 4, x0: sl.xp, x1: sl.xp + eaveLen }, // on each trimming rafter
      purlin: { span: Math.round(run * 1000), q: purlinQ, ...pickHeader(bm, [0, run]) },
      G: 0, S: 0,
    };
  };
  const rw = sizes.rafter.width;
  for (const op of frame.openings.filter((o) => o.headers?.length && o.cuts?.length)) {
    const sl = slopes.find((s) => s.side === op.side);
    const hu = op.headers.map((hh) => (hh.u0 + hh.u1) / 2); // header centre lines (u)
    const hx = hu.map((u) => sl.X(u));
    const [xa, xb] = [Math.min(...hx), Math.max(...hx)];
    const loads = hx.map(() => ({ G: [], S: [] }));
    const eavesTotal = { G: 0, S: 0 }; // all load on the cut rafters' eaves pieces (kN)
    for (const c of op.cuts) {
      // the two pieces of the cut rafter: eaves edge .. lower header, upper header .. ridge
      // (a purlin under a piece supports it as well)
      const inside = (a, b) => sl.sups.filter((x) => x > a + 1e-9 && x < b - 1e-9);
      const pieces = [[0, xa, [...inside(0, xa), xa]], [xb, sl.xr, [xb, ...inside(xb, sl.xr), sl.xr]]];
      for (const [x0, x1, sups0] of pieces) {
        if (x1 - x0 < 0.01) continue;
        const sups = [...new Set(sups0.map((x) => Math.round(x * 1e6) / 1e6))];
        if (sups.length < 2) { notes.push({ code: "W_DESIGN_PIECE", message: `${op.label}: a cut rafter piece ${x0.toFixed(2)}-${x1.toFixed(2)} m has fewer than two supports; not designed.` }); continue; }
        const bm = rafterBeam(sl, undefined, [x0, x1], sups);
        // the upper piece hands less to the ridge beam than a whole rafter: correct by a point load
        if (Math.abs(x1 - sl.xr) < 1e-9) {
          for (const lc of ["G", "S"]) ridgePoints[lc].push({ x: c / 1000, P: bm[lc].reactions.find((rr) => Math.abs(rr.x - sl.xr) < 1e-6).R - regularRidge(sl.side, lc) });
        }
        if (x0 === 0) { eavesTotal.G += sl.gh * (x1 - x0); eavesTotal.S += sl.sh * (x1 - x0); }
        for (const [k, i] of [[xa, hx.indexOf(xa)], [xb, hx.indexOf(xb)]]) {
          for (const lc of ["G", "S"]) {
            const r = bm[lc].reactions.find((rr) => Math.abs(rr.x - k) < 1e-6);
            if (r) loads[i][lc].push({ v: c / 1000, P: r.R });
          }
        }
      }
    }
    const [lo, hi] = op.between;
    const hv0 = (lo + rw / 2) / 1000, hv1 = (hi - rw / 2) / 1000;
    // a dormer's roof bears on the upper header (half its plan run) and on its front wall
    const upper = hx.indexOf(xb);
    const dq = op.kind === "dormer" ? dormerLoad(op, sl) : null;
    hx.forEach((x, i) => {
      if (dq && i !== upper) {
        // the dormer's sill: the lower header lies on the eaves wall under the dormer's front wall,
        // so the cut rafters' eaves pieces hand their load to the wall, not to the trimmers
        const len = hv1 - hv0;
        dq.sillG = eavesTotal.G / len;
        dq.sillS = eavesTotal.S / len;
        return;
      }
      const uni = (lc) => (dq && dq.type === "shed" && i === upper ? [{ x0: hv0, x1: hv1, q: dq[lc] }] : []);
      const pts = (lc) => [...loads[i][lc].map((p) => ({ x: p.v, P: p.P })), ...(dq && dq.type === "gable" && i === upper ? [{ x: (hv0 + hv1) / 2, P: dq.P[lc] }] : [])];
      const L = (lc) => beam({ x0: hv0, x1: hv1, supports: [hv0, hv1], uniform: uni(lc), points: pts(lc) });
      const bmH = { G: L("G"), S: L("S") };
      const check = pickHeader(bmH, [hv0, hv1]);
      headers.push({ label: `header, ${op.label}${dq ? " (upper)" : ""}`, side: op.side, at: hu[i], span: Math.round((hv1 - hv0) * 1000), ...check });
      for (const [line, idx] of [[lo, 0], [hi, 1]]) {
        const key = `${op.side}|${line}`;
        const t = trimmers.get(key) ?? { sl, line, G: [], S: [], UG: [], US: [], ops: new Set() };
        for (const lc of ["G", "S"]) t[lc].push({ x, P: bmH[lc].reactions[idx].R });
        // a gable dormer's cheek (with its foot purlin) stands on the trimming rafter
        if (dq && dq.type === "gable" && i === upper && dq.cheek.x1 > dq.cheek.x0) {
          for (const lc of ["G", "S"]) t["U" + lc].push({ x0: dq.cheek.x0, x1: dq.cheek.x1, q: dq.cheek[lc] });
        }
        t.ops.add(op.label);
        trimmers.set(key, t);
      }
    });
    if (dq) dormers.push({ label: op.label, side: op.side, ...dq, length: Math.round((hv1 - hv0) * 1000) });
  }
  const trimmerChecks = [...trimmers.values()].map((t) => {
    const bm = rafterBeam(t.sl, { G: t.G, S: t.S, UG: t.UG, US: t.US });
    let check = checkMember({ section: rafterSec, mat: mR, ...bm, supports: t.sl.sups, bearing: t.sl.bearing, cos: t.sl.cos, env });
    let width = rafterSec.b;
    if (!check.ok) {
      for (const f of [1.5, 2, 2.5, 3]) {
        const c2 = checkMember({ section: { b: rafterSec.b * f, h: rafterSec.h }, mat: mR, ...bm, supports: t.sl.sups, bearing: t.sl.bearing, cos: t.sl.cos, env });
        if (c2.ok) { check = c2; width = rafterSec.b * f; break; }
      }
    }
    for (const lc of ["G", "S"]) ridgePoints[lc].push({ x: t.line / 1000, P: bm[lc].reactions.find((q) => Math.abs(q.x - t.sl.xr) < 1e-6).R - regularRidge(t.sl.side, lc) });
    return { side: t.sl.side, line: t.line, carries: [...t.ops], needsWidth: width, ...check, reactions: { G: bm.G.reactions, S: bm.S.reactions } };
  });
  for (const t of trimmerChecks) {
    if (t.needsWidth > rafterSec.b) notes.push({ code: "N_DESIGN_TRIMMER", message: `rafter at ${Math.round(t.line)} (${t.side}) carries the headers of ${t.carries.join(", ")}: ${t.needsWidth} wide needed at ${rafterSec.h} deep (e.g. doubled).` });
    else if (!t.ok) notes.push({ code: "W_DESIGN_TRIMMER", message: `rafter at ${Math.round(t.line)} (${t.side}) carrying ${t.carries.join(", ")} does not pass even 3 x ${rafterSec.b} wide.` });
  }

  // ridge beam: line load from the rafters' ridge reactions of both slopes, plus its own weight
  const rx = (lc) => rafterChecks.reduce((s, r) => s + r.reactions[lc].find((q) => Math.abs(q.x - slopes.find((sl) => sl.side === r.side).xr) < 1e-6).R / e, 0);
  const qG = rx("G"), qS = rx("S");
  const v0 = box.v0 / 1000, v1 = box.v1 / 1000;
  const kmodS = KMOD[serviceClass][env.snowDuration];
  const sectionsUpTo = (maxDepth) => RIDGE_WIDTHS.flatMap((b) => RIDGE_DEPTHS.filter((h) => h >= b && h <= (maxDepth ?? Infinity)).map((h) => ({ b, h })))
    .sort((p, q) => p.b * p.h - q.b * q.h || p.h - q.h);
  // a level beam from a to b (m) under line loads qG, qS (kN/m) and point loads, on supports vs:
  // forSec(sec) adds its own weight and checks it
  const levelBeam = (a, b, qG0, qS0, pts = { G: [], S: [] }, mat = mB, bearing = []) => (vs) => {
    const L = (q, points) => beam({ x0: a, x1: b, supports: vs, uniform: [{ x0: a, x1: b, q }], points });
    const zeros = pts.G.map((q) => ({ x: q.x, P: 0 }));   // the same nodes for every load case
    const unit = L(1, zeros), bG = L(qG0, pts.G), bS = L(qS0, pts.S);
    return (sec) => {
      const sw = (sec.b * sec.h * 1e-6) * mat.weight;
      const G = combine([[1, bG], [sw, unit]]), S = combine([[1, bS]]);
      return { G, S, sw, check: checkMember({ section: sec, mat, G, S, supports: vs, bearing, cos: 1, env }) };
    };
  };
  // the search over the candidate supports of a level beam (see search.js); candidates from the
  // plan, those given in the config (they replace a plan one within 50 mm), less the forbidden zones
  const runSearch = (name, a, b, qG0, qS0, pts, planCands, own = {}, bearing = []) => {
    const maxDepth = own.maxDepth ?? search.maxDepth;
    const secs = sectionsUpTo(maxDepth);
    if (!secs.length) throw new Error(`${name}: no section up to ${maxDepth} deep.`);
    const given = (own.candidates ?? []).map((c) => ({ v: c.v / 1000, what: c.what ?? "given", kind: "given", cost: c.cost ?? 0 }));
    const forbid = own.forbid ?? [];
    const cands = [...given, ...planCands.map((c) => ({ ...c, v: c.v / 1000 })).filter((c) => !given.some((g) => Math.abs(g.v - c.v) < 0.05))]
      .filter((c) => c.v >= a - 1e-9 && c.v <= b + 1e-9)
      .filter((c) => !forbid.some((f) => c.v * 1000 >= Math.min(f.from, f.to) - 1e-6 && c.v * 1000 <= Math.max(f.from, f.to) + 1e-6));
    const big = secs.reduce((m, sec) => (sec.b * sec.h * sec.h > m.b * m.h * m.h ? sec : m), secs[0]);
    const qd = GAMMA_G * (qG0 + big.b * big.h * 1e-6 * mB.weight) + GAMMA_Q * qS0;
    const fmd = (kmodS * mB.fmk * kh(mB, big.h)) / GAMMA_M, fvd = (kmodS * mB.fvk) / GAMMA_M;
    const MRd = fmd * (big.b * big.h * big.h) / 6 * 1e-6, VRd = (fvd * mB.kcr * big.b * big.h) / 1.5 * 1e-3; // kNm, kN
    const cost = (sec) => (sec.b * sec.h * 1e-6) * (b - a) * search.beamPerM3;
    const design = levelBeam(a, b, qG0, qS0, pts, mB, bearing);
    const res = searchSupports({
      x0: a, x1: b, candidates: cands, maxSupports: own.maxSupports ?? search.maxSupports, keep: search.keep,
      cantileverOk: (len) => len <= 1e-9 || qd * len * len / 2 <= MRd,
      gapOk: (len) => qd * len * len / 16 <= MRd && qd * len / 2 <= VRd,
      beamCost: cost, minBeamCost: cost(secs[0]),
      evaluate: (vs) => {
        const forSec = design(vs);
        for (const sec of secs) { const r = forSec(sec); if (r.check.ok) return { section: sec, eta: r.check.eta }; }
        return null;
      },
    });
    if (!res.best.length) {
      throw new Error(`support search, ${name}: no set of up to ${own.maxSupports ?? search.maxSupports} of the ${cands.length} candidate supports (${cands.map((c) => `${c.what} ${Math.round(c.v * 1000)}`).join(", ")}) carries it${maxDepth ? ` within ${maxDepth} deep` : ""}; add candidates (posts, columns outside) or allow a deeper beam.`);
    }
    const fmt = (r) => `${r.supports.map((c) => `${c.what} ${Math.round(c.v * 1000)}`).join(", ")}: ${r.section.b}/${r.section.h} (${r.eta.toFixed(2)}), cost ${Math.round(r.cost)} (supports ${Math.round(r.supportCost)})`;
    notes.push({ code: "N_SEARCH", message: `${name}: ${cands.length} candidate supports, ${res.stats.sets} sets visited, ${res.stats.designed} designed, pruned ${Object.entries(res.stats.pruned).map(([k, n]) => `${k} ${n}`).join(", ")}. Best: ${res.best.map((r, i) => `(${i + 1}) ${fmt(r)}`).join("; ")}.` });
    return {
      maxDepth: maxDepth ?? null, candidates: cands.map((c) => ({ ...c, v: Math.round(c.v * 1000) })), stats: res.stats,
      best: res.best.map((r) => ({ cost: r.cost, supportCost: r.supportCost, section: r.section, eta: r.eta, supports: r.supports.map((c) => ({ ...c, v: Math.round(c.v * 1000) })) })),
    };
  };
  // a level beam along the ridge cut at the fire walls (frame.fireWalls) and, for a new beam longer
  // than its stock length (cfg.joints.maxLength, default 18000 glulam / 13000 solid timber), at joints
  // over supports: the fewest pieces, each as long as it may be. Each piece is a simple or continuous
  // beam on the supports inside it plus the fire wall faces and joints it ends at; one section for
  // all pieces. Without fire walls and joints: one piece on all the supports, as before.
  const zones = frame.fireWalls ?? [];
  const jointsOn = cfg.joints !== false;
  const stockOf = (mat) => cfg.joints?.maxLength ?? (mat.glulam ? 18000 : 13000);
  const piecedBeam = (name, a, b, qG0, qS0, pts, sups, mat = mB, joints = jointsOn, bearing = []) => {
    const maxLen = stockOf(mat);
    const pieces = [];
    for (const pc of splitAtFireWalls(a * 1000, b * 1000, zones)) {
      let start = pc.a, jointA = false;
      if (joints) {
        while (pc.b - start > maxLen + 1) {
          const cands = sups.map((x) => x.v).filter((v) => v > start + 1 && v <= start + maxLen + 1 && v < pc.b - 1);
          if (!cands.length) {
            notes.push({ code: "W_JOINT_NO_SUPPORT", message: `${name}: no support within ${maxLen} of ${Math.round(start)} to joint it over; a piece ${Math.round(pc.b - start)} long stays (posts, or a longer stock length).` });
            break;
          }
          const v = Math.max(...cands);
          pieces.push({ a: start, b: v, wallA: jointA ? null : pc.wallA, wallB: null, jointA, jointB: true });
          start = v; jointA = true;
        }
      }
      pieces.push({ a: start, b: pc.b, wallA: jointA ? null : pc.wallA, wallB: pc.wallB, jointA, jointB: false });
    }
    const split = pieces.length > 1;
    const runs = pieces.map((pc) => {
      const pa = pc.a / 1000, pb = pc.b / 1000;
      let ss = split ? sups.filter((x) => x.v >= pc.a - 1 && x.v <= pc.b + 1) : [...sups];
      for (const [w, v] of [[pc.wallA, pc.a], [pc.wallB, pc.b]]) {
        if (w && !ss.some((x) => Math.abs(x.v - v) < 1)) ss.push({ v, what: `${w.what} (face)` });
      }
      if (split) ss = [...ss].sort((p, q) => p.v - q.v);
      if (ss.length < 2) throw new Error(`${name} from ${Math.round(pc.a)} to ${Math.round(pc.b)}${zones.length ? " (between fire walls)" : ""}: give at least two supports in it.`);
      const keep = pts.G.map((q, i) => (q.x >= pa - 1e-9 && q.x <= pb + 1e-9 ? i : -1)).filter((i) => i >= 0);
      const pp = { G: keep.map((i) => pts.G[i]), S: keep.map((i) => pts.S[i]) };
      return { ...pc, sups: ss, forSec: levelBeam(pa, pb, qG0, qS0, pp, mat, bearing)(ss.map((x) => x.v / 1000)) };
    });
    const jointAt = runs.filter((r) => r.jointB).map((r) => r.b);
    if (jointAt.length) {
      notes.push({ code: "N_JOINT", message: `${name}: longer than its stock length ${maxLen}, ${jointAt.length} joint(s) over the supports at ${jointAt.map(Math.round).join(", ")}; pieces ${runs.map((r) => Math.round(r.b - r.a)).join(", ")}. Both ends bear on the support there (bearing length and connector per engineer).` });
    }
    return (sec) => {
      const res = runs.map((r) => ({ r, ...r.forSec(sec) }));
      const worst = res.reduce((m, x) => (x.check.eta > m.check.eta ? x : m), res[0]);
      return {
        sw: res[0].sw, G: worst.G, S: worst.S,
        check: { ...worst.check, ok: res.every((x) => x.check.ok) },
        reactions: res.flatMap((x) => x.r.sups.map((sp, i) => ({ v: sp.v, what: sp.what + (x.r.jointA && Math.abs(sp.v - x.r.a) < 1 || x.r.jointB && Math.abs(sp.v - x.r.b) < 1 ? " (joint)" : ""), G: x.G.reactions[i].R, S: x.S.reactions[i].R }))),
        pieces: split || zones.length ? res.map((x) => ({ v0: x.r.a, v1: x.r.b, supports: x.r.sups.map((sp) => sp.v), joints: [x.r.jointA, x.r.jointB], eta: x.check.eta })) : undefined,
      };
    };
  };
  let ridgeSearch = null;
  if (searchRidge) {
    ridgeSearch = runSearch("ridge beam", v0, v1, qG, qS, ridgePoints, supports.ridgeCandidates ?? supports.ridgeSupports.map((c) => ({ ...c, cost: 0 })), search.ridge, ridgeBearing);
    ridgeSup = ridgeSearch.best[0].supports.map((c) => ({ v: c.v, what: c.what }));
  }
  const ridgeFor = piecedBeam("ridge beam", v0, v1, qG, qS, ridgePoints, ridgeSup, mB, jointsOn, ridgeBearing);
  let ridgeSec = { b: sizes.ridgeBeam.width, h: sizes.ridgeBeam.depth };
  if (select) {
    const ok = sectionsUpTo(search?.ridge?.maxDepth ?? search?.maxDepth).find((sec) => ridgeFor(sec).check.ok);
    if (ok) ridgeSec = ok;
    else notes.push({ code: "W_DESIGN_RIDGE", message: `no ridge beam in ${mB.name} up to ${RIDGE_WIDTHS.at(-1)} x ${RIDGE_DEPTHS.at(-1)} passes; more posts needed.` });
  }
  const ridgeRes = ridgeFor(ridgeSec);
  const ridgeReactions = ridgeRes.reactions.map((r) => ({ ...r, design: GAMMA_G * r.G + GAMMA_Q * r.S }));
  // purlins: a level beam over its posts, loaded by a regular rafter's reaction on it (the rafters
  // at openings are not corrected here), plus its own weight; picked like the ridge beam
  const purlins = (cfg.purlins ?? []).map((p, k) => {
    const sl = slopes.find((s) => s.side === p.side), x = sl.X(p.at);
    const r = rafterChecks.find((q) => q.side === p.side);
    const qp = (lc) => r.reactions[lc].find((q) => Math.abs(q.x - x) < 1e-6).R / e;
    const pv0 = (p.from ?? box.v0) / 1000, pv1 = (p.to ?? box.v1) / 1000;
    let what = p.what, found = null;
    let ps = (p.supports ?? []).map((v) => v / 1000);
    if (search && !p.supports) {
      found = runSearch(p.label ?? `purlin ${p.side}`, pv0, pv1, qp("G"), qp("S"), { G: [], S: [] }, supports.lineCandidates ? supports.lineCandidates(p.at) : [], p.search, bearingAt(p.at, p.search?.candidates));
      ps = found.best[0].supports.map((c) => c.v / 1000);
      what = found.best[0].supports.map((c) => c.what);
    }
    if (ps.length < 2 && !zones.length) throw new Error(`purlin ${p.label ?? k + 1}: give at least two supports (v of its posts or walls).`);
    const mP = p.material ? MATERIALS[p.material] : mB;
    const forSec = piecedBeam(p.label ?? `purlin ${p.side}`, pv0, pv1, qp("G"), qp("S"), { G: [], S: [] }, ps.map((v, i) => ({ v: v * 1000, what: what?.[i] ?? "post" })), mP, jointsOn && !p.fixed, bearingAt(p.at, p.search?.candidates));
    let sec = { b: p.width ?? sizes.ridgeBeam.width, h: p.depth ?? sizes.ridgeBeam.depth };
    // an existing beam (p.fixed): its own section, checked, not picked
    if (select && !p.fixed) {
      const ok = sectionsUpTo(p.search?.maxDepth ?? search?.maxDepth).find((c) => forSec(c).check.ok);
      if (ok) sec = ok;
      else notes.push({ code: "W_DESIGN_PURLIN", message: `purlin ${p.label ?? k + 1}: no ${mB.name} section passes; more posts needed.` });
    }
    const res = forSec(sec);
    return {
      label: p.label ?? `purlin ${p.side}`, side: p.side, u: p.at, v0: pv0 * 1000, v1: pv1 * 1000, section: sec, material: mP.name, fixed: !!p.fixed,
      q: { G: qp("G") + res.sw, S: qp("S") }, check: res.check,
      search: found,
      supports: res.reactions.map((r) => ({ ...r, design: GAMMA_G * r.G + GAMMA_Q * r.S })),
      pieces: res.pieces,
    };
  });
  const plates = rafterChecks.map((r) => {
    const sl = slopes.find((s) => s.side === r.side);
    const at = (lc) => r.reactions[lc].find((q) => Math.abs(q.x - sl.xp) < 1e-6).R / e;
    return { side: r.side, u: eavesU[r.side], G: at("G"), S: at("S"), design: GAMMA_G * at("G") + GAMMA_Q * at("S") };
  });

  notes.push({
    code: "N_DESIGN",
    message: `preliminary design: sk ${sk.toFixed(2)} kN/m2, rafters ${rafterSec.b}/${rafterSec.h} ${mR.name} (max. utilisation ${Math.max(...rafterChecks.map((r) => r.eta)).toFixed(2)}), ridge beam ${ridgeSec.b}/${ridgeSec.h} ${mB.name} (${ridgeRes.check.eta.toFixed(2)})${purlins.map((p) => `, ${p.label} ${p.section.b}/${p.section.h} (${p.check.eta.toFixed(2)})`).join("")}. Not a structural proof.`,
  });
  return {
    basis: {
      sk, zone: cfg.snow?.sk !== undefined ? null : String(cfg.snow?.zone ?? "3"), altitude: altitude ?? null,
      g, pvLoad, pvSides, serviceClass, ...env, gammaM: GAMMA_M, centres: frame.centres,
      materials: { rafter: mR, ridge: mB },
    },
    slopes: slopes.map(({ bearing: _b, X, ...s }) => s),
    rafter: { section: rafterSec, checks: rafterChecks.map(({ reactions, ...c }) => c) },
    trimmers: trimmerChecks.map(({ reactions, ...c }) => c),
    headers,
    dormers,
    ridge: { search: ridgeSearch, section: ridgeSec, pieces: ridgeRes.pieces, selfWeight: ridgeRes.sw, q: { G: qG + ridgeRes.sw, S: qS }, points: ridgePoints, supports: ridgeReactions, check: ridgeRes.check },
    purlins,
    plates,
    notes,
  };
}
