// archlang-roof: a timber roof frame for an ArchLang plan.
//
// ArchLang draws a roof as its eaves outline only (`roof polygon …` / `roof overhang …`), with no
// pitch, ridge or structure. This package reads that outline and the plan's chimneys from the
// resolved plan (the public `resolvePlan`), takes the rest (ridge, pitch, sections, spacing,
// roof windows) from a small config, and lays out the ridge beam, the rafters and the headers.
//
// Not part of ArchLang and not reviewed by its maintainers. With a `design` block it adds a
// preliminary design (loads from snow zone and altitude, sections picked to EN 1995-1-1 with the
// German National Annex) for the talk with the structural engineer; that is not a structural proof.

import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { resolvePlan } from "@chanmeng666/archlang";
import { layoutFrame, ringBox, isRectangle, sideNames, cutList, splitAtFireWalls } from "./layout.js";
import { layoutPv } from "./pv.js";
import { designRoof, planSupports } from "./design.js";
import { designReport } from "./report.js";
import { lineCandidates } from "./search.js";
import { dormersFromPlan, dormerDirectives } from "./dormers.js";
import { dormerFrameConfig, dormerLines, dormerFramePlan } from "./dormerframe.js";
import { roofFromPlan } from "./planroof.js";
import { eavesBoarding } from "./boarding.js";

export { eavesBoarding } from "./boarding.js";
export { layoutFrame, cutList, ringBox, fireWallZones, splitAtFireWalls } from "./layout.js";
export { frameSvg } from "./svg.js";
export { pvSvg } from "./pvsvg.js";
export { layoutDormerPv, dormerRoof } from "./dormerpv.js";
import { layoutDormerPv } from "./dormerpv.js";
export { layoutBalconyPv } from "./balconypv.js";
import { layoutBalconyPv } from "./balconypv.js";
export { layoutFacadePv, facadeSvg } from "./facadepv.js";
import { layoutFacadePv, heightDirectives } from "./facadepv.js";
export { layoutPv } from "./pv.js";
export { designRoof, planSupports, beam, checkMember, groundSnow, shapeCoefficient } from "./design.js";
export { designReport } from "./report.js";
export { bracedFrame, checkPost, checkBrace, notchCapacity, bucklingFactor } from "./bracing.js";
export { postsSvg } from "./postsvg.js";
export { searchSupports, lineCandidates } from "./search.js";
export { frameBtlx } from "./btlx.js";
export { dormersFromPlan } from "./dormers.js";
export { dormerParts, dormerLines, dormerFrameConfig } from "./dormerframe.js";
export { partBody, placedBody, bodyVolume } from "./timber.js";
export { compareFrames, demolishCsv } from "./against.js";
import { compareFrames } from "./against.js";

/**
 * The roof to be built against the one that stands: both laid out by this package (the existing one
 * from the as-built plan and its own config), compared member by member (src/against.js). With
 * `config.reuse` not false, an existing ridge beam or purlin that lies under the new roof plane (within
 * 50 mm) becomes a purlin of the new roof on that slope, in place of a configured one there (its
 * supports kept): the tool decides itself what can stay. Returns the new frame with every member's
 * status, the extensions, `against` (summary, demolition list) and the cut list of the new parts only.
 */
