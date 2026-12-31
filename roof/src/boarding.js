// The boarding over the open eaves (Traufschalung): tongued and grooved boards on top of the rafters, from the eaves
// edge up to the outer face of the eaves wall, along the whole eaves. Rows from the cover width, metres and area
// without waste, and with a design block the board as a beam over the rafters.

import { beam, checkMember, MATERIALS } from "./design.js";
import { sideNames } from "./layout.js";

/**
 * @param {object} frame     layoutFrame() result, with `design` where there is one
 * @param {object} cfg       { thickness, cover, profile, material }: mm; cover = the width a board covers (Deckbreite)
 * @param {object} supports  planSupports() result: the eaves walls' axes and half widths
 */
export function eavesBoarding(frame, cfg, supports) {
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
  if (frame.design) {
    // one metre of boarding over three bays, the load square to the roof
    const b = frame.design.basis, e = frame.centres / 1000, sups = [0, e, 2 * e, 3 * e];
    const run = (q) => beam({ x0: 0, x1: 3 * e, supports: sups, uniform: [{ x0: 0, x1: 3 * e, q }] });
    out.span = frame.centres;
    out.check = frame.design.slopes.map((s) => checkMember({ section: { b: 1000, h: cfg.thickness }, mat, G: run(s.gArea * s.cos), S: run(s.s * s.cos ** 2), supports: sups, env: b }))
      .reduce((m, c) => (c.eta > m.eta ? c : m));
    if (!out.check.ok) notes.push({ code: "W_BOARDING", message: `eaves boards ${cfg.thickness} thick do not pass over rafters ${frame.centres} apart (${out.check.eta.toFixed(2)}): thicker boards or closer rafters.` });
  }
  notes.unshift({ code: "N_BOARDING", message: `eaves boarding ${out.profile} ${cfg.thickness} mm, cover ${cfg.cover}: ${sides.map((s) => `${s.side} ${s.rows} rows of ${s.length} (${Math.round(s.overhang)} from the wall in plan, ${Math.round(s.slope)} along the slope)`).join(", ")}; ${out.metres.toFixed(0)} m of boards, ${out.area.toFixed(1)} m2, without waste${out.check ? `; utilisation ${out.check.eta.toFixed(2)}` : ""}.` });
  return { ...out, notes };
}
