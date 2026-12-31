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
import { dormerGeometry, dormerLines } from "./dormerframe.js";
import { POST_SIZES, BRACE_SIZES, POST_TIMBER, bracedFrame, bucklingFactor, checkPost, checkBrace } from "./bracing.js";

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
  C24: { name: "C24", fmk: 24, fvk: 4.0, E0mean: 11000, fc0k: 21, ft0k: 14.5, E005: 7400, betaC: 0.2, weight: 4.2, kcr: 2.0 / 4.0, glulam: false },
  GL24c: { name: "GL24c", fmk: 24, fvk: 3.5, E0mean: 11000, fc0k: 21.5, ft0k: 17, E005: 9100, betaC: 0.1, weight: 4.2, kcr: 2.5 / 3.5, glulam: true },
  GL28c: { name: "GL28c", fmk: 28, fvk: 3.5, E0mean: 12500, fc0k: 24, ft0k: 19.5, E005: 10400, betaC: 0.1, weight: 4.2, kcr: 2.5 / 3.5, glulam: true },
  GL24h: { name: "GL24h", fmk: 24, fvk: 3.5, E0mean: 11500, fc0k: 24, ft0k: 19.2, E005: 9600, betaC: 0.1, weight: 4.2, kcr: 2.5 / 3.5, glulam: true },
};

const GAMMA_M = 1.3;
const GAMMA_G = 1.35, GAMMA_Q = 1.5;
// kmod and kdef by service class (1, 2, 3)
const KMOD = { 1: { permanent: 0.6, medium: 0.8, short: 0.9 }, 2: { permanent: 0.6, medium: 0.8, short: 0.9 }, 3: { permanent: 0.5, medium: 0.65, short: 0.7 } };
const KDEF = { 1: 0.6, 2: 0.8, 3: 2.0 };

const SLIP_STIFFNESS = 100; // kN/mm of a brace joint once it presses

