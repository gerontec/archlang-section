// Preliminary design (Vorbemessung) of a polygon roof's frame (src/hipped.js): the roof loads, and
// sections for the rafters and jacks, the hip and valley rafters and the ridge beams, checked with the
// same beam model and member check as the gable roof (src/design.js).
//
// A pre-dimensioning for the talk with the structural engineer, NOT a structural proof: no wind, no
// connections, no bracing, no fire. The load path is the purlin roof's (Pfettendach):
//   rafters and jacks   on their plan run: the wall plate `overhang` inside the eaves line (or the
//                       valley rafter at their foot), and their top end (ridge beam or hip rafter)
//   hip, valley rafters the jacks' reactions as point loads, own weight; on their two ends
//   ridge beams         the rafters', hips' and valleys' reactions; on a support at both ends (a gable
//                       wall, or a post under the end where hips and valleys meet) and on `posts`
// Snow: sk from the altitude (snow { zone, altitude }, as the gable roof) or given, times mu1 of the
// pitch on every face. Kept simple: no drift into the valley (EN 1991-1-3 5.3.4), no snow guards.
//
// Config (`polygonRoof.design`):
//   sk        ground snow load (kN/m2), or snow { zone, altitude } (German zones, as the gable roof)
//   g         dead load of the roof covering, kN/m2 of roof surface, timber of the rafters included (default 1.0)
//   overhang  the wall plate's distance inside the eaves line, along the rafter in plan (mm, default 500)
//   posts     [[x, y], ...] extra supports under the ridge beams (plan mm)
//   freeEnds  [[x, y], ...] ridge-beam ends with no support (without a plan: none)
//   maxPoints how many of the largest point loads to report (default 4): ridge supports, hip and valley feet
//   masonry   { fk } characteristic compressive strength of the walls (N/mm2, default 2.5: old solid
//             brick in lime mortar, ASSUMED), gammaM 2.5
//
// With the plan (planPolygonRoof passes its storeys), the supports are read from it: a ridge beam rests
// on every exterior wall of the roof's storey that crosses it (the gable walls) and is carried on past
// them as a cantilever to the eaves; an end inside the roof (where hips and valleys meet) needs a post.
// Under every support the walls are looked up storey by storey down to the lowest, and the masonry
// is checked: the bearing stress under the beam, and the wall plate's line load on the eaves walls.
//   serviceClass (default 1), material C24 | GL24h for the rafters (default C24), beams (default GL24h)
//   search    true (default): the smallest standard sections that pass; false: the config's sections

import { beam, checkMember, groundSnow, MATERIALS, shapeCoefficient } from "./design.js";

const RAFTER_DEPTHS = [120, 140, 160, 180, 200, 220, 240, 260, 280, 300];
const HIP_SECTIONS = [100, 120, 140, 160, 180, 200].flatMap((b) => [180, 200, 220, 240, 260, 280, 300, 320, 360, 400].map((h) => ({ b, h })));
const BEAM_SECTIONS = [120, 140, 160, 180, 200, 240].flatMap((b) => [200, 240, 280, 320, 360, 400, 440, 480, 520, 560, 600].map((h) => ({ b, h })));
const bySize = (a, b) => a.b * a.h - b.b * b.h || a.h - b.h;

export const onSeg = (p, a, b, tol = 2) => {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
  const u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (L * L);
  if (u < -1e-6 || u > 1 + 1e-6) return null;
  return Math.hypot(a.x + u * dx - p.x, a.y + u * dy - p.y) <= tol ? u * L : null; // mm from a
};

/**
 * @param {object} frame planPolygonRoof() result (members with plan end points a (low) and b (high))
 * @param {object} cfg   polygonRoof.design
 * @param {object} c     the whole polygonRoof block (rafter spacing)
 */
