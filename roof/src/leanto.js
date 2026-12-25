// archlang-roof, lean-to mode: a shed roof against the house (Pultdach am Haus), wrapped round its
// corners in several faces of one pitch, with a hip (Grat) where two faces meet, as over a veranda.
//
// From the plan (resolvePlan): the roof's outline on `leanTo.level` (`roof polygon …`) and the
// columns under it (the posts). From the config: the wall line the roof hangs on (`leanTo.wall`,
// the facade's outer faces as a polyline, its points on the outline) and the heights of the
// rafters' top at that line (`high`) and at the eaves outline (`low`), or `pitch`.
//
// Every outline edge on the wall line is the high edge; an edge that touches the wall line at one
// end is a verge (Ortgang); every other edge is an eave (Traufe) and gives one face, falling away
// from the wall, all faces at one pitch. Two neighbouring eaves meet in a hip, which runs on the
// bisector from their shared corner up to the wall line. The frame:
// - a ledger (Wandpfette, bolted to the wall) along each wall segment, the rafters notched onto it;
// - an eave beam (Traufpfette) on the posts along each eave, its axis through the posts' centres,
//   mitred where two meet at a hip's foot;
// - rafters square to their eave from the eave outline to the wall (common) or to the hip (jack
//   rafters, Schifter, with a compound cut against the hip's side), notched onto the eave beam;
// - hips from the outline corner to the wall corner, their top lowered (backed) so that their top
//   edges lie in the two faces.
// Not drawn: battens, covering, bracing (the posts need it, or a rigid fixing to the house).
//
// With a design block: loads (snow from zone and altitude, optionally drift against the taller
// house after EN 1991-1-3 5.3.6), sections picked to EN 1995-1-1 (rafters, hips, eave beams),
// the posts checked for buckling, the ledgers' anchors sized by force. Preliminary, for the talk
// with the structural engineer; not a structural proof. Wind (uplift of an open roof) not included.
//
// Coordinates: plan x, y (y south), mm; heights z from the level's floor (FFB), mm. BTLx: x = plan x,
// y = -plan y, z.

import { randomUUID } from "node:crypto";
import { resolvePlan } from "@chanmeng666/archlang";
import { beam, checkMember, groundSnow, shapeCoefficient, MATERIALS } from "./design.js";

// ---- plan geometry --------------------------------------------------------------------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const crs = (a, b) => a[0] * b[1] - a[1] * b[0];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => { const l = len(a); return [a[0] / l, a[1] / l]; };
const perp = (a) => [-a[1], a[0]];
const deg = (r) => (r * 180) / Math.PI;

function inside(p, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function segDist(p, a, b) {
  const d = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), d) / dot(d, d)));
  return len(sub(p, add(a, d, t)));
}
const polyDist = (p, pts) => Math.min(...pts.slice(1).map((b, i) => segDist(p, pts[i], b)));
/** t > 0 where the ray p + t d meets segment a-b, or Infinity */
function raySeg(p, d, a, b, tol = 1e-6) {
  const e = sub(b, a), den = crs(d, e);
  if (Math.abs(den) < 1e-12) return Infinity;
  const ap = sub(a, p), t = crs(ap, e) / den, u = crs(ap, d) / den;
  return t > 1e-6 && u >= -tol && u <= 1 + tol ? t : Infinity;
}
/** intersection of the lines p + s d and q + t e */
function lineX(p, d, q, e) {
  const den = crs(d, e);
  if (Math.abs(den) < 1e-12) return null;
  return add(p, d, crs(sub(q, p), e) / den);
}
const compass = (o) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][((Math.round(((Math.atan2(o[0], -o[1]) * 180) / Math.PI) / 45) % 8) + 8) % 8];

const DEPTHS = [120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 360, 400];
const COMP = { C24: { fc0k: 21, E05: 7400, beta: 0.2 }, GL24h: { fc0k: 24, E05: 9600, beta: 0.1 } };
const KMOD = { 1: { permanent: 0.6, short: 0.9 }, 2: { permanent: 0.6, short: 0.9 }, 3: { permanent: 0.5, short: 0.7 } };

const DEFAULTS = {
  level: 0,
  rafter: { width: 80, depth: 160, centres: 750 },
  hip: { width: 120, depth: 200 },
  eaveBeam: { width: 120, depth: 200 },
  ledger: { width: 100, depth: 160 },
  minJack: 300,
};

/**
 * Lay out a lean-to roof frame from the plan and config.leanTo (see README).
 * @returns {object} the frame: faces, hips, members, posts, notes, design (when asked)
 */