const RAFTER_DEPTHS = [120, 140, 160, 180, 200, 220, 240, 260, 280, 300];
const PLATE_WIDTHS = [120, 140, 160, 180, 200], PLATE_DEPTHS = [120, 140, 160, 180, 200, 220, 240, 280];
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
  return { x: base.x, M: z("M"), w: z("w"), V: z("V"), ...(base.N ? { N: z("N") } : {}), reactions: base.reactions.map((r, i) => ({ x: r.x, R: parts.reduce((s, [f, p]) => s + f * p.reactions[i].R, 0) })) };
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
  const uls = combos.map((co, i) => {
    const r = m.factored?.[i] ?? combine(co.parts); // factored: a frame that is not linear, solved under the design loads
    const Md = maxAbs(r.M), Vd = maxAbs(r.V) * c; // shear across the member
    const sigma = (Md * 1e6) / W, tau = (1.5 * Vd * 1e3) / (mat.kcr * b * h);
    const fmd = (co.kmod * kh(mat, h) * mat.fmk) / GAMMA_M, fvd = (co.kmod * mat.fvk) / GAMMA_M;
    // a braced beam also carries the braces' thrust along the grain and is notched at their heads (6.2.3, 6.3.2)
    let eta_m = sigma / fmd, Nd;
    if (r.N) {
      const fc = (co.kmod * mat.fc0k) / GAMMA_M, ft = (co.kmod * mat.ft0k) / GAMMA_M, kc = bucklingFactor(m.clear * 1000, h, mat);
      Nd = maxAbs(r.N);
      eta_m = r.M.reduce((mx, M, i) => {
        const hn = h - (m.notched?.(r.x[i]) ?? 0);
        return Math.max(mx, (Math.abs(M) * 1e6) / ((b * hn * hn) / 6) / fmd + (Math.abs(r.N[i]) * 1e3) / (b * hn) / (r.N[i] < 0 ? kc * fc : ft));
      }, 0);
    }
    return { combo: co.name, kmod: co.kmod, Md, Vd, ...(r.N ? { Nd } : {}), sigma, fmd, tau, fvd, eta_m, eta_v: tau / fvd };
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
    // mm, along the member; 2 l for a cantilever; between the brace heads where there are braces
    const l = (Math.max(0.1, s.b - s.a - (m.shorter?.(s) ?? 0)) / c) * 1000 * (s.cantilever ? 2 : 1);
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
  // v of the exterior walls across the ridge at u: a beam bears on them without a post
  const walls = (u) => segs.filter(([a, b]) => Math.abs(a.v - b.v) < 1 && Math.min(a.u, b.u) <= u && u <= Math.max(a.u, b.u)).map(([a, , half]) => ({ v: a.v, half }));
  return { eaves, eavesHalf, ridgeSupports, bearing, walls };
}

/** The `design.posts` block, checked, with its defaults. */
function postConfig(p) {
  const num = (v, name, min) => { if (typeof v !== "number" || !(v >= min)) throw new Error(`design.posts.${name}: a number of mm, at least ${min}.`); return v; };
  num(p.plate, "plate", 0);
  if (p.width !== undefined) num(p.width, "width", 80);
  if (!p.braces) return { ...p, braces: null };
  const b = p.braces === true ? {} : p.braces, reach = num(b.reach ?? 1000, "braces.reach", 300), drop = num(b.drop ?? reach, "braces.drop", 300);
  if (b.width !== undefined) num(b.width, "braces.width", 60);
  if (p.width && b.width > p.width) throw new Error("design.posts.braces.width: a brace no wider than its post.");
  const angle = (Math.atan2(drop, reach) * 180) / Math.PI;
  if (angle < 30 || angle > 60) throw new Error(`design.posts.braces: drop/reach gives ${Math.round(angle)}°, a head brace stands at 30 to 60°.`);
  return { ...p, braces: { ...b, reach, drop, joint: b.joint ?? 30, slip: b.slip === undefined ? 2.5 : num(b.slip, "braces.slip", 0) } };
}

/**
 * Design the frame laid out by layoutFrame.
 *
 * @param {object} frame   layoutFrame() result (members, lines, openings, box, ridge, pitch, axis)
 * @param {object} cfg     the config's `design` block: snow {zone, altitude} or {sk}, g (kN/m2 of
 *                         roof surface, rafters included), pvLoad (kN/m2, on slopes with PV),
 *                         serviceClass, rafterMaterial, ridgeMaterial (or a list: the first that passes),
 *                         solidMaxDepth, wallPlates {spacing, width, material}, eaves {lo, hi} and
 *                         ridgeSupports [v] to override the plan, select (default true)
 * @param {object} supports  planSupports() result
 * @param {object} sizes   { rafter: {width, depth}, ridgeBeam: {width, depth} } as configured
 * @param {string[]} pvSides  sides that carry PV
 */
export function designRoof(frame, cfg, supports, sizes, pvSides = []) {
  // a list of ridge materials: the first that carries the ridge beam and the purlins (solid timber no deeper than
  // solidMaxDepth, what a sawmill has), glulam only where that does not do
  if (Array.isArray(cfg.ridgeMaterial)) {
    const mats = cfg.ridgeMaterial, solidMaxDepth = cfg.solidMaxDepth ?? 280, failed = [];
    if (!mats.length || mats.some((m) => !MATERIALS[m])) throw new Error(`design.ridgeMaterial: a list of ${Object.keys(MATERIALS).join(", ")}.`);
    for (const m of mats) {
      const d = designRoof(frame, { ...cfg, ridgeMaterial: m, solidMaxDepth }, supports, sizes, pvSides);
      const ok = d.ridge.check.ok && d.purlins.every((p) => p.check.ok) && !d.posts?.lines.some((l) => !l.ok);
      if (!ok && m !== mats.at(-1)) { failed.push(m); continue; }
      d.notes.push({ code: "N_RIDGE_MATERIAL", message: `ridge beam and purlins in ${m}, ${failed.length ? `as ${failed.join(" and ")}${failed.some((q) => !MATERIALS[q].glulam) ? ` (solid timber up to ${solidMaxDepth} deep)` : ""} does not pass` : "the first of the materials given"}.` });
      return d;
    }
  }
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
  if (!mR || !mB) throw new Error(`design: unknown timber ${mR ? cfg.ridgeMaterial : cfg.rafterMaterial} (one of ${Object.keys(MATERIALS).join(", ")})`);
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
    if (op.framing) return framedDormer(op, sl, beta, qa);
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
  // a framed dormer (dormerframe.js): its timbers as given, checked over the supports they really have. The purlins' back
  // ends load the upper header and the trimming rafters, their front ends the front frame, whose posts stand on the wall plate.
  const framedDormer = (op, sl, beta, qa) => {
    const f = op.framing, mat = MATERIALS[f.material];
    if (!mat) throw new Error(`${op.label}: frame.material: one of ${Object.keys(MATERIALS).join(", ")}.`);
    const go = dormerGeometry(frame, op), q = dormerLines(go, f), m = (x) => x / 1000, cb = Math.cos((beta * Math.PI) / 180);
    const half = m(q.half), ax = m(q.axis), over = m(go.front - go.wall), checks = [];
    const sec = ([b, h]) => ({ b, h }), own = (s) => s.b * s.h * 1e-6 * mat.weight;
    const run = (name, s, supports, x0, x1, u, pts, cos = 1) => {
      const L = (lc, w) => beam({ x0, x1, supports, uniform: [{ x0, x1, q: u[lc] + w }], points: pts.map((p) => ({ x: p.x, P: p[lc] })) });
      const G = L("G", own(s)), S = L("S", 0), c = checkMember({ section: s, mat, G, S, supports, cos, env });
      checks.push({ name, ...c });
      return { check: c, R: (i) => ({ G: G.reactions[i].R, S: S.reactions[i].R }) };
    };
    const line = (k) => ({ G: qa.G * k, S: qa.S * k }), none = { G: 0, S: 0 };
    run("dormer rafter", sec(f.rafter), [0, ax], 0, half, line(m(f.spacing)), [], cb);
    const rear = (p) => m(go.wall - (p.seat + p.back) / 2);           // front frame .. middle of the seat
    const rq = line((2 * half * (ax - half / 2)) / ax), rr = rear(q.ridge), ridgeP = run("dormer ridge purlin", sec(f.ridge), [0, rr], -over, rr, rq, []);
    const sq = line((half * half) / 2 / ax), sr = rear(q.side), sideP = run("dormer side purlin", sec(f.side), [0, sr], -over, sr, sq, []);
    const wp = m(go.clear / 2 - f.post[0] / 2), end = m(q.axis + f.side[0] / 2), front = ridgeP.R(0), side = sideP.R(0);
    const rail = run("dormer head rail", sec(f.rail), [-wp, wp], -end, end, none, [{ x: -ax, ...side }, { x: 0, ...front }, { x: ax, ...side }]);
    const post = rail.R(0), Nd = GAMMA_G * post.G + GAMMA_Q * post.S, fc90 = (KMOD[env.serviceClass][env.snowDuration] * 2.5) / GAMMA_M;
    const bearing = (Nd * 1e3) / (f.post[0] + 60) / f.post[1] / (1.25 * fc90);      // on the wall plate, kc,90 = 1.25
    checks.push({ name: "front post on the wall plate", section: sec(f.post), material: mat.name, eta: bearing, ok: bearing <= 1, Nd });
    for (const c of checks) if (!c.ok) notes.push({ code: "W_DORMER_FRAME", message: `${op.label}: ${c.name} ${c.section.b}/${c.section.h} does not pass (${c.eta.toFixed(2)}).` });
    const bx = sl.xr - m((q.side.seat + q.side.back) / 2);
    return { type: "gable", framed: true, pitch: beta, run: rr, over, width: m(go.clear), eaveLen: sr + over, P: ridgeP.R(1), cheek: { ...none, x0: 0, x1: 0 }, cheekPoint: { x: bx, ...sideP.R(1) },
      purlin: { span: Math.round(rr * 1000), q: { G: rq.G + own(sec(f.ridge)), S: rq.S }, ...ridgeP.check }, posts: [-wp, wp].map((w) => ({ w: w * 1000, ...post })), checks, G: 0, S: 0 };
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
      if (dq && !dq.framed && i !== upper) {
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
      if (dq?.framed && i !== upper) dq.holdDown = pts("G").map((p, k) => ({ v: Math.round(p.x * 1000), G: p.P, S: pts("S")[k].P, design: GAMMA_G * p.P + GAMMA_Q * pts("S")[k].P }));
      headers.push({ label: `header, ${op.label}${dq ? (i === upper ? " (upper)" : " (lower)") : ""}`, side: op.side, at: hu[i], span: Math.round((hv1 - hv0) * 1000), ...check });
      for (const [line, idx] of [[lo, 0], [hi, 1]]) {
        const key = `${op.side}|${line}`;
        const t = trimmers.get(key) ?? { sl, line, G: [], S: [], UG: [], US: [], ops: new Set() };
        // a framed dormer's lower header holds the eaves pieces down: what lifts the trimmer is left out
        for (const lc of ["G", "S"]) t[lc].push({ x, P: dq?.framed && i !== upper ? Math.max(0, bmH[lc].reactions[idx].R) : bmH[lc].reactions[idx].R });
        if (dq?.framed && i === upper) for (const lc of ["G", "S"]) t[lc].push({ x: dq.cheekPoint.x, P: dq.cheekPoint[lc] });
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
  const sectionsUpTo = (maxDepth) => RIDGE_WIDTHS.flatMap((b) => RIDGE_DEPTHS.filter((h) => h >= b && h <= Math.min(maxDepth ?? Infinity, mB.glulam ? Infinity : cfg.solidMaxDepth ?? Infinity)).map((h) => ({ b, h })))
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
    // supports a piece from p to q has, the fire wall faces it ends at included: two at least, or it cannot stand
    const stands = (pc, p, q) => new Set([...sups.map((x) => x.v), ...(pc.wallA ? [pc.a] : []), ...(pc.wallB ? [pc.b] : [])].filter((v) => v >= p - 1 && v <= q + 1).map(Math.round)).size > 1;
    for (const pc of splitAtFireWalls(a * 1000, b * 1000, zones)) {
      let start = pc.a, jointA = false;
      if (joints) {
        while (pc.b - start > maxLen + 1) {
          const cands = sups.map((x) => x.v).filter((v) => v > start + 1 && v <= start + maxLen + 1 && v < pc.b - 1 && stands(pc, start, v) && stands(pc, v, pc.b));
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
    const forSec = (sec) => {
      const res = runs.map((r) => ({ r, ...r.forSec(sec) }));
      const worst = res.reduce((m, x) => (x.check.eta > m.check.eta ? x : m), res[0]);
      return {
        sw: res[0].sw, G: worst.G, S: worst.S,
        check: { ...worst.check, ok: res.every((x) => x.check.ok) },
        reactions: res.flatMap((x) => x.r.sups.map((sp, i) => ({ v: sp.v, what: sp.what + (x.r.jointA && Math.abs(sp.v - x.r.a) < 1 || x.r.jointB && Math.abs(sp.v - x.r.b) < 1 ? " (joint)" : ""), G: x.G.reactions[i].R, S: x.S.reactions[i].R }))),
        pieces: split || zones.length ? res.map((x) => ({ v0: x.r.a, v1: x.r.b, supports: x.r.sups.map((sp) => sp.v), joints: [x.r.jointA, x.r.jointB], eta: x.check.eta })) : undefined,
      };
    };
    return Object.assign(forSec, { runs, split: split || zones.length > 0 });
  };

  // posts under the beams and head braces (cfg.posts, src/bracing.js)
  const pc = cfg.posts ? postConfig(cfg.posts) : null;
  if (pc?.braces && search) throw new Error("design.posts.braces with design.search: the search does not know the braces yet; give the supports.");
  const postLines = [];
  const tanOf = (sl) => Math.tan((sl.alpha * Math.PI) / 180);
  // which supports of a beam at u are posts: all but the exterior walls it crosses and the fire walls
  const isPost = (u) => { const ws = pc.gables ? [] : supports.walls?.(u) ?? []; return (r) => !/\(face\)|\bwall\b/i.test(pc.gables ? r.what.replace(/gable wall/i, "") : r.what) && !ws.some((w) => Math.abs(w.v - r.v) <= w.half + 1); };
  // The beam, its posts and braces together. `top`: height of the beam's top above the posts' foot, mm.
  // Without braces the beam stays what forSec says and only the posts are sized.
  const framed = (name, u, forSec, secs, first, mat, q0, pts, top, pickBeam) => {
    const plain = (sec) => forSec(sec);
    const search1 = (f) => secs.find((sec) => f(sec).check.ok);
    if (!pc) { const ok = pickBeam ? search1(plain) : first; return { ok, sec: ok ?? first, res: plain(ok ?? first) }; }
    const post = isPost(u);
    const runs = forSec.runs, all = [];
    for (const r of runs) for (const sp of r.sups) if (!all.some((x) => Math.abs(x.v - sp.v) < 1)) all.push(sp);
    all.sort((x, y) => x.v - y.v);
    const posts = all.filter(post), walls = all.filter((x) => !post(x));
    const minPost = (b) => (pc.width ? [pc.width] : POST_SIZES.filter((x) => x >= b));
    const kmods = [KMOD[serviceClass].permanent, KMOD[serviceClass][env.snowDuration]];
    const height = (sec) => ((typeof top === "function" ? top(sec.b) : top) - sec.h) / 1000;   // the ridge's top depends on the width picked
    const own = (s, L) => s * s * 1e-6 * L * POST_TIMBER.weight;
    const line = (sec, s, res, items, braces) => {
      const L = height(sec);
      postLines.push({ beam: name, u, section: { b: s, h: s }, material: "C24", height: Math.round(L * 1000), clear: Math.round(braces ? L * 1000 - braces.drop - braces.section.b / Math.SQRT2 : L * 1000), eta: Math.max(0, ...items.map((i) => i.eta)), ok: items.every((i) => i.ok), items, braces: braces ?? null });
    };
    const need = (L) => { if (!(L > 1)) throw new Error(`design.posts.plate: ${name} would lie ${Math.round(L * 1000)} above the posts' foot; plate is the height of the wall plate's top above it, mm.`); };

    if (!pc.braces || !posts.length) {
      const ok = pickBeam ? search1(plain) : first, sec = ok ?? first, res = plain(sec), L = height(sec);
      if (posts.length) need(L);
      const at = posts.map((p) => {
        const rs = res.reactions.filter((r) => Math.abs(r.v - p.v) < 1);
        return { v: p.v, what: p.what, G: rs.reduce((t, r) => t + r.G, 0), S: rs.reduce((t, r) => t + r.S, 0), rs };
      });
      const checkAt = (s) => at.map((p) => ({ ...p, c: checkPost({ s, L, gammaM: GAMMA_M, beamWidth: sec.b, glulam: mat.glulam, loads: [0, 1].map((k) => ({
        N: GAMMA_G * (p.G + own(s, L)) + k * GAMMA_Q * p.S, M: 0, heads: p.rs.map((r) => GAMMA_G * r.G + k * GAMMA_Q * r.S), kmod: kmods[k] })) }) }));
      if (posts.length) {
        const sizes1 = minPost(0), s = sizes1.find((x) => checkAt(x).every((p) => p.c.ok)) ?? sizes1.at(-1);
        line(sec, s, res, checkAt(s).map(({ rs, c, ...p }) => ({ ...p, G: p.G + own(s, L), design: GAMMA_G * (p.G + own(s, L)) + GAMMA_Q * p.S, H: 0, M: 0, eta: c.eta, ok: c.ok, check: c })), null);
      }
      return { ok, sec, res };
    }

    const { reach, drop } = pc.braces, R = reach / 1000, D = drop / 1000;
    const pieces = runs.map((r) => ({ a: r.a / 1000, b: r.b / 1000 }));
    // braces to both sides, but none past the outermost post into the overhang, and none past the end of the timber
    const inSame = (v, w) => runs.some((r) => v >= r.a - 1 && v <= r.b + 1 && w >= r.a - 1 && w <= r.b + 1);
    const sides = posts.map((p) => {
      const i = all.indexOf(p), out = [];
      for (const s of [-1, 1]) {
        const nb = all[i + s];
        if (!nb || !inSame(p.v, p.v + s * reach) || !inSame(p.v, nb.v)) continue;
        const room = Math.abs(nb.v - p.v) - reach * (post(nb) ? 2 : 1);
        if (room < 300) throw new Error(`design.posts.braces: ${name}, the braces (reach ${reach}) from ${Math.round(p.v)} meet the next support at ${Math.round(nb.v)}: a shorter reach, or fewer posts.`);
        out.push(s);
      }
      return out;
    });
    const gammas = [(Math.atan2(reach, drop) * 180) / Math.PI, (Math.atan2(drop, reach) * 180) / Math.PI];
    const Lb = Math.hypot(R, D);
    // the beam's clear length between two supports once the braces are taken off
    const reachAt = (x, s) => { const i = posts.findIndex((p) => Math.abs(p.v / 1000 - x) < 1e-3); return i >= 0 && sides[i].includes(s) ? R : 0; };
    const heads = posts.flatMap((p, i) => sides[i].map((s) => p.v / 1000 + s * R));
    // held along the ridge or free to slide; brace joints rigid, giving, or slipping before they press
    // (each up to 2.5 mm, then about 100 kN/mm: tests on braces with an abgestirnter Zapfen, H. Koch, Universität Kassel 2011,
    // https://d-nb.info/1018055118/34). The first is the one reported as G and S
    const joints3 = [[Infinity, 0], [pc.braces.joint, 0], ...(pc.braces.slip ? [[SLIP_STIFFNESS, pc.braces.slip]] : [])];
    const variants = [true, false].flatMap((held) => joints3.map(([kj, slip]) => [held, kj, slip]));
    const solve = (sec, s, bb, quick = false) => {
      const L = height(sec); need(L);
      if (L - D < 0.5) throw new Error(`design.posts.braces: drop ${drop} leaves no post under the braces of ${name} (${Math.round(L * 1000)} high).`);
      const tv = Math.min(45, Math.floor(s / 6), Math.floor(sec.h / 4));
      const sw = sec.b * sec.h * 1e-6 * mat.weight, E = mat.E0mean * 1000, EP = POST_TIMBER.E0mean * 1000;
      const cases = [{ q: q0.G + sw, points: pts.G }, { q: q0.S, points: pts.S }];
      const axial = (EP * bb * bb * 1e-6) / Lb;
      const runs = [];
      for (const [held, kj, slip] of quick ? [...variants].reverse() : variants) { // the loosest rules most often
        const f = bracedFrame({ held, h: quick ? 0.25 : 0.1, pieces, EI: E * sec.b * sec.h ** 3 / 12 * 1e-12, EA: E * sec.b * sec.h * 1e-6, walls: walls.map((w) => w.v / 1000),
          posts: posts.map((p, i) => ({ x: p.v / 1000, L, sides: sides[i] })), post: { EA: EP * s * s * 1e-6, EI: EP * s ** 4 / 12 * 1e-12 },
          brace: { reach: R, drop: D, slip: (2 * slip) / 1000, k: 1 / (1 / axial + (kj === Infinity ? 0 : 2 / (kj * 1000))) }, cases, factors: [GAMMA_G, GAMMA_Q] });
        const vs = all.map((x) => x.v / 1000);
        // one check per piece: the pieces are joined over the posts without bending
        const checks = pieces.map((p) => {
          const idx = f.cases[0].x.map((x, i) => (x >= p.a - 1e-6 && x <= p.b + 1e-6 ? i : -1)).filter((i) => i >= 0);
          const cut = (c) => ({ x: idx.map((i) => c.x[i]), w: idx.map((i) => c.w[i]), M: idx.map((i) => c.M[i]), V: idx.map((i) => c.V[i]), N: idx.map((i) => c.N[i]), reactions: [] });
          const mine = vs.filter((v) => v >= p.a - 1e-3 && v <= p.b + 1e-3);
          const shorter = (sp) => (sp.cantilever ? 0 : reachAt(sp.a, 1) + reachAt(sp.b, -1));
          const clear = Math.max(...mine.slice(1).map((v, i) => v - mine[i] - shorter({ a: mine[i], b: v })));
          return checkMember({ section: sec, mat, G: cut(f.cases[0]), S: cut(f.cases[1]), factored: f.factored?.map(cut), supports: mine, bearing: bearingAt(u), cos: 1, env, shorter, clear, notched: (x) => (heads.some((h) => Math.abs(h - x) < 1e-3) ? tv : 0) });
        });
        runs.push({ f, checks });
        if (quick && checks.some((c) => !c.ok)) break;
      }
      return { sw, L, tv, runs };
    };
    const beamOf = (r) => { const cs = r.runs.flatMap((x) => x.checks); return { ...cs.reduce((m, c) => (c.eta > m.eta ? c : m)), ok: cs.every((c) => c.ok) }; };
    const sum = (r, k, get) => r.f.factored ? get(r.f.factored[k]) : GAMMA_G * get(r.f.cases[0]) + k * GAMMA_Q * get(r.f.cases[1]);
    const postAt = (r, sec, s, i) => {
      const w = own(s, r.L);
      return checkPost({ s, L: r.L, tv: r.tv, notches: sides[i].length, beamWidth: sec.b, glulam: mat.glulam, gammaM: GAMMA_M,
        loads: r.runs.flatMap((x) => [0, 1].map((k) => ({ N: sum(x, k, (c) => c.posts[i].N) + GAMMA_G * w, M: sum(x, k, (c) => c.posts[i].M), kmod: kmods[k],
          heads: x.f.cases[0].posts[i].head.map((_, j) => sum(x, k, (c) => c.posts[i].head[j])) }))) });
    };
    const braceAt = (r, bb, j, sec, s) => checkBrace({ b: bb, bear: Math.min(bb, sec.b, s), L: Lb, tv: r.tv, gammas, gammaM: GAMMA_M, loads: r.runs.flatMap((x) => [0, 1].map((k) => ({ N: Math.max(0, sum(x, k, (c) => c.braces[j].N)), kmod: kmods[k] }))) });
    let s = pc.width ?? POST_SIZES[1], bb = pc.braces.width ?? BRACE_SIZES[0], sec = first, ok = first, r;
    for (;;) {
      // the beam no narrower than the braces: they are notched into it over their whole width
      if (pickBeam) { ok = secs.find((c) => c.b >= bb && beamOf(solve(c, s, bb, true)).ok && beamOf(solve(c, s, bb)).ok); sec = ok ?? secs.at(-1); }
      r = solve(sec, s, bb);
      const badPost = posts.some((_, i) => !postAt(r, sec, s, i).ok), badBrace = r.runs[0].f.cases[0].braces.some((_, j) => !braceAt(r, bb, j, sec, s).ok);
      // a brace as wide as they come and still too weak at its notch: a stouter post takes a deeper notch
      const deeper = badBrace && !pc.width && (pc.braces.width || bb === BRACE_SIZES.at(-1)) && r.tv < 45 && r.tv === Math.floor(s / 6);
      const s2 = (badPost || deeper) && !pc.width ? POST_SIZES.find((x) => x > s) : null;
      let b2 = badBrace && !pc.braces.width ? BRACE_SIZES.find((x) => x > bb) : null;
      if (b2 && b2 > (s2 ?? s)) { if (pc.width) b2 = null; else { s = POST_SIZES.find((x) => x >= b2); bb = b2; continue; } }
      if (!s2 && !b2) break;
      s = s2 ?? s; bb = b2 ?? bb;
    }
    const worst = beamOf(r), stiff = r.runs[0].f;
    const list = stiff.cases[0].braces.map((b, j) => {
      const c = braceAt(r, bb, j, sec, s), x = r.runs.map((q) => sum(q, 1, (cs) => cs.braces[j].N)), k = x.indexOf(Math.max(...x)), cs = r.runs[k].f.cases;
      return { v: posts[b.post].v, to: Math.round(posts[b.post].v + b.side * reach), G: cs[0].braces[j].N, S: cs[1].braces[j].N, design: Math.max(0, ...x), slack: Math.max(...x) <= 1e-6, eta: c.eta, ok: c.ok, check: c };
    });
    const items = posts.map((p, i) => {
      const c = postAt(r, sec, s, i), w = own(s, r.L), cs = stiff.cases;
      return { v: p.v, what: p.what, G: cs[0].posts[i].foot + w, S: cs[1].posts[i].foot, design: GAMMA_G * (cs[0].posts[i].foot + w) + GAMMA_Q * cs[1].posts[i].foot,
        H: Math.max(...r.runs.map((q) => sum(q, 1, (x) => x.posts[i].H))), M: Math.max(...r.runs.map((q) => sum(q, 1, (x) => x.posts[i].M))), lifted: r.runs.some((q) => q.f.lifted.includes(i)), eta: c.eta, ok: c.ok, check: c };
    });
    const braces = { reach, drop, section: { b: bb, h: bb }, length: Math.round(Lb * 1000), notch: r.tv, eta: Math.max(0, ...list.map((b) => b.eta)), ok: list.every((b) => b.ok), items: list };
    line(sec, s, null, items, braces);
    const reactions = all.map((x) => {
      const i = posts.indexOf(x), cs = stiff.cases;
      if (i >= 0) return { v: x.v, what: x.what + (runs.some((q) => q.jointB && Math.abs(q.b - x.v) < 1) ? " (joint)" : ""), G: cs[0].posts[i].foot, S: cs[1].posts[i].foot };
      const at = (c) => c.walls.filter((w) => Math.abs(w.x - x.v / 1000) < 2e-3).reduce((t, w) => t + w.R, 0);
      return { v: x.v, what: x.what, G: at(cs[0]), S: at(cs[1]) };
    });
    const res = { sw: r.sw, check: worst, reactions,
      pieces: forSec.split ? runs.map((q, k) => ({ v0: q.a, v1: q.b, supports: q.sups.map((sp) => sp.v), joints: [q.jointA, q.jointB], eta: Math.max(...r.runs.map((x) => x.checks[k].eta)) })) : undefined };
    return { ok, sec, res };
  };
  let ridgeSearch = null;
  if (searchRidge) {
    ridgeSearch = runSearch("ridge beam", v0, v1, qG, qS, ridgePoints, supports.ridgeCandidates ?? supports.ridgeSupports.map((c) => ({ ...c, cost: 0 })), search.ridge, ridgeBearing);
    ridgeSup = ridgeSearch.best[0].supports.map((c) => ({ v: c.v, what: c.what }));
  }
  const ridgeFor = piecedBeam("ridge beam", v0, v1, qG, qS, ridgePoints, ridgeSup, mB, jointsOn, ridgeBearing);
  // the ridge beam's top: flush with the rafters' top at its faces (butt joint, as in the BTLx)
  const plateTop = pc?.plate ?? 0;
  // or, with the rafters notched over it (cfg.seat: the wall plate's width), as high over the plate's top as the roof
  // rises from the outer face of the one to that of the other, the notches being equally deep
  const ridgeTop = (b) => cfg.seat ? Math.min(...slopes.map((sl) => plateTop + (Math.abs(sl.xr - sl.xp) * 1000 + cfg.seat / 2 - b / 2) * tanOf(sl))) : Math.min(...slopes.map((sl) => plateTop + (Math.abs(sl.xr - sl.xp) * 1000 - b / 2) * tanOf(sl) + rafterSec.h / sl.cos));
  const ridgeFramed = framed("ridge beam", ridge, ridgeFor, sectionsUpTo(search?.ridge?.maxDepth ?? search?.maxDepth),
    { b: sizes.ridgeBeam.width, h: sizes.ridgeBeam.depth }, mB, { G: qG, S: qS }, ridgePoints, ridgeTop, select);
  if (!ridgeFramed.ok) notes.push({ code: "W_DESIGN_RIDGE", message: `no ridge beam in ${mB.name} up to ${RIDGE_WIDTHS.at(-1)} x ${RIDGE_DEPTHS.at(-1)} passes; more posts needed.` });
  const ridgeSec = ridgeFramed.sec, ridgeRes = ridgeFramed.res;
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
    // an existing beam (p.fixed): its own section, checked, not picked. Its top lies under the rafters: as far
    // above the wall plate's as the roof rises from there
    const { ok, sec, res } = framed(p.label ?? `purlin ${p.side}`, p.at, forSec, sectionsUpTo(p.search?.maxDepth ?? search?.maxDepth),
      { b: p.width ?? sizes.ridgeBeam.width, h: p.depth ?? sizes.ridgeBeam.depth }, mP, { G: qp("G"), S: qp("S") }, { G: [], S: [] },
      plateTop + Math.abs(x - sl.xp) * 1000 * tanOf(sl), select && !p.fixed);
    if (!ok) notes.push({ code: "W_DESIGN_PURLIN", message: `purlin ${p.label ?? k + 1}: no ${mP.name} section passes; more posts needed.` });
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

  // the wall plates as beams (cfg.wallPlates): over the posts of a timber eaves wall, evenly spaced between the gable
  // walls, and free past the gables, where they carry the verge rafters. Loaded by the regular rafters' feet, by
  // what the trimming rafters bring more, and by a gable dormer's ridge purlin on its front wall.
  if (cfg.wallPlates) {
    const wp = cfg.wallPlates === true ? {} : cfg.wallPlates, spacing = wp.spacing ?? 2500, mW = MATERIALS[wp.material ?? "C24"];
    if (!mW) throw new Error(`design.wallPlates.material: one of ${Object.keys(MATERIALS).join(", ")}.`);
    if (!(spacing >= 500)) throw new Error("design.wallPlates.spacing: at least 500 mm.");
    const secs = PLATE_WIDTHS.filter((b) => b >= (wp.width ?? 0)).flatMap((b) => PLATE_DEPTHS.filter((h) => h >= b).map((h) => ({ b, h }))).sort((p, q) => p.b * p.h - q.b * q.h || p.h - q.h);
    if (!secs.length) throw new Error(`design.wallPlates.width: at most ${PLATE_WIDTHS.at(-1)}.`);
    for (const p of plates) {
      const ends = (supports.walls?.(p.u) ?? []).map((w) => w.v).sort((a, b) => a - b);
      if (ends.length < 2) throw new Error(`design.wallPlates: no gable wall at both ends of the eaves wall ${p.side}.`);
      const [a, b] = [ends[0], ends.at(-1)], n = Math.max(1, Math.ceil((b - a) / spacing - 1e-9));
      const vs = Array.from({ length: n + 1 }, (_, i) => (a + ((b - a) * i) / n) / 1000);
      const sl = slopes.find((s) => s.side === p.side), pts = { G: [], S: [] };
      const foot = (r, lc) => r.reactions[lc].find((q) => Math.abs(q.x - sl.xp) < 1e-6).R;
      const usual = rafterChecks.find((r) => r.side === p.side);
      for (const t of trimmerChecks.filter((q) => q.side === p.side)) for (const lc of ["G", "S"]) pts[lc].push({ x: t.line / 1000, P: Math.max(0, foot(t, lc) - foot(usual, lc)) });
      for (const dm of dormers.filter((q) => q.side === p.side && q.type === "gable")) {
        const op = frame.openings.find((q) => q.label === dm.label);
        if (dm.framed) { for (const q of dm.posts) for (const lc of ["G", "S"]) pts[lc].push({ x: ((op.v0 + op.v1) / 2 + q.w) / 1000, P: q[lc] }); continue; }
        for (const lc of ["G", "S"]) pts[lc].push({ x: (op.v0 + op.v1) / 2000, P: dm.P[lc] });
      }
      const forSec = levelBeam(v0, v1, p.G, p.S, pts, mW, supports.bearing?.(p.u) ?? [])(vs);
      Object.assign(p, { pick: secs.find((s) => forSec(s).check.ok) ?? secs.at(-1), forSec, vs });
    }
    // both plates alike: the larger of the two, if it does for both
    const both = plates.map((p) => p.pick).reduce((m, s) => (s.b * s.h > m.b * m.h ? s : m));
    for (const p of plates) {
      const { pick, forSec, vs } = p, sec = forSec(both).check.ok ? both : pick, r = forSec(sec);
      delete p.pick; delete p.forSec; delete p.vs;
      Object.assign(p, { section: sec, material: mW.name, check: r.check, supports: vs.map((v, i) => {
        const [G, S] = [r.G.reactions[i].R, r.S.reactions[i].R];
        return { v: Math.round(v * 1000), G, S, design: GAMMA_G * G + GAMMA_Q * S };
      }) });
      if (!r.check.ok) notes.push({ code: "W_DESIGN_PLATE", message: `wall plate ${p.side}: no ${mW.name} section up to ${sec.b}/${sec.h} passes (${r.check.eta.toFixed(2)}): closer posts in the wall, or a shorter overhang at the verge.` });
    }
    notes.push({ code: "N_WALL_PLATES", message: `${plates.map((p) => `wall plate ${p.side} ${p.section.b}/${p.section.h} ${p.material} (${p.check.eta.toFixed(2)})`).join(", ")}: on posts in the wall every ${Math.round(((plates[0].supports[1].v - plates[0].supports[0].v)))}, past the gables ${Math.round(plates[0].supports[0].v - box.v0)} and ${Math.round(box.v1 - plates[0].supports.at(-1).v)} from their axes.` });
  }

  for (const l of postLines) {
    if (!l.ok) notes.push({ code: "W_DESIGN_POST", message: `${l.beam}: ${l.section.b}/${l.section.h} posts ${l.height} high do not pass (${l.eta.toFixed(2)}${l.items.some((i) => !i.ok && i.check.bearing === i.eta) ? ", the beam's bearing on the post's head" : ""}): more posts${pc.width ? ", or wider ones" : ""}${pc.braces ? "" : ", or head braces"}.` });
    if (l.braces && !l.braces.ok) notes.push({ code: "W_DESIGN_BRACE", message: `${l.beam}: ${l.braces.section.b}/${l.braces.section.h} head braces do not pass (${l.braces.eta.toFixed(2)}): more posts, wider ones or a longer reach.` });
  }
  if (pc) {
    notes.push({ code: postLines.length ? "N_POSTS" : "W_POSTS_NONE", message: postLines.length
      ? postLines.map((l) => `${l.items.length} posts ${l.section.b}/${l.section.h}, ${l.height} high, under the ${l.beam}${l.braces ? `, ${l.braces.items.length} head braces ${l.braces.section.b}/${l.braces.section.h}, ${l.clear} clear under them` : ""}`).join("; ") + "."
      : "design.posts: every support is a wall, no post to size (posts in the gable walls: \"gables\": true)." });
    if (slopes.some((sl) => sl.alpha < 25)) notes.push({ code: "W_WIND_UPLIFT", message: `a roof this flat can be lifted by the wind, most of all at the overhangs (up to ${Math.max(...slopes.map((sl) => sl.xp)).toFixed(2)} m at the eaves): wind is not reckoned here. Head braces and post heads only press, so tie rafters, beams and posts down (per engineer).` });
  }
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
    ...(pc ? { posts: { plate: pc.plate, joint: pc.braces?.joint ?? null, slip: pc.braces?.slip ?? null, lines: postLines } } : {}),
    plates,
    notes,
  };
}
