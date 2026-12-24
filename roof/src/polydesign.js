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
//   serviceClass (default 1), material C24 | GL24h for the rafters (default C24), beams (default GL24h)
//   search    true (default): the smallest standard sections that pass; false: the config's sections

import { beam, checkMember, groundSnow, MATERIALS, shapeCoefficient } from "./design.js";

const RAFTER_DEPTHS = [120, 140, 160, 180, 200, 220, 240, 260, 280, 300];
const HIP_SECTIONS = [100, 120, 140, 160, 180, 200].flatMap((b) => [180, 200, 220, 240, 260, 280, 300, 320, 360, 400].map((h) => ({ b, h })));
const BEAM_SECTIONS = [120, 140, 160, 180, 200, 240].flatMap((b) => [200, 240, 280, 320, 360, 400, 440, 480, 520, 560, 600].map((h) => ({ b, h })));
const bySize = (a, b) => a.b * a.h - b.b * b.h || a.h - b.h;

const onSeg = (p, a, b, tol = 2) => {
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
export function designPolygonRoof(frame, cfg, c) {
  const sk = cfg.sk ?? (cfg.snow ? groundSnow(cfg.snow.zone ?? "3", cfg.snow.altitude ?? 0) : undefined);
  if (!(sk > 0)) throw new Error("polygonRoof.design needs sk (kN/m2) or snow { zone, altitude }.");
  const g = cfg.g ?? 1.0, ov = (cfg.overhang ?? 500) / 1000;
  const alpha = frame.pitch, rad = (alpha * Math.PI) / 180, cosA = Math.cos(rad), tanA = Math.tan(rad);
  const mu1 = shapeCoefficient(alpha);
  const env = { serviceClass: cfg.serviceClass ?? 1, snowDuration: "short", psi2: 0 };
  const matR = MATERIALS[cfg.material ?? "C24"], matB = MATERIALS[cfg.beams ?? "GL24h"];
  const e = ((c.rafter?.width ?? 100) + (c.rafter?.clear ?? 680)) / 1000; // rafter spacing, m

  const P = (m) => ({ x: m.x / 1000, y: m.y / 1000 });
  const jacks = frame.members.filter((m) => !["ridge beam", "hip rafter", "valley rafter"].includes(m.kind));
  const beams = frame.members.filter((m) => ["hip rafter", "valley rafter"].includes(m.kind));
  const ridges = frame.members.filter((m) => m.kind === "ridge beam");

  // --- rafters and jacks: one model each, loads per m of plan run ---
  const rafterModel = (m) => {
    const L = m.planLength / 1000;
    const mu = mu1;
    const lo = m.bottom === "eave" ? Math.min(ov, L * 0.5) : 0;
    const supports = [lo, L];
    const G = beam({ x0: 0, x1: L, supports, uniform: [{ x0: 0, x1: L, q: (g * e) / cosA }] });
    const S = beam({ x0: 0, x1: L, supports, uniform: [{ x0: 0, x1: L, q: mu * sk * e }] });
    return { m, L, mu, supports, G, S };
  };
  const rModels = jacks.map(rafterModel);
  const pickRafter = () => {
    const depths = cfg.search === false ? [c.rafter?.depth ?? 200] : RAFTER_DEPTHS;
    const b = c.rafter?.width ?? 100;
    for (const h of depths) {
      const checks = rModels.map((r) => checkMember({ section: { b, h }, mat: matR, G: r.G, S: r.S, supports: r.supports, cos: cosA, env }));
      if (checks.every((k) => k.ok) || h === depths.at(-1)) return { section: { b, h }, checks };
    }
  };
  const raf = pickRafter();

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
  const ridgeModel = (m, sec) => {
    const L = m.planLength / 1000;
    const sup = [0, L, ...posts.map((p) => onSeg(p, m.a, m.b, 50)).filter((d) => d !== null).map((d) => d / 1000)]
      .filter((x, i, a) => a.findIndex((y) => Math.abs(y - x) < 1e-3) === i).sort((a, b) => a - b);
    const pts = loadsOn.get(m) ?? [];
    const self = matB.weight * (sec.b / 1000) * (sec.h / 1000);
    const G = beam({ x0: 0, x1: L, supports: sup, uniform: [{ x0: 0, x1: L, q: self }], points: pts.map((p) => ({ x: p.d, P: p.G })) });
    const S = beam({ x0: 0, x1: L, supports: sup, points: pts.map((p) => ({ x: p.d, P: p.S })) });
    return { m, L, sup, G, S, check: checkMember({ section: sec, mat: matB, G, S, supports: sup, cos: 1, env }) };
  };
  const rb = sizeEach(ridges, BEAM_SECTIONS, ridgeModel, { b: ridges[0]?.width ?? 160, h: ridges[0]?.depth ?? 240 });

  // --- write the sections back into the frame ---
  for (const m of jacks) { m.width = raf.section.b; m.depth = raf.section.h; }
  for (const r of [...hv, ...rb]) { r.m.width = r.check.section.b; r.m.depth = r.check.section.h; r.m.eta = Math.round(r.check.eta * 100) / 100; }

  // --- totals ---
  const area = frame.faces.reduce((s, f) => s + polyArea(f.poly), 0) / 1e6; // plan, m2
  const gablePlan = (frame.gables ?? []).reduce((s, f) => s + polyArea(f.poly), 0) / 1e6;
  const surface = area / cosA;
  const Gk = g * surface, Sk = mu1 * sk * area;
  const supportsOut = rb.flatMap((r) => r.G.reactions.map((q, i) => ({
    at: { x: Math.round(r.m.a.x + ((r.m.b.x - r.m.a.x) * q.x) / r.L / 1), y: Math.round(r.m.a.y + ((r.m.b.y - r.m.a.y) * q.x) / r.L) },
    under: r.m.label, G: round2(q.R), S: round2(r.S.reactions[i].R), Ed: round2(1.35 * q.R + 1.5 * r.S.reactions[i].R),
  })));
  const etaR = Math.max(...raf.checks.map((k) => k.eta));
  const fails = [...hv, ...rb].filter((r) => !r.check.ok).map((r) => r.m.label);
  if (etaR > 1) fails.unshift("rafters");
  return {
    sk: round2(sk), g, mu1: round2(mu1), s: round2(mu1 * sk),
    pitch: alpha, spacing: Math.round(e * 1000),
    areaPlan: round2(area), areaSurface: round2(surface), gablePlan: round2(gablePlan),
    totals: { G: Math.round(Gk), S: Math.round(Sk), Ed: Math.round(1.35 * Gk + 1.5 * Sk) },
    perArea: { g: round2(g / cosA), s: round2(mu1 * sk), ed: round2(1.35 * g / cosA + 1.5 * mu1 * sk) },
    rafters: { section: raf.section, material: matR.name, eta: round2(etaR), count: jacks.length },
    hipsValleys: hv.map((r) => ({ label: r.m.label, kind: r.m.kind, section: r.check.section, material: matB.name, eta: round2(r.check.eta), plan: round2(r.L) })),
    ridgeBeams: rb.map((r) => ({ label: r.m.label, section: r.check.section, material: matB.name, eta: round2(r.check.eta), spans: r.sup.map(round2) })),
    supports: supportsOut, fails, unplaced: lost,
  };
}

function polyArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a) / 2;
}
const round2 = (v) => Math.round(v * 100) / 100;
