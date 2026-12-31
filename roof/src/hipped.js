// A roof of one pitch, or a pitch per eave, over an orthogonal outline with gables, hips and valleys (src/skeleton.js), and
// its timber frame: ridge beams, hip and valley rafters, and on every face the rafters at a clear
// spacing, cut where they meet a hip (hip jacks) or start on a valley (valley jacks).
//
// Config (`polygonRoof` in the frame config):
//   level     the plan level whose roof outline is used (default: the top level)
//   roof      index of the roof on that level (default 0), or
//   outline   [[x, y], ...] the eaves line in plan mm, instead of the plan's roof; with neither, the exterior walls and
//             design.overhang (src/outline.js)
//             edges, pitch and eaves left out come from the plan's roof when it declares its planes, or from its
//             `# @roof edges=… pitch=… eaves=…` where ArchLang has no form for them, as a valley (src/planroof.js)
//   edges     one per outline edge: "eave" | "gable"; or "auto" (the default): the simplest roof form
//   pitch     degrees, one for the whole roof; or a list with one per outline edge (a gable's is ignored,
//             null will do): degrees, or { rise, run } for an exact slope, e.g. to bring two ridges of
//             different span to one height. All eaves stay at one height.
//   ridges    "level": every ridge at the height of the highest; the tool steepens the two eaves of each lower
//             ridge until it gets there (the eaves stay), so that ridges of wings of different width meet
//   eaves     height of the eaves line above the level's floor (mm), for the heights in the report
//   headroom  clear height at the edges of the attic rooms, under the rafters (mm): checked; `pitch: "rooms"` takes the
//             pitch from it (default 1950, one can just stand), with ridgeHeight or eaves given
//   ridgeHeight  the highest ridge above the floor (mm), as the planner gives it: comes first, the eaves follow from it
//   rafter    { width, depth, clear }   hipRafter, valleyRafter, ridgeBeam: { width, depth }
//   minJack   shortest jack rafter kept, along the slope (mm, default 300)
//   design    the preliminary design and roof loads (src/polydesign.js): snow { zone, altitude } or sk, g, ...
//             design.frame "auto" (the default) or "simple": slender purlins on posts, the old way (src/simpleframe.js);
//             "ridge": glulam ridge beams
//   openings  [{ label, kind: "chimney" | "window", at: [x, y], size: [w, h] }] plan rectangles through the
//             roof; besides them the plan's `wall … chimney` rings on the roof's storey, and with
//             chimneysFromColumns its `column`s (a plan that draws its stacks as columns)
//   chimneyClearance  mm round a chimney to the timber (default 50)
//
// Openings: a rafter that crosses one is cut a rafter's width clear of it; a header (Wechsel) at each
// edge across the slope carries the cut pieces onto the nearest whole rafters either side (trimmers).
//
// Not yet: dormers, BTLx, outlines that are not orthogonal, eaves at different heights.

import { completeFromPlan } from "./planroof.js";
import { resolvePlan } from "@chanmeng666/archlang";
import { roofSkeleton } from "./skeleton.js";
import { esc } from "./svg.js";
import { headrooms, pitchForRooms } from "./headroom.js";
import { measureOverhang, outlineFromWalls, OVERHANG } from "./outline.js";
import { designPolygonRoof } from "./polydesign.js";
import { designSimpleFrame } from "./simpleframe.js";
import { frameSummary, loadDelta } from "./delta.js";
import { bearingRect, wallEdges, wallsUnder } from "./walls.js";

const DEF = {
  rafter: { width: 100, depth: 200, clear: 680 },
  hipRafter: { width: 120, depth: 240 },
  valleyRafter: { width: 120, depth: 240 },
  ridgeBeam: { width: 160, depth: 240 },
};
const r0 = (v) => Math.round(v);
const degOf = (t) => Math.round(((Math.atan(t) * 180) / Math.PI) * 100) / 100;
const pitchText = (p) => (Array.isArray(p) ? [...new Set(p.filter((v) => v !== null))].join(" / ") : String(p));
const r1 = (v) => Math.round(v * 10) / 10;

/** Where the line p + t*n (t real) crosses the polygon's boundary: the parameters t, sorted. */
function crossings(poly, p, n) {
  const ts = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    // solve p + t n = a + u (b - a), 0 <= u <= 1
    const dx = b.x - a.x, dy = b.y - a.y, den = n.x * -dy - n.y * -dx;
    if (Math.abs(den) < 1e-12) continue;
    const rx = a.x - p.x, ry = a.y - p.y;
    const t = (rx * -dy - ry * -dx) / den, u = (n.x * ry - n.y * rx) / den;
    if (u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
  }
  return ts.sort((a, b) => a - b);
}

/** The skeleton line a plan point lies on (within 1 mm), or null. */
function lineAt(lines, p) {
  for (const l of lines) {
    const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, L2 = dx * dx + dy * dy;
    const u = ((p.x - l.a.x) * dx + (p.y - l.a.y) * dy) / L2;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    if (Math.hypot(l.a.x + u * dx - p.x, l.a.y + u * dy - p.y) < 1) return l;
  }
  return null;
}


/** [lo, hi] minus the gaps, as the pieces left (each longer than 1 mm). */
function subtractRanges(lo, hi, gaps) {
  let out = [[lo, hi]];
  for (const [g0, g1] of gaps) out = out.flatMap(([a, b]) => (g1 <= a || g0 >= b ? [[a, b]] : [[a, Math.min(b, g0)], [Math.max(a, g1), b]]).filter(([x, y]) => y - x > 1));
  return out;
}

function inPoly(poly, p) {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)) r = !r;
  }
  return r;
}
/** Does the opening's rectangle reach into the face? (a 5 x 5 grid of the rectangle, and the face's corners) */
function overlapsPoly(o, poly) {
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
    if (inPoly(poly, { x: o.x0 + ((o.x1 - o.x0) * i) / 4, y: o.y0 + ((o.y1 - o.y0) * j) / 4 })) return true;
  }
  return poly.some((p) => p.x > o.x0 && p.x < o.x1 && p.y > o.y0 && p.y < o.y1);
}

/** The roof's openings as plan rectangles { label, kind, x0, y0, x1, y1 }: config, the plan's chimneys. */
function collectOpenings(c, plan, levelNo, notes) {
  const cl = c.chimneyClearance ?? 50;
  const out = (c.openings ?? []).map((o, i) => ({
    label: o.label ?? `opening ${i + 1}`, kind: o.kind ?? "window",
    x0: o.at[0] - (o.kind === "chimney" ? cl : 0), y0: o.at[1] - (o.kind === "chimney" ? cl : 0),
    x1: o.at[0] + o.size[0] + (o.kind === "chimney" ? cl : 0), y1: o.at[1] + o.size[1] + (o.kind === "chimney" ? cl : 0),
  }));
  const lv = plan?.levels.find((l) => l.level === levelNo);
  if (lv) {
    for (const w of lv.ir.walls.filter((w2) => w2.category === "chimney")) {
      const t = (w.thickness ?? 0) / 2 + cl;
      out.push({ label: `chimney ${w.id}`, kind: "chimney", x0: Math.min(...w.points.map((q) => q.x)) - t, y0: Math.min(...w.points.map((q) => q.y)) - t, x1: Math.max(...w.points.map((q) => q.x)) + t, y1: Math.max(...w.points.map((q) => q.y)) + t });
    }
    if (c.chimneysFromColumns) {
      for (const [i, k] of lv.ir.elements.filter((e) => e.kind === "column").entries()) {
        const sz = k.size ?? { w: 0, h: 0 };
        out.push({ label: k.id ? `chimney ${k.id}` : `chimney ${i + 1}`, kind: "chimney", x0: k.at.x - cl, y0: k.at.y - cl, x1: k.at.x + sz.w + cl, y1: k.at.y + sz.h + cl });
      }
    }
  }
  if (out.length) notes.push({ code: "I_OPENINGS", message: `${out.length} opening(s) through the roof: ${out.map((o) => o.label).join(", ")}.` });
  return out;
}