export function planFrameAgainst(source, config, oldSource, oldConfig, opts = {}) {
  if (config.design?.posts || oldConfig.design?.posts) throw new Error("against: design.posts is not supported with it yet.");
  const old = planFrame(oldSource, oldConfig, { world: opts.oldWorld ?? opts.world });
  const topN = config.btlx?.roofTop, topO = oldConfig.btlx?.roofTop;
  if (topN === undefined || topO === undefined) throw new Error("against: both configs need btlx.roofTop (the roof's top at the ridge line, same datum) to compare the planes.");
  const cfg = { ...config, purlins: [...(config.purlins ?? [])] };
  const notes = [];
  const tan = (p, sd) => Math.tan(((typeof p === "number" ? p : p[sd]) * Math.PI) / 180);
  const [sLo, sHi] = config.ridge.axis === "y" ? ["W", "E"] : ["N", "S"];
  const zN = (u) => topN - Math.abs(u - config.ridge.at) * tan(config.pitch, u < config.ridge.at ? sLo : sHi);
  const zO = (u) => topO - Math.abs(u - old.ridge) * tan(old.pitch, u < old.ridge ? sLo : sHi);
  if (config.reuse !== false) {
    for (const m of old.members.filter((q) => q.type === "ridge" || q.type === "purlin")) {
      const uc = (m.u0 + m.u1) / 2, sd = uc < config.ridge.at ? sLo : sHi;
      if (Math.abs(uc - config.ridge.at) < 300) continue;            // under the new ridge: compared as it is
      const dz = zN(uc) - zO(uc);
      if (Math.abs(dz) > 50) continue;
      const mine = cfg.purlins.find((p) => p.side === sd);
      const supports = mine?.supports ?? m.supports;
      if (!supports) { notes.push({ code: "W_REUSE_SUPPORTS", message: `the existing ${m.label} lies under the new ${sd} slope and could stay as its purlin: give a purlin on ${sd} with its supports.` }); continue; }
      cfg.purlins = cfg.purlins.filter((p) => p.side !== sd);
      cfg.purlins.push({ label: `purlin ${sd}`, side: sd, at: Math.round(uc), supports, what: mine?.what, width: m.section[0], depth: m.section[1], existing: m.label, fixed: true, material: oldConfig.material ?? "C24" });
      notes.push({ code: "N_REUSE", message: `the existing ${m.label} (${m.section.join("/")}, u ${Math.round(uc)}) lies ${Math.round(dz)} mm under the new ${sd} slope: it stays as the purlin ${sd}${mine ? ` (in place of the configured one at ${mine.at})` : ""}.` });
    }
  }
  let frame = planFrame(source, cfg, opts);
  // an existing beam the engineer has verified in the standing roof (oldConfig.verified): it carries the
  // new roof as it stands when the new load on it is no greater than the old, both under today's loads
  // (same design block, the old roof's own supports): no posts, whatever section the config assumes
  if (oldConfig.verified && config.design) {
    for (const p of cfg.purlins.filter((q) => q.fixed)) {
      const oldD = planFrame(oldSource, { ...oldConfig, design: { ...config.design, select: false, ridgeSupports: oldConfig.ridgeSupports ?? p.supports } }, { world: opts.oldWorld ?? opts.world }).design;
      const was = p.existing === "ridge beam" ? oldD?.ridge?.check : oldD?.purlins?.find((q) => Math.abs(q.u - p.at) < 60)?.check;
      const now = frame.design?.purlins?.find((d) => d.label === p.label)?.check;
      if (!was || !now) continue;
      const mx = (c, k) => Math.max(...c.uls.map((u) => u[k]));
      const rM = mx(now, "Md") / mx(was, "Md"), rV = mx(now, "Vd") / mx(was, "Vd");
      if (rM <= 1 && rV <= 1) {
        p.proven = { rM, rV };
        const d = frame.design.purlins.find((q) => q.label === p.label);
        d.proven = { rM, rV, by: "the existing roof, verified by the engineer" };
        notes.push({ code: "N_REUSE_PROVEN", message: `the existing ${p.existing} as purlin ${p.side}: ${Math.round(rM * 100)} % of the moment and ${Math.round(rV * 100)} % of the shear it carries in the verified existing roof (today's loads): it carries without posts. Its section in the config (${p.width}/${p.depth}) is not the evidence; the engineer confirms that his check of the existing roof covers it.` });
      } else notes.push({ code: "W_REUSE_MORE", message: `the existing ${p.existing} as purlin ${p.side} gets more than in the verified existing roof (moment ${Math.round(rM * 100)} %, shear ${Math.round(rV * 100)} %): check or reinforce.` });
    }
  }
  // an existing beam kept as a purlin that does not carry the new roof: posts (Stiele) under it, evenly
  // in its longest spans, until its own section passes (at most 6)
  for (const p of cfg.purlins.filter((q) => q.fixed && !q.proven)) {
    const chk = () => frame.design?.purlins?.find((d) => d.label === p.label)?.check;
    const base = [...p.supports].sort((a, b) => a - b), whatBase = p.what;
    let n = 0;
    while (frame.design && !chk()?.ok && n < 6) {
      n += 1;
      const vs = [...base];
      for (let k = 0; k < n; k++) {
        // split the longest span
        let iMax = 0;
        for (let i = 1; i < vs.length - 1; i++) if (vs[i + 1] - vs[i] > vs[iMax + 1] - vs[iMax]) iMax = i;
        vs.splice(iMax + 1, 0, Math.round((vs[iMax] + vs[iMax + 1]) / 2));
      }
      p.supports = vs;
      p.what = vs.map((v) => (base.includes(v) ? whatBase?.[base.indexOf(v)] ?? "support" : "new post (Stiel) under the existing beam"));
      frame = planFrame(source, cfg, opts);
    }
    if (n) {
      const added = p.supports.filter((v) => !base.includes(v));
      notes.push({ code: chk()?.ok ? "N_REUSE_POSTS" : "W_REUSE_POSTS", message: `the existing ${p.existing} as purlin ${p.side}: ${chk()?.ok ? `carries with ${added.length} new post(s) under it` : `does not carry even with ${added.length} posts: replace or reinforce it`} at v ${added.join(", ")} (η ${chk()?.eta.toFixed(2)}); the posts stand on the floor below: check their bearing.` });
      frame.reusePosts = (frame.reusePosts ?? []).concat(added.map((v) => ({ purlin: p.label, side: p.side, u: p.at, v, existing: p.existing })));
    }
  }
  const cmp = compareFrames(frame, old, { roofTop: { next: topN, old: topO } });
  frame.members = cmp.members;
  frame.notes.push(...notes, ...cmp.notes);
  frame.against = { summary: cmp.summary, demolish: cmp.demolish, ridge: old.ridge, pitch: old.pitch };
  frame.cutListAll = frame.cutList;
  frame.cutList = cutList(frame.members.filter((m) => m.status === "new"));
  return frame;
}
export { roofSkeleton } from "./skeleton.js";
export { planPolygonRoof, polygonRoofSvg, polygonCutList, polygonCutListCsv } from "./hipped.js";
export { roofMesh, roofObj } from "./mesh.js";
export { planLeanTo, leanToSvg, leanToReport, leanToBtlx, leanToHardware, leanToCutListCsv } from "./leanto.js";

/** A World for `resolvePlan` that reads imported `.arch` modules next to the plan file. */
export function nodeWorld(planPath) {
  const dir = dirname(planPath);
  return {
    read(p) {
      if (!p.endsWith(".arch")) return null;
      try { return readFileSync(normalize(join(dir, p)), "utf8"); } catch { return null; }
    },
  };
}

const DEFAULTS = {
  pitch: undefined,
  ridgeBeam: { width: 160, depth: 240 },
  rafter: { width: 100, depth: 200, clear: 680 },
  chimneyClearance: 60,
  roofWindows: [],
};

/**
 * Resolve the plan and lay out its roof frame.
 *
 * @param {string} source   the .arch source
 * @param {object} config   see README (level, ridge {axis, at}, pitch, ridgeBeam, rafter, align,
 *                          chimneyClearance, roofWindows, roof, purlins)
 * @param {{world?: object}} [opts]
 */
