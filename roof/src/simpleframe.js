// The polygon roof's frame as a carpenter built it before glulam (`polygonRoof.design.frame: "simple"`, CLI --simple):
// a purlin roof on standing posts (Pfettendach mit stehendem Stuhl). No ridge beam: the rafters lean on each other at
// the ridge and rest on the wall plate and on a slender middle purlin in every roof face; the purlins, in
// solid timber, stand on posts every few metres, tied across by collar ties, with struts to the floor.
// src/polydesign.js's own frame instead spans glulam ridge beams from gable to gable.
//
// Read from the plan: the purlin lines (attic partitions along the eave: the posts stand in them), the gable
// walls the purlins rest on, bearing walls below (a post goes there first), stairs, doors and openings (no post
// there), two gates facing each other in opposite exterior walls (a drive-through, src/passage.js: the purlins and posts
// go along its sides, or posts either side where a purlin crosses it). Without them: 0.6 of the way from eave to ridge, posts at `postSpacing`.
//
// Rules of the old handbooks (TM 5-460 Carpentry, 1960: par. 45, 50, 53, 14):
//   - every rafter pair is held by a collar tie at the purlins. The pair then cannot spread: leaning at the ridge, held at
//     the tie, each rafter bends as a beam on plate, purlin and ridge; the ridge's share goes down at the purlin
//     and pulls the tie with share / tan(pitch). No thrust reaches the wall.
//   - headers and trimmers at an opening are always doubled
//   - the floor beams run with the rafters, from bearing wall to bearing wall
//   - a purlin longer than the timber to be had is spliced over a post or wall
// Rafters with no partner to tie to, and hips and valleys past their last post, are reckoned as cantilevers, on the safe
// side. The ties' nailing and the struts are not designed. The floor beams under the posts are NOT checked; each post
// says which walls lie either side.
// Not a structural proof.
//
// Config (`polygonRoof.design`, besides sk / snow, g, overhang, masonry, maxPoints, material, serviceClass):
//   postSpacing  the longest purlin span (mm, default 3000)
//   stockLength  the longest timber to be had for a purlin (mm, default 8000, ASSUMED)
//   purlinSize   [width, depth] of the purlins (mm), checked, not picked
//   postSize     side of the square posts (mm), checked, not picked
//   purlinAt     the purlin's place from eave (0) to ridge (1); default: the plan's partitions, else 0.6

import { beam, checkMember, groundSnow, MATERIALS, shapeCoefficient } from "./design.js";
import { onSeg, polyArea, round2, segDist, wallCrossings, wallSegs, wallUnder } from "./polydesign.js";
import { BESIDE as HALF_LARGEST, passages } from "./passage.js";

const RAFTER_DEPTHS = [100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300];
const SECTIONS = [100, 120, 140, 160, 180, 200].flatMap((b) => [120, 140, 160, 180, 200, 220, 240, 260].map((h) => ({ b, h }))).filter((s) => s.h >= s.b).sort((a, b) => a.b * a.h - b.b * b.h || a.h - b.h);
const POSTS = [120, 140, 160, 180, 200];
const TIE = { b: 40, h: 160 }; // mm: a plank nailed to the side of the pair
const BEARING = 200; // mm: a wall this thick carries a post
const lerp = (a, b, u) => a + (b - a) * u;
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

