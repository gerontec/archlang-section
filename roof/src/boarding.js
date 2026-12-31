// The boarding over the open eaves (Traufschalung): tongued and grooved boards on top of the rafters, from the eaves
// edge up to the outer face of the eaves wall, along the whole eaves. Rows from the cover width, metres and area
// without waste, and with a design block the board as a beam over the rafters.

import { beam, checkMember, MATERIALS } from "./design.js";
import { sideNames } from "./layout.js";
import { dormerRoof } from "./dormerpv.js";

/**
 * @param {object} frame     layoutFrame() result, with `design` where there is one
 * @param {object} cfg       { thickness, cover, profile, material }: mm; cover = the width a board covers (Deckbreite)
 * @param {number} mouth     depth of the rafters' birdsmouth, for the check of the notched rafter
 * cfg.notch: the rafters are let in by the boards' thickness, so that boards and rafters are flush. cfg.verge: boards over
 * the verges too, from the verge to the gable wall's outer face. A framed dormer's roof is boarded all over.
 * @param {object} supports  planSupports() result: the eaves walls' axes and half widths
 */
export function eavesBoarding(frame, cfg, supports, mouth = 0) {
  for (const k of ["thickness", "cover"]) if (!(cfg[k] > 0)) throw new Error(`eavesBoarding.${k}: a number of mm.`);
  const mat = MATERIALS[cfg.material ?? "C24"];
  if (!mat) throw new Error(`eavesBoarding.material: one of ${Object.keys(MATERIALS).join(", ")}.`);
  const { box } = frame, [lo, hi] = sideNames(frame.axis), notes = [];
  const sides = [lo, hi].map((side) => {
    const low = side === lo, axis = low ? supports.eaves.lo : supports.eaves.hi;
    if (axis === undefined) throw new Error(`eavesBoarding: no eaves wall on side ${side}.`);
    const face = low ? axis - supports.eavesHalf.lo : axis + supports.eavesHalf.hi, edge = low ? box.u0 : box.u1;
    const overhang = Math.abs(face - edge), pitch = typeof frame.pitch === "number" ? frame.pitch : frame.pitch[side];
    const cos = Math.cos((pitch * Math.PI) / 180), slope = overhang / cos, rows = Math.ceil(slope / cfg.cover - 1e-6);
    const length = Math.round(box.v1 - box.v0);
    return { side, u0: Math.min(face, edge), u1: Math.max(face, edge), v0: box.v0, v1: box.v1, overhang, slope, cos, rows, length, metres: (rows * length) / 1000, area: (slope * length) / 1e6 };
  });
  const sum = (k) => sides.reduce((t, s) => t + s[k], 0);
  const out = { thickness: cfg.thickness, cover: cfg.cover, profile: cfg.profile ?? "T&G", material: mat.name, sides, metres: sum("metres"), area: sum("area") };
  // over the verges: from the edge to the gable wall's outer face, above the eaves boards up to the ridge
  if (cfg.verge) {
    out.verges = sides.flatMap((s) => {
      const axis = s.side === lo ? supports.eaves.lo : supports.eaves.hi, ends = (supports.walls?.(axis) ?? []).sort((a, b) => a.v - b.v);
      if (ends.length < 2) throw new Error("eavesBoarding.verge: no gable walls at both ends.");
      const v = [[box.v0, ends[0].v - ends[0].half], [ends.at(-1).v + ends.at(-1).half, box.v1]];
      const u = s.side === lo ? [s.u1, frame.ridge] : [frame.ridge, s.u0], slope = (u[1] - u[0]) / s.cos;
      return v.filter(([a, b]) => b - a > 1).map(([v0, v1]) => ({ side: s.side, u0: u[0], u1: u[1], v0, v1, slope, cos: s.cos, rows: Math.ceil(slope / cfg.cover - 1e-6), length: Math.round(v1 - v0) }));
    });
    for (const s of out.verges) { s.metres = (s.rows * s.length) / 1000; s.area = (s.slope * s.length) / 1e6; }
  }
  const framed = frame.openings.filter((q) => q.framing && q.headers?.length);
  if (framed.length) out.dormers = framed.map((op) => {
    const R = dormerRoof(frame, op), slope = R.half / Math.cos((op.dormerPitch * Math.PI) / 180), back = R.valley(R.half);
    return { label: op.label, rows: 2 * Math.ceil(slope / cfg.cover), length: Math.round(R.depth), area: (2 * slope * (R.depth - back / 2)) / 1e6 };
  });
  for (const s of out.dormers ?? []) s.metres = (s.rows * s.length) / 1000;
  if (cfg.notch) {
    const w = frame.members.find((m) => m.type === "rafter").section[0];
    out.notch = { depth: cfg.thickness, verge: frame.lines.filter((c) => (out.verges ?? []).some((s) => c + w / 2 > s.v0 && c - w / 2 < s.v1)) };
    if (frame.design) {
      // the overhang's moment on the rafter weakened by the birdsmouth from below and the notch from above; a rafter let in all along
      const D = frame.design, b = D.basis, h = D.rafter.section.h, checks = [];
      for (const s of D.slopes) {
        const net = h - mouth - cfg.thickness, M = ((1.35 * s.gh + 1.5 * s.sh) * s.xp ** 2) / 2, c = D.rafter.checks.find((q) => q.side === s.side), u = c.uls[1];
        checks.push({ where: `eaves ${s.side}`, net, eta: (M * 1e6) / ((w * net * net) / 6) / u.fmd });
        for (const v of out.notch.verge) {
          const i = frame.lines.indexOf(v), hn = h - cfg.thickness, near = (k) => (frame.lines[k] === undefined ? 2 * Math.abs((k < 0 ? box.v0 : box.v1) - v) : Math.abs(frame.lines[k] - v)), share = (near(i - 1) + near(i + 1)) / 2 / b.centres;
          const eta = share * Math.max(u.eta_m * (h / hn) ** 2, u.eta_v * (h / hn), ...c.sls.map((q) => q.eta * (h / hn) ** 3));
          // let in all along it is weaker: wider where that is needed
          const wide = [w, ...[120, 140, 160, 180, 200].filter((x) => x > w)].find((x) => (eta * w) / x <= 1) ?? w;
          if (wide > (out.notch.widths?.[v] ?? w)) (out.notch.widths ??= {})[v] = wide;
          checks.push({ where: `verge rafter ${Math.round(v)} ${s.side}`, line: v, net: hn, eta });
        }
      }
      for (const c of checks) if (c.line !== undefined) { c.width = out.notch.widths?.[c.line] ?? w; c.eta *= w / c.width; }
      out.notch.checks = checks;
      for (const [v, b] of Object.entries(out.notch.widths ?? {})) notes.push({ code: "N_VERGE_RAFTER", message: `verge rafter at ${Math.round(v)}: ${b} wide, as it is let in ${cfg.thickness} all along for the boards.` });
      out.notch.eta = Math.max(...checks.map((c) => c.eta));
      if (out.notch.eta > 1) { const c = checks.find((q) => q.eta === out.notch.eta); notes.push({ code: "W_BOARDING_NOTCH", message: `the rafter notched ${cfg.thickness} for the boards does not pass at ${c.where} (${c.eta.toFixed(2)}).` }); }
    }
  }
  if (frame.design) {
    // one metre of boarding over three bays, the load square to the roof
    const b = frame.design.basis, e = frame.centres / 1000, sups = [0, e, 2 * e, 3 * e];
    const run = (q) => beam({ x0: 0, x1: 3 * e, supports: sups, uniform: [{ x0: 0, x1: 3 * e, q }] });
    out.span = frame.centres;
    out.check = frame.design.slopes.map((s) => checkMember({ section: { b: 1000, h: cfg.thickness }, mat, G: run(s.gArea * s.cos), S: run(s.s * s.cos ** 2), supports: sups, env: b }))
      .reduce((m, c) => (c.eta > m.eta ? c : m));
    if (!out.check.ok) notes.push({ code: "W_BOARDING", message: `eaves boards ${cfg.thickness} thick do not pass over rafters ${frame.centres} apart (${out.check.eta.toFixed(2)}): thicker boards or closer rafters.` });
  }
  notes.unshift({ code: "N_BOARDING", message: `eaves boarding ${out.profile} ${cfg.thickness} mm, cover ${cfg.cover}: ${sides.map((s) => `${s.side} ${s.rows} rows of ${s.length} (${Math.round(s.overhang)} from the wall in plan, ${Math.round(s.slope)} along the slope)`).join(", ")}; ${out.metres.toFixed(0)} m of boards, ${out.area.toFixed(1)} m2, without waste${out.notch ? `; rafters notched ${out.notch.depth} for the boards${out.notch.eta ? ` (${out.notch.eta.toFixed(2)})` : ""}` : ""}${out.verges ? `; verges ${out.verges.reduce((t, s) => t + s.area, 0).toFixed(1)} m2 more` : ""}${out.dormers ? `; dormer roofs ${out.dormers.reduce((t, s) => t + s.area, 0).toFixed(1)} m2 more` : ""}${out.check ? `; utilisation ${out.check.eta.toFixed(2)}` : ""}.` });
  return { ...out, notes };
}