export function planFrame(source, config, opts = {}) {
  const cfg = { ...DEFAULTS, ...config, rafter: { ...DEFAULTS.rafter, ...config.rafter }, ridgeBeam: { ...DEFAULTS.ridgeBeam, ...config.ridgeBeam } };

  const { levels, diagnostics } = resolvePlan(source, { world: opts.world });
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length) throw new Error("The plan does not compile: " + errors.map((e) => e.message).join("; "));
  const level = cfg.level === undefined ? levels.at(-1) : levels.find((l) => l.level === cfg.level);
  if (!level) throw new Error(`The plan has no level ${cfg.level}.`);
  const ir = level.ir;
  const roofs = ir.elements.filter((e) => e.kind === "roof");
  const planNotes = ridgeFromPlan(cfg, typeof cfg.roof === "number" ? roofs[cfg.roof] : roofs.length === 1 ? roofs[0] : null);

  if (!cfg.ridge || !["x", "y"].includes(cfg.ridge.axis) || typeof cfg.ridge.at !== "number") {
    throw new Error('config.ridge must be { "axis": "x" | "y", "at": <mm> }, or the plan\'s roof must have one (ridge x|y, or edges eave verge eave verge, with a pitch).');
  }
  const okPitch = (p) => p > 0 && p < 75;
  if (!(typeof cfg.pitch === "number" ? okPitch(cfg.pitch) : cfg.pitch && Object.values(cfg.pitch).length === 2 && Object.values(cfg.pitch).every(okPitch))) {
    throw new Error('config.pitch must be the roof pitch in degrees, or one per side ({ "W": 26, "E": 32 }), or the plan\'s roof must have one.');
  }

  const axis = cfg.ridge.axis;
  const roof = typeof cfg.roof === "number" ? roofs[cfg.roof]
    : roofs.find((r) => { const b = ringBox(r.ring, axis); return b.u0 < cfg.ridge.at && cfg.ridge.at < b.u1; });
  if (!roof) throw new Error(`Level ${level.level} has no roof across the ridge line ${cfg.ridge.at}.`);
  const box = ringBox(roof.ring, axis);
  const notes = [...planNotes];
  // the plan's own roof windows (`roof_window`), beside those of the config; the config's comes first at the same place
  const given = cfg.roofWindows, near = (w, p) => Math.abs(w.at - p.at) < 50 && Math.abs(w.across - p.across) < 50;
  const drawn = ir.elements.filter((e) => e.kind === "roof_window" && e.roof === roof.id && e.status !== "demolish")
    .map((e) => ({ label: e.id, at: axis === "y" ? e.at.y : e.at.x, across: axis === "y" ? e.at.x : e.at.y, width: e.width, length: e.length, ...(e.status ? { status: e.status } : {}) }))
    .filter((p) => !given.some((w) => near(w, p)));
  if (drawn.length) {
    cfg.roofWindows = [...given, ...drawn];
    notes.push({ code: "I_ROOF_WINDOWS_PLAN", message: `from the plan: ${drawn.map((w) => `roof window ${w.label} ${w.width} x ${w.length}`).join(", ")}.` });
  }
  if (!isRectangle(roof.ring)) {
    notes.push({ code: "W_ROOF_NOT_RECTANGLE", message: "The roof outline is not a rectangle; the frame uses its bounding box (a plain gable roof only)." });
  }

  const [sideLo, sideHi] = sideNames(axis);
  const side = (u) => (u < cfg.ridge.at ? sideLo : sideHi);
  const loc = (x, y) => (axis === "y" ? { u: x, v: y } : { u: y, v: x });
  const openings = [];

  // chimneys: the plan's `wall … chimney` rings on this level, faces outside plus the clearance
  // only chimneys under THIS roof (a level can carry several buildings' roofs)
  for (const w of ir.walls.filter((w) => w.category === "chimney")) {
    const pts = w.points.map((p) => loc(p.x, p.y));
    if (!pts.every((p) => p.u > box.u0 && p.u < box.u1 && p.v > box.v0 && p.v < box.v1)) continue;
    const t = (w.thickness ?? 0) / 2 + cfg.chimneyClearance;
    const o = {
      label: `chimney ${w.id}`, kind: "chimney",
      u0: Math.min(...pts.map((p) => p.u)) - t, u1: Math.max(...pts.map((p) => p.u)) + t,
      v0: Math.min(...pts.map((p) => p.v)) - t, v1: Math.max(...pts.map((p) => p.v)) + t,
    };
    o.side = side((o.u0 + o.u1) / 2);
    openings.push(o);
  }
  // roof windows, the config's and the plan's: centre `at` along the ridge, `across`
  // the plan position of its centre, `length` measured along the slope
  for (const [i, rw] of cfg.roofWindows.entries()) {
    const sd = rw.side ?? side(rw.across);
    const cos = Math.cos(((typeof cfg.pitch === "number" ? cfg.pitch : cfg.pitch[sd]) * Math.PI) / 180);
    const run = (rw.length * cos) / 2;
    openings.push({
      label: `roof window ${rw.label ?? i + 1}`, kind: "window", side: sd,
      u0: rw.across - run, u1: rw.across + run, v0: rw.at - rw.width / 2, v1: rw.at + rw.width / 2,
    });
  }

  // fire walls (Brandwände) across the ridge: config.fireWalls, v along the ridge (x for a ridge along
  // x, y for one along y); no member runs across one
  const fireWallsLocal = cfg.fireWalls ?? [];
  if (fireWallsLocal.length && cfg.design?.search) throw new Error("fireWalls with design.search: not supported yet; give design.ridgeSupports and the purlins' supports.");
  const supports = planSupports(ir, axis, cfg.ridge.at, cfg.ridgeBeam.width);
  if (cfg.design?.search) {
    // candidate supports for the support search: walls across a beam's line and columns on it
    const costs = { exterior: 0, column: 0, partition: 500, ...cfg.design.search.costs };
    supports.lineCandidates = (u, width = cfg.ridgeBeam.width) => lineCandidates(ir, axis, u, width, costs);
    supports.ridgeCandidates = supports.lineCandidates(cfg.ridge.at);
  }
  const lay = () => layoutFrame({
    box, axis, ridge: cfg.ridge.at, pitch: cfg.pitch,
    ridgeBeam: cfg.ridgeBeam, rafter: cfg.rafter, align: cfg.align, openings, fireWalls: fireWallsLocal,
  });
  // dormers: `dormer` (one, in the middle of one slope, about a third of the house's longer side, or
  // at `at`) and/or `dormers` (a list, each placed by `at` or by its outer faces `from`/`to`)
  // `dormers: "auto"` (or { auto: true, type, top, pitch, status, sides, minDepth }): read them off the
  // plan, where a habitable room reaches past the knee line towards the eaves (src/dormers.js)
  const auto = cfg.dormers === "auto" ? {} : cfg.dormers && !Array.isArray(cfg.dormers) && cfg.dormers.auto ? cfg.dormers : null;
  if (cfg.dormers && !Array.isArray(cfg.dormers) && !auto) throw new Error('dormers: a list, "auto", or { "auto": true, … }.');
  let listed = Array.isArray(cfg.dormers) ? cfg.dormers : [];
  // gable dormers written in the plan (`# @dormer`): the plan says where, `dormerFrame` with which timbers
  const written = dormerDirectives(source, axis);
  if (written.length && (cfg.dormer || cfg.dormers)) throw new Error("dormers: the plan has them (# @dormer); take them out of the config.");
  listed = [...listed, ...written.map(({ from, to, ridge, ...d }) => ({ ...d, at: (from + to) / 2, length: to - from, top: Math.abs(ridge - cfg.ridge.at) - cfg.ridgeBeam.width / 2, frame: cfg.dormerFrame }))];
  if (auto || (!cfg.dormer && !cfg.dormers && !written.length)) {
    const { found, knee } = dormersFromPlan(ir, axis, cfg.ridge.at, box, { eaves: supports.eaves, ...(auto ?? {}) });
    const where = found.map((d) => `${d.side} ${d.from}-${d.to} (${d.rooms.join(", ")}, ${d.depth} past the knee line ${Math.round(knee[d.side])})`).join("; ");
    if (auto) {
      // `width`: as built over the cheeks, where that is not what the plan shows; the plan gives the centre
      if (auto.width !== undefined && !(auto.width > 0)) throw new Error("dormers.width: the width over the cheeks, mm.");
      const half = (d) => (auto.width ?? d.to - d.from) / 2, mid = (d) => (d.from + d.to) / 2;
      if (auto.width !== undefined) for (const d of found) notes.push({ code: "N_DORMER_WIDTH", message: `dormer on ${d.side} at ${Math.round(mid(d))}: ${auto.width} wide over the cheeks (given); the plan shows ${d.to - d.from}.` });
      listed = found.map((d, i) => ({ label: `${i + 1} (from plan)`, side: d.side, from: mid(d) - half(d), to: mid(d) + half(d), type: auto.type, top: auto.top, pitch: auto.pitch, status: auto.status,
        ...(auto.overhang !== undefined ? { overhang: auto.overhang } : {}), ...(auto.front !== undefined ? { front: auto.front } : {}), ...(auto.pv ? { pv: auto.pv } : {}) }));
      notes.push({ code: "N_DORMERS_FROM_PLAN", message: found.length
        ? `${found.length} dormer(s) read off the plan, where a habitable room reaches past the knee line towards the eaves: ${where}. Outer faces = the walls beside them as drawn; their height (top) ${auto.top === undefined ? "ASSUMED" : "given"}.`
        : "dormers: \"auto\": no habitable room reaches past the knee line; no dormer placed." });
    } else if (found.length) {
      notes.push({ code: "N_DORMER_CANDIDATES", message: `the plan suggests ${found.length} dormer(s): ${where}. Set "dormers": "auto" to frame them.` });
    }
  }
  const dormerCfgs = [...(cfg.dormer ? [{ ...cfg.dormer, label: cfg.dormer.label ?? "dormer" }] : []),
    ...listed.map((d, i) => ({ ...d, label: `dormer ${d.label ?? i + 1}` }))];
  if (new Set(dormerCfgs.map((d) => d.label)).size !== dormerCfgs.length) throw new Error("dormers: give each one its own label.");
  if (dormerCfgs.length) {
    const ls = lay().lines;
    for (const dm of dormerCfgs) openings.push(dormerOpening(cfg, dm, ir, box, axis, supports, ls, side, notes));
    const ds = openings.filter((o) => o.kind === "dormer");
    for (const w of written) {
      const o = ds.find((q) => q.label === `dormer ${w.label}`), off = Math.max(Math.abs(o.v0 - w.from), Math.abs(o.v1 - w.to));
      notes.push(off < 1 ? { code: "I_DORMER_PLAN", message: `from the plan: gable dormer ${w.label}, ${w.from} to ${w.to}, ridge meets the roof at ${w.ridge}, ${w.pitch} deg.` }
        : { code: "W_DORMER_PLAN", message: `gable dormer ${w.label}: the plan has ${w.from} to ${w.to}, between whole rafters it is ${Math.round(o.v0)} to ${Math.round(o.v1)}: change the plan or the rafters' grid (align).` });
    }
    for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) {
      if (ds[i].side === ds[j].side && ds[i].v0 < ds[j].v1 && ds[j].v0 < ds[i].v1) notes.push({ code: "W_DORMER_OVERLAP", message: `${ds[i].label} and ${ds[j].label} overlap on ${ds[i].side}.` });
    }
  }
  let frame = lay();
  // roof build-up (layers above the rafters, e.g. an over-rafter insulation on exposed rafters):
  // the permanent load g follows from the layers and the rafters' own weight
  const bu = cfg.buildUp ? buildUp(cfg) : null;
  if (cfg.design) {
    const sizes = { rafter: cfg.rafter, ridgeBeam: cfg.ridgeBeam };
    const pvSides = (cfg.pv ?? []).map((p) => p.side);
    // joints only in new beams: an existing roof's ridge beam is not cut
    const existingRoof = (roof.status ?? cfg.roofStatus) === "existing";
    const joints = existingRoof ? false : cfg.joints;
    const run = () => designRoof(frame, { ...cfg.design, ...(bu ? { g: bu.g(cfg.rafter) } : {}), purlins: cfg.purlins, joints, ...(cfg.btlx?.ridgeJoint === "birdsmouth" && cfg.btlx.birdsmouth !== false ? { seat: cfg.btlx.birdsmouth?.plate ?? 140 } : {}) }, supports, sizes, pvSides);
    let d = run();
    if (bu && cfg.design.select !== false && d.rafter.section.h !== cfg.rafter.depth) {
      // once more with the picked rafter's own weight
      cfg.rafter = { ...cfg.rafter, depth: d.rafter.section.h };
      frame = lay();
      d = run();
    }
    if (cfg.design.select !== false) {
      // lay the frame out again with the sections picked (the rafter width, and so the grid, stays)
      cfg.rafter = { ...cfg.rafter, depth: d.rafter.section.h };
      cfg.ridgeBeam = { width: d.ridge.section.b, depth: d.ridge.section.h };
      frame = lay();
    }
    frame.design = d;
    frame.notes.push(...d.notes);
    // the ridge beam in the pieces the design cut it into (fire walls, joints)
    if (d.ridge.pieces) {
      const tpl = frame.members.find((m) => m.type === "ridge");
      frame.members = frame.members.filter((m) => m.type !== "ridge");
      d.ridge.pieces.forEach((pc, k) => frame.members.splice(k, 0, { ...tpl, label: d.ridge.pieces.length > 1 ? `ridge beam ${k + 1}` : "ridge beam", v0: pc.v0, v1: pc.v1, length: Math.round(pc.v1 - pc.v0) }));
    }
  }
  // wall plates (Fußpfetten), where the design sized them as beams
  for (const p of frame.design?.plates ?? []) {
    if (p.section) frame.members.push({ type: "plate", label: `wall plate ${p.side}`, side: p.side, section: [p.section.b, p.section.h], u0: p.u - p.section.b / 2, u1: p.u + p.section.b / 2, v0: box.v0, v1: box.v1, length: Math.round(box.v1 - box.v0) });
  }
  // purlins (Mittelpfetten): level beams under the rafters of one slope, on posts
  for (const [k, p] of (cfg.purlins ?? []).entries()) {
    const dp = frame.design?.purlins?.[k];
    const sec = dp ? [dp.section.b, dp.section.h] : [p.width ?? 160, p.depth ?? 240];
    const pieces = dp?.pieces ? dp.pieces.map((pc) => ({ a: pc.v0, b: pc.v1 })) : splitAtFireWalls(p.from ?? box.v0, p.to ?? box.v1, frame.fireWalls);
    for (const { a: v0, b: v1 } of pieces) {
      frame.members.push({ type: "purlin", label: p.label ?? `purlin ${p.side}`, side: p.side, section: sec, u0: p.at - sec[0] / 2, u1: p.at + sec[0] / 2, v0, v1, length: Math.round(v1 - v0) });
    }
    for (const op of frame.openings.filter((q) => q.side === p.side && p.at > q.u0 && p.at < q.u1)) {
      if (pieces.some(({ a, b }) => a < op.v1 && b > op.v0)) notes.push({ code: "W_PURLIN_OPENING", message: `${p.label ?? `purlin ${p.side}`} runs through ${op.label}: end it at the opening's headers or move it.` });
    }
  }
  // posts and head braces the design put under them (design.posts, src/bracing.js)
  for (const l of frame.design?.posts?.lines ?? []) {
    const s = l.section.b, br = l.braces;
    for (const q of l.items) frame.members.push({ type: "post", label: `post, ${l.beam} at ${Math.round(q.v)}`, section: [s, s], u0: l.u - s / 2, u1: l.u + s / 2, v0: q.v - s / 2, v1: q.v + s / 2, length: l.height });
    // a brace is cut from its axis length plus its own depth: the slanting ends and the notches
    for (const q of br?.items ?? []) frame.members.push({ type: "brace", label: `head brace, ${l.beam} at ${Math.round(q.v)}`, section: [br.section.b, br.section.h], u0: l.u - br.section.b / 2, u1: l.u + br.section.b / 2, v0: Math.min(q.v, q.to), v1: Math.max(q.v, q.to), length: br.length + br.section.h });
  }
  if (bu) {
    frame.buildUp = bu.result(cfg, frame);
    frame.notes.push({ code: "N_BUILDUP", message: `roof build-up ${frame.buildUp.thickness} mm above the rafters (${frame.buildUp.layers.length} layers), g = ${frame.buildUp.g.toFixed(2)} kN/m2 with the rafters${frame.buildUp.exposed ? "; exposed rafters: visible quality" : ""}.` });
  }
  // what is there and what is to be made: the roof's status from the plan (ArchLang `roof … status
  // existing|demolish|new`), else config.roofStatus, else new; each opening's own (a window's from
  // config.roofWindows[].status, a dormer new, a chimney as the roof)
  const STATUSES = ["existing", "new"];
  const roofStatus = roof.status === "demolish" ? null : roof.status ?? cfg.roofStatus ?? "new";
  if (roofStatus === null) throw new Error("The roof across the ridge line is marked `status demolish`: frame the roof that stays (config.roof).");
  if (!STATUSES.includes(roofStatus)) throw new Error(`roofStatus: "existing" or "new", not "${roofStatus}"`);
  frame.roofStatus = roofStatus;
  frame.roofStatusFrom = roof.status !== undefined ? "plan" : cfg.roofStatus !== undefined ? "config" : "default";
  for (const op of frame.openings) {
    const rw = op.kind === "window" ? (cfg.roofWindows ?? []).find((w) => `roof window ${w.label}` === op.label) : null;
    op.status = op.kind === "dormer" ? op.dormerStatus ?? "new" : op.kind === "window" ? rw?.status ?? roofStatus : roofStatus;
    if (!STATUSES.includes(op.status)) throw new Error(`${op.label}: status "existing" or "new", not "${op.status}"`);
    if (roofStatus === "existing" && op.kind === "window" && rw && rw.status === undefined)
      notes.push({ code: "W_OPENING_STATUS", message: `${op.label}: no status given in an existing roof, taken as existing (set "status": "new" for a new window).` });
  }
  if (roofStatus === "existing")
    notes.push({ code: "N_STATUS", message: `existing roof (${frame.roofStatusFrom}): new openings ${frame.openings.filter((o) => o.status === "new").map((o) => o.label).join(", ") || "none"}; only new members and their hardware go to the BTLx.` });
  frame.notes.unshift(...notes);
  frame.level = level.level;
  frame.levelName = level.name;
  frame.ring = roof.ring;
  frame.walls = ir.walls.map((w) => ({ points: w.points, closed: w.closed, thickness: w.thickness, category: w.category }));
  if (cfg.eavesBoarding) {
    frame.boarding = eavesBoarding(frame, cfg.eavesBoarding, supports, cfg.btlx?.birdsmouth?.depth ?? cfg.rafter.depth / 4);
    frame.notes.push(...frame.boarding.notes);
    delete frame.boarding.notes;
    for (const m of frame.members.filter((q) => q.type === "rafter")) {
      const c = (m.v0 + m.v1) / 2, b = frame.boarding.notch?.widths?.[c];
      if (b) Object.assign(m, { section: [b, m.section[1]], v0: c - b / 2, v1: c + b / 2 });
    }
  }
  frame.cutList = cutList(frame.members);
  if (frame.boarding) {
    for (const s of frame.boarding.sides) frame.cutList.push({ type: "eaves boards", section: `${frame.boarding.thickness} x ${frame.boarding.cover}`, length: s.length, count: s.rows });
    for (const s of frame.boarding.verges ?? []) frame.cutList.push({ type: "verge boards", section: `${frame.boarding.thickness} x ${frame.boarding.cover}`, length: s.length, count: s.rows });
    for (const s of frame.boarding.dormers ?? []) frame.cutList.push({ type: `boards, ${s.label}`, section: `${frame.boarding.thickness} x ${frame.boarding.cover}`, length: s.length, count: s.rows });
  }
  // the framed dormers' timbers, in plan and in the cut list
  for (const op of frame.openings.filter((q) => q.framing && q.headers?.length)) {
    const h = cfg.rafter.depth, a = ((typeof cfg.pitch === "number" ? cfg.pitch : cfg.pitch[op.side]) * Math.PI) / 180, bm = cfg.btlx?.birdsmouth || {}, w = bm.plate ?? 140;
    const s = Math.abs(op.wall - cfg.ridge.at) + w / 2;       // the wall plate's downslope face; its top is the birdsmouth's seat
    const df = dormerFramePlan(frame, op, -s * Math.tan(a) - h / Math.cos(a) + Math.min((bm.depth ?? h / 4) / Math.cos(a), w * Math.tan(a)));
    (frame.dormerFrames ??= []).push(df);
    frame.cutList.push(...cutList(df.timbers.map((t) => ({ type: t.kind, section: t.section, length: t.length }))));
    frame.notes.push({ code: "N_DORMER_FRAME", message: `${op.label}: ${df.timbers.length} timbers; front frame on the wall plate, purlins cut to the roof slope on the upper header and the trimming rafters, valley boards ${op.framing.valley.join("/")}, ${df.pairs} pairs of rafters; window opening ${Math.round(df.window.width)} x ${Math.round(df.window.height)}. The lower header holds the cut rafters' eaves pieces down.` });
  }
  // PV fields, one per entry of config.pv (a slope each)
  // A fire wall splits a field into one per stretch between the walls, kept margins.fireWall off
  // the wall faces (fireWalls: false in the entry keeps one field over them).
  frame.pv = (cfg.pv ?? []).flatMap((p) => pvParts(frame, p).map((q) => {
    const f = layoutPv(frame, q, cfg.ridgeBeam.width);
    if (!q.part) return f;
    for (const n of f.notes) n.message = n.message.replace(`PV ${f.side}:`, `PV ${f.side} (${q.part}):`);
    return { ...f, part: q.part };
  }));
  for (const op of frame.openings) if (op.kind === "dormer" && op.pv) frame.pv.push(layoutDormerPv(frame, op));
  for (const f of frame.pv) frame.notes.push(...f.notes);
  if (cfg.balconyPv) {
    const { fields, notes: bn } = layoutBalconyPv(levels, cfg.balconyPv);
    frame.balconyPv = fields;
    frame.notes.push(...bn);
  }
  // upright on whole facades: heights from the plan's `# @roof` and `# @ground`; the config may override
  if (cfg.facadePv) {
    const given = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
    frame.facadePv = [cfg.facadePv].flat().map((c) => layoutFacadePv(levels, frame, { ...given({ ridgeTop: cfg.btlx?.roofTop }), ...given(heightDirectives(source, c.side)), ...c }));
    for (const f of frame.facadePv) { frame.notes.push(...f.notes); delete f.notes; }
  }
  for (const z of frame.fireWalls ?? []) {
    const n = frame.pv.reduce((k, f) => k + f.modules.filter((mo) => mo.v0 < z.f1 && mo.v1 > z.f0).length, 0);
    if (n) frame.notes.push({ code: "W_FIREWALL_PV", message: `${n} PV module(s) lie over ${z.what}: keep the field off the wall (and the distance the fire code asks for).` });
  }
  return frame;
}