export function planLeanTo(source, config, opts = {}) {
  const lt = config.leanTo;
  if (!lt || !Array.isArray(lt.wall) || lt.wall.length < 2) throw new Error("leanTo.wall: the wall line the roof hangs on, [[x, y], …] (the facade's outer faces), at least two points.");
  const cfg = { ...DEFAULTS, ...lt };
  for (const k of ["rafter", "hip", "eaveBeam", "ledger"]) cfg[k] = { ...DEFAULTS[k], ...lt[k] };
  const notes = [];
  const { levels } = resolvePlan(source, opts.world ? { world: opts.world } : undefined);
  const level = levels.find((l) => l.level === cfg.level);
  if (!level?.ir) throw new Error(`The plan has no level ${cfg.level}.`);
  const ir = level.ir;
  const wall = cfg.wall.map((p) => [p[0], p[1]]);
  const onWall = (p) => polyDist(p, wall) < 3;

  // the roof: the outline on that level that the wall line runs along
  const roofs = ir.elements.filter((e) => e.kind === "roof" && e.ring?.length >= 3);
  const roof = cfg.at ? roofs.find((r) => inside(cfg.at, r.ring.map((p) => [p.x, p.y])))
    : roofs.find((r) => r.ring.filter((p) => onWall([p.x, p.y])).length >= 2);
  if (!roof) throw new Error(`Level ${cfg.level} has no roof outline along the wall line (leanTo.wall, or leanTo.at inside it).`);
  const ring = roof.ring.map((p) => [p.x, p.y]);

  // edges: wall (high edge), verge, eave
  const edges = ring.map((A, i) => {
    const B = ring[(i + 1) % ring.length], t = unit(sub(B, A));
    let n = perp(t);
    if (!inside(add(add(A, sub(B, A), 0.5), n, 5), ring)) n = [-n[0], -n[1]];
    const kind = onWall(A) && onWall(B) && onWall(add(A, sub(B, A), 0.5)) ? "wall" : onWall(A) || onWall(B) ? "verge" : "eave";
    return { i, A, B, t, n, L: len(sub(B, A)), kind };
  });
  const N = edges.length;
  const eaves = edges.filter((e) => e.kind === "eave");
  if (!eaves.length) throw new Error("The roof outline has no eave: every edge lies on or touches the wall line.");
  const dist = (e, p) => dot(sub(p, e.A), e.n);

  // pitch: from `pitch`, or from high and low over the depth of the longest eave facing a wall segment
  const segs = wall.slice(1).map((b, i) => [wall[i], b]);
  const facing = eaves.map((e) => ({ e, s: segs.filter(([a, b]) => Math.abs(crs(unit(sub(b, a)), e.t)) < 1e-3) }))
    .filter((x) => x.s.length).sort((a, b) => b.e.L - a.e.L)[0];
  if (!facing && cfg.pitch === undefined) throw new Error("leanTo: no eave runs parallel to a wall segment: give leanTo.pitch.");
  const Dref = facing ? dist(facing.e, facing.s[0][0]) : undefined;
  let tanA, high, low;
  if (cfg.pitch !== undefined) {
    tanA = Math.tan((cfg.pitch * Math.PI) / 180);
    high = cfg.high ?? (cfg.low !== undefined ? cfg.low + tanA * Dref : undefined);
    low = cfg.low ?? high - tanA * Dref;
  } else {
    if (cfg.high === undefined || cfg.low === undefined) throw new Error("leanTo: give high and low (rafter top at the wall line and at the eaves outline, mm from the floor) or pitch.");
    ({ high, low } = cfg);
    tanA = (high - low) / Dref;
  }
  if (!(tanA > 0)) throw new Error("leanTo: the roof must fall from the wall to the eaves (high > low).");
  const alpha = Math.atan(tanA), cosA = Math.cos(alpha), sinA = Math.sin(alpha);
  if (deg(alpha) < 5) notes.push({ code: "W_LOW_PITCH", message: `pitch ${deg(alpha).toFixed(1)}°: below 5° only for a covering made for it (sheet, membrane); check the covering's minimum.` });

  // faces and hips
  const faces = eaves.map((e) => ({ edge: e, name: compass([-e.n[0], -e.n[1]]) }));
  const faceOf = (e) => faces.find((f) => f.edge === e);
  const hips = [];
  for (const e of eaves) {
    const nx = edges[(e.i + 1) % N];
    if (nx.kind !== "eave") continue;
    const V = e.B, d = unit(add(e.n, nx.n));
    const T = Math.min(...segs.map(([a, b]) => raySeg(V, d, a, b, 1e-3)));
    if (!Number.isFinite(T)) throw new Error(`the hip from (${V.map(Math.round)}) does not reach the wall line: the outline and leanTo.wall do not fit together.`);
    const H = add(V, d, T);
    const rise = tanA * dist(e, H);
    hips.push({ label: `hip ${faceOf(e).name}/${faceOf(nx).name}`, faces: [e, nx], V, H, d, T, tan: rise / T, sinPhi: Math.abs(crs(d, e.n)) });
    if (Math.abs(low + rise - high) > 10) notes.push({ code: "W_HIP_TOP", message: `${hips.at(-1).label}: its top meets the wall at ${Math.round(low + rise)}, not at the high edge ${Math.round(high)}: the wall line is not at one depth from every eave.` });
  }
  for (const f of faces) {
    const corners = [f.edge.A, f.edge.B].filter(onWall);
    for (const c of wall) if (dot(sub(c, f.edge.A), f.edge.n) > 0 && Math.abs(low + tanA * dist(f.edge, c) - high) > 10 && corners.length) { /* a verge corner off one depth */ }
  }

  // posts: the level's columns near an eave line; the eave beams' axis inset from the outline
  const columns = ir.elements.filter((e) => e.kind === "column" && e.at).map((c) => ({ id: c.id, at: [c.at.x, c.at.y], size: [c.size?.w ?? 120, c.size?.h ?? 120] }));
  const near = columns.map((c) => ({ c, d: Math.min(...eaves.map((e) => (segDist(c.at, e.A, e.B) < 600 ? dist(e, c.at) : Infinity))) })).filter((x) => x.d < 600);
  const auto = cfg.posts === "auto";
  const postSize = cfg.postSize ?? [120, 120];
  const insets = near.map((x) => x.d).sort((a, b) => a - b);
  const inset = cfg.eaveBeam.inset ?? (auto ? postSize[0] / 2 : insets.length ? insets[Math.floor(insets.length / 2)] : cfg.eaveBeam.width / 2);
  if (!auto && !insets.length) notes.push({ code: "W_NO_POSTS", message: "no columns under the eaves on this level: the eave beams have no posts (add `column` to the plan)." });

  // wall bases: a post standing on a wall (a garden wall) starts at its top
  const wallTop = (p) => {
    for (const w of ir.elements.filter((e) => e.kind === "wall" && e.points?.length >= 2 && e.height)) {
      const pts = w.points.map((q) => [q.x, q.y]);
      if (polyDist(p, pts) <= (w.thickness ?? 0) / 2 + 1) return { z: w.height, what: `wall ${w.id ?? ""}`.trim() };
    }
    return { z: 0, what: "floor level (ASSUMED)" };
  };

  const model = { cfg, ring, edges, eaves, faces, hips, segs, wall, tanA, alpha, high, low, inset, columns: near.map((x) => x.c), planColumns: near.map((x) => x.c), auto, postSize, notes, wallTop, dist };
  let layout = layoutLeanTo(model);
  let design = null;
  if (config.design) {
    for (let k = 0; k < 3; k++) {
      design = designLeanTo(model, layout, config.design);
      const w = design.hip?.section?.b;
      if (!w || w === cfg.hip.width) break;
      cfg.hip.width = w;                   // a wider hip moves the jacks' ends: lay out again
      layout = layoutLeanTo(model);
    }
    cfg.rafter.depth = design.rafter.section.h;
    if (design.hip) cfg.hip.depth = design.hip.section.h;
    cfg.eaveBeam.depth = Math.max(...design.eaveBeams.map((b) => b.section.h));
    cfg.eaveBeam.width = Math.max(...design.eaveBeams.map((b) => b.section.b));
    notes.push(...design.notes);
  }
  const members = membersLeanTo(model, layout);
  return {
    kind: "lean-to", level: level.level, levelName: level.name,
    pitch: deg(alpha), high, low, inset, ring,
    faces: faces.map((f) => ({ name: f.name, eave: [f.edge.A, f.edge.B], depth: Math.round(Math.min(...wall.map((c) => dist(f.edge, c)).filter((d) => d > 1))) })),
    hips: hips.map((h) => ({ label: h.label, foot: h.V, top: h.H, plan: Math.round(h.T), pitch: deg(Math.atan(h.tan)) })),
    members, posts: layout.posts.map(({ beams, ...p }) => p), postsFrom: auto ? "placed by the tool" : "plan columns",
    planColumns: auto ? model.planColumns.map((c) => ({ id: c.id, at: c.at, nearest: layout.posts.map((p) => ({ id: p.id, d: Math.round(len(sub(p.at, c.at))) })).sort((a, b) => a.d - b.d)[0] })) : undefined,
    design, notes,
    cutList: cutListOf(members, layout.posts),
  };
}