/**
 * The simplest roof over an orthogonal outline: every way to make its edges eaves or gables that the
 * skeleton accepts (no two gables side by side), scored by what costs in timber and work: each hip and
 * valley (a heavy rafter, compound cuts, flashing) 10, each ridge 3, each face 1, and 0.2 a m2 of gable
 * wall to build up (width^2 / 4 * tan pitch); ties go to fewer gables. With `level` every form is
 * weighed with its ridges brought to one height (polygonRoof.ridges).
 */
export function simplestEdges(ring, pitch = 45, level = false) {
  const n = ring.length;
  let best = null, tried = 0;
  for (let mask = 0; mask < 1 << n; mask++) {
    let ok = true;
    for (let i = 0; i < n && ok; i++) if (mask & (1 << i) && mask & (1 << ((i + 1) % n))) ok = false;
    if (!ok) continue;
    const kinds = ring.map((_, i) => (mask & (1 << i) ? "gable" : "eave"));
    let sk;
    const tan = Math.tan((pitch * Math.PI) / 180);
    let tans = kinds.map((k) => (k === "gable" ? null : tan));
    try {
      if (level) tans = levelRidges(ring, kinds, tans, tan).tans;
      sk = roofSkeleton(ring, kinds, level ? tans.map((t) => (t === null ? 1 : tan / t)) : undefined);
    } catch { continue; }
    tried++;
    const cnt = (k) => sk.lines.filter((l) => l.kind === k).length;
    const hv = cnt("hip") + cnt("valley"), ridges = cnt("ridge");
    // the gable walls' triangles, m2: width^2 / 4 * tan pitch
    const gableArea = kinds.reduce((a, k, i) => (k === "gable" ? a + (Math.hypot(ring[(i + 1) % n].x - ring[i].x, ring[(i + 1) % n].y - ring[i].y) / 1000) ** 2 / 4 * tan : a), 0);
    const gables = kinds.filter((k) => k === "gable").length;
    const score = [Math.round((10 * hv + 3 * ridges + sk.faces.length + 0.2 * gableArea) * 100) / 100, gables];
    if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) {
      best = { edges: kinds, score, why: `${cnt("hip")} hip(s), ${cnt("valley")} valley(s), ${ridges} ridge(s), ${sk.faces.length} face(s), ${gables} gable(s), ${Math.round(gableArea)} m2 gable wall` };
    }
  }
  if (!best) throw new Error("polygonRoof.edges \"auto\": no roof form fits this outline.");
  return { ...best, tried };
}

/**
 * The slopes that bring every ridge to the height of the highest: a ridge between two parallel eaves D
 * apart is at D / 2 * tan, so its two eaves get tan = rise / (D / 2). Returns the changed tangents.
 */
function levelRidges(ring, edges, tans, tan) {
  const sk = roofSkeleton(ring, edges, tans.map((t) => (t === null ? 1 : tan / t)));
  const ridges = sk.lines.filter((l) => l.kind === "ridge" && l.faces.length > 1);
  const rise = Math.max(0, ...ridges.map((l) => l.a.run * tan));
  const out = [...tans], set = new Map();
  for (const l of ridges) {
    const on = l.faces.map((i) => sk.edges[i]), e = on[0], f = on.find((q) => q.n.x * e.n.x + q.n.y * e.n.y < -0.5);
    if (!f) continue;
    const D = Math.abs((f.a.x - e.a.x) * e.n.x + (f.a.y - e.a.y) * e.n.y);
    const t = Math.abs(l.a.run * tan - rise) < 0.5 ? null : rise / (D / 2); // null: at the top already
    for (const q of on) {
      if (set.has(q.i) && set.get(q.i) !== t) throw new Error(`polygonRoof.ridges "level": eave ${q.i} carries two ridges of different height; give a pitch per edge instead.`);
      set.set(q.i, t);
      if (t !== null) out[q.i] = t;
    }
  }
  return { tans: out, rise };
}

/**
 * Lay out the roof and its frame.
 *
 * @param {string} source the .arch source
 * @param {object} config the frame config; its `polygonRoof` block (see the head of this file)
 * @param {{world?: object}} [opts]
 */
export function planPolygonRoof(source, config, opts = {}) {
  const own = config.polygonRoof, roof = own.outline || !source ? null : drawnRoof(source, own, opts);
  if (!roof) return framePolygonRoof(source, config, opts);
  const { c, notes } = completeFromPlan(own, roof, source), frame = framePolygonRoof(source, { ...config, polygonRoof: c }, opts);
  frame.notes.unshift(...notes);
  return frame;
}

/** The roof element the outline is taken from, or null; a plan that does not compile is reported where the outline is read. */
function drawnRoof(source, c, opts) {
  const { levels } = resolvePlan(source, { world: opts.world });
  const level = c.level === undefined ? levels?.at(-1) : levels?.find((l) => l.level === c.level);
  return level?.ir?.elements.filter((e) => e.kind === "roof")[c.roof ?? 0] ?? null;
}