/** The ridge line and the pitch from the plan's roof, where the config does not give them. Changes cfg; returns notes. */
function ridgeFromPlan(cfg, roof) {
  if (!roof || (cfg.ridge && cfg.pitch !== undefined)) return [];
  const p = roofFromPlan(roof), line = roof.surfaces?.find((s) => s.ridge)?.ridge;
  if (!p || p.cannot || !line) return [];
  const [a, b] = line, axis = Math.abs(a.y - b.y) < 1 ? "x" : Math.abs(a.x - b.x) < 1 ? "y" : null, took = [];
  if (!axis) return [];
  if (!cfg.ridge) { cfg.ridge = { axis, at: axis === "x" ? a.y : a.x }; took.push(`ridge along ${axis} at ${Math.round(cfg.ridge.at)}`); }
  if (cfg.pitch === undefined && typeof p.pitch === "number") { cfg.pitch = p.pitch; took.push(`pitch ${p.pitch} deg`); }
  return took.length ? [{ code: "I_ROOF_PLAN", message: `from the plan's roof ${roof.id}: ${took.join("; ")}.` }] : [];
}

/**
 * A dormer centred on the house along the ridge, on cfg.dormer.side: a shed dormer (Schleppgaube,
 * type "shed", default) or a gable dormer (Giebelgaube, type "gable", its ridge level and square to
 * the main ridge, from the front wall to the upper header). Its length
 * is about a third of the house's longer side, rounded to whole rafter bays; its front wall stands
 * over the eaves wall, its top meets the roof `top` (plan, default 1000) below the ridge beam.
 */