// ---- layout in plan ---------------------------------------------------------------------------
function layoutLeanTo(model) {
  const { cfg, edges, eaves, faces, hips, segs, tanA, inset } = model;
  const N = edges.length, rw = cfg.rafter.width, e = cfg.rafter.centres, hw = cfg.hip.width, lw = cfg.ledger.width;
  const rafters = [];
  for (const f of faces) {
    const E = f.edge, prev = edges[(E.i - 1 + N) % N], next = edges[(E.i + 1) % N];
    const vA = prev.kind === "verge", vB = next.kind === "verge";
    let s = [];
    if (vA && vB) { const n = Math.ceil((E.L - rw) / e); for (let k = 0; k <= n; k++) s.push(rw / 2 + (k * (E.L - rw)) / n); }
    else if (vA) for (let x = rw / 2; x < E.L; x += e) s.push(x);
    else if (vB) for (let x = E.L - rw / 2; x > 0; x -= e) s.push(x);
    else { for (let x = E.L / 2; x < E.L; x += e) s.push(x); for (let x = E.L / 2 - e; x > 0; x -= e) s.push(x); }
    s.sort((a, b) => a - b);
    const myHips = hips.filter((h) => h.faces.includes(E));
    let k = 0;
    for (const sv of s) {
      const P0 = add(E.A, E.t, sv);
      const tw = Math.min(...segs.map(([a, b]) => raySeg(P0, E.n, a, b, 1e-3)));
      let best = { t: tw, kind: "wall" };
      for (const h of myHips) {
        const th = raySeg(P0, E.n, h.V, h.H, 1e-3);
        if (th < best.t) best = { t: th, kind: "hip", hip: h };
      }
      if (!Number.isFinite(best.t)) continue;
      let tEnd = best.t;
      if (best.kind === "hip") tEnd -= hw / 2 / Math.abs(crs(E.n, best.hip.d));
      if (tEnd < Math.max(cfg.minJack, inset + cfg.eaveBeam.width)) continue;
      k += 1;
      rafters.push({ face: f, label: `${f.name}${k}`, type: best.kind === "wall" ? "rafter" : "jack", s: sv, P0, dir: E.n, tEnd, hip: best.hip, tHit: best.t });
    }
    // tributary widths along the eave
    const mine = rafters.filter((r) => r.face === f);
    mine.forEach((r, i) => {
      const lo = i === 0 ? (vA ? 0 : r.s - (mine[1] ? (mine[1].s - r.s) / 2 : e / 2)) : (r.s + mine[i - 1].s) / 2;
      const hi = i === mine.length - 1 ? (vB ? E.L : r.s + (mine[i - 1] ? (r.s - mine[i - 1].s) / 2 : e / 2)) : (r.s + mine[i + 1].s) / 2;
      r.trib = hi - lo;
    });
  }
  // eave beams: the eave lines moved in by `inset`; ends at a hip (the neighbour's axis) or at the verge
  const axisOf = (E) => ({ p: add(E.A, E.n, inset), d: E.t });
  const beams = faces.map((f) => {
    const E = f.edge, ax = axisOf(E), prev = edges[(E.i - 1 + N) % N], next = edges[(E.i + 1) % N];
    const end = (nb, atA) => {
      if (nb.kind === "eave") { const o = axisOf(nb); return { p: lineX(ax.p, ax.d, o.p, o.d), kind: "hip", hip: hips.find((h) => h.faces.includes(E) && h.faces.includes(nb)) }; }
      return { p: lineX(ax.p, ax.d, nb.A, sub(nb.B, nb.A)), kind: "verge", verge: nb, atA };
    };
    return { face: f, label: `eave beam ${f.name}`, S: end(prev, true), E: end(next, false), dir: E.t };
  });
  // posts placed by the tool: one at every hip's foot (the beams' mitre), one at every verge end,
  // flush with the verge, and between them evenly, no span over postSpacing (default 3000)
  if (model.auto) {
    const maxSpan = cfg.postSpacing ?? 3000, half = model.postSize[0] / 2, cols = [];
    const addCol = (p) => { if (!cols.some((c) => len(sub(c.at, p)) < 50)) cols.push({ id: `S${cols.length + 1}`, at: p, size: model.postSize, auto: true }); };
    for (const b of beams) {
      const a = b.S.kind === "verge" ? add(b.S.p, b.dir, half) : b.S.p, z = b.E.kind === "verge" ? add(b.E.p, b.dir, -half) : b.E.p;
      const L = len(sub(z, a)), n = Math.max(1, Math.ceil(L / maxSpan));
      for (let k = 0; k <= n; k++) addCol(add(a, b.dir, (k * L) / n));
    }
    // number them along the outline
    cols.sort((p, q) => { const at = (c) => { let acc = 0; for (const b of beams) { const L = len(sub(b.E.p, b.S.p)); if (segDist(c.at, b.S.p, b.E.p) < 60) return acc + dot(sub(c.at, b.S.p), b.dir); acc += L; } return acc; }; return at(p) - at(q); });
    cols.forEach((c, i) => { c.id = `S${i + 1}`; });
    model.columns = cols;
  }
  // posts on the beams
  const posts = model.columns.map((c) => {
    const on = beams.filter((b) => segDist(c.at, b.S.p, b.E.p) < 60);
    return { ...c, beams: on, base: model.wallTop(c.at) };
  }).filter((p) => p.beams.length);
  if (!model.auto) for (const c of model.columns) if (!posts.find((p) => p.id === c.id)) model.notes.push({ code: "W_POST_OFF", message: `column ${c.id} stands near the eaves but off every eave beam's axis.` });
  // ledgers along the wall segments facing a face, the longer one carried past a hip's top by its width
  const ledgers = segs.map(([a, b], i) => {
    const t = unit(sub(b, a));
    let o = perp(t);
    const mid = add(a, sub(b, a), 0.5);
    if (!inside(add(mid, o, 5), model.ring)) o = [-o[0], -o[1]];
    return { label: `ledger ${i + 1}`, a, b, t, o, L: len(sub(b, a)) };
  }).filter((l) => l.L > 1);
  for (const h of hips) {
    const at = ledgers.filter((l) => len(sub(l.a, h.H)) < 3 || len(sub(l.b, h.H)) < 3).sort((x, y) => y.L - x.L);
    if (at[0]) { const l = at[0]; if (len(sub(l.a, h.H)) < 3) l.extA = lw; else l.extB = lw; }
  }
  return { rafters, beams, posts, ledgers, tanA };
}