/** Wall segments of a storey: { a, b, t (mm), id, exterior, material }. */
export function wallSegs(ir) {
  const out = [];
  for (const w of ir.walls) {
    const P = w.points, n = w.closed ? P.length : P.length - 1;
    for (let i = 0; i < n; i++) out.push({ a: P[i], b: P[(i + 1) % P.length], t: w.thickness ?? 0, id: w.id, exterior: w.category === "exterior", material: w.material });
  }
  return out;
}
export const segDist = (p, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
  return Math.hypot(a.x + u * dx - p.x, a.y + u * dy - p.y);
};
/** The wall under a plan point on one storey: the thickest whose face it lies within (100 mm), or null. */
export function wallUnder(segs, p) {
  const hits = segs.filter((w) => segDist(p, w.a, w.b) <= w.t / 2 + 100).sort((x, y) => y.t - x.t);
  return hits[0] ? { id: hits[0].id, t: hits[0].t, exterior: hits[0].exterior, material: hits[0].material ?? null } : null;
}
/** Where an exterior wall of the storey crosses the segment a-b: mm from a, with the wall. */
export function wallCrossings(segs, a, b) {
  const out = [];
  for (const w of segs.filter((s) => s.exterior)) {
    const dx = b.x - a.x, dy = b.y - a.y, ex = w.b.x - w.a.x, ey = w.b.y - w.a.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((w.a.x - a.x) * ey - (w.a.y - a.y) * ex) / den, u = ((w.a.x - a.x) * dy - (w.a.y - a.y) * dx) / den;
    if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) out.push({ d: t * Math.hypot(dx, dy), wall: { id: w.id, t: w.t } });
  }
  return out;
}