function dormerOpening(cfg, dm, ir, box, axis, supports, lines, sideOf, notes) {
  const ra = cfg.rafter, centres = ra.width + ra.clear;
  const [lo, hi] = axis === "y" ? ["W", "E"] : ["N", "S"];
  if (![lo, hi].includes(dm.side)) throw new Error(`dormer.side must be ${lo} or ${hi}.`);
  // the house: the largest closed exterior wall ring
  const explicit = dm.from !== undefined || dm.to !== undefined;
  let place, bays = null, longer = null, mid = null;
  if (explicit) {
    // given by the outer faces of its cheeks, along the ridge: the rafters it meets are cut and its
    // headers carry them onto the whole rafters either side
    if (typeof dm.from !== "number" || typeof dm.to !== "number" || !(dm.to - dm.from > 0)) throw new Error(`${dm.label}: give both from and to (outer faces of the cheeks along the ridge, mm), from < to.`);
    if (dm.at !== undefined || dm.length !== undefined) throw new Error(`${dm.label}: from/to or at/length, not both.`);
    place = { v0: dm.from, v1: dm.to, m: (dm.from + dm.to) / 2 };
  } else {
    // the house: the largest closed exterior wall ring
    const rings = ir.walls.filter((w) => w.category === "exterior" && w.closed);
    if (!rings.length) throw new Error("dormer: the level has no closed exterior wall to measure the house by.");
    const bb = (w) => { const xs = w.points.map((p) => p.x), ys = w.points.map((p) => p.y), t = w.thickness ?? 0; return { x0: Math.min(...xs) - t / 2, x1: Math.max(...xs) + t / 2, y0: Math.min(...ys) - t / 2, y1: Math.max(...ys) + t / 2 }; };
    const house = rings.map(bb).sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0];
    longer = Math.max(house.x1 - house.x0, house.y1 - house.y0);
    const target = dm.length ?? longer / 3;
    bays = Math.max(1, Math.round((target + ra.width) / centres));
    // centred on the house, or on dm.at (along the ridge) when given
    mid = dm.at ?? (axis === "y" ? (house.y0 + house.y1) / 2 : (house.x0 + house.x1) / 2);
    // the pair of grid rafters `bays` apart whose middle is nearest the house's middle
    let best = null;
    for (let i = 0; i + bays < lines.length; i++) {
      const m = (lines[i] + lines[i + bays]) / 2;
      if (!best || Math.abs(m - mid) < Math.abs(best.m - mid)) best = { a: lines[i], b: lines[i + bays], m };
    }
    if (!best) throw new Error("dormer: the roof has too few rafters for it.");
    place = { v0: best.a + ra.width / 2, v1: best.b - ra.width / 2, m: best.m };
  }
  const plate = dm.side === lo ? supports.eaves.lo : supports.eaves.hi;
  if (plate === undefined) throw new Error(`dormer: no eaves wall on side ${dm.side}.`);
  const top = dm.top ?? 1000, rb = cfg.ridgeBeam.width, gap = 150;
  let [u0, u1] = dm.side === lo
    ? [plate + gap + ra.width, cfg.ridge.at - rb / 2 - top]
    : [cfg.ridge.at + rb / 2 + top, plate - gap - ra.width];
  // framed (Satteldachgaube, src/dormerframe.js): the opening begins where the dormer's ridge purlin meets the main
  // rafters' top and ends `frame.lower` inside the eaves wall, where the cut rafters' eaves pieces are held down
  const framing = dm.frame ? dormerFrameConfig(dm.frame, dm.label) : null;
  if (framing) {
    if ((dm.type ?? "shed") !== "gable" || explicit) throw new Error(`${dm.label}: frame is for a gable dormer placed by at and length.`);
    const d = dm.side === lo ? -1 : 1, apex = rb / 2 + top;
    const main = typeof cfg.pitch === "number" ? cfg.pitch : cfg.pitch[dm.side];
    const q = dormerLines({ pitch: main, dormerPitch: dm.pitch ?? 20, apex, clear: place.v1 - place.v0, overhang: dm.overhang ?? 300, rafter: ra.width }, framing);
    if (q.ridge.back < rb / 2) throw new Error(`${dm.label}: its ridge purlin runs into the ridge beam; a larger top.`);
    framing.apex = cfg.ridge.at + d * apex;
    [u0, u1] = [cfg.ridge.at + d * q.ridge.seat, plate - d * framing.lower].sort((a, b) => a - b);
  }
  if (u1 - u0 < 500) throw new Error("dormer: no room between the eaves wall and the ridge (top too large?).");
  const type = dm.type ?? "shed";
  if (!["shed", "gable"].includes(type)) throw new Error('dormer.type must be "shed" or "gable".');
  const op = {
    label: dm.label, kind: "dormer", side: dm.side, dormerType: type, dormerPitch: dm.pitch ?? (type === "gable" ? 20 : 15),
    u0, u1, v0: place.v0, v1: place.v1, dormerStatus: dm.status,
  };
  // the dormer's roof past its walls: `overhang` past the cheeks, `front` past the front wall, which
  // stands over the eaves wall; needed for PV on it, and the main roof's modules keep clear of it
  if (dm.pv || dm.overhang !== undefined || framing) {
    op.overhang = dm.overhang ?? 300;
    const wall = ir.walls.filter((w) => w.category === "exterior" && w.points.some((p) => Math.abs((axis === "y" ? p.x : p.y) - plate) < 1));
    const out = Math.max(0, ...wall.map((w) => w.thickness ?? 0)) / 2 + (dm.front ?? op.overhang);
    op.front = dm.side === lo ? plate - out : plate + out;
    if (dm.pv) op.pv = dm.pv;
    if (framing) { const { apex, ...f } = framing; Object.assign(op, { apex, wall: plate, framing: f }); }
    if (dm.overhang === undefined) notes.push({ code: "N_DORMER_OVERHANG", message: `${dm.label}: its roof reaches 300 past the cheeks and the front wall (ASSUMED: give overhang and front).` });
  }
  notes.push({
    code: "N_DORMER",
    message: (explicit
      ? `${dm.label}: ${type} on ${dm.side}, from ${Math.round(op.v0)} to ${Math.round(op.v1)} (${Math.round(op.v1 - op.v0)} over the cheeks, given), top ${top} below the ridge beam${dm.top === undefined ? " (ASSUMED)" : ""}; `
        + `dormer roof ${op.dormerPitch}° ${dm.pitch === undefined ? "(ASSUMED)" : "(given)"}`
      : `${dm.label === "dormer" ? "" : dm.label + ": "}${type} dormer on ${dm.side}: ${Math.round(op.v1 - op.v0)} clear (${bays} bays), about a third of the house's longer side ${Math.round(longer)}; `
        + `centred at ${Math.round(place.m)} (${dm.at === undefined ? "house middle" : "asked for"} ${Math.round(mid)}), dormer roof ${op.dormerPitch}° (ASSUMED unless given)`)
      + (type === "gable" ? `, its ridge from the front wall to the upper header ${top} below the ridge beam.` : "."),
  });
  for (const rw of cfg.roofWindows ?? []) {
    const sd = rw.side ?? sideOf(rw.across);
    if (sd === dm.side && rw.at + rw.width / 2 > op.v0 && rw.at - rw.width / 2 < op.v1) {
      notes.push({ code: "W_DORMER_CLASH", message: `${dm.label} overlaps roof window ${rw.label ?? ""} on ${sd}: move or drop one of them.` });
    }
  }
  if (op.overhang === undefined && (cfg.pv ?? []).some((p) => p.side === dm.side)) notes.push({ code: "W_DORMER_PV", message: `the slope ${dm.side} also carries PV: check the modules against the ${dm.label}.` });
  return op;
}