// ---- design --------------------------------------------------------------------------------
function designLeanTo(model, layout, dc) {
  const notes = [];
  const { cfg, tanA, alpha, inset } = model;
  const cosA = Math.cos(alpha);
  const sc = dc.serviceClass ?? 2;
  const altitude = dc.snow?.altitude;
  if (dc.snow?.sk === undefined && altitude === undefined) throw new Error("design.snow needs { zone, altitude } or { sk }.");
  const sk = dc.snow?.sk ?? groundSnow(dc.snow?.zone ?? "3", altitude);
  const highAlt = (altitude ?? 0) > 1000;
  const env = { serviceClass: sc, snowDuration: highAlt ? "medium" : "short", psi2: highAlt ? 0.2 : 0 };
  const g = dc.g ?? 0.5;
  const mR = MATERIALS[dc.rafterMaterial ?? "C24"], mB = MATERIALS[dc.beamMaterial ?? "GL24h"];
  const mu1 = shapeCoefficient(deg(alpha));
  const lw = cfg.ledger.width, ebw = cfg.eaveBeam.width;
  // snow on the plan, as a function of the distance from the wall (m): mu1 sk, or with drift
  let snowAt = () => mu1 * sk, drift = null;
  if (dc.snow?.drift) {
    const { h, b1, upperPitch = 0 } = dc.snow.drift;            // h: height of the house above the veranda roof (m)
    const b2 = Math.max(...model.faces.map((f) => Math.min(...model.wall.map((c) => model.dist(f.edge, c)).filter((d) => d > 1)))) / 1000;
    const muw = Math.min(4, Math.max(0.8, Math.min((b1 + b2) / (2 * h), (2 * h) / sk)));
    const mus = upperPitch > 15 ? 0.5 * shapeCoefficient(upperPitch) * (b1 / Math.max(2 * h, 5)) : 0;
    const ls = Math.min(15, Math.max(5, 2 * h)), mu2 = mus + muw;
    drift = { h, b1, b2, muw, mus, mu2, ls };
    snowAt = (fromWall) => sk * Math.max(mu1, mu2 - ((mu2 - mu1) * fromWall) / ls);
  } else {
    notes.push({ code: "W_SNOW_DRIFT", message: "the roof abuts the taller house: drift and snow sliding off its roof (EN 1991-1-3 5.3.6) not included; give design.snow.drift { h, b1, upperPitch } or let the engineer add it." });
  }
  const self = (b, h, m) => (b * h * 1e-6 * m.weight);
  // a rafter/jack on its plan run from the eave outline (x = 0) to its end: supports at the eave beam and the ledger or hip
  const rafterBeams = (r, sec) => {
    const x1 = r.tEnd / 1000, depth = model.faces.length ? null : null;
    const wallAt = r.tHit / 1000;                     // the wall or hip line, for the drift's distance
    const trib = r.trib / 1000;
    const sup = [inset / 1000, r.type === "rafter" ? x1 - lw / 2000 : x1];
    const qG = (g / cosA) * trib + self(sec.b, sec.h, mR) / cosA;
    const strips = [];
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (x1 * i) / n, b = (x1 * (i + 1)) / n;
      // distance from the wall: for a jack, from the wall at the end of its face's full depth
      const fromWall = (r.depthFace - (a + b) * 500) / 1000;
      strips.push({ x0: a, x1: b, q: snowAt(Math.max(0, fromWall)) * trib });
    }
    return {
      G: beam({ x0: 0, x1, supports: sup, uniform: [{ x0: 0, x1, q: qG }] }),
      S: beam({ x0: 0, x1, supports: sup, uniform: strips }),
      supports: sup,
    };
  };
  for (const r of layout.rafters) r.depthFace = Math.min(...model.wall.map((c) => model.dist(r.face.edge, c)).filter((d) => d > 1));

  // rafters: one section for all (the longest common rafter governs)
  const rb = cfg.rafter.width;
  let rafterSec = null, rafterChk = null;
  const governing = layout.rafters.filter((r) => r.type === "rafter").sort((a, b) => b.tEnd * b.trib - a.tEnd * a.trib)[0] ?? layout.rafters[0];
  for (const h of DEPTHS) {
    const sec = { b: rb, h };
    const c = checkMember({ section: sec, mat: mR, ...rafterBeams(governing, sec), cos: cosA, env });
    if (c.ok) { rafterSec = sec; rafterChk = c; break; }
  }
  if (!rafterSec) {
    rafterSec = { b: rb, h: cfg.rafter.depth };
    rafterChk = checkMember({ section: rafterSec, mat: mR, ...rafterBeams(governing, rafterSec), cos: cosA, env });
    notes.push({ code: "W_DESIGN_RAFTER", message: `no rafter ${rb} wide passes up to ${DEPTHS.at(-1)}: closer centres or a wider section.` });
  }
  // reactions of every rafter: at the eave beam, at the ledger or the hip
  for (const r of layout.rafters) {
    const bm = rafterBeams(r, rafterSec);
    r.R = { eave: { G: bm.G.reactions[0].R, S: bm.S.reactions[0].R }, end: { G: bm.G.reactions[1].R, S: bm.S.reactions[1].R } };
  }

  // hips: jacks' end reactions as point loads, plus their own weight; supports at the eave beams' corner and the wall corner
  let hipOut = null;
  const hipChecks = [];
  const pickHip = (h) => {
    const T = h.T / 1000, cosH = Math.cos(Math.atan(h.tan));
    const corner = layout.beams.find((b) => b.S.hip === h)?.S.p ?? layout.beams.find((b) => b.E.hip === h)?.E.p ?? h.V;
    const x0s = len(sub(corner, h.V)) / 1000;
    const sup = [x0s, T - lw / 2000];
    const jacks = layout.rafters.filter((r) => r.hip === h);
    const pts = (lc) => jacks.map((r) => ({ x: dot(sub(add(r.P0, r.dir, r.tHit), h.V), h.d) / 1000, P: r.R.end[lc] }));
    const tries = [];
    for (const mat of [mR, mB]) for (const b of [cfg.hip.width, 140, 160, 180, 200].filter((w, i, a) => w >= cfg.hip.width && a.indexOf(w) === i)) for (const hh of DEPTHS) tries.push({ mat, sec: { b, h: hh } });
    for (const tr of tries) {
      const G = beam({ x0: 0, x1: T, supports: sup, uniform: [{ x0: 0, x1: T, q: self(tr.sec.b, tr.sec.h, tr.mat) / cosH + (g * tr.sec.b) / 1000 / cosH }], points: pts("G") });
      const S = beam({ x0: 0, x1: T, supports: sup, uniform: [], points: pts("S") });
      const c = checkMember({ section: tr.sec, mat: tr.mat, G, S, supports: sup, cos: cosH, env });
      if (c.ok) return { label: h.label, section: tr.sec, material: tr.mat.name, check: c, jacks: jacks.length, reactions: { foot: { G: G.reactions[0].R, S: S.reactions[0].R }, top: { G: G.reactions[1].R, S: S.reactions[1].R } }, hip: h };
    }
    notes.push({ code: "W_DESIGN_HIP", message: `${h.label}: no section up to 200/${DEPTHS.at(-1)} passes: a post under it or a steel section.` });
    return null;
  };
  for (const h of model.hips) { const r = pickHip(h); if (r) hipChecks.push(r); }
  if (hipChecks.length) {
    // one section for all hips: the largest
    const big = hipChecks.slice().sort((a, b) => b.section.b * b.section.h - a.section.b * a.section.h)[0];
    hipOut = { section: big.section, material: big.material, hips: hipChecks };
  }

  // eave beams: continuous over their posts, the rafters' eave reactions as point loads
  const eaveBeams = [];
  for (const b of layout.beams) {
    const L = len(sub(b.E.p, b.S.p)) / 1000;
    const onB = layout.posts.filter((p) => p.beams.includes(b));
    const sup = [...new Set(onB.map((p) => Math.round(dot(sub(p.at, b.S.p), b.dir)) / 1000))].sort((x, y) => x - y);
    if (sup.length < 2) { notes.push({ code: "W_EAVE_BEAM_POSTS", message: `${b.label}: ${sup.length} post(s) under it; it needs two at least.` }); continue; }
    const pts = (lc) => layout.rafters.filter((r) => r.face === b.face).map((r) => ({ x: dot(sub(add(r.P0, r.dir, inset), b.S.p), b.dir) / 1000, P: r.R.eave[lc] }))
      .filter((q) => q.x >= 0 && q.x <= L);
    let pick = null;
    for (const mat of [mR, mB]) {
      for (const w of [ebw, 140, 160, 180, 200].filter((x, i, a) => x >= ebw && a.indexOf(x) === i)) {
        for (const hh of DEPTHS) {
          const sec = { b: w, h: hh };
          const G = beam({ x0: 0, x1: L, supports: sup, uniform: [{ x0: 0, x1: L, q: self(w, hh, mat) }], points: pts("G") });
          const S = beam({ x0: 0, x1: L, supports: sup, uniform: [], points: pts("S") });
          const c = checkMember({ section: sec, mat, G, S, supports: sup, cos: 1, env });
          if (c.ok && (!pick || w * hh < pick.section.b * pick.section.h)) pick = { label: b.label, section: sec, material: mat.name, check: c, L, supports: sup, reactions: G.reactions.map((r, i) => ({ x: r.x, G: r.R, S: S.reactions[i].R })) };
          if (c.ok) break;
        }
      }
      if (pick) break;
    }
    if (!pick) { notes.push({ code: "W_DESIGN_EAVE_BEAM", message: `${b.label}: no section up to 200/${DEPTHS.at(-1)} passes: another post.` }); continue; }
    pick.beam = b;
    eaveBeams.push(pick);
  }
  // one depth for all eave beams (they meet in mitres at the hips)
  const ebH = Math.max(...eaveBeams.map((x) => x.section.h)), ebB = Math.max(...eaveBeams.map((x) => x.section.b));
  for (const x of eaveBeams) x.section = { b: ebB, h: ebH };

  // posts: the eave beams' reactions and the hips' feet; buckling after EN 1995-1-1 6.3.2
  const ebTop = model.low + tanA * (inset - ebw / 2) - rafterSec.h / cosA + notchT(cfg, rafterSec.h, alpha, ebw);
  const posts = layout.posts.map((p) => {
    let G = 0, S = 0;
    for (const eb of eaveBeams) {
      if (!p.beams.includes(eb.beam)) continue;
      const x = Math.round(dot(sub(p.at, eb.beam.S.p), eb.beam.dir)) / 1000;
      const r = eb.reactions.find((q) => Math.abs(q.x - x) < 1e-6);
      if (r) { G += r.G; S += r.S; }
    }
    for (const hc of hipChecks) if (len(sub(p.at, hc.hip.V)) < 600 && p.beams.length > 1) { G += hc.reactions.foot.G; S += hc.reactions.foot.S; }
    const l = (ebTop - ebH - p.base.z) / 1000;
    const mat = dc.postMaterial ?? "C24", m = COMP[mat], [b, h] = p.size, A = b * h, i = Math.min(b, h) / Math.sqrt(12);
    const lam = (l * 1000) / i, lrel = (lam / Math.PI) * Math.sqrt(m.fc0k / m.E05);
    const k = 0.5 * (1 + m.beta * (lrel - 0.3) + lrel ** 2), kc = Math.min(1, 1 / (k + Math.sqrt(k * k - lrel * lrel)));
    const km = KMOD[sc];
    const combos = [{ name: "1.35 G", N: 1.35 * G, kmod: km.permanent }, { name: "1.35 G + 1.5 S", N: 1.35 * G + 1.5 * S, kmod: km.short }];
    const res = combos.map((co) => { const sig = (co.N * 1e3) / A, f = (kc * co.kmod * m.fc0k) / 1.3; return { ...co, sigma: sig, fcd: f, eta: sig / f }; });
    return { id: p.id, size: p.size, material: mat, length: l, base: p.base, G, S, kc, lambda: lam, uls: res, eta: Math.max(...res.map((r) => r.eta)) };
  });
  for (const p of posts) if (p.eta > 1) notes.push({ code: "W_DESIGN_POST", message: `post ${p.id}: η ${p.eta.toFixed(2)} > 1, a larger section.` });

  // ledgers: line load from the rafters' wall reactions, anchors per spacing
  const spacing = dc.anchorSpacing ?? 800;
  const walls = layout.rafters.filter((r) => r.type === "rafter");
  const qG = Math.max(0, ...walls.map((r) => r.R.end.G / (r.trib / 1000))), qS = Math.max(0, ...walls.map((r) => r.R.end.S / (r.trib / 1000)));
  const ledger = { lineLoad: { G: qG, S: qS }, spacing, anchorFd: (1.35 * qG + 1.5 * qS) * (spacing / 1000) };
  notes.push({ code: "N_POSTS_BRACING", message: "posts and roof need bracing (knee braces or a rigid fixing to the house); not designed." });
  return { sk, mu1, drift, g, env, rafter: { section: rafterSec, material: mR.name, check: rafterChk, governing: governing.label }, hip: hipOut, eaveBeams, posts, ledger, notes };
}