/** The attic frame's design; replaces the ridge beams in frame.members by purlins, posts, ties and struts. */
export function designSimpleFrame(frame, cfg, c, plan) {
  const sk = cfg.sk ?? (cfg.snow ? groundSnow(cfg.snow.zone ?? "3", cfg.snow.altitude ?? 0) : undefined);
  if (!(sk > 0)) throw new Error("polygonRoof.design needs sk (kN/m2) or snow { zone, altitude }.");
  const g = cfg.g ?? 1.0, ov = cfg.overhang ?? 500, maxSpan = cfg.postSpacing ?? 3000, stock = cfg.stockLength ?? 8000;
  if (!(maxSpan >= 1000)) throw new Error("polygonRoof.design.postSpacing: mm, 1000 or more.");
  if (!(stock >= 3000)) throw new Error("polygonRoof.design.stockLength: mm, 3000 or more.");
  if (cfg.purlinAt !== undefined && !(cfg.purlinAt > 0.2 && cfg.purlinAt < 0.9)) throw new Error("polygonRoof.design.purlinAt: between 0.2 and 0.9 of the way from eave to ridge.");
  const okSize = (v) => Number.isFinite(v) && v >= 60 && v <= 600;
  if (cfg.purlinSize !== undefined && !(Array.isArray(cfg.purlinSize) && cfg.purlinSize.length === 2 && cfg.purlinSize.every(okSize))) throw new Error("polygonRoof.design.purlinSize: [width, depth], mm, 60 to 600.");
  if (cfg.postSize !== undefined && !okSize(cfg.postSize)) throw new Error("polygonRoof.design.postSize: the side of a square post, mm, 60 to 600.");
  const BESIDE = Math.max(HALF_LARGEST, (cfg.purlinSize?.[0] ?? 0) / 2, (cfg.postSize ?? 0) / 2);
  const mat = MATERIALS[cfg.material ?? "C24"];
  const env = { serviceClass: cfg.serviceClass ?? 1, snowDuration: "short", psi2: 0 };
  const e = ((c.rafter?.width ?? 100) + (c.rafter?.clear ?? 680)) / 1000;
  const mixed = Array.isArray(frame.pitch), pitchOfFace = (f) => f.pitch ?? frame.pitch;
  const cosOf = (a) => Math.cos((a * Math.PI) / 180), tanOf = (a) => Math.tan((a * Math.PI) / 180);
  const faces = new Map(frame.faces.map((f) => [f.eave, f]));

  const upper = plan?.levels.find((l) => l.level === frame.level), lower = plan?.levels.filter((l) => l.level < frame.level).sort((a, b) => b.level - a.level)[0];
  const walls = upper ? wallSegs(upper.ir) : [], wallsBelow = lower ? wallSegs(lower.ir) : [];
  const bearing = wallsBelow.filter((w) => w.t >= BEARING);
  const els = upper?.ir.elements ?? [];

  // --- where no post can stand: stairs, floor openings, chimneys and roof windows, doorways ---
  const PAD = 60, ways = passages(upper?.ir, walls);
  const rects = [
    ...els.filter((q) => (q.kind === "stair" || q.kind === "void") && q.size).map((q) => [q.at.x, q.at.y, q.at.x + q.size.w, q.at.y + q.size.h]),
    ...(frame.openings ?? []).map((o) => [o.x0, o.y0, o.x1, o.y1]),
    ...ways.map((q) => [q.x0, q.y0, q.x1, q.y1]),
  ];
  const doors = els.filter((q) => q.kind === "door" && q.host);
  const isFree = (p) => !rects.some(([x0, y0, x1, y1]) => p.x > x0 - PAD && p.x < x1 + PAD && p.y > y0 - PAD && p.y < y1 + PAD)
    && !doors.some((d) => segDist(p, d.host.a, d.host.b) < d.host.thickness / 2 + PAD && dist(p, d.at) < d.width / 2 + PAD);

  // --- the purlins: one line in every face, along its eave ---
  const purlins = [];
  for (const f of frame.faces) {
    const E = frame.edges[f.eave], len = dist(E.from, E.to), dir = { x: (E.to.x - E.from.x) / len, y: (E.to.y - E.from.y) / len };
    let n = { x: -dir.y, y: dir.x };
    const tOf0 = (p) => (p.x - E.from.x) * n.x + (p.y - E.from.y) * n.y;
    if (f.poly.reduce((s, p) => s + tOf0(p), 0) < 0) n = { x: -n.x, y: -n.y };
    const tOf = (p) => (p.x - E.from.x) * n.x + (p.y - E.from.y) * n.y, sOf = (p) => (p.x - E.from.x) * dir.x + (p.y - E.from.y) * dir.y;
    const top = Math.max(...f.poly.map(tOf));
    let run = (cfg.purlinAt ?? 0.6) * top, from = cfg.purlinAt ? "config" : "0.6 of the run";
    if (cfg.purlinAt === undefined) {
      const byRun = new Map();
      for (const w of walls.filter((q) => !q.exterior)) {
        const ta = tOf(w.a), tb = tOf(w.b);
        if (Math.abs(ta - tb) > 20 || ta < 0.35 * top || ta > 0.8 * top) continue;
        const ss = f.poly.map(sOf), l = Math.min(Math.max(sOf(w.a), sOf(w.b)), Math.max(...ss)) - Math.max(Math.min(sOf(w.a), sOf(w.b)), Math.min(...ss));
        if (l > 1000) byRun.set(Math.round(ta), (byRun.get(Math.round(ta)) ?? 0) + l);
      }
      const best = [...byRun].sort((p, q) => q[1] - p[1])[0];
      if (best) { run = best[0]; from = "plan partition"; }
    }
    // a drive-through along the ridge: the purlin, and with it the posts, beside it
    for (const w of ways) {
      if (Math.abs(w.axis === "x" ? dir.x : dir.y) < 0.99) continue;
      const [t0, t1] = [tOf({ x: w.x0, y: w.y0 }), tOf({ x: w.x1, y: w.y1 })].sort((p, q) => p - q);
      const middle = t0 < top - 1 && t1 > top + 1;            // under the ridge: both purlins as far off it, for the collar ties
      const inWay = run > t0 - BESIDE && run < t1 + BESIDE;
      if (cfg.purlinAt !== undefined) { if (inWay) w.blocked = "design.purlinAt puts a purlin over it, where no post can stand"; continue; }
      if (!middle && !inWay) continue;
      const spots = middle ? [2 * top - Math.max(t1, 2 * top - t0) - BESIDE] : [t0 - BESIDE, t1 + BESIDE];
      const spot = spots.filter((t) => t > 0.2 * top && t < 0.9 * top).sort((p, q) => Math.abs(p - run) - Math.abs(q - run))[0];
      if (spot === undefined) w.blocked = "it leaves no room for a purlin on posts beside it";
      else { run = spot; from = "beside the drive-through"; w.beside = true; }
    }
    const ss = [];
    for (let i = 0; i < f.poly.length; i++) {
      const p = f.poly[i], q = f.poly[(i + 1) % f.poly.length], tp = tOf(p), tq = tOf(q);
      if ((tp - run) * (tq - run) < 0) ss.push(lerp(sOf(p), sOf(q), (run - tp) / (tq - tp)));
    }
    if (ss.length < 2) continue;
    ss.sort((p, q) => p - q);
    const at = (s) => ({ x: E.from.x + dir.x * s + n.x * run, y: E.from.y + dir.y * s + n.y * run });
    const a = at(ss[0]), b = at(ss.at(-1));
    if (dist(a, b) < 1000) continue;
    purlins.push({ label: `P${purlins.length + 1}`, face: f.eave, run, top, from, a, b, n, L: dist(a, b), z: frame.eaves + run * tanOf(pitchOfFace(f)), pitch: pitchOfFace(f) });
  }

  const slopers = frame.members.filter((m) => ["hip rafter", "valley rafter"].includes(m.kind));
  const lineOf = (p) => slopers.find((m) => onSeg(p, m.a, m.b) !== null);
  const along = (p, d) => ({ x: lerp(p.a.x, p.b.x, d / p.L), y: lerp(p.a.y, p.b.y, d / p.L) });
  /** The free place nearest to d on the purlin, not further off than `reach`; null if there is none. */
  const freeNear = (p, d, reach) => {
    for (let k = 0; k <= reach; k += 25) for (const s of [d + k, d - k]) if (s >= 0 && s <= p.L && isFree(along(p, s))) return s;
    return null;
  };

  for (const p of purlins) {
    const sup = [];
    const add = (q) => { if (!sup.some((r) => Math.abs(r.d - q.d) < 400)) sup.push(q); };
    const gable = wallCrossings(walls, p.a, p.b).sort((q, r) => q.d - r.d);
    for (const w of gable) add({ d: w.d, on: "wall" });
    for (const [d, end] of [[0, p.a], [p.L, p.b]]) {
      const h = lineOf(end);
      if (h) {                                      // at a hip or valley: a post for both, or one lies on the other
        const s = freeNear(p, d, 600);
        if (s === d) { add({ d, on: "post", sloper: h }); p[d ? "endB" : "endA"] = { m: h, how: "post" }; }
        else if (s !== null) { add({ d: s, on: "post" }); p[d ? "endB" : "endA"] = { m: h, how: "purlin" }; }
        else { add({ d, on: "hip", sloper: h }); p[d ? "endB" : "endA"] = { m: h, how: "hip" }; }
        continue;
      }
      // a gable edge: past the wall a short cantilever, or a post under the overhang; no wall: a post
      const w = d ? gable.at(-1) : gable[0], inside = d ? p.L - ov : ov;
      if (!w) add({ d: freeNear(p, inside, 600) ?? inside, on: "post" });
      else if (Math.abs(d - w.d) > 1200) add({ d: inside, on: "post", outside: true });
    }
    for (const w of bearing) {                      // over a bearing wall of the storey below
      const x = wallCrossings([{ ...w, exterior: true }], p.a, p.b)[0];
      const s = x && freeNear(p, x.d, w.t / 2);
      if (x && s !== null) add({ d: s, on: "post" });
    }
    for (const w of ways) {                         // over a drive-through it crosses: a post on either side
      const k = w.axis === "x" ? "y" : "x", o = w.axis, u = (p.b[k] - p.a[k]) / p.L;
      if (Math.abs(u) < 0.99 || p.a[o] < w[`${o}0`] || p.a[o] > w[`${o}1`]) continue;
      for (const v of [w[`${k}0`] - BESIDE, w[`${k}1`] + BESIDE]) { const d = (v - p.a[k]) / u; if (d > 0 && d < p.L && isFree(along(p, d))) add({ d, on: "post" }); }
    }
    sup.sort((q, r) => q.d - r.d);
    for (let i = 0; i + 1 < sup.length; i++) {
      const [q, r] = [sup[i], sup[i + 1]], k = Math.ceil((r.d - q.d) / maxSpan - 1e-9);
      if (k < 2) continue;
      const more = [];
      for (let j = 1; j < k; j++) { const s = freeNear(p, q.d + ((r.d - q.d) * j) / k, 700); if (s !== null) more.push({ d: s, on: "post" }); }
      const kept = more.filter((m) => m.d - q.d > 400 && r.d - m.d > 400);
      sup.splice(i + 1, 0, ...kept);
      i += kept.length;
    }
    p.sup = sup;
  }

  // --- supports of the hips and valleys: the eaves wall, posts and purlins, partitions they cross ---
  const hv = slopers.map((m) => {
    const [lo, hi] = m.a.z <= m.b.z ? [m.a, m.b] : [m.b, m.a], L = m.planLength, dOf = (p) => dist(lo, p);
    const foot = wallCrossings(walls, lo, hi).map((w) => w.d).sort((p, q) => p - q)[0] ?? Math.min(ov * Math.SQRT2, L / 4);
    const sup = [{ d: foot, on: "eave" }];
    for (const p of purlins) for (const [end, q, d] of [[p.endA, p.a, 0], [p.endB, p.b, p.L]]) if (end?.m === m && end.how !== "hip") sup.push({ d: dOf(q), on: end.how, purlin: p, pd: d });
    for (const w of walls.filter((q) => !q.exterior)) {
      const x = wallCrossings([{ ...w, exterior: true }], lo, hi)[0];
      if (!x) continue;
      const at = { x: lerp(lo.x, hi.x, x.d / L), y: lerp(lo.y, hi.y, x.d / L) };
      if (isFree(at) && sup.every((q) => Math.abs(q.d - x.d) > 700)) sup.push({ d: x.d, on: "post" });
    }
    sup.sort((p, q) => p.d - q.d);
    // two supports close together would pry on each other: the upper one carries
    for (let i = sup.length - 2; i > 0; i--) if (sup[i + 1].d - sup[i].d < 700) sup.splice(i, 1);
    // the last span, too long to reach out over: the purlin roof's post under the top
    if (sup.length < 2 || L - sup.at(-1).d > maxSpan) sup.push({ d: L, on: "post" });
    return { m, lo, hi, L, sup, cos: L / m.length };
  });

  // --- rafters and jacks ---
  const rw0 = c.rafter?.width ?? 100;
  const ptAt = (m, d) => ({ x: lerp(m.a.x, m.b.x, d / m.planLength), y: lerp(m.a.y, m.b.y, d / m.planLength) });
  const raft = frame.members.filter((m) => !["ridge beam", "hip rafter", "valley rafter", "header"].includes(m.kind));
  const headers = frame.members.filter((m) => m.kind === "header");
  const models = raft.map((m) => {
    const L = m.planLength, p = purlins.find((q) => q.face === m.face);
    const cross = p && crossAt(m, p), sup = [];
    if (cross !== null && cross !== undefined) sup.push({ d: cross, to: "purlin", p });
    const near = (d) => sup.some((q) => Math.abs(q.d - d) < 400);
    if (m.bottom === "eave") sup.push({ d: Math.min(ov, L / 2), to: "eave" });
    else if (!near(0)) sup.push({ d: 0, to: m.bottom });
    if (m.top !== "ridge" && !near(L)) sup.push({ d: L, to: m.top });
    // one support left under it: it leans on the rafter across the ridge
    if (sup.length < 2) {
      const up = m.top === "ridge" || !sup.length || sup[0].d < L / 2;
      sup.push({ d: up ? L : 0, to: m.top === "ridge" ? "partner" : up ? m.top : m.bottom });
    }
    sup.sort((q, r) => q.d - r.d);
    return { m, L: L / 1000, sup, pitch: m.pitch ?? pitchOfFace(faces.get(m.face)), pts: [] };
  });
  // collar ties: the rafter pairs that stand opposite each other, both over a purlin at one height
  const pairs = [];
  for (const r of models) {
    const own = r.sup.find((q) => q.to === "purlin");
    if (r.tie || r.m.top !== "ridge" || !own || r.sup.length < 2 || r.sup.some((q) => q.to === "partner")) continue;
    const o = models.find((t) => t !== r && !t.tie && t.m.top === "ridge" && t.m.face !== r.m.face && dist(t.m.b, r.m.b) < 5 && t.sup.length > 1 && !t.sup.some((q) => q.to === "partner"));
    const opp = o?.sup.find((q) => q.to === "purlin");
    if (!opp || Math.abs(own.p.z - opp.p.z) > 100) continue;
    const a = ptAt(r.m, own.d), b = ptAt(o.m, opp.d);
    if ((frame.openings ?? []).some((q) => Math.max(a.x, b.x) + rw0 / 2 > q.x0 && Math.min(a.x, b.x) - rw0 / 2 < q.x1 && Math.max(a.y, b.y) + rw0 / 2 > q.y0 && Math.min(a.y, b.y) - rw0 / 2 < q.y1)) continue;
    r.tie = o.tie = true;
    r.sup.push({ d: r.m.planLength, to: "tie" });
    o.sup.push({ d: o.m.planLength, to: "tie" });
    pairs.push({ r, o, a, b, own, opp });
  }
  const solve = (r) => {
    const mu = shapeCoefficient(r.pitch), o = { x0: 0, x1: r.L, supports: r.sup.map((q) => clamp(q.d / 1000, 0, r.L)) };
    r.G = beam({ ...o, uniform: [{ x0: 0, x1: r.L, q: (g * e) / cosOf(r.pitch) }], points: r.pts.map((q) => ({ x: q.d, P: q.G })) });
    r.S = beam({ ...o, uniform: [{ x0: 0, x1: r.L, q: mu * sk * e }], points: r.pts.map((q) => ({ x: q.d, P: q.S })) });
    r.sup.forEach((q, i) => { q.G = r.G.reactions[i].R; q.S = r.S.reactions[i].R; });
    if (r.tie) {                                    // the ridge's share: the tie's pull, and down at the purlin
      const top = r.sup.at(-1), p = r.sup.find((q) => q.to === "purlin");
      r.pull = { G: top.G / tanOf(r.pitch), S: top.S / tanOf(r.pitch) };
      p.G += top.G; p.S += top.S;
    }
  };
  const ptOn = ptAt;
  let hdr = [], lost = 0;
  const solveHeader = (m, sec) => {
    const L = m.planLength / 1000, pts = [];
    for (const r of models) if (r.m.face === m.face && (m.edge === "low" ? r.m.headerHigh : r.m.headerLow) === m.opening) {
      const q = r.sup.find((s) => s.to === "header");
      if (q) pts.push({ d: clamp(dist(ptOn(r.m, q.d), m.a) / 1000, 0, L), G: q.G, S: q.S });
    }
    const G = beam({ x0: 0, x1: L, supports: [0, L], uniform: [{ x0: 0, x1: L, q: (mat.weight * sec.b * sec.h) / 1e6 }], points: pts.map((q) => ({ x: q.d, P: q.G })) });
    const S = beam({ x0: 0, x1: L, supports: [0, L], points: pts.map((q) => ({ x: q.d, P: q.S })) });
    return { m, L, G, S, check: checkMember({ section: sec, mat, G, S, supports: [0, L], cos: 1, env }) };
  };
  const rw = rw0;
  // loads pass from cut rafters to headers to trimmers, and over the ridge: a few rounds settle them
  for (let round = 0; round < 5; round++) {
    models.forEach(solve);
    hdr = headers.map((m) => solveHeader(m, { b: 2 * rw, h: 160 }));
    for (const r of models) r.pts = [];
    lost = 0;
    for (const h of hdr) for (const [end, i] of [[h.m.a, 0], [h.m.b, 1]]) {
      const t = models.find((r) => r.m.trimmer && r.m.face === h.m.face && onSeg(end, r.m.a, r.m.b, rw) !== null);
      if (t) { t.trims = true; t.pts.push({ d: clamp(dist(end, t.m.a) / 1000, 0, t.L), G: h.G.reactions[i].R, S: h.S.reactions[i].R }); } else lost++;
    }
    for (const r of models) for (const q of r.sup.filter((s) => s.to === "partner")) {
      const best = models.filter((t) => t !== r && t.m.top === "ridge" && t.m.face !== r.m.face && !t.sup.some((s) => s.to === "partner")).sort((s, t) => dist(s.m.b, r.m.b) - dist(t.m.b, r.m.b))[0];
      if (best && dist(best.m.b, r.m.b) <= e * 1000) best.pts.push({ d: best.L, G: q.G, S: q.S }); else lost++;
    }
  }
  models.forEach(solve);
  const checkR = (r, b, h) => checkMember({ section: { b, h }, mat, G: r.G, S: r.S, supports: r.sup.map((q) => clamp(q.d / 1000, 0, r.L)), cos: cosOf(r.pitch), env });
  // the tied rafters set the section; one without a partner gets its own, stronger one
  const loose = models.filter((r) => !r.trims && !r.tie && r.m.top === "ridge"), sized = models.filter((r) => !r.trims && !loose.includes(r));
  let raf;
  for (const h of cfg.search === false ? [c.rafter?.depth ?? 200] : RAFTER_DEPTHS) {
    const checks = sized.map((r) => checkR(r, rw, h));
    raf = { section: { b: rw, h }, eta: Math.max(...checks.map((k) => k.eta)) };
    if (raf.eta <= 1) break;
  }
  const widen = (check, least) => { for (let k = least; k <= 3; k++) { const r = check(rw * k); if ((r.check ?? r).ok || k === 3) return r; } };
  hdr = headers.map((m) => widen((b) => solveHeader(m, { b, h: raf.section.h }), 2));
  const trim = models.filter((r) => r.trims).map((r) => ({ r, check: widen((b) => checkR(r, b, raf.section.h), 2) }));
  const LONE = [1, 2].flatMap((k) => RAFTER_DEPTHS.filter((h) => h >= raf.section.h && h <= 240).map((h) => ({ b: rw * k, h }))).sort((a, b) => a.b * a.h - b.b * b.h);
  const lone = loose.map((r) => { let check; for (const q of LONE) { check = checkR(r, q.b, q.h); if (check.ok) break; } return { r, check }; });

  // --- purlins, hips and valleys: loads from the rafters, and from each other ---
  const onPurlin = new Map(purlins.map((p) => [p, []])), onSloper = new Map(hv.map((h) => [h, []]));
  for (const r of models) for (const q of r.sup) {
    const at = ptOn(r.m, q.d);
    if (q.to === "purlin") onPurlin.get(q.p).push({ d: dist(at, q.p.a), G: q.G, S: q.S });
    else if (q.to === "hip" || q.to === "valley") {
      const h = hv.find((t) => onSeg(at, t.m.a, t.m.b) !== null);
      if (h) onSloper.get(h).push({ d: dist(at, h.lo), G: q.G, S: q.S }); else lost++;
    }
  }
  const line = (t, L, cos, loads, sec) => {
    const Lm = L / 1000, o = { x0: 0, x1: Lm, supports: t.sup.map((q) => clamp(q.d / 1000, 0, Lm)) };
    const G = beam({ ...o, uniform: [{ x0: 0, x1: Lm, q: (mat.weight * sec.b * sec.h) / 1e6 / cos }], points: loads.map((q) => ({ x: clamp(q.d / 1000, 0, Lm), P: q.G })) });
    const S = beam({ ...o, points: loads.map((q) => ({ x: clamp(q.d / 1000, 0, Lm), P: q.S })) });
    t.sup.forEach((q, i) => { q.G = G.reactions[i].R; q.S = S.reactions[i].R; });
    return checkMember({ section: sec, mat, G, S, supports: o.supports, cos, env });
  };
  // a purlin longer than the timber: pieces, spliced over supports; the shortest longest piece wins
  for (const p of purlins) {
    const at = p.sup.filter((q) => q.on !== "hip" && q.d > 1 && q.d < p.L - 1).map((q) => q.d);
    const ok = (x, y) => p.sup.filter((q) => q.d >= x - 1 && q.d <= y + 1).length >= 2;
    let best = [];
    const need = Math.ceil(p.L / stock - 1e-9) - 1;
    const search = (n) => { best = []; const all = []; const pick = (cuts, from) => { if (cuts.length === n) { all.push(cuts); return; } at.forEach((d, i) => { if (i >= from) pick([...cuts, d], i + 1); }); }; pick([], 0);
      for (const cuts of all) { const ends = [0, ...cuts, p.L], len = Math.max(...ends.slice(1).map((v, i) => v - ends[i])); if (ends.slice(1).every((v, i) => ok(ends[i], v)) && !(best.len <= len)) best = Object.assign([...cuts], { len }); } return best; };
    let cuts = [];
    for (let n = need; n <= need + 1 && n > 0; n++) { const b = search(n); if (b.len) cuts = [...b]; if (b.len <= stock) break; }
    p.cuts = cuts;
  }
  const pieces = (p) => { const ends = [0, ...p.cuts, p.L]; return ends.slice(1).map((v, i) => [ends[i], v]); };
  const purlinLine = (p, loads, sec) => {
    const sums = p.sup.map(() => ({ G: 0, S: 0 })), checks = [];
    pieces(p).forEach(([x, y], i, all) => {
      const idx = p.sup.map((q, k) => k).filter((k) => p.sup[k].d >= x - 1 && p.sup[k].d <= y + 1);
      const part = { sup: idx.map((k) => ({ d: p.sup[k].d - x })) };
      checks.push(line(part, y - x, 1, loads.filter((q) => q.d >= x && (q.d < y || i === all.length - 1)).map((q) => ({ ...q, d: q.d - x })), sec));
      idx.forEach((k, j) => { sums[k].G += part.sup[j].G; sums[k].S += part.sup[j].S; });
    });
    p.sup.forEach((q, k) => Object.assign(q, sums[k]));
    return checks.reduce((a, b) => (b.eta > a.eta ? b : a));
  };
  const size = (t, L, cos, loads, given) => {
    for (const s of t.cuts && cfg.purlinSize ? [{ b: cfg.purlinSize[0], h: cfg.purlinSize[1] }] : cfg.search === false ? [given] : SECTIONS) { t.check = t.cuts ? purlinLine(t, loads, s) : line(t, L, cos, loads, s); if (t.check.ok) break; }
  };
  for (let round = 0; round < 4; round++) {
    for (const h of hv) {
      const extra = purlins.flatMap((p) => p.sup.filter((q) => q.on === "hip" && q.sloper === h.m && q.G !== undefined).map((q) => ({ d: dist(along(p, q.d), h.lo), G: q.G, S: q.S })));
      size(h, h.L, h.cos, [...onSloper.get(h), ...extra], { b: h.m.width, h: h.m.depth });
    }
    for (const p of purlins) {
      const extra = hv.flatMap((h) => h.sup.filter((q) => q.on === "purlin" && q.purlin === p).map((q) => ({ d: q.pd, G: q.G, S: q.S })));
      size(p, p.L, 1, [...onPurlin.get(p), ...extra], { b: c.purlin?.width ?? 140, h: c.purlin?.depth ?? 180 });
    }
  }

  // --- what stands on the building: posts, gable walls, the hips' and valleys' feet ---
  const rafV = (pitch) => raf.section.h / cosOf(pitch);
  const dropOf = (p) => Math.round(rafV(p.pitch) - 30);          // the purlin's top under the roof plane, rafters notched 30 mm
  const sites = [];
  const place = (at, under, on, q, b, z, more = {}) => {
    const same = sites.find((s) => s.on === on && dist(s.at, at) < 150);
    if (same) { same.under += ` + ${under}`; same.G += q.G; same.S += q.S; same.b = Math.max(same.b, b); same.head = Math.min(same.head ?? Infinity, more.head ?? Infinity); same.outside ||= more.outside; }
    else sites.push({ at: { x: Math.round(at.x), y: Math.round(at.y) }, under, on, G: q.G, S: q.S, b, z: Math.round(z), ...more });
  };
  for (const p of purlins) for (const q of p.sup) if (q.on !== "hip") place(along(p, q.d), p.label, q.on, q, p.check.section.b, p.z, { head: p.z - dropOf(p) - p.check.section.h, purlin: p, outside: q.outside });
  for (const h of hv) for (const q of h.sup) if (q.on !== "purlin") {
    const u = q.d / h.L, z = lerp(h.lo.z, h.hi.z, u);
    place({ x: lerp(h.lo.x, h.hi.x, u), y: lerp(h.lo.y, h.hi.y, u) }, h.m.label, q.on, q, h.check.section.b, z, { head: z - h.check.section.h / h.cos });
  }
  const fd = (cfg.masonry?.fk ?? 2.5) / (cfg.masonry?.gammaM ?? 2.5);
  const storeys = (plan?.levels ?? []).filter((l) => l.level <= frame.level).sort((a, b) => b.level - a.level).map((l) => ({ level: l.level, segs: wallSegs(l.ir) }));
  /**
   * The bearing walls of the storey below either side of a post, along the rafters over it (the floor beams run with
   * them; where two wings cross: the shorter way), and the light partitions the beam crosses between them.
   */
  const inWing = (p, at) => { const t = p.run + (at.x - p.a.x) * p.n.x + (at.y - p.a.y) * p.n.y; return t > -1 && t < 2 * p.top + 1; };
  const between = (at, Ed) => {
    let best = null;
    for (const [k, o] of [["x", "y"], ["y", "x"]]) {
      // the rafters' way; where two wings cross, either wing's
      if (purlins.length && !purlins.some((p) => Math.abs(p.n[k]) > 0.5 && inWing(p, at))) continue;
      const hits = bearing.filter((w) => Math.abs(w.a[k] - w.b[k]) < 1 && at[o] >= Math.min(w.a[o], w.b[o]) - 1 && at[o] <= Math.max(w.a[o], w.b[o]) + 1).map((w) => ({ id: w.id, d: w.a[k] - at[k] }));
      const lo = hits.filter((h) => h.d <= 0).sort((p, q) => q.d - p.d)[0], hi = hits.filter((h) => h.d > 0).sort((p, q) => p.d - q.d)[0];
      if (lo && hi && (!best || hi.d - lo.d < best.span)) best = { span: Math.round(hi.d - lo.d), M: Math.round((Ed * -lo.d * hi.d) / (hi.d - lo.d) / 100) / 10,
        partitions: wallsBelow.filter((w) => w.t < BEARING && Math.abs(w.a[k] - w.b[k]) < 1 && at[o] >= Math.min(w.a[o], w.b[o]) && at[o] <= Math.max(w.a[o], w.b[o]) && w.a[k] - at[k] > lo.d && w.a[k] - at[k] < hi.d).map((w) => ({ wall: `${w.id} ${w.t}`, away: Math.round(Math.abs(w.a[k] - at[k])) })), walls: [lo, hi].map((h) => ({ wall: h.id, away: Math.round(Math.abs(h.d)) })) };
    }
    return best;
  };
  const point = (q) => {
    const Ed = 1.35 * q.G + 1.5 * q.S, out = { at: q.at, under: q.under, on: q.on, G: round2(q.G), S: round2(q.S), Ed: round2(Ed), z: q.z };
    if (!plan) return out;
    if (q.on === "post") {
      const w = wallsBelow.filter((s) => s.t >= BEARING && segDist(q.at, s.a, s.b) <= s.t / 2 + 1)[0];
      const span = !w && !q.outside && between(q.at, Ed);
      return { ...out, stands: q.outside ? "outside" : w ? "wall" : lower ? "floor" : "ground", ...(w ? { wall: `${w.id} ${w.t}` } : {}), ...(span ? { floorBeam: span } : {}) };
    }
    const down = storeys.map((l) => ({ level: l.level, wall: wallUnder(l.segs, q.at) }));
    const top = down[0]?.wall, sigma = top ? (Ed * 1000) / (q.b * Math.min(top.t, 500)) : null;
    return {
      ...out, below: down.map((d) => ({ level: d.level, wall: d.wall ? `${d.wall.id} ${d.wall.t}${d.wall.exterior ? " exterior" : ""}` : null })),
      ...(sigma !== null ? { bearing: round2(sigma), etaBearing: round2(sigma / fd) } : {}),
      ...(!top ? { warning: "no wall under it on the roof's storey" } : {}),
    };
  };
  const all = sites.map((q) => ({ q, out: point(q) }));

  // posts: buckling about either side, pinned at both ends (EN 1995-1-1 6.3.2)
  const posts = all.filter((s) => s.q.on === "post").sort((s, t) => t.out.Ed - s.out.Ed).map((s, i) => {
    const l = Math.max(s.q.head, 300);
    let sec, eta;
    for (sec of cfg.postSize ? [cfg.postSize] : POSTS) {
      const lam = (l / (sec / Math.sqrt(12))) / Math.PI * Math.sqrt(21 / 7400), k = 0.5 * (1 + 0.2 * (lam - 0.3) + lam * lam);
      const kc = lam <= 0.3 ? 1 : 1 / (k + Math.sqrt(k * k - lam * lam));
      eta = (s.out.Ed * 1000) / (sec * sec) / (kc * 0.6 * 21 / 1.3);  // kmod of the permanent load: on the safe side
      if (eta <= 1) break;
    }
    s.out.post = `S${i + 1}`;
    return { ...s, label: `S${i + 1}`, sec, eta, l };
  });

  // --- the members ---
  for (const m of raft) { m.width = rw; m.depth = raf.section.h; }
  for (const t of [...trim, ...lone]) {
    const m = t.r.m, more = (t.check.section.b - rw) / 2;
    m.width = t.check.section.b;
    m.depth = t.check.section.h;
    m.eta = round2(t.check.eta);
    // the second timber on the side away from the opening
    const side = [...new Set(headers.filter((h) => h.face === m.face && [h.a, h.b].some((p) => onSeg(p, m.a, m.b, rw) !== null)).map((h) => {
      const mid = { x: (h.a.x + h.b.x) / 2, y: (h.a.y + h.b.y) / 2 }, L = dist(m.a, m.b);
      return Math.sign((m.b.x - m.a.x) * (mid.y - m.a.y) - (m.b.y - m.a.y) * (mid.x - m.a.x)) / L;
    }))];
    if (more > 0 && side.length === 1) {
      const dx = (m.b.y - m.a.y) * side[0] * more, dy = -(m.b.x - m.a.x) * side[0] * more;
      for (const p of [m.a, m.b]) { p.x = Math.round((p.x + dx) * 10) / 10; p.y = Math.round((p.y + dy) * 10) / 10; }
    }
  }
  for (const r of [...hdr, ...hv]) { r.m.width = r.check.section.b; r.m.depth = r.check.section.h; r.m.eta = round2(r.check.eta); }
  const P3 = (p, z) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, z: Math.round(z) });
  const push = (kind, a, b, width, depth, more = {}) => {
    const planLength = Math.round(Math.hypot(b.x - a.x, b.y - a.y));
    frame.members.push({ kind, ...more, a, b, planLength, length: Math.round(Math.hypot(planLength, b.z - a.z)), width, depth });
  };
  frame.members = frame.members.filter((m) => m.kind !== "ridge beam");
  // a.z, b.z of these members: their own top (the rafters' is the roof plane)
  for (const p of purlins) pieces(p).forEach(([x, y], i, all) => push("purlin", P3(along(p, x), p.z - dropOf(p)), P3(along(p, y), p.z - dropOf(p)), p.check.section.b, p.check.section.h, { label: all.length > 1 ? `${p.label}.${i + 1}` : p.label, eta: round2(p.check.eta) }));
  for (const s of posts) push("post", P3(s.q.at, 0), P3(s.q.at, s.q.head), s.sec, s.sec, { label: s.label, eta: round2(s.eta) });
  // collar ties: one plank to every pair, on the purlins, beside the rafters
  for (const t of pairs) {
    const z = Math.min(t.own.p.z - dropOf(t.own.p), t.opp.p.z - dropOf(t.opp.p)) + TIE.h, L = dist(t.a, t.b), off = (rw + TIE.b) / 2;
    const dx = (-(t.b.y - t.a.y) / L) * off, dy = ((t.b.x - t.a.x) / L) * off;
    push("collar tie", P3({ x: t.a.x + dx, y: t.a.y + dy }, z), P3({ x: t.b.x + dx, y: t.b.y + dy }, z), TIE.b, TIE.h);
  }
  const tieEd = Math.max(0, ...pairs.map((t) => Math.max(...[t.r, t.o].map((r) => 1.35 * r.pull.G + 1.5 * r.pull.S))));
  const tieEta = (tieEd * 1000) / (TIE.b * TIE.h) / (0.6 * 14.5 / 1.3); // ft,0,k C24, kmod of the permanent load
  // struts: from the post's head down and out to the floor beam
  let struts = 0;
  for (const s of posts) {
    const p = s.q.purlin;
    if (!p || s.q.outside) continue;
    const out = wallCrossings(walls, s.q.at, { x: s.q.at.x - p.n.x * p.run, y: s.q.at.y - p.n.y * p.run })[0];
    const reach = Math.min(1400, (out ? out.d - out.wall.t / 2 : p.run - ov) - 100), foot = { x: s.q.at.x - p.n.x * reach, y: s.q.at.y - p.n.y * reach };
    if (reach < 600 || rects.some(([x0, y0, x1, y1]) => [0.25, 0.5, 0.75, 1].some((u) => { const x = lerp(s.q.at.x, foot.x, u), y = lerp(s.q.at.y, foot.y, u); return x > x0 && x < x1 && y > y0 && y < y1; }))) continue;
    push("strut", P3(foot, 0), P3(s.q.at, s.q.head - 150), 100, 120);
    struts++;
  }

  // the drive-throughs: clear height under the purlins along or over them, against the gates' heads
  if (frame.datum === "floor") for (const w of ways) {
    const over = purlins.filter((p) => Math.max(p.a.x, p.b.x) >= w.x0 - 200 && Math.min(p.a.x, p.b.x) <= w.x1 + 200 && Math.max(p.a.y, p.b.y) >= w.y0 - 200 && Math.min(p.a.y, p.b.y) <= w.y1 + 200);
    if (over.length) w.clear = Math.floor(Math.min(...over.map((p) => p.z - dropOf(p) - p.check.section.h)));
    if (w.clear < w.head) w.blocked ??= `${w.clear} mm clear under the purlins, less than the gates' ${w.head} mm`;
  }
  const feetE = models.flatMap((r) => r.sup.filter((q) => q.to === "eave").map((q) => ({ G: q.G / e, S: q.S / e })));
  const plate = feetE.reduce((a, f) => (1.35 * f.G + 1.5 * f.S > 1.35 * a.G + 1.5 * a.S ? f : a), { G: 0, S: 0 });
  const pitches = [...new Set(frame.faces.map(pitchOfFace))].sort((a, b) => a - b);
  const byPitch = pitches.map((a) => {
    const areaPlan = frame.faces.filter((f) => pitchOfFace(f) === a).reduce((s, f) => s + polyArea(f.poly), 0) / 1e6, mu = shapeCoefficient(a);
    return { pitch: a, mu1: mu, s: mu * sk, areaPlan, areaSurface: areaPlan / cosOf(a), g: g / cosOf(a), ed: (1.35 * g) / cosOf(a) + 1.5 * mu * sk };
  });
  const worst = byPitch.reduce((a, p) => (p.mu1 > a.mu1 ? p : a)), sum = (f) => byPitch.reduce((s, p) => s + f(p), 0);
  const Gk = g * sum((p) => p.areaSurface), Sk = sum((p) => p.s * p.areaPlan);
  const fails = [...hv, ...hdr].filter((r) => !r.check.ok).map((r) => r.m.label);
  for (const p of purlins) if (!p.check.ok) fails.push(p.label);
  for (const s of posts) if (s.eta > 1) fails.push(s.label);
  for (const t of trim) if (!t.check.ok) fails.push("trimmer");
  if (lone.some((t) => !t.check.ok)) fails.push("rafter without a collar tie");
  if (tieEta > 1) fails.push("collar ties");
  if (raf.eta > 1) fails.unshift("rafters");
  const sorted = all.map((s) => s.out).sort((p, q) => q.Ed - p.Ed);
  return {
    frame: "simple", sk: round2(sk), g, mu1: round2(worst.mu1), s: round2(worst.s), pitch: mixed ? pitches : frame.pitch, spacing: Math.round(e * 1000),
    areaPlan: round2(sum((p) => p.areaPlan)), areaSurface: round2(sum((p) => p.areaSurface)),
    gablePlan: round2((frame.gables ?? []).reduce((s, f) => s + polyArea(f.poly), 0) / 1e6),
    // what the timbers put on the building: point loads, and the rafters' feet on the wall plate (kN)
    carried: ["G", "S"].reduce((o, k) => ({ ...o, [k]: round2(sites.reduce((s, q) => s + q[k], 0) + models.reduce((s, r) => s + r.sup.filter((q) => q.to === "eave").reduce((t, q) => t + q[k], 0), 0)) }), {}),
    totals: { G: Math.round(Gk), S: Math.round(Sk), Ed: Math.round(1.35 * Gk + 1.5 * Sk) },
    perArea: { g: round2(worst.g), s: round2(worst.s), ed: round2(worst.ed) },
    ...(mixed ? { byPitch: byPitch.map((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, round2(v)]))) } : {}),
    rafters: { section: raf.section, material: mat.name, eta: round2(raf.eta), count: raft.length },
    hipsValleys: hv.map((h) => ({ label: h.m.label, kind: h.m.kind, section: h.check.section, material: mat.name, eta: round2(h.check.eta), plan: round2(h.L / 1000), supports: h.sup.map((q) => ({ at: round2(q.d / 1000), on: q.on })) })),
    ridgeBeams: [], passages: ways.map((w) => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, typeof v === "number" ? Math.round(v) : v]))),
    purlins: purlins.map((p) => ({ label: p.label, section: p.check.section, material: mat.name, eta: round2(p.check.eta), run: Math.round(p.run), from: p.from, splices: p.cuts.map((d) => round2(d / 1000)), supports: p.sup.map((q) => ({ at: round2(q.d / 1000), on: q.on })), maxSpan: round2(Math.max(0, ...p.sup.slice(1).map((q, i) => q.d - p.sup[i].d)) / 1000) })),
    posts: posts.map((s) => ({ label: s.label, at: s.q.at, under: s.q.under, section: { b: s.sec, h: s.sec }, material: mat.name, height: Math.round(s.l), Ed: s.out.Ed, eta: round2(s.eta), stands: s.out.stands, ...(s.out.floorBeam ? { floorBeam: s.out.floorBeam } : {}) })),
    ties: { count: pairs.length, section: { b: TIE.b, h: TIE.h }, Ed: round2(tieEd), eta: round2(tieEta) },
    stronger: lone.filter((t) => t.check.section.b > rw || t.check.section.h > raf.section.h).map((t) => ({ at: { x: Math.round(t.r.m.b.x), y: Math.round(t.r.m.b.y) }, section: t.check.section, eta: round2(t.check.eta) })),
    struts,
    plateSum: ["G", "S"].reduce((o, k) => ({ ...o, [k]: round2(models.reduce((s, r) => s + r.sup.filter((q) => q.to === "eave").reduce((t, q) => t + q[k], 0), 0)) }), {}),
    wallPlate: { G: round2(plate.G), S: round2(plate.S), Ed: round2(1.35 * plate.G + 1.5 * plate.S) },
    masonry: { fk: cfg.masonry?.fk ?? 2.5, fd: round2(fd) },
    headers: hdr.map((h) => ({ label: h.m.label, opening: h.m.opening, section: h.check.section, material: mat.name, eta: round2(h.check.eta), span: round2(h.L) })),
    trimmers: trim.map((t) => ({ at: { x: Math.round(t.r.m.a.x), y: Math.round(t.r.m.a.y) }, times: t.check.section.b / rw, section: t.check.section, eta: round2(t.check.eta) })),
    supports: sorted.filter((q) => q.on !== "eave"), feet: sorted.filter((q) => q.on === "eave"), maxPoints: sorted.slice(0, cfg.maxPoints ?? 4), fails, unplaced: lost,
  };
}

/** mm from the rafter's foot (a) to where the purlin crosses it in plan, or null. */
function crossAt(m, p) {
  const dx = m.b.x - m.a.x, dy = m.b.y - m.a.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
  const d = ((p.a.x - m.a.x) * p.n.x + (p.a.y - m.a.y) * p.n.y) / (ux * p.n.x + uy * p.n.y);
  if (!(d > -1 && d < L + 1)) return null;
  const at = { x: m.a.x + ux * d, y: m.a.y + uy * d };
  return onSeg(at, p.a, p.b, 5) === null ? null : clamp(d, 0, m.planLength);
}