/**
 * One PV entry split at the fire walls across its stretch: the parts between the walls, each with
 * a numeric `along` and a `part` name; the entry itself when no fire wall crosses it.
 */
function pvParts(frame, p) {
  const zones = frame.fireWalls ?? [];
  if (!zones.length || p.fireWalls === false) return [p];
  const { box } = frame;
  const edge = (x, high) => {
    if (typeof x === "number") return x;
    const o = frame.openings.find((q) => q.side === p.side && (q.label === x || q.label.endsWith(" " + x)));
    if (!o) throw new Error(`pv: no opening "${x}" on side ${p.side}`);
    return high ? o.v1 : o.v0;
  };
  let a0 = p.along?.from !== undefined ? edge(p.along.from, true) : box.v0;
  let a1 = p.along?.to !== undefined ? edge(p.along.to, false) : box.v1;
  if (a0 > a1) [a0, a1] = [a1, a0];
  const cut = zones.filter((z) => z.f1 > a0 && z.f0 < a1).sort((x, y) => x.f0 - y.f0);
  if (!cut.length) return [p];
  if (p.columns !== undefined) throw new Error(`pv ${p.side}: "columns" with a fire wall across the field; give one entry per stretch with "along", or "fireWalls": false.`);
  const verge = p.margins?.verge ?? 300, mf = p.margins?.fireWall ?? 500;
  const portrait = (p.orientation ?? "portrait") === "portrait";
  const mv = portrait ? (p.module?.width ?? 1134) : (p.module?.length ?? 1722), gap = p.gap ?? 20;
  const ends = [{ v: a0, what: null }];
  for (const z of cut) ends.push({ v: z.f0 - mf + verge, what: z.what, side: "before" }, { v: z.f1 + mf - verge, what: z.what, side: "after" });
  ends.push({ v: a1, what: null });
  const parts = [];
  for (let i = 0; i < ends.length; i += 2) {
    const [e0, e1] = [ends[i], ends[i + 1]];
    const name = e0.what && e1.what ? `between ${e0.what} and ${e1.what}` : e1.what ? `before ${e1.what}` : `after ${e0.what}`;
    if (e1.v - e0.v - 2 * verge + gap < mv + gap) {
      frame.notes.push({ code: "N_PV_PART_EMPTY", message: `PV ${p.side} (${name}): no module fits.` });
      continue;
    }
    parts.push({ ...p, along: { from: e0.v, to: e1.v }, part: name });
  }
  frame.notes.push({
    code: "N_PV_FIREWALL",
    message: `PV ${p.side}: the field is split at ${cut.map((z) => z.what).join(", ")}, modules kept ${mf} off the wall faces (margins.fireWall, ASSUMED: the fire code decides the distance).`,
  });
  return parts;
}