export function designPolygonRoof(frame, cfg, c, plan) {
  const sk = cfg.sk ?? (cfg.snow ? groundSnow(cfg.snow.zone ?? "3", cfg.snow.altitude ?? 0) : undefined);
  if (!(sk > 0)) throw new Error("polygonRoof.design needs sk (kN/m2) or snow { zone, altitude }.");
  const g = cfg.g ?? 1.0, ov = (cfg.overhang ?? 500) / 1000;
  // the pitch of each face: the roof's, or its own where the roof has a pitch per eave
  const mixed = Array.isArray(frame.pitch);
  const pitches = mixed ? [...new Set(frame.faces.map((f) => f.pitch))].sort((a, b) => a - b) : [frame.pitch];
  const cosOf = (a) => Math.cos((a * Math.PI) / 180), pitchOf = (m) => m.pitch ?? pitches[0];
  const env = { serviceClass: cfg.serviceClass ?? 1, snowDuration: "short", psi2: 0 };
  const matR = MATERIALS[cfg.material ?? "C24"], matB = MATERIALS[cfg.beams ?? "GL24h"];
  const e = ((c.rafter?.width ?? 100) + (c.rafter?.clear ?? 680)) / 1000; // rafter spacing, m

  const P = (m) => ({ x: m.x / 1000, y: m.y / 1000 });
  const jacks = frame.members.filter((m) => !["ridge beam", "hip rafter", "valley rafter", "header"].includes(m.kind));
  const headers = frame.members.filter((m) => m.kind === "header");
  const beams = frame.members.filter((m) => ["hip rafter", "valley rafter"].includes(m.kind));
  const ridges = frame.members.filter((m) => m.kind === "ridge beam");

  // --- rafters and jacks: one model each, loads per m of plan run ---
  const rafterModel = (m, pts = []) => {
    const L = m.planLength / 1000;
    const mu = shapeCoefficient(pitchOf(m)), cosA = cosOf(pitchOf(m));
    const lo = m.bottom === "eave" ? Math.min(ov, L * 0.5) : 0;
    const supports = [lo, L];
    const at = (x) => Math.min(Math.max(x, 0), L);
    const G = beam({ x0: 0, x1: L, supports, uniform: [{ x0: 0, x1: L, q: (g * e) / cosA }], points: pts.map((q) => ({ x: at(q.d), P: q.G })) });
    const S = beam({ x0: 0, x1: L, supports, uniform: [{ x0: 0, x1: L, q: mu * sk * e }], points: pts.map((q) => ({ x: at(q.d), P: q.S })) });
    return { m, L, mu, supports, G, S };
  };
  let rModels = jacks.map((m) => rafterModel(m));
  const pickRafter = () => {
    const depths = cfg.search === false ? [c.rafter?.depth ?? 200] : RAFTER_DEPTHS;
    const b = c.rafter?.width ?? 100;
    for (const h of depths) {
      const checks = rModels.filter((r) => !r.m.trimmer).map((r) => checkMember({ section: { b, h }, mat: matR, G: r.G, S: r.S, supports: r.supports, cos: cosOf(pitchOf(r.m)), env }));
      if (checks.every((k) => k.ok) || h === depths.at(-1)) return { section: { b, h }, checks };
    }
  };
  const raf = pickRafter();

  // --- headers (Wechsel) at the openings: the cut pieces' ends as point loads, on the two trimmers ---
  const hdr = headers.map((m) => {
    const L = m.planLength / 1000;
    const pts = rModels.filter((r) => r.m.face === m.face && (m.edge === "low" ? r.m.headerHigh : r.m.headerLow) === m.opening).map((r) => {
      const end = m.edge === "low" ? r.m.b : r.m.a, i = m.edge === "low" ? -1 : 0;
      return { d: Math.min(Math.max(Math.hypot(end.x - m.a.x, end.y - m.a.y) / 1000, 0), L), G: r.G.reactions.at(i).R, S: r.S.reactions.at(i).R };
    });
    const model = (sec) => {
      const self = matB.weight * (sec.b / 1000) * (sec.h / 1000);
      const G = beam({ x0: 0, x1: L, supports: [0, L], uniform: [{ x0: 0, x1: L, q: self }], points: pts.map((q) => ({ x: q.d, P: q.G })) });
      const S = beam({ x0: 0, x1: L, supports: [0, L], points: pts.map((q) => ({ x: q.d, P: q.S })) });
      return { m, L, G, S, check: checkMember({ section: sec, mat: matR, G, S, supports: [0, L], cos: 1, env }) };
    };
    // as deep as the rafters, as wide as it needs (a doubled or tripled header)
    let res;
    for (const k of [1, 2, 3]) { res = model({ b: raf.section.b * k, h: raf.section.h }); if (res.check.ok) break; }
    return res;
  });
  // their end reactions onto the trimmers; the trimmers again, doubled where they need it
  const onTrimmer = new Map();
  for (const h of hdr) {
    for (const [end, i] of [[h.m.a, 0], [h.m.b, 1]]) {
      const t = rModels.find((r) => r.m.trimmer && r.m.face === h.m.face && onSeg(end, r.m.a, r.m.b, raf.section.b) !== null);
      if (!t) { continue; }
      const d = Math.hypot(end.x - t.m.a.x, end.y - t.m.a.y) / 1000;
      (onTrimmer.get(t.m) ?? onTrimmer.set(t.m, []).get(t.m)).push({ d, G: h.G.reactions[i].R, S: h.S.reactions[i].R });
    }
  }
  rModels = rModels.map((r) => (onTrimmer.has(r.m) ? rafterModel(r.m, onTrimmer.get(r.m)) : r));
  const trim = rModels.filter((r) => onTrimmer.has(r.m)).map((r) => {
    let k = 1, chk;
    for (k of [1, 2, 3]) { chk = checkMember({ section: { b: raf.section.b * k, h: raf.section.h }, mat: matR, G: r.G, S: r.S, supports: r.supports, cos: cosOf(pitchOf(r.m)), env }); if (chk.ok) break; }
    return { r, k, check: chk };
  });

  // reactions onto the lines (kN, characteristic G and S), at plan points
  const loadsOn = new Map(); // member -> [{ d (m from a), G, S }]
  const put = (target, p, G, S) => {
    if (!target) return false;
    const d = onSeg(p, target.a, target.b);
    if (d === null) return false;
    (loadsOn.get(target) ?? loadsOn.set(target, []).get(target)).push({ d: d / 1000, G, S });
    return true;
  };
  const lineAtPoint = (p, kinds) => [...beams, ...ridges].find((t) => kinds.includes(t.kind) && onSeg(p, t.a, t.b) !== null);
  let lost = 0;
  for (const r of rModels) {
    if (r.m.top === "header") { if (r.m.bottom === "valley") put(lineAtPoint(r.m.a, ["valley rafter"]), r.m.a, r.G.reactions[0].R, r.S.reactions[0].R); continue; }
    const top = r.G.reactions.at(-1), topS = r.S.reactions.at(-1);
    const tgt = lineAtPoint(r.m.b, r.m.top === "hip" ? ["hip rafter"] : ["ridge beam", "hip rafter", "valley rafter"]);
    if (!put(tgt, r.m.b, top.R, topS.R)) lost++;
    if (r.m.bottom === "valley") put(lineAtPoint(r.m.a, ["valley rafter"]), r.m.a, r.G.reactions[0].R, r.S.reactions[0].R);
  }

  // --- hip and valley rafters: point loads, own weight; on both ends ---
  const hvModel = (m, sec) => {
    const L = m.planLength / 1000, cosM = L / (m.length / 1000);
    const pts = loadsOn.get(m) ?? [];
    const self = (matB.weight * (sec.b / 1000) * (sec.h / 1000)) / cosM;
    const G = beam({ x0: 0, x1: L, supports: [0, L], uniform: [{ x0: 0, x1: L, q: self }], points: pts.map((p) => ({ x: Math.min(Math.max(p.d, 0), L), P: p.G })) });
    const S = beam({ x0: 0, x1: L, supports: [0, L], points: pts.map((p) => ({ x: Math.min(Math.max(p.d, 0), L), P: p.S })) });
    return { m, L, cosM, G, S, check: checkMember({ section: sec, mat: matB, G, S, supports: [0, L], cos: cosM, env }) };
  };
  const sizeEach = (list, sections, model, given) => list.map((m) => {
    const cands = cfg.search === false ? [given] : [...sections].sort(bySize);
    let res;
    for (const s of cands) { res = model(m, s); if (res.check.ok) break; }
    return res;
  });
  const hv = sizeEach(beams, HIP_SECTIONS, hvModel, { b: beams[0]?.width ?? 120, h: beams[0]?.depth ?? 240 });
  // their ends onto the ridge beams (the end that lies on one)
  for (const h of hv) {
    for (const [end, i] of [[h.m.a, 0], [h.m.b, 1]]) {
      const r = ridges.find((t) => onSeg(end, t.a, t.b) !== null);
      if (r) put(r, end, h.G.reactions[i].R, h.S.reactions[i].R);
    }
  }

  // --- ridge beams: on both ends and on the posts under them ---
  const posts = (cfg.posts ?? []).map(([x, y]) => ({ x, y }));
  const roofLevel = plan?.levels.find((l) => l.level === frame.level);
  const roofSegs = roofLevel ? wallSegs(roofLevel.ir) : [];
  const free = (cfg.freeEnds ?? []).map(([x, y]) => ({ x, y }));
  const ridgeSupports = (m) => {
    const L = m.planLength / 1000;
    const walls = wallCrossings(roofSegs, m.a, m.b).map((w) => ({ x: w.d / 1000, what: "wall", wall: w.wall }));
    const ends = [[m.a, 0], [m.b, L]].flatMap(([p, d]) => {
      if (free.some((f) => Math.hypot(f.x - p.x, f.y - p.y) < 50)) return [];
      // an end out past a wall the beam crosses is a cantilever; an end inside the roof needs a post
      if (walls.some((w) => (d === 0 ? w.x < L / 2 : w.x > L / 2))) return [];
      return [{ x: d, what: "post" }];
    });
    const extra = posts.map((p) => onSeg(p, m.a, m.b, 50)).filter((d) => d !== null).map((d) => ({ x: d / 1000, what: "post" }));
    return [...walls, ...ends, ...extra].filter((q, i, a) => a.findIndex((r) => Math.abs(r.x - q.x) < 1e-3) === i).sort((p, q) => p.x - q.x);
  };
  const ridgeModel = (m, sec) => {
    const L = m.planLength / 1000;
    const sups = ridgeSupports(m), sup = sups.map((q) => q.x);
    const pts = loadsOn.get(m) ?? [];
    const self = matB.weight * (sec.b / 1000) * (sec.h / 1000);
    const G = beam({ x0: 0, x1: L, supports: sup, uniform: [{ x0: 0, x1: L, q: self }], points: pts.map((p) => ({ x: p.d, P: p.G })) });
    const S = beam({ x0: 0, x1: L, supports: sup, points: pts.map((p) => ({ x: p.d, P: p.S })) });
    return { m, L, sup, sups, G, S, check: checkMember({ section: sec, mat: matB, G, S, supports: sup, cos: 1, env }) };
  };
  const rb = sizeEach(ridges, BEAM_SECTIONS, ridgeModel, { b: ridges[0]?.width ?? 160, h: ridges[0]?.depth ?? 240 });

  // the wall plate: the foot reaction of every rafter that starts on an eave, over the spacing (kN/m)
  const feet = rModels.filter((r) => r.m.bottom === "eave").map((r) => ({ G: r.G.reactions[0].R / e, S: r.S.reactions[0].R / e }));
  const plate = feet.reduce((a, f) => (1.35 * f.G + 1.5 * f.S > a.Ed ? { G: f.G, S: f.S, Ed: 1.35 * f.G + 1.5 * f.S } : a), { G: 0, S: 0, Ed: 0 });

  // --- write the sections back into the frame ---
  for (const m of jacks) { m.width = raf.section.b; m.depth = raf.section.h; }
  for (const t of trim) { t.r.m.width = raf.section.b * t.k; t.r.m.eta = round2(t.check.eta); }
  for (const h of hdr) { h.m.width = h.check.section.b; h.m.depth = h.check.section.h; h.m.eta = round2(h.check.eta); }
  for (const r of [...hv, ...rb]) { r.m.width = r.check.section.b; r.m.depth = r.check.section.h; r.m.eta = Math.round(r.check.eta * 100) / 100; }

  // --- totals ---
  const area = frame.faces.reduce((s, f) => s + polyArea(f.poly), 0) / 1e6; // plan, m2
  const gablePlan = (frame.gables ?? []).reduce((s, f) => s + polyArea(f.poly), 0) / 1e6;
  // per pitch: its faces' area, snow and the load on the plan
  const byPitch = pitches.map((a) => {
    const plan2 = mixed ? frame.faces.filter((f) => f.pitch === a).reduce((s, f) => s + polyArea(f.poly), 0) / 1e6 : area;
    const mu = shapeCoefficient(a), gp = g / cosOf(a);
    return { pitch: a, mu1: mu, s: mu * sk, areaPlan: plan2, areaSurface: plan2 / cosOf(a), g: gp, ed: 1.35 * gp + 1.5 * mu * sk };
  });
  const surface = byPitch.reduce((s, p) => s + p.areaSurface, 0);
  const Gk = g * surface, Sk = byPitch.reduce((s, p) => s + p.s * p.areaPlan, 0);
  // one figure for the whole roof: the face with the most snow (the flattest)
  const worst = byPitch.reduce((a, p) => (p.mu1 > a.mu1 ? p : a));
  const mu1 = worst.mu1;
  const fd = (cfg.masonry?.fk ?? 2.5) / (cfg.masonry?.gammaM ?? 2.5); // N/mm2
  const below = (p) => (plan?.levels ?? []).filter((l) => l.level <= frame.level).sort((a, b) => b.level - a.level)
    .map((l) => ({ level: l.level, wall: wallUnder(wallSegs(l.ir), p) }));
  const point = ({ at, bears, under, on, G, S, b }) => {
    const Ed = 1.35 * G + 1.5 * S;
    const down = plan ? below(bears ?? at) : [];
    const top = down[0]?.wall;
    // bearing under the beam on the wall it rests on (or the post's foot on the wall below it)
    const bearing = top ? (Ed * 1000) / (b * Math.min(top.t, 500)) : null;
    return {
      at, under, on, G: round2(G), S: round2(S), Ed: round2(Ed),
      ...(plan ? { below: down.map((d) => ({ level: d.level, wall: d.wall ? `${d.wall.id} ${d.wall.t}${d.wall.exterior ? " exterior" : ""}` : null })) } : {}),
      ...(bearing !== null ? { bearing: round2(bearing), etaBearing: round2(bearing / fd) } : {}),
      ...(plan && (!top || down.some((d) => !d.wall)) ? { warning: "no wall below on every storey: the load needs a beam (Abfangung) onto a bearing wall" } : {}),
    };
  };
  const supportsIn = rb.flatMap((r) => r.G.reactions.map((q, i) => ({
    at: { x: Math.round(r.m.a.x + ((r.m.b.x - r.m.a.x) * q.x) / r.L), y: Math.round(r.m.a.y + ((r.m.b.y - r.m.a.y) * q.x) / r.L) },
    under: r.m.label, on: r.sups.find((s2) => Math.abs(s2.x - q.x) < 1e-3)?.what ?? "post",
    G: q.R, S: r.S.reactions[i].R, b: r.check.section.b, z: Math.round(r.m.a.z + ((r.m.b.z - r.m.a.z) * q.x) / r.L),
  })));
  const supportsOut = supportsIn.map(point);
  // the feet of the hip and valley rafters (the end not on a ridge beam) on the eaves walls: they bear where they
  // cross the wall, not at the tip of the overhang
  const bearsAt = (m, end) => {
    const o = end === m.a ? m.b : m.a, d = wallCrossings(roofSegs, end, o).map((w) => w.d).sort((p, q) => p - q)[0];
    const L = Math.hypot(o.x - end.x, o.y - end.y);
    return d === undefined ? {} : { bears: { x: end.x + ((o.x - end.x) * d) / L, y: end.y + ((o.y - end.y) * d) / L } };
  };
  const feetIn = hv.flatMap((h) => [[h.m.a, 0], [h.m.b, 1]]
    .filter(([end]) => !ridges.some((t) => onSeg(end, t.a, t.b) !== null) && !beams.some((t) => t !== h.m && onSeg(end, t.a, t.b) !== null && Math.hypot(end.x - t.a.x, end.y - t.a.y) > 50 && Math.hypot(end.x - t.b.x, end.y - t.b.y) > 50))
    .map(([end, i]) => ({ at: { x: Math.round(end.x), y: Math.round(end.y) }, under: h.m.label, on: "eave", G: h.G.reactions[i].R, S: h.S.reactions[i].R, b: h.check.section.b, z: end.z, ...bearsAt(h.m, end) })));
  const feetOut = feetIn.map(point);
  // the largest point loads the roof puts on the building, whatever carries them
  // (members that end at one place share its support: one point with their sum, e.g. two ridges that meet)
  const joined = [];
  for (const q of [...supportsIn, ...feetIn]) {
    const same = joined.find((p) => p.on === q.on && Math.hypot(p.at.x - q.at.x, p.at.y - q.at.y) < 50);
    if (same) { same.under += ` + ${q.under}`; same.G += q.G; same.S += q.S; same.b = Math.max(same.b, q.b); } else joined.push({ ...q });
  }
  const maxPoints = joined.map((q) => ({ ...point(q), z: q.z })).sort((p, q) => q.Ed - p.Ed).slice(0, cfg.maxPoints ?? 4);
  const etaR = Math.max(...raf.checks.map((k) => k.eta));
  const fails = [...hv, ...rb, ...hdr].filter((r) => !r.check.ok).map((r) => r.m.label);
  for (const t of trim) if (!t.check.ok) fails.push(`trimmer ${t.r.m.headerLow ?? t.r.m.headerHigh ?? ""}`.trim());
  if (etaR > 1) fails.unshift("rafters");
  return {
    sk: round2(sk), g, mu1: round2(mu1), s: round2(mu1 * sk),
    pitch: mixed ? pitches : frame.pitch, spacing: Math.round(e * 1000),
    areaPlan: round2(area), areaSurface: round2(surface), gablePlan: round2(gablePlan),
    totals: { G: Math.round(Gk), S: Math.round(Sk), Ed: Math.round(1.35 * Gk + 1.5 * Sk) },
    perArea: { g: round2(worst.g), s: round2(worst.s), ed: round2(worst.ed) },
    ...(mixed ? { byPitch: byPitch.map((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, round2(v)]))) } : {}),
    rafters: { section: raf.section, material: matR.name, eta: round2(etaR), count: jacks.length },
    hipsValleys: hv.map((r) => ({ label: r.m.label, kind: r.m.kind, section: r.check.section, material: matB.name, eta: round2(r.check.eta), plan: round2(r.L) })),
    ridgeBeams: rb.map((r) => ({ label: r.m.label, section: r.check.section, material: matB.name, eta: round2(r.check.eta), spans: r.sup.map(round2) })),
    plateSum: { G: round2(feet.reduce((s, f) => s + f.G * e, 0)), S: round2(feet.reduce((s, f) => s + f.S * e, 0)) },
    wallPlate: { G: round2(plate.G), S: round2(plate.S), Ed: round2(plate.Ed) },
    masonry: { fk: cfg.masonry?.fk ?? 2.5, fd: round2(fd) },
    headers: hdr.map((h) => ({ label: h.m.label, opening: h.m.opening, section: h.check.section, material: matR.name, eta: round2(h.check.eta), span: round2(h.L) })),
    trimmers: trim.map((t) => ({ at: { x: Math.round(t.r.m.a.x), y: Math.round(t.r.m.a.y) }, times: t.k, section: { b: raf.section.b * t.k, h: raf.section.h }, eta: round2(t.check.eta) })),
    supports: supportsOut, feet: feetOut, maxPoints, fails, unplaced: lost,
  };
}

export function polyArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a) / 2;
}
export const round2 = (v) => Math.round(v * 100) / 100;