/** plumb depth of a birdsmouth over a support w wide, at most a quarter of the depth perpendicular */
function notchT(cfg, h, alpha, w) {
  const depth = cfg.birdsmouth?.depth ?? h / 4;
  return Math.min(depth / Math.cos(alpha), w * Math.tan(alpha));
}

// ---- members in 3D --------------------------------------------------------------------------
const v3 = { add: (a, b, k = 1) => a.map((x, i) => x + k * b[i]), dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] };
const n3 = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const P3 = (p, z) => [p[0], -p[1], z];
const D3 = (d) => [d[0], -d[1], 0];

/**
 * A member as a BTLx part: its top-centre line starts at `C` (3D) along X; Y up across it; cut by the
 * plane `start` and `end` ({Q, N}); returns origin (reference side 1 = underside, at its Z = 0 edge),
 * length and the cuts.
 */
function solid(C, X, Y, b, h, start, end, anchor = "top") {
  const Z = v3.cross(X, Y);
  const O = v3.add(v3.add(C, Y, anchor === "top" ? -h : -h / 2), Z, -b / 2);
  const xAt = (pl, y, z) => { const E = v3.add(v3.add(O, Y, y), Z, z); return v3.dot(pl.N, v3.add(pl.Q, E, -1)) / v3.dot(pl.N, X); };
  const corners = [[0, 0], [h, 0], [0, b], [h, b]];
  const xs = Math.min(...corners.map(([y, z]) => xAt(start, y, z))), xe = Math.max(...corners.map(([y, z]) => xAt(end, y, z)));
  const origin = v3.add(O, X, xs);
  const cut = (pl, orient) => {
    const u0 = orient === "start" ? X : X.map((x) => -x);
    let d = n3(v3.cross(pl.N, Y));
    if (v3.dot(d, Z) < 0) d = d.map((x) => -x);
    let u = n3(v3.cross(Y, d));
    if (v3.dot(u, u0) < 0) u = u.map((x) => -x);
    let w = n3(v3.cross(pl.N, d));
    if (v3.dot(w, Y) < 0) w = w.map((x) => -x);
    const angle = deg(Math.acos(Math.max(-1, Math.min(1, v3.dot(u0, d)))));
    const incl = deg(Math.acos(Math.max(-1, Math.min(1, v3.dot(u, w)))));
    return { kind: "JackRafterCut", orient, x: xAt(pl, 0, 0) - xs, angle, incl, square: Math.abs(angle - 90) < 0.05 && Math.abs(incl - 90) < 0.05 };
  };
  // the four long edges [y, z, x at the start cut, x at the end cut] from the origin: the solid as cut
  const edges = corners.map(([y, z]) => [y, z, xAt(start, y, z) - xs, xAt(end, y, z) - xs]);
  return { origin, X, Y, L: xe - xs, xs, cuts: [cut(start, "start"), cut(end, "end")], O, edges };
}