/** planPolygonRoof() with the config block already completed from the plan. */
function framePolygonRoof(source, config, opts) {
  let c = config.polygonRoof;
  if (c.headroom !== undefined && !(Number.isFinite(c.headroom) && c.headroom > 0)) throw new Error("polygonRoof.headroom: the clear height at the edges of the attic rooms, mm.");
  if (c.pitch === "rooms" || c.pitch === undefined) return pitchFromRooms(source, config, opts);
  const rafter = { ...DEF.rafter, ...c.rafter }, hipR = { ...DEF.hipRafter, ...c.hipRafter };
  const valR = { ...DEF.valleyRafter, ...c.valleyRafter }, ridgeB = { ...DEF.ridgeBeam, ...c.ridgeBeam };
  if (c.ridges !== undefined && c.ridges !== "level") throw new Error('polygonRoof.ridges: only "level" (every ridge as high as the highest), or leave it out.');
  const listed = Array.isArray(c.pitch), perEdge = listed || c.ridges === "level";
  const okPitch = (p) => p > 0 && p < 75;
  if (!listed && !okPitch(c.pitch)) throw new Error("polygonRoof.pitch must be the roof pitch in degrees (0 < pitch < 75), a list with one per outline edge, or 'rooms'.");
  const notes = [];

  const { ring, levelNo, fromWall } = eavesRing(source, c, opts);
  if (fromWall) notes.push({ code: "I_OUTLINE_WALLS", message: `no roof drawn on level ${levelNo} and no polygonRoof.outline: the outline is wall ${fromWall}'s outer face and ${c.design?.overhang ?? OVERHANG} mm of overhang all round${c.design?.overhang === undefined ? " (ASSUMED, design.overhang)" : ""}.` });
  let edges = c.edges;
  if (listed && !Array.isArray(edges)) throw new Error('polygonRoof.pitch as a list needs polygonRoof.edges as a list too, not "auto".');
  if (edges === "auto" || edges === undefined) {
    const pick = simplestEdges(ring, c.pitch, c.ridges === "level");
    edges = pick.edges;
    notes.push({ code: "I_EDGES_AUTO", message: `edges "auto": ${pick.tried} valid roof forms tried, the simplest taken: ${edges.join(", ")} (${pick.why}).` });
  }
  if (!Array.isArray(edges) || edges.length !== ring.length) {
    throw new Error(`polygonRoof.edges must name every outline edge (${ring.length}): "eave" or "gable", edge i from point i to point i+1; or "auto".`);
  }
  if (listed && c.pitch.length !== ring.length) throw new Error(`polygonRoof.pitch as a list needs one entry per outline edge (${ring.length}), got ${c.pitch.length}.`);
  let tans = ring.map((_, i) => {
    const p = listed ? c.pitch[i] : c.pitch;
    if (edges[i] !== "eave") return null;
    const t = p && typeof p === "object" ? p.rise / p.run : typeof p === "number" ? Math.tan((p * Math.PI) / 180) : NaN;
    if (!okPitch((Math.atan(t) * 180) / Math.PI)) throw new Error(`polygonRoof.pitch: edge ${i} is an eave and needs a pitch in degrees (0 < pitch < 75) or { rise, run }.`);
    return t;
  });
  if (c.ridges === "level") {
    if (ring.length !== roofSkeleton(ring, edges).edges.length) throw new Error('polygonRoof.ridges "level": drop the points in line with their neighbours from the outline.');
    const lv = levelRidges(ring, edges, tans, tans.find((t) => t !== null)), was = tans;
    tans = lv.tans;
    const up = tans.flatMap((t, i) => (t !== was[i] ? [`${i}: ${degOf(was[i])} -> ${degOf(t)}`] : []));
    if (up.some((_, k) => !okPitch(Number(up[k].split("-> ")[1])))) throw new Error(`polygonRoof.ridges "level" needs a pitch of 75 degrees or more (edge ${up.join(", ")}).`);
    notes.push({ code: "I_RIDGES_LEVEL", message: up.length ? `ridges "level": all ${Math.round(lv.rise)} mm above the eaves; the pitch of edge ${up.join(", ")} deg.` : `ridges "level": they are at one height already.` });
  }
  // the reference pitch the run is measured in: the first eave's
  const tan = tans.find((t) => t !== null) ?? Math.tan((c.pitch * Math.PI) / 180);
  const sk = roofSkeleton(ring, edges, perEdge ? tans.map((t) => (t === null ? 1 : tan / t)) : undefined);
  const resolved = source ? resolvePlan(source, { world: opts.world }) : null;
  const planOk = resolved && !resolved.diagnostics.some((d) => d.severity === "error") ? resolved : null;
  // the overhang: as given, else measured from the outline to the walls
  const ownIr = planOk?.levels.find((l) => l.level === levelNo)?.ir, seen = c.design && ownIr && !fromWall ? measureOverhang(ring, edges, ownIr) : null;
  if (seen) {
    const given = c.design.overhang, uneven = seen.max - seen.min > 50 ? ` (from ${seen.min} to ${seen.max} mm along the eaves; the design takes one)` : "";
    if (given === undefined) {
      c = { ...c, design: { ...c.design, overhang: seen.overhang } };
      notes.push({ code: "I_OVERHANG", message: `overhang at the eaves ${seen.overhang} mm, measured from the outline to the outer face of the walls${uneven}.` });
    } else if (given < seen.min - 50 || given > seen.max + 50) notes.push({ code: "W_OVERHANG", message: `design.overhang ${given} mm, but the outline lies ${seen.overhang} mm outside the walls${uneven}.` });
  }
  const openings = collectOpenings(c, planOk, levelNo, notes);
  const levelNameOf = resolved?.levels.find((l) => l.level === levelNo)?.name;
  const ridgeRuns = sk.lines.filter((l) => l.kind === "ridge").map((l) => Math.max(l.a.run, l.b.run)), rise = Math.max(0, ...sk.lines.map((l) => Math.max(l.a.run, l.b.run))) * tan;
  if (c.ridgeHeight !== undefined && !(Number.isFinite(c.ridgeHeight) && c.ridgeHeight > 0)) throw new Error("polygonRoof.ridgeHeight: the highest ridge above the level's floor, mm.");
  // the planner's ridge height comes first: the eaves follow from it, whatever `eaves` says
  const eaves = c.ridgeHeight !== undefined ? r0(c.ridgeHeight - rise) : c.eaves ?? 0;
  const datum = c.eaves || c.ridgeHeight !== undefined ? "floor" : "eaves";
  const m2 = (v) => `${v < 0 ? "-" : "+"}${(Math.abs(v) / 1000).toFixed(2)}`;
  if (c.ridgeHeight !== undefined && c.eaves !== undefined && Math.abs(eaves - c.eaves) > 50) notes.push({ code: "W_RIDGE_HEIGHT", message: `polygonRoof.ridgeHeight ${m2(c.ridgeHeight)} m comes first: the eaves line is at ${m2(eaves)} m, not at ${m2(c.eaves)} m as polygonRoof.eaves says (with that the ridge would be at ${m2(c.eaves + rise)} m). Pitch, outline (overhang) or eaves are off.` });
  if (datum === "floor") notes.push({ code: "I_HEIGHTS", message: `above the floor: eaves line ${m2(eaves)} m${c.ridgeHeight !== undefined ? " (from ridgeHeight)" : ""}, ${[...new Set(ridgeRuns.map((q) => m2(eaves + q * tan)))].map((q) => `ridge ${q} m`).join(", ")}.` });
  const z = (run) => eaves + run * tan;

  const members = [];
  // ridge beams, hips and valleys
  for (const [i, l] of sk.lines.entries()) {
    const plan = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y), rise = Math.abs(l.b.run - l.a.run) * tan;
    const sec = l.kind === "ridge" ? ridgeB : l.kind === "hip" ? hipR : valR;
    members.push({
      kind: l.kind === "ridge" ? "ridge beam" : l.kind === "hip" ? "hip rafter" : "valley rafter",
      label: `${l.kind === "ridge" ? "F" : l.kind === "hip" ? "G" : "K"}${i + 1}`,
      a: { x: r1(l.a.x), y: r1(l.a.y), z: r0(z(l.a.run)) }, b: { x: r1(l.b.x), y: r1(l.b.y), z: r0(z(l.b.run)) },
      planLength: r0(plan), length: r0(Math.hypot(plan, rise)), width: sec.width, depth: sec.depth,
    });
  }
  // rafters on every eave face, at the clear spacing along its eave
  const step = rafter.width + rafter.clear;
  let skipped = 0, nHeader = 0;
  // the simple frame: headers doubled, and the rafters of faces that meet in a ridge opposite each other (collar ties)
  const simpleFrame = !!c.design && c.design.frame !== "ridge", // left out or "auto": the old way
     hw = simpleFrame ? 2 * rafter.width : rafter.width;
  const phase = {};
  if (simpleFrame) for (const f of sk.faces) {
    const e = sk.edges[f.edge], ax = Math.abs(e.dir.x) > 0.5 ? "x" : "y", gs = f.poly.map((p) => p[ax]);
    const g0 = Math.min(...gs), len = Math.max(...gs) - g0, span = len - rafter.width;
    if (span < 0 || len <= (phase[ax]?.len ?? 0)) continue;
    phase[ax] = { len, at: g0 + rafter.width / 2 + (span - Math.floor(span / step) * step) / 2 };
  }
  const TOL = 2;
  for (const f of sk.faces) {
    const e = sk.edges[f.edge];
    // this face's own slope: t below is the plan distance up from its eave
    const tanF = tan / e.speed, cos = Math.cos(Math.atan(tanF)), z = (t) => eaves + t * tanF;
    const pitchF = perEdge ? { pitch: degOf(tanF) } : {};
    const sOf = (p) => (p.x - e.a.x) * e.dir.x + (p.y - e.a.y) * e.dir.y;
    const tOf = (p) => (p.x - e.a.x) * e.n.x + (p.y - e.a.y) * e.n.y;
    const at = (s2, t2) => ({ x: e.a.x + e.dir.x * s2 + e.n.x * t2, y: e.a.y + e.dir.y * s2 + e.n.y * t2 });
    const ss = f.poly.map(sOf), s0 = Math.min(...ss), s1 = Math.max(...ss);
    // the openings on this face, in its s (along the eave) / t (up the slope) frame
    const ops = openings.filter((o) => overlapsPoly(o, f.poly)).map((o) => {
      const cs = [[o.x0, o.y0], [o.x1, o.y0], [o.x1, o.y1], [o.x0, o.y1]].map(([x, y]) => ({ s: sOf({ x, y }), t: tOf({ x, y }) }));
      return { o, s0: Math.min(...cs.map((q) => q.s)), s1: Math.max(...cs.map((q) => q.s)), t0: Math.min(...cs.map((q) => q.t)), t1: Math.max(...cs.map((q) => q.t)), cut: [], whole: [] };
    });
    const span = s1 - s0 - rafter.width;
    if (span < 0) continue;
    let n = Math.floor(span / step) + 1;
    let first = s0 + rafter.width / 2 + (span - (n - 1) * step) / 2;
    if (simpleFrame) {
      const ax = Math.abs(e.dir.x) > 0.5 ? "x" : "y", s = (phase[ax].at - e.a[ax]) * e.dir[ax], lo = s0 + rafter.width / 2;
      first = s + Math.ceil((lo - s) / step - 1e-6) * step;
      n = Math.floor((s1 - rafter.width / 2 - first) / step + 1e-6) + 1;
    }
    for (let k = 0; k < n; k++) {
      const s = first + k * step;
      const p = { x: e.a.x + e.dir.x * s, y: e.a.y + e.dir.y * s };
      const ts = crossings(f.poly, p, e.n);
      if (ts.length < 2) continue;
      const t0 = Math.max(0, ts[0]), t1 = ts.at(-1);
      // a jack shorter than minJack (default 300 mm along the slope) is left out: the hip or valley
      // rafter carries the boarding there
      if ((t1 - t0) / cos < (c.minJack ?? 300)) { skipped++; continue; }
      const a = { x: p.x + e.n.x * t0, y: p.y + e.n.y * t0 }, b = { x: p.x + e.n.x * t1, y: p.y + e.n.y * t1 };
      const bottom = t0 < 1 ? "eave" : lineAt(sk.lines, a)?.kind ?? "?";
      const top = lineAt(sk.lines, b)?.kind ?? "gable";
      const kind = bottom === "valley" ? (top === "hip" ? "cripple jack" : "valley jack") : top === "hip" ? "hip jack" : "rafter";
      // the openings it crosses: cut a rafter's width clear of each
      const hit = ops.filter((q) => Math.min(s + rafter.width / 2, q.s1) - Math.max(s - rafter.width / 2, q.s0) > TOL && q.t1 > t0 + TOL && q.t0 < t1 - TOL);
      const gaps = hit.map((q) => [q.t0 - hw, q.t1 + hw]);
      const pieces = subtractRanges(t0, t1, gaps);
      for (const q of ops) if (!hit.includes(q)) q.whole.push({ s, t0, t1 });
      for (const q of hit) q.cut.push({ s, t0, t1 });
      for (const [u0, u1] of pieces) {
        if (hit.length && (u1 - u0) / cos < (c.minJack ?? 300)) { skipped++; continue; }
        const pa = { x: p.x + e.n.x * u0, y: p.y + e.n.y * u0 }, pb = { x: p.x + e.n.x * u1, y: p.y + e.n.y * u1 };
        const hLo = u0 > t0 + 1 ? hit.find((q) => Math.abs(q.t1 + hw - u0) < 1) : null;
        const hHi = u1 < t1 - 1 ? hit.find((q) => Math.abs(q.t0 - hw - u1) < 1) : null;
        members.push({
          kind: hit.length ? `${kind}, cut` : kind, face: f.edge, top: hHi ? "header" : top, bottom: hLo ? "header" : bottom,
          ...(hLo ? { headerLow: hLo.o.label } : {}), ...(hHi ? { headerHigh: hHi.o.label } : {}),
          _s: s, _f: f.edge,
          a: { x: r1(pa.x), y: r1(pa.y), z: r0(z(u0)) }, b: { x: r1(pb.x), y: r1(pb.y), z: r0(z(u1)) },
          planLength: r0(u1 - u0), length: r0((u1 - u0) / cos), width: rafter.width, depth: rafter.depth, ...pitchF,
        });
      }
    }
    // headers: at each edge of an opening the cut pieces end on, between the whole rafters either side
    for (const q of ops.filter((q2) => q2.cut.length)) {
      const lo = q.whole.filter((w) => w.s + rafter.width / 2 <= q.s0 + TOL).sort((x2, y2) => y2.s - x2.s)[0];
      const hi = q.whole.filter((w) => w.s - rafter.width / 2 >= q.s1 - TOL).sort((x2, y2) => x2.s - y2.s)[0];
      if (!lo || !hi) { notes.push({ code: "W_NO_RAFTER_BESIDE", message: `${q.o.label}: no whole rafter on one side on face ${f.edge}; no headers.` }); continue; }
      for (const [edge, th] of [["low", q.t0 - hw / 2], ["high", q.t1 + hw / 2]]) {
        const ends = members.filter((m) => m._f === f.edge && (edge === "low" ? m.headerHigh : m.headerLow) === q.o.label);
        if (!ends.length) continue; // the opening runs out past the rafters' end (a ridge, a hip): no header there
        const off = th < Math.max(lo.t0, hi.t0) || th > Math.min(lo.t1, hi.t1);
        // a stub with no room for its header is left out: the boarding spans it
        if (off && simpleFrame && ends.every((m) => m.length < 800)) { for (const m of ends) members.splice(members.indexOf(m), 1); skipped += ends.length; continue; }
        if (off) { notes.push({ code: "W_HEADER_OFF_TRIMMER", message: `${q.o.label}: the ${edge} header is past a trimmer's end on face ${f.edge}.` }); continue; }
        const ha = at(lo.s + rafter.width / 2, th), hb = at(hi.s - rafter.width / 2, th);
        nHeader++;
        members.push({
          kind: "header", label: `W${nHeader}`, opening: q.o.label, face: f.edge, edge, trimmers: [lo.s, hi.s], _f: f.edge, _t: th,
          a: { x: r1(ha.x), y: r1(ha.y), z: r0(z(th)) }, b: { x: r1(hb.x), y: r1(hb.y), z: r0(z(th)) },
          planLength: r0(hi.s - lo.s - rafter.width), length: r0(hi.s - lo.s - rafter.width), width: hw, depth: rafter.depth,
        });
        for (const m of members.filter((m2) => m2._f === f.edge && (m2._s === lo.s || m2._s === hi.s) && !m2.kind.endsWith("cut"))) m.trimmer = true;
      }
      notes.push({ code: q.o.kind === "chimney" ? "N_CHIMNEY_TRIMMED" : "N_OPENING_TRIMMED", message: `${q.o.label}: cuts ${q.cut.length} rafter(s) on face ${f.edge}; headers onto the trimmers either side.` });
    }
  }
  for (const m of members) { delete m._s; delete m._f; delete m._t; }
  notes.push({ code: "I_POLYGON_ROOF", message: `${sk.faces.length} roof faces, ${sk.lines.filter((l) => l.kind === "ridge").length} ridge(s), ${sk.lines.filter((l) => l.kind === "hip").length} hip(s), ${sk.lines.filter((l) => l.kind === "valley").length} valley(s), ${sk.gables.length} gable(s); pitch ${pitchText(perEdge ? [...new Set(tans.filter((t) => t !== null).map(degOf))] : c.pitch)} deg.` });
  if (skipped) notes.push({ code: "I_SHORT_JACKS", message: `${skipped} jack(s) shorter than ${c.minJack ?? 300} mm along the slope left out (polygonRoof.minJack).` });
  if (datum === "eaves") notes.push({ code: "W_NO_EAVES_HEIGHT", message: "neither polygonRoof.eaves nor ridgeHeight given: heights are above the eaves line." });

  const frame = {
    type: "polygon", level: levelNo, pitch: perEdge ? tans.map((t) => (t === null ? null : degOf(t))) : c.pitch, eaves, datum, ...(levelNameOf ? { levelName: levelNameOf } : {}),
    outline: ring.map((p) => ({ x: p.x, y: p.y })),
    edges: sk.edges.map((e) => ({ from: e.a, to: e.b, kind: e.kind })),
    faces: sk.faces.map((f) => ({ eave: f.edge, ...(perEdge ? { pitch: degOf(tan / sk.edges[f.edge].speed) } : {}), poly: f.poly.map((p) => ({ x: p.x, y: p.y, z: r0(z(p.run)) })) })),
    gables: sk.gables.map((g) => ({ edge: g.edge, poly: g.poly.map((p) => ({ x: p.x, y: p.y, z: r0(z(p.run)) })) })),
    lines: sk.lines.map((l) => ({ kind: l.kind, a: { x: l.a.x, y: l.a.y, z: r0(z(l.a.run)) }, b: { x: l.b.x, y: l.b.y, z: r0(z(l.b.run)) } })),
    openings: openings.map((o) => ({ label: o.label, kind: o.kind, x0: o.x0, y0: o.y0, x1: o.x1, y1: o.y1 })),
    walls: wallsUnder(planOk, levelNo),
    members, notes,
  };
  if (c.design) {
    if (c.design.frame !== undefined && !["auto", "simple", "ridge"].includes(c.design.frame)) throw new Error('polygonRoof.design.frame: "auto" (the default) or "simple": purlins on posts; "ridge": glulam ridge beams.');
    const simple = simpleFrame;
    const d = (simple ? designSimpleFrame : designPolygonRoof)(frame, c.design, c, planOk);
    frame.design = d;
    notes.push({ code: "I_DESIGN", message: `preliminary design: sk ${d.sk.toFixed(2)} kN/m2${c.design.snow ? ` (zone ${c.design.snow.zone ?? "3"}, ${c.design.snow.altitude} m)` : ""}, snow on the roof ${d.s.toFixed(2)} kN/m2 (mu1 ${d.mu1.toFixed(2)}), g ${d.g.toFixed(2)} kN/m2 of roof; roof ${d.areaSurface} m2, G ${d.totals.G} kN, S ${d.totals.S} kN; rafters ${d.rafters.section.b}/${d.rafters.section.h} ${d.rafters.material} (${d.rafters.eta.toFixed(2)}), ${[...d.hipsValleys, ...d.ridgeBeams, ...(d.purlins ?? [])].map((x) => `${x.label} ${x.section.b}/${x.section.h} (${x.eta.toFixed(2)})`).join(", ")}. Not a structural proof.` });
    notes.push({ code: "I_MAX_POINTS", message: `largest point loads: ${d.maxPoints.map((q) => `${q.under} ${q.on} (${q.at.x}, ${q.at.y}) ${q.Ed} kN`).join("; ")}.` });
    for (const q of d.supports.filter((q) => q.warning)) notes.push({ code: "W_SUPPORT_NO_WALL", message: `${q.under} at (${q.at.x}, ${q.at.y}), ${q.Ed} kN: ${q.below.map((b) => `L${b.level} ${b.wall ?? "none"}`).join(", ")}: ${q.warning}.` });
    for (const q of d.supports.filter((q) => q.etaBearing > 1)) notes.push({ code: "W_MASONRY_BEARING", message: `${q.under} at (${q.at.x}, ${q.at.y}): bearing ${q.bearing} N/mm2 over fd ${d.masonry.fd}: a bearing plate or padstone.` });
    if (simple) {
      notes.push({ code: "I_SIMPLE_FRAME", message: `purlin roof on standing posts: ${d.purlins.length} purlins (${d.purlins.map((p) => `${p.label} ${p.from}, spans to ${p.maxSpan} m`).join("; ")}), ${d.posts.length} posts, ${d.ties.count} collar ties on the rafter pairs (tension to ${d.ties.Ed} kN each), ${d.struts} struts; no ridge beam. The ties' nailing and the struts are not designed.` });
      for (const q of d.passages) {
        notes.push({ code: "I_PASSAGE", message: `drive-through between ${q.gates.join(" and ")}, ${q.width} mm wide: no post in it${q.beside ? ", the purlins and their posts stand along its sides" : ""}; ${q.clear === undefined ? "its height is not checked (no eaves height)" : `at least ${q.clear} mm clear under the purlins`}.` });
        if (q.blocked) notes.push({ code: "W_PASSAGE", message: `the drive-through between ${q.gates.join(" and ")}: ${q.blocked}.` });
      }
      const ground = d.posts.filter((p) => p.stands === "ground");
      if (ground.length) notes.push({ code: "I_POST_ON_GROUND", message: `${ground.map((p) => `${p.label} ${p.Ed} kN`).join(", ")}: on the ground floor; each needs a footing, not designed.` });
      const floor = d.posts.filter((p) => p.stands === "floor");
      if (floor.length) notes.push({ code: "I_POST_ON_FLOOR", message: `${floor.map((p) => `${p.label} ${p.Ed} kN${p.floorBeam ? ` (beam ${(p.floorBeam.span / 1000).toFixed(1)} m${p.floorBeam.partitions.length ? `, over ${p.floorBeam.partitions.map((w) => w.wall).join(", ")}` : ""})` : ""}`).join(", ")}: on the attic floor beams, which run with the rafters from bearing wall to bearing wall; the beams are not checked, nor whether a light partition under them (named) carries.` });
      if (d.stronger.length) notes.push({ code: "I_RAFTER_UNTIED", message: `${d.stronger.length} rafter(s) with no rafter opposite to tie to (at a valley, hip or chimney): their own stronger section, up to ${d.stronger.map((q) => q.section).sort((p, q) => q.b * q.h - p.b * p.h).map((q) => `${q.b}/${q.h}`)[0]}.` });
      const cut = d.purlins.filter((p) => p.splices.length);
      if (cut.length) notes.push({ code: "I_PURLIN_SPLICE", message: `${cut.map((p) => `${p.label} at ${p.splices.join(", ")} m`).join("; ")}: spliced over a post or wall (halved joint on a bolster), reckoned as no bending through the joint.` });
      const lifts = d.feet.filter((q) => q.Ed < 0);
      if (lifts.length) notes.push({ code: "I_FOOT_LIFTS", message: `${lifts.map((q) => `${q.under} ${q.Ed} kN`).join(", ")}: the foot lifts, as the timber is reckoned free past its last post; tie it to the wall plate.` });
      const out = d.posts.filter((p) => p.stands === "outside");
      if (out.length) notes.push({ code: "I_POST_OUTSIDE", message: `${out.map((p) => `${p.label} ${p.Ed} kN`).join(", ")}: under the overhang outside the house (balcony); what carries it is not checked.` });
    }
    // always both ways: the same roof framed the other way too, its sections and the difference of the load points
    if (!opts.oneWay) {
      let o = null;
      try { o = framePolygonRoof(source, { ...config, polygonRoof: { ...c, design: { ...c.design, frame: simple ? "ridge" : "simple" } } }, { ...opts, oneWay: true }).design; }
      catch (err) { notes.push({ code: "I_NO_DELTA", message: `the other way of framing (${simple ? "ridge beams" : "purlins on posts"}) could not be reckoned, so no difference of the load points: ${err.message}` }); }
      if (o) {
        const [old, modern] = simple ? [d, o] : [o, d];
        const t = (d.delta = { ...loadDelta(frame, old, modern, c.design.overhang), frames: { old: frameSummary(old), modern: frameSummary(modern) } });
        const sign = (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`, one = (g) => `${g.old.toFixed(1)} / ${g.modern.toFixed(1)} kN (${sign(g.delta)})`;
        const fails = [["old", old], ["modern", modern]].filter(([, q]) => q !== d && q.fails.length).map(([k, q]) => ` The ${k} frame has no standard section for ${q.fails.join(", ")}.`).join("");
        notes.push({ code: "I_LOAD_DELTA", message: `purlins on posts / glulam ridge beams (difference): largest point ${one(t.max)}; ${t.count.old} / ${t.count.modern} points; ${t.groups.map((g) => `${g.where} ${one(g)}`).join("; ")}; all ${one(t.sum)}.${fails}` });
      }
    }
    if (d.fails.length) notes.push({ code: "W_DESIGN_FAILS", message: `no standard section passes for ${d.fails.join(", ")}: ${simple ? "closer posts (polygonRoof.design.postSpacing)" : "a post under the ridge beam (polygonRoof.design.posts)"} or a bigger section.` });
  } else {
    notes.push({ code: "W_NO_DESIGN", message: "No preliminary design: give polygonRoof.design (snow { zone, altitude } or sk, g); the sections are as given in the config." });
  }
  // can one stand at the edges of the attic rooms?
  const own = planOk?.levels.find((l) => l.level === levelNo);
  if (own && datum === "floor") {
    const depth = frame.design?.rafters.section.h ?? rafter.depth, rooms = headrooms(frame, own.ir, depth), m = (v) => `${(v / 1000).toFixed(2)} m`;
    if (rooms.length) {
      frame.headroom = rooms.map(({ room, clear, at }) => ({ room, clear, at }));
      notes.push({ code: "I_HEADROOM", message: `clear height at the lowest edge of the attic rooms, floor to the underside of the ${depth} mm rafters (no lining or ceiling): ${rooms.map((r) => `${r.room} ${m(r.clear)}`).join(", ")}.` });
      const low = c.headroom ? rooms.filter((r) => r.clear < c.headroom - 60) : [];
      if (low.length) notes.push({ code: "W_HEADROOM", message: `${low.map((r) => `${r.room} ${m(r.clear)}`).join(", ")} at the edge, less than polygonRoof.headroom ${m(c.headroom)}.` });
    }
  }
  return frame;
}

/** The eaves outline: the config's, else the roof drawn in the plan, else the exterior walls and the overhang. */
function eavesRing(source, c, opts) {
  if (c.outline) return { ring: c.outline.map(([x, y]) => ({ x, y })), levelNo: c.level };
  const { levels, diagnostics } = resolvePlan(source, { world: opts.world });
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length) throw new Error("The plan does not compile: " + errors.map((e) => e.message).join("; "));
  const level = c.level === undefined ? levels.at(-1) : levels.find((l) => l.level === c.level);
  if (!level) throw new Error(`The plan has no level ${c.level}.`);
  const roofs = level.ir.elements.filter((e) => e.kind === "roof"), roof = roofs[c.roof ?? 0];
  if (roof) return { ring: roof.ring.map((p) => ({ x: p.x, y: p.y })), levelNo: level.level };
  const walls = c.roof ? null : outlineFromWalls(level.ir, c.design?.overhang ?? OVERHANG);
  if (!walls) throw new Error(`Level ${level.level} has no roof${c.roof ? ` ${c.roof}` : " and no closed exterior wall"}; give polygonRoof.outline or write \`roof polygon …\` in the plan.`);
  return { ring: walls.ring, levelNo: level.level, fromWall: walls.wall };
}

/** `pitch: "rooms"`, also without a pitch: the roof is as steep as the attic rooms need it, so that one can just stand at their edges. */
function pitchFromRooms(source, config, opts) {
  const c = config.polygonRoof, headroom = c.headroom ?? 1950;
  if (c.ridges === "level") throw new Error('polygonRoof.pitch "rooms" gives every eave one pitch: leave out ridges "level".');
  if (!(c.eaves !== undefined || c.ridgeHeight !== undefined)) throw new Error('polygonRoof.pitch "rooms" (also when pitch is left out) needs a height to start from: ridgeHeight or eaves; or give the pitch in degrees.');
  const plan = source ? resolvePlan(source, { world: opts.world }) : null;
  const bad = plan?.diagnostics.filter((d) => d.severity === "error") ?? [];
  if (bad.length) throw new Error("The plan does not compile: " + bad.map((e) => e.message).join("; "));
  const { design: _design, ...bare } = c, { ring, levelNo } = eavesRing(source, c, opts);
  const probe = framePolygonRoof(source, { ...config, polygonRoof: { ...bare, outline: ring.map((p) => [p.x, p.y]), level: levelNo, pitch: 45, eaves: 0, ridgeHeight: undefined } }, opts);
  const ir = plan?.levels.find((l) => l.level === probe.level)?.ir;
  let depth = c.rafter?.depth ?? 160, frame, pitch;
  for (let i = 0; i < 4; i++) { // the pitch depends a little on the rafters' depth, and that on the pitch
    pitch = ir ? pitchForRooms(probe, ir, { headroom, depth, eaves: c.ridgeHeight === undefined ? c.eaves : undefined, ridgeHeight: c.ridgeHeight }) : null;
    if (pitch === null) throw new Error('polygonRoof.pitch "rooms": the storey under the roof has no habitable room (room … uses bedroom, living, …).');
    if (pitch.none) throw new Error(`polygonRoof.pitch "rooms": no pitch from 20 to 70 degrees leaves ${headroom} mm at the edges of the attic rooms (${pitch.low} mm at 20, ${pitch.high} mm at 70 degrees); check ridgeHeight, eaves and headroom.`);
    frame = framePolygonRoof(source, { ...config, polygonRoof: { ...c, edges: probe.edges.map((e) => e.kind), pitch } }, opts);
    const d = frame.design?.rafters.section.h;
    if (!d || d === depth) break;
    depth = d;
  }
  const low = (frame.headroom ?? []).reduce((a, r) => (!a || r.clear < a.clear ? r : a), null);
  frame.notes.unshift({ code: "I_PITCH_ROOMS", message: `pitch "rooms": ${pitch} deg, so that one can just stand at the edge of ${low?.room ?? "the attic rooms"}: ${low ? (low.clear / 1000).toFixed(2) : "?"} m for ${(headroom / 1000).toFixed(2)} m${c.headroom ? "" : " (ASSUMED, polygonRoof.headroom)"}, with ${c.ridgeHeight !== undefined ? `the ridge at ${(c.ridgeHeight / 1000).toFixed(2)} m` : `the eaves line at ${(c.eaves / 1000).toFixed(2)} m`}.` });
  return frame;
}

/** The cut list: members grouped by kind, section and length (to 10 mm). */
export function polygonCutList(frame) {
  const rows = new Map();
  for (const m of frame.members) {
    const len = Math.ceil(m.length / 10) * 10;
    const key = `${m.kind}|${m.width}x${m.depth}|${len}`;
    const r = rows.get(key) ?? { kind: m.kind, section: `${m.width}/${m.depth}`, length: len, count: 0 };
    r.count++;
    rows.set(key, r);
  }
  const order = ["ridge beam", "purlin", "post", "collar tie", "strut", "hip rafter", "valley rafter", "rafter", "hip jack", "valley jack", "cripple jack", "header"];
  const base = (k) => k.replace(", cut", "");
  return [...rows.values()].sort((a, b) => order.indexOf(base(a.kind)) - order.indexOf(base(b.kind)) || b.length - a.length);
}

export function polygonCutListCsv(frame) {
  const rows = polygonCutList(frame);
  return "kind,section,length_mm,count,total_m\n" + rows.map((r) => `${r.kind},${r.section},${r.length},${r.count},${((r.length * r.count) / 1000).toFixed(2)}`).join("\n") + "\n";
}

/** Framing plan of the polygon roof (plan view, y down). */
export function polygonRoofSvg(frame, o = {}) {
  const scale = o.scale ?? 50, k = 1 / scale; // mm on paper per mm in plan
  const pts = frame.outline;
  const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
  const pad = 25, legend = frame.design ? 56 : 46;
  const W = (maxX - minX) * k + 2 * pad, H = (maxY - minY) * k + 2 * pad + legend;
  const X = (x) => ((x - minX) * k + pad).toFixed(2), Y = (y) => ((y - minY) * k + pad).toFixed(2);
  const poly = (ps) => ps.map((p) => `${X(p.x)},${Y(p.y)}`).join(" ");
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(1)}mm" height="${H.toFixed(1)}mm" viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" font-family="sans-serif">`);
  out.push(`<rect width="100%" height="100%" fill="white"/>`);
  const shades = ["#f3efe6", "#e9e3d6", "#efe9dc", "#e4ddcc"];
  frame.faces.forEach((f, i) => out.push(`<polygon points="${poly(f.poly)}" fill="${shades[i % shades.length]}" stroke="none"/>`));
  for (const m of frame.members.filter((m) => !["ridge beam", "hip rafter", "valley rafter", "purlin", "post", "collar tie", "strut"].includes(m.kind))) {
    out.push(`<line x1="${X(m.a.x)}" y1="${Y(m.a.y)}" x2="${X(m.b.x)}" y2="${Y(m.b.y)}" stroke="#8a6a3a" stroke-width="${(m.width * k).toFixed(2)}" stroke-opacity="0.55"/>`);
  }
  for (const o of frame.openings ?? []) {
    out.push(`<rect x="${X(o.x0)}" y="${Y(o.y0)}" width="${((o.x1 - o.x0) * k).toFixed(2)}" height="${((o.y1 - o.y0) * k).toFixed(2)}" fill="#c9c2b4" stroke="#555" stroke-width="0.3"/>`);
    out.push(`<line x1="${X(o.x0)}" y1="${Y(o.y0)}" x2="${X(o.x1)}" y2="${Y(o.y1)}" stroke="#555" stroke-width="0.2"/><line x1="${X(o.x1)}" y1="${Y(o.y0)}" x2="${X(o.x0)}" y2="${Y(o.y1)}" stroke="#555" stroke-width="0.2"/>`);
  }
  for (const m of frame.members.filter((m2) => m2.kind === "header" || m2.trimmer)) {
    out.push(`<line x1="${X(m.a.x)}" y1="${Y(m.a.y)}" x2="${X(m.b.x)}" y2="${Y(m.b.y)}" stroke="#6b3d10" stroke-width="${(m.width * k).toFixed(2)}"/>`);
  }
  // the bearing walls underneath: hidden edges, dashed
  const masonry = wallEdges(frame.walls ?? [], pts), hidden = 'stroke="#444" stroke-width="0.35" stroke-dasharray="2 1"';
  if (masonry.length) out.push(`<g class="walls-below" ${hidden}>${masonry.map((l) => `<line x1="${X(l.a.x)}" y1="${Y(l.a.y)}" x2="${X(l.b.x)}" y2="${Y(l.b.y)}"/>`).join("")}</g>`);
  const style = {
    ridge: 'stroke="#222" stroke-width="0.7"',
    hip: 'stroke="#b03a2e" stroke-width="0.6" stroke-dasharray="3 1.2"',
    valley: 'stroke="#1f5fa8" stroke-width="0.6" stroke-dasharray="3 1 0.6 1"',
  };
  for (const m of frame.members.filter((m) => ["ridge beam", "hip rafter", "valley rafter"].includes(m.kind))) {
    const kind = m.kind.split(" ")[0];
    out.push(`<line x1="${X(m.a.x)}" y1="${Y(m.a.y)}" x2="${X(m.b.x)}" y2="${Y(m.b.y)}" ${style[kind]}/>`);
    const mx = (m.a.x + m.b.x) / 2, my = (m.a.y + m.b.y) / 2;
    out.push(`<text x="${X(mx)}" y="${Y(my)}" font-size="2.6" fill="#222" dx="1" dy="-1">${m.label} ${(m.length / 1000).toFixed(2)}</text>`);
  }
  if (!frame.members.some((m) => m.kind === "ridge beam")) for (const l of frame.lines.filter((q) => q.kind === "ridge")) out.push(`<line x1="${X(l.a.x)}" y1="${Y(l.a.y)}" x2="${X(l.b.x)}" y2="${Y(l.b.y)}" stroke="#222" stroke-width="0.35"/>`);
  for (const m of frame.members.filter((q) => q.kind === "collar tie" || q.kind === "strut")) out.push(`<line x1="${X(m.a.x)}" y1="${Y(m.a.y)}" x2="${X(m.b.x)}" y2="${Y(m.b.y)}" stroke="#4d7a3a" stroke-width="0.5"${m.kind === "strut" ? ' stroke-dasharray="1.5 1"' : ""}/>`);
  for (const m of frame.members.filter((q) => q.kind === "purlin")) out.push(`<line x1="${X(m.a.x)}" y1="${Y(m.a.y)}" x2="${X(m.b.x)}" y2="${Y(m.b.y)}" stroke="#7a4a12" stroke-width="${(m.width * k).toFixed(2)}"/><text x="${X((m.a.x + m.b.x) / 2)}" y="${Y((m.a.y + m.b.y) / 2)}" font-size="2.6" dx="1.5" dy="-2">${m.label}</text>`);
  for (const m of frame.members.filter((q) => q.kind === "post")) out.push(`<rect x="${(Number(X(m.a.x)) - m.width * k / 2 - 0.4).toFixed(2)}" y="${(Number(Y(m.a.y)) - m.width * k / 2 - 0.4).toFixed(2)}" width="${(m.width * k + 0.8).toFixed(2)}" height="${(m.width * k + 0.8).toFixed(2)}" fill="#222"/><text x="${X(m.a.x)}" y="${Y(m.a.y)}" font-size="2.2" dx="2" dy="3">${m.label}</text>`);
  out.push(`<polygon points="${poly(pts)}" fill="none" stroke="#000" stroke-width="0.5"/>`);
  // where the beams lie on the masonry
  const bearings = (frame.design?.supports ?? []).filter((q) => q.on === "wall").map((q) => bearingRect(q, frame)).filter(Boolean);
  for (const [x0, y0, x1, y1] of bearings) out.push(`<rect class="bearing" x="${X(x0)}" y="${Y(y0)}" width="${((x1 - x0) * k).toFixed(2)}" height="${((y1 - y0) * k).toFixed(2)}" fill="#111"/>`);
  // the largest point loads, design values in kN
  for (const q of frame.design?.maxPoints ?? []) {
    const cx = Number(X(q.at.x)), cy = Number(Y(q.at.y)), txt = `${q.under}: ${q.Ed.toFixed(1)} kN`, w = txt.length * 1.75 + 2;
    const left = cx + 3 + w > W - 2; // no room on the right
    const x0 = left ? cx - 3 - w : cx + 3;
    out.push(`<g class="load-point"><circle cx="${cx}" cy="${cy}" r="1.8" fill="#c0392b" stroke="#fff" stroke-width="0.4"/><rect x="${x0.toFixed(2)}" y="${(cy - 7).toFixed(2)}" width="${w.toFixed(2)}" height="4.6" rx="0.8" fill="#fff" stroke="#c0392b" stroke-width="0.3"/><text x="${(x0 + w / 2).toFixed(2)}" y="${(cy - 3.6).toFixed(2)}" font-size="3" font-weight="bold" text-anchor="middle" fill="#c0392b">${txt}</text></g>`);
  }
  for (const e of frame.edges.filter((e) => e.kind === "gable")) {
    out.push(`<line x1="${X(e.from.x)}" y1="${Y(e.from.y)}" x2="${X(e.to.x)}" y2="${Y(e.to.y)}" stroke="#000" stroke-width="1.4"/>`);
  }
  // heights at the ridge ends
  const seen = new Set();
  for (const l of frame.lines.filter((l) => l.kind === "ridge")) {
    for (const p of [l.a, l.b]) {
      const key = `${Math.round(p.x)},${Math.round(p.y)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(`<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="0.7" fill="#222"/><text x="${X(p.x)}" y="${Y(p.y)}" font-size="2.4" dx="1" dy="3">${frame.datum === "floor" ? (p.z < 0 ? "" : "+") : "Δ"}${(p.z / 1000).toFixed(2)}</text>`);
    }
  }
  const ly = (maxY - minY) * k + 2 * pad + 6;
  const legendItems = [["ridge", "Ridge"], ["hip", "Hip"], ["valley", "Valley"]];
  legendItems.forEach(([kind, txt], i) => {
    const x = pad + i * 38;
    out.push(`<line x1="${x}" y1="${ly}" x2="${x + 12}" y2="${ly}" ${style[kind]}/><text x="${x + 14}" y="${ly + 1}" font-size="3">${txt}</text>`);
  });
  out.push(`<line x1="${pad + 114}" y1="${ly}" x2="${pad + 126}" y2="${ly}" stroke="#000" stroke-width="1.4"/><text x="${pad + 128}" y="${ly + 1}" font-size="3">Gable</text>`);
  if (masonry.length) out.push(`<line x1="${pad}" y1="${ly + 5}" x2="${pad + 12}" y2="${ly + 5}" ${hidden}/><text x="${pad + 14}" y="${ly + 6}" font-size="3">Bearing walls below</text>`);
  if (bearings.length) out.push(`<rect x="${pad + 60}" y="${ly + 4}" width="8" height="2" fill="#111"/><text x="${pad + 70}" y="${ly + 6}" font-size="3">Bearing of a purlin or ridge beam</text>`);
  if (frame.design?.posts?.length) out.push(`<rect x="${pad + 124}" y="${ly + 3.6}" width="2.8" height="2.8" fill="#222"/><text x="${pad + 128}" y="${ly + 6}" font-size="3">Post</text>`);
  const counts = {};
  for (const m of frame.members) counts[m.kind] = (counts[m.kind] ?? 0) + 1;
  if (frame.design?.maxPoints?.length) out.push(`<circle cx="${pad + 150}" cy="${ly}" r="1.8" fill="#c0392b"/><text x="${pad + 154}" y="${ly + 1}" font-size="3">Main load points, E_d in kN</text>`);
  out.push(`<text x="${pad}" y="${ly + 12}" font-size="3">Pitch ${pitchText(frame.pitch)}°, ${frame.datum === "floor" ? `eaves line ${frame.eaves < 0 ? "" : "+"}${(frame.eaves / 1000).toFixed(2)}, heights in m above the floor${frame.levelName ? ` of ${esc(frame.levelName)}` : ""}` : "heights in m above the eaves (Δ)"}; scale 1:${scale}</text>`);
  out.push(`<text x="${pad}" y="${ly + 16}" font-size="2.6">${Object.entries(counts).map(([k2, v]) => `${v} ${k2}`).join(", ")}</text>`);
  const d = frame.design;
  if (d) {
    const f2 = (v) => v.toFixed(2);
    out.push(`<text x="${pad}" y="${ly + 22}" font-size="2.6">Loads: snow sk ${f2(d.sk)} kN/m², on the roof s ${f2(d.s)} (μ1 ${f2(d.mu1)}), dead load g ${f2(d.g)} kN/m² of roof; roof area ${f2(d.areaSurface)} m², G ${d.totals.G} kN, S ${d.totals.S} kN</text>`);
    out.push(`<text x="${pad}" y="${ly + 27}" font-size="2.6">Rafters ${d.rafters.section.b}/${d.rafters.section.h} ${d.rafters.material} (η ${f2(d.rafters.eta)}); ${[...d.hipsValleys, ...d.ridgeBeams, ...(d.purlins ?? [])].map((x) => `${x.label} ${x.section.b}/${x.section.h} (η ${f2(x.eta)})`).join(", ")}</text>`);
  }
  out.push(`<text x="${pad}" y="${ly + (d ? 33 : 22)}" font-size="2.4" fill="#a00">${d ? "Preliminary design" : "Layout only, no design"}: openings with headers, no dormers, no wind. Not a structural proof; a structural engineer has to check it.</text>`);
  out.push("</svg>");
  return out.join("\n");
}