/** The PV modules as CSV: side, row, column, plan rectangle (x, y), slope distances, mm; a part column with fire walls. */
export function pvCsv(frame) {
  const P = (u, v) => (frame.axis === "y" ? [u, v] : [v, u]);
  const parts = (frame.pv ?? []).some((f) => f.part) || (frame.balconyPv ?? []).length > 0 || (frame.facadePv ?? []).length > 0;
  const rows = ["side,row,col,x0,y0,x1,y1,slope_from,slope_to,wp" + (parts ? ",part" : "")];
  for (const f of frame.pv ?? []) {
    for (const mo of f.modules) {
      const [xa, ya] = P(mo.u0, mo.v0), [xb, yb] = P(mo.u1, mo.v1);
      rows.push([f.side, mo.row, mo.col, xa, ya, xb, yb, mo.s0, mo.s1].map((x) => (typeof x === "number" ? Math.round(x) : x)).join(",") + "," + f.module.wp
        + (parts ? `,"${f.part ?? ""}"` : ""));
    }
  }
  // upright on a railing: a line in plan, the slope distances are the module's own height
  for (const f of frame.balconyPv ?? []) for (const mo of f.modules) {
    rows.push([f.side, mo.row, mo.col, ...[mo.x0, mo.y0, mo.x1, mo.y1, 0, f.orientation === "landscape" ? f.module.width : f.module.length].map(Math.round), f.module.wp].join(",")
      + `,"${`${f.name}: ${mo.label}`.replace(/"/g, '""')}"`);
  }
  // on a facade: a line in plan, the slope distances are heights over the floor of level 0
  for (const f of frame.facadePv ?? []) for (const mo of f.modules) {
    const at = f.vertical ? [f.face, mo.h0, f.face, mo.h1] : [mo.h0, f.face, mo.h1, f.face];
    rows.push([f.side, mo.row, mo.col, ...[...at, mo.z0, mo.z1].map(Math.round), f.module.wp].join(",") + `,"facade ${f.side}, ${mo.orientation}"`);
  }
  return rows.join("\n") + "\n";
}