function membersLeanTo(model, layout) {
  const { cfg, tanA, alpha, low, inset } = model;
  const cosA = Math.cos(alpha), sinA = Math.sin(alpha);
  const rb = cfg.rafter.width, rh = cfg.rafter.depth, hw = cfg.hip.width, hh = cfg.hip.depth;
  const ebw = cfg.eaveBeam.width, ebh = cfg.eaveBeam.depth, lw = cfg.ledger.width, lh = cfg.ledger.depth;
  const zTopAt = (face, p) => low + tanA * model.dist(face.edge, p);
  const tE = notchT(cfg, rh, alpha, ebw), tL = notchT(cfg, rh, alpha, lw);
  const ebTop = low + tanA * (inset - ebw / 2) - rh / cosA + tE;
  const members = [];
  const up = [0, 0, 1];
  const plane = (p, n) => ({ Q: P3(p, 0), N: D3(n) });

  // rafters and jacks
  for (const r of layout.rafters) {
    const X = n3([r.dir[0], -r.dir[1], tanA]);
    const Y = n3(v3.add(up, X, -v3.dot(up, X)));
    const start = plane(r.P0, r.dir);
    let end, endWhat;
    if (r.type === "rafter") { end = plane(add(r.P0, r.dir, r.tEnd), r.dir); endWhat = "plumb cut at the wall"; }
    else {
      const h = r.hip;
      let m = perp(h.d);
      if (dot(m, sub(r.P0, h.V)) < 0) m = [-m[0], -m[1]];
      end = { Q: P3(add(h.V, m, hw / 2), 0), N: D3(m) };
      endWhat = `compound cut against ${h.label}`;
    }
    const s = solid(P3(r.P0, low), X, Y, rb, rh, start, end);
    const procs = [{ ...s.cuts[0], what: "plumb cut, eaves" }, { ...s.cuts[1], what: endWhat }];
    // birdsmouths: over the eave beam, and over the ledger for a common rafter
    const bms = [{ t0: inset - ebw / 2, t: tE, what: r.face.name ? `eave beam ${r.face.name}` : "eave beam" }];
    if (r.type === "rafter") bms.push({ t0: r.tEnd - lw, t: tL, what: "ledger" });
    for (const q of bms) {
      // the plumb face at plan t0: its X on the underside edge
      const pl = plane(add(r.P0, r.dir, q.t0), r.dir);
      const E0 = s.origin;
      const x = v3.dot(pl.N, v3.add(pl.Q, E0, -1)) / v3.dot(pl.N, X);
      procs.push({ kind: "BirdsMouth", x, root: x + q.t * sinA, depth: q.t * cosA, incl1: deg(alpha), incl2: 90 + deg(alpha), what: q.what });
    }
    members.push({ type: r.type, label: r.label, face: r.face.name, section: [rb, rh], L: s.L, part: s, procs, plan: [r.P0, add(r.P0, r.dir, r.tEnd)], material: "C24", hip: r.hip?.label, trib: r.trib });
  }
  // hips
  for (const h of model.hips) {
    const drop = (hw / 2) * tanA * h.sinPhi;
    const X = n3([h.d[0], -h.d[1], h.tan]);
    const Y = n3(v3.add(up, X, -v3.dot(up, X)));
    const s = solid(P3(h.V, low - drop), X, Y, hw, hh, plane(h.V, h.d), plane(h.H, h.d));
    // its seat on the eave beams' corner: underside there vs the beams' top
    const corner = layout.beams.find((b) => b.S.hip === h)?.S.p ?? layout.beams.find((b) => b.E.hip === h)?.E.p;
    const xc = corner ? len(sub(corner, h.V)) : 0;
    const under = low - drop + h.tan * xc - hh / Math.cos(Math.atan(h.tan));
    const seat = under - ebTop;
    const check = seat >= 0 ? `seat on the eave beams' mitre: ${Math.round(seat)} mm above their top, packed` : `seat on the eave beams' mitre: notch ${Math.round(-seat)} mm deep (plumb), cut on site`;
    members.push({ type: "hip", label: h.label, section: [hw, hh], L: s.L, part: s, procs: [{ ...s.cuts[0], what: "plumb cut, foot" }, { ...s.cuts[1], what: "plumb cut at the wall corner" }], plan: [h.V, h.H], material: "C24", backing: drop, check });
  }
  // eave beams
  for (const b of layout.beams) {
    const X = D3(b.dir), Y = up;
    const endPlane = (e) => (e.kind === "hip" ? { Q: P3(e.p, 0), N: D3(perp(e.hip.d)) } : plane(e.verge.A, perp(unit(sub(e.verge.B, e.verge.A)))));
    const s = solid(P3(b.S.p, ebTop), X, Y, ebw, ebh, endPlane(b.S), endPlane(b.E));
    members.push({ type: "eave beam", label: b.label, section: [ebw, ebh], L: s.L, part: s, procs: [{ ...s.cuts[0], what: b.S.kind === "hip" ? "mitre at the hip" : "square at the verge" }, { ...s.cuts[1], what: b.E.kind === "hip" ? "mitre at the hip" : "square at the verge" }], plan: [b.S.p, b.E.p], material: "GL24h", top: ebTop });
  }
  // ledgers: their outer face at the wall line, top at the rafters' seat
  const lTop = model.high - tanA * lw - rh / cosA + tL;
  for (const l of layout.ledgers) {
    const a = add(add(l.a, l.o, lw / 2), l.t, -(l.extA ?? 0)), bb = add(add(l.b, l.o, lw / 2), l.t, l.extB ?? 0);
    const s = solid(P3(a, lTop), D3(l.t), up, lw, lh, plane(a, l.t), plane(bb, l.t));
    members.push({ type: "ledger", label: l.label, section: [lw, lh], L: s.L, part: s, procs: [], plan: [a, bb], material: "C24", top: lTop });
  }
  // posts: from their base to the eave beams' underside
  for (const p of layout.posts) {
    const top = ebTop - ebh, L = top - p.base.z;
    const s = { origin: [p.at[0] - p.size[0] / 2, -p.at[1] - p.size[1] / 2, p.base.z], X: [0, 0, 1], Y: [1, 0, 0], L };
    members.push({ type: "post", label: `post ${p.id}`, section: p.size, L, part: s, procs: [], plan: [p.at, p.at], material: "C24", base: p.base, top });
  }
  return members;
}

function cutListOf(members) {
  const rows = new Map();
  for (const m of members) {
    const k = `${m.type}|${m.section[0]}/${m.section[1]}|${Math.ceil(m.L / 10) * 10}`;
    rows.set(k, (rows.get(k) ?? 0) + 1);
  }
  return [...rows].map(([k, n]) => { const [type, section, length] = k.split("|"); return { type, section, length: Number(length), count: n }; })
    .sort((a, b) => a.type.localeCompare(b.type) || b.length - a.length);
}

// ---- outputs --------------------------------------------------------------------------------
export function leanToCutListCsv(f) {
  return "type,section,length_mm,count\n" + f.cutList.map((r) => `${r.type},${r.section},${r.length},${r.count}`).join("\n") + "\n";
}

/** Hardware the frame needs (all new), by item */
export function leanToHardware(f) {
  const hw = new Map(), need = (m, item, n) => { if (n > 0) { (m.hardware ??= []).push(`${n} x ${item}`); hw.set(item, (hw.get(item) ?? 0) + n); } };
  const sp = f.design?.ledger?.spacing ?? 800;
  for (const m of f.members) {
    const sec = `${m.section[0]}/${m.section[1]}`;
    if (m.type === "rafter" || m.type === "jack") need(m, "rafter anchor (Sparrenpfettenanker), rafter on the eave beam", 1);
    if (m.type === "rafter") need(m, "rafter anchor (Sparrenpfettenanker), rafter on the ledger", 1);
    if (m.type === "jack") need(m, "jack rafter to hip: angle bracket or 2 screws (per engineer)", 1);
    if (m.type === "hip") { need(m, `hip ${sec} at the wall corner: steel bracket on the ledgers' corner (per engineer)`, 1); need(m, `hip ${sec} on the eave beams' mitre: angle brackets (per engineer)`, 1); }
    if (m.type === "eave beam") need(m, "mitre joint of the eave beams on the post (flat plate / screws, per engineer)", 0.5);
    if (m.type === "ledger") need(m, `anchor bolt ledger ${sec} to the masonry, every ≤ ${sp} mm (per engineer)`, Math.ceil(m.L / sp) + 1);
    if (m.type === "post") { need(m, `post base ${sec} (H-anchor, ≥ 30 mm clear of the ground or stone)`, 1); need(m, `post head ${sec} to the eave beam (plate or brackets)`, 1); }
  }
  return [...hw].map(([item, count]) => ({ item, count: Math.ceil(count) }));
}

export function leanToSvg(f, o = {}) {
  const sc = 1 / (o.scale ?? 50) * 3.7795;            // mm on paper per mm, at 96 dpi
  const xs = f.ring.map((p) => p[0]), ys = f.ring.map((p) => p[1]);
  const pad = 1200, x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad, W = Math.max(...xs) - x0 + pad, H = Math.max(...ys) - y0 + pad + 900;
  const S = [];
  S.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${W} ${H}" width="${(W * sc).toFixed(0)}" height="${(H * sc).toFixed(0)}" font-family="Helvetica, Arial, sans-serif">`);
  S.push(`<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="white"/>`);
  S.push(`<polygon points="${f.ring.map((p) => p.join(",")).join(" ")}" fill="#f6f1e7" stroke="#555" stroke-width="12" stroke-dasharray="60 40"/>`);
  const bar = (a, b, w, fill, stroke = "#333") => {
    const d = unit(sub(b, a)), n = perp(d), q = [add(a, n, w / 2), add(b, n, w / 2), add(b, n, -w / 2), add(a, n, -w / 2)];
    return `<polygon points="${q.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="6"/>`;
  };
  const col = { ledger: "#c9b38a", "eave beam": "#d8a657", hip: "#b5651d", rafter: "#e9d3a6", jack: "#f2e0bb" };
  for (const t of ["ledger", "eave beam", "rafter", "jack", "hip"]) for (const m of f.members.filter((q) => q.type === t)) S.push(bar(m.plan[0], m.plan[1], m.section[0], col[t]));
  for (const m of f.members.filter((q) => q.type === "post")) S.push(`<rect x="${m.plan[0][0] - m.section[0] / 2}" y="${m.plan[0][1] - m.section[1] / 2}" width="${m.section[0]}" height="${m.section[1]}" fill="#444"/>`);
  const fs = 110;
  for (const m of f.members.filter((q) => q.type === "rafter" || q.type === "jack")) {
    const [a, b] = m.plan, c = add(a, sub(b, a), 0.5);
    S.push(`<text x="${c[0]}" y="${c[1]}" font-size="${fs * 0.8}" text-anchor="middle" transform="rotate(${deg(Math.atan2(b[1] - a[1], b[0] - a[0]))} ${c[0]} ${c[1]})" dy="-50">${m.label}</text>`);
  }
  for (const m of f.members.filter((q) => q.type === "post")) S.push(`<text x="${m.plan[0][0] + 120}" y="${m.plan[0][1] + 220}" font-size="${fs}">${m.label.replace("post ", "")}</text>`);
  const d = f.design;
  const lines = [
    `Lean-to roof: pitch ${f.pitch.toFixed(1)}°, top of rafters at the wall ${Math.round(f.high)}, at the eaves ${Math.round(f.low)} (above the floor${f.levelName ? `, ${f.levelName}` : ""})`,
    `Faces ${f.faces.map((q) => q.name).join(", ")}${f.hips.length ? `; hips ${f.hips.map((h) => `${h.label} ${h.plan} long (plan)`).join(", ")}` : ""}`,
    d ? `Rafters ${d.rafter.section.b}/${d.rafter.section.h} ${d.rafter.material} (η ${d.rafter.check.eta.toFixed(2)})${d.hip ? `, hip ${d.hip.section.b}/${d.hip.section.h} ${d.hip.material}` : ""}, eave beam ${d.eaveBeams[0]?.section.b}/${d.eaveBeams[0]?.section.h} ${d.eaveBeams[0]?.material ?? ""}, posts ${[...new Set(d.posts.map((p) => p.size.join("/")))].join(", ")}` : "no preliminary design",
    "Preliminary design, not a structural proof. archlang-roof",
  ];
  lines.forEach((t, i) => S.push(`<text x="${x0 + 200}" y="${y0 + H - 820 + i * 190}" font-size="${fs * 1.3}">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>`));
  S.push("</svg>");
  return S.join("\n") + "\n";
}