/** The cut list as CSV (type, section, length mm, count). */
export function cutListCsv(rows) {
  return "type,section_mm,length_mm,count\n" + rows.map((r) => `${r.type},${r.section.replace(/ /g, "")},${r.length},${r.count}`).join("\n") + "\n";
}

/**
 * The roof build-up above the rafters (config.buildUp = { layers: [{ name, thickness (mm), load
 * (kN/m2 of roof surface) }], exposed, screwRd }), listed from the rafters up. Gives g (layers
 * plus the rafters' own weight), the height of the roof skin over the rafters' top, and for an
 * over-rafter insulation the force down the slope the screws through it hand to each rafter.
 */
function buildUp(cfg) {
  const L = cfg.buildUp.layers ?? [];
  if (!L.length) throw new Error("buildUp.layers: give the layers above the rafters (name, thickness mm, load kN/m2).");
  const gLayers = L.reduce((s, l) => s + (l.load ?? 0), 0);
  const centres = cfg.rafter.width + cfg.rafter.clear;
  const gRafter = (ra) => (ra.width * ra.depth * 1e-6 * 4.2) / (centres / 1000); // C24/GL24h 4.2 kN/m3
  return {
    g: (ra) => gLayers + gRafter(ra),
    result(cfg2, frame) {
      const thickness = L.reduce((s, l) => s + (l.thickness ?? 0), 0);
      const pitchOf = (sd) => (typeof frame.pitch === "number" ? frame.pitch : frame.pitch[sd]);
      const sides = sideNames(frame.axis);
      // the screws carry what lies above the first layer (the boarding nailed to the rafters)
      const above = L.slice(1).reduce((s, l) => s + (l.load ?? 0), 0);
      const D = frame.design;
      const e = centres / 1000;
      const screws = sides.map((sd) => {
        const a = (pitchOf(sd) * Math.PI) / 180;
        const sl = D?.slopes?.find((q) => q.side === sd);
        const s = sl ? sl.s : 0;                       // snow on plan, kN/m2
        const Gk = above * Math.sin(a) * e;           // kN per m of rafter (along the slope)
        const Sk = s * Math.cos(a) * Math.sin(a) * e;
        const Ed = 1.35 * Gk + 1.5 * Sk;
        return { side: sd, Gk, Sk, Ed, spacing: cfg2.buildUp.screwRd ? Math.floor((cfg2.buildUp.screwRd / Ed) * 1000 / 10) * 10 : null };
      });
      return {
        layers: L, thickness, exposed: !!cfg2.buildUp.exposed,
        vertical: Object.fromEntries(sides.map((sd) => [sd, thickness / Math.cos((pitchOf(sd) * Math.PI) / 180)])),
        gLayers, gRafters: gRafter(cfg2.rafter), g: gLayers + gRafter(cfg2.rafter), screws, screwRd: cfg2.buildUp.screwRd ?? null,
      };
    },
  };
}