export function leanToReport(f, o = {}) {
  const d = f.design, L = [];
  const r2 = (x) => x.toFixed(2);
  L.push(`# Lean-to roof frame — preliminary design`, "");
  L.push(`Plan ${o.plan ?? ""}, level ${f.level} (${f.levelName ?? ""}). Generated by archlang-roof; not a structural proof: for the talk with the structural engineer.`, "");
  L.push("## Geometry", "");
  L.push(`- pitch ${f.pitch.toFixed(2)}°, rafters' top ${Math.round(f.high)} at the wall line, ${Math.round(f.low)} at the eaves outline (mm above the floor)`);
  L.push(`- faces: ${f.faces.map((q) => `${q.name} (depth ${q.depth})`).join(", ")}`);
  L.push(`- hips: ${f.hips.map((h) => `${h.label}, ${h.plan} on plan, ${h.pitch.toFixed(2)}°`).join("; ")}`);
  L.push(`- eave beams' axis ${Math.round(f.inset)} inside the outline (the posts' centres); posts ${f.postsFrom}`);
  if (f.planColumns?.length) L.push(`- the plan's columns against the placed posts: ${f.planColumns.map((c) => `${c.id} → ${c.nearest?.id} (${c.nearest?.d} mm)`).join(", ")}`);
  L.push("");
  if (!d) return L.join("\n") + "\n";
  L.push("## Loads", "");
  L.push(`- covering and battens g = ${d.g} kN/m² (ASSUMED unless given), timber 4.2 kN/m³`);
  L.push(`- snow: sk = ${r2(d.sk)} kN/m², μ1 = ${d.mu1}${d.drift ? `; drift against the house (EN 1991-1-3 5.3.6): h = ${d.drift.h} m, b1 = ${d.drift.b1} m, μw = ${r2(d.drift.muw)}, μs = ${r2(d.drift.mus)}, μ2 = ${r2(d.drift.mu2)}, ls = ${r2(d.drift.ls)} m` : " (no drift: see the notes)"}`);
  L.push(`- service class ${d.env.serviceClass}, kmod snow ${d.env.snowDuration}`, "");
  L.push("## Members", "");
  L.push("| member | section | material | η | governing |", "|---|---|---|---|---|");
  L.push(`| rafters | ${d.rafter.section.b}/${d.rafter.section.h} | ${d.rafter.material} | ${r2(d.rafter.check.eta)} | ${d.rafter.governing} |`);
  for (const h of d.hip?.hips ?? []) L.push(`| ${h.label} | ${d.hip.section.b}/${d.hip.section.h} | ${d.hip.material} | ${r2(h.check.eta)} | ${h.jacks} jack rafters |`);
  for (const b of d.eaveBeams) L.push(`| ${b.label} | ${b.section.b}/${b.section.h} | ${b.material} | ${r2(b.check.eta)} | L ${r2(b.L)} m on ${b.supports.length} posts |`);
  L.push("", "## Posts", "", "| post | section | length m | base | G kN | S kN | kc | η |", "|---|---|---|---|---|---|---|---|");
  for (const p of d.posts) L.push(`| ${p.id} | ${p.size.join("/")} ${p.material} | ${r2(p.length)} | ${p.base.what} | ${r2(p.G)} | ${r2(p.S)} | ${r2(p.kc)} | ${r2(p.eta)} |`);
  L.push("", "## Ledgers", "", `Line load from the rafters: G ${r2(d.ledger.lineLoad.G)} kN/m, S ${r2(d.ledger.lineLoad.S)} kN/m; anchors every ${d.ledger.spacing} mm: Fd = ${r2(d.ledger.anchorFd)} kN each (shear), the anchor type and the masonry per engineer.`, "");
  L.push("## Notes", "", ...f.notes.map((n) => `- ${n.code}: ${n.message}`), "");
  return L.join("\n") + "\n";
}

const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const guid = () => `{${randomUUID()}}`;

/** BTLx 2.1.0 of the lean-to frame: every member a part, end cuts (JackRafterCut) and birdsmouths. */
export function leanToBtlx(f, o = {}) {
  const hardware = leanToHardware(f);
  const now = o.date ?? new Date();
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<BTLx xmlns="https://www.design2machine.com" Version="2.1.0" Language="en">');
  L.push("  <FileHistory>");
  L.push(`    <InitialExportProgram CompanyName="archlang-roof (community package)" ProgramName="archlang-roof" ProgramVersion="${esc(o.version ?? "")}" FileName="${esc(o.fileName ?? "")}" Date="${now.toISOString().slice(0, 10)}" Time="${now.toISOString().slice(11, 19)}" Comment="Lean-to roof: parts, positions, end cuts (compound cuts of the jack rafters at the hips: check their Angle in a viewer) and birdsmouths. Preliminary, not checked by a structural engineer."/>`);
  L.push("  </FileHistory>");
  L.push(`  <Project Name="${esc(o.project ?? "lean-to roof")}" GUID="${guid()}" SourceFile="${esc(o.sourceFile ?? "")}" Comment="lean-to, pitch ${f.pitch.toFixed(2)}; x = plan x, y = -plan y, z from the floor of level ${f.level}">`);
  L.push("    <UserAttributes>");
  L.push(`      <UserAttribute Name="Roof" Value="new"/>`);
  for (const h of hardware) L.push(`      <UserAttribute Name="Hardware" Value="${h.count} x ${esc(h.item)}"/>`);
  L.push("    </UserAttributes>");
  L.push("    <Parts>");
  f.members.forEach((m, i) => {
    const p = m.part;
    L.push(`      <Part SingleMemberNumber="${i + 1}" Designation="${esc(m.type === "jack" ? "jack rafter" : m.type)}" Annotation="${esc(m.label)}" Group="lean-to" Material="timber" TimberGrade="${m.material}" Package="new" Count="1" Length="${f1(m.L)}" Height="${f1(m.section[1])}" Width="${f1(m.section[0])}">`);
    L.push("        <Transformations>", `          <Transformation GUID="${guid()}">`, "            <Position>");
    L.push(`              <ReferencePoint X="${f1(p.origin[0])}" Y="${f1(p.origin[1])}" Z="${f1(p.origin[2])}"/>`);
    L.push(`              <XVector X="${p.X[0].toFixed(6)}" Y="${p.X[1].toFixed(6)}" Z="${p.X[2].toFixed(6)}"/>`);
    L.push(`              <YVector X="${p.Y[0].toFixed(6)}" Y="${p.Y[1].toFixed(6)}" Z="${p.Y[2].toFixed(6)}"/>`);
    L.push("            </Position>", "          </Transformation>", "        </Transformations>");
    L.push("        <UserAttributes>", `          <UserAttribute Name="Status" Value="new"/>`);
    if (m.hardware?.length) L.push(`          <UserAttribute Name="Hardware" Value="${esc(m.hardware.join("; "))}"/>`);
    if (m.check) L.push(`          <UserAttribute Name="Check" Value="${esc(m.check)}"/>`);
    if (m.backing) L.push(`          <UserAttribute Name="Backing" Value="hip top lowered ${f1(m.backing)} mm (its edges in the faces)"/>`);
    L.push("        </UserAttributes>");
    const procs = m.procs.filter((q) => !(q.kind === "JackRafterCut" && q.square && (Math.abs(q.x) < 0.05 || Math.abs(q.x - m.L) < 0.05)));
    if (procs.length) {
      L.push("        <Processings>");
      procs.forEach((q, k) => {
        if (q.kind === "BirdsMouth") {
          L.push(`          <BirdsMouth Name="${esc(q.what)}" ProcessID="${k + 1}" ReferencePlaneID="1">`, "            <Orientation>start</Orientation>");
          L.push(`            <StartX>${f1(q.root)}</StartX>`, "            <StartY>0.0</StartY>", `            <StartDepth>${f1(q.depth)}</StartDepth>`, "            <Angle>90.0</Angle>");
          L.push(`            <Inclination1>${f1(q.incl1)}</Inclination1>`, `            <Inclination2>${f1(q.incl2)}</Inclination2>`, `            <Depth>${f1(q.depth)}</Depth>`, `            <Width>${f1(m.section[0])}</Width>`);
          L.push("            <WidthCounterPartLimited>no</WidthCounterPartLimited>", "            <HeightCounterPartLimited>no</HeightCounterPartLimited>", "          </BirdsMouth>");
          return;
        }
        L.push(`          <JackRafterCut Name="${esc(q.what)}" ProcessID="${k + 1}" ReferencePlaneID="1">`, `            <Orientation>${q.orient}</Orientation>`);
        L.push(`            <StartX>${f1(q.x)}</StartX>`, "            <StartY>0.0</StartY>", "            <StartDepth>0.0</StartDepth>", `            <Angle>${f1(q.angle)}</Angle>`, `            <Inclination>${f1(q.incl)}</Inclination>`, "          </JackRafterCut>");
      });
      L.push("        </Processings>");
    }
    L.push("      </Part>");
  });
  L.push("    </Parts>", "  </Project>", "</BTLx>");
  return { xml: L.join("\n") + "\n", hardware };
}
