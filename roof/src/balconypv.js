// PV modules upright on the balcony railings, read off the plan: every `outdoor … balcony` with a
// railing on the side asked for, on every storey. Not a structural, electrical or glazing design: a
// module that serves as the barrier needs its approval as one.

const EDGE = { N: "top", S: "bottom", W: "left", E: "right" };

/**
 * @param {Array<{level, name, ir}>} levels  resolvePlan()'s storeys
 * @param {object} cfg  { side "N"|"S"|"E"|"W", module, orientation ("landscape"), count (per balcony,
 *                      default 1), gap (20), margin (50, to the railing's ends), tilt (90), levels }
 * @returns {{fields: object[], notes: object[]}}  a field a storey; modules as plan stretches x0..x1, y0..y1
 */
export function layoutBalconyPv(levels, cfg) {
  const { side } = cfg, edge = EDGE[side];
  if (!edge) throw new Error("balconyPv.side: N, S, E or W (the railing that carries the modules).");
  const mod = { length: 1722, width: 1134, wp: 430, ...cfg.module };
  const orientation = cfg.orientation ?? "landscape", gap = cfg.gap ?? 20, margin = cfg.margin ?? 50, want = cfg.count ?? 1, tilt = cfg.tilt ?? 90;
  if (!["portrait", "landscape"].includes(orientation)) throw new Error('balconyPv.orientation: "portrait" or "landscape".');
  if (!(Number.isInteger(want) && want > 0)) throw new Error("balconyPv.count: modules a balcony, a whole number from 1.");
  if (!(tilt > 0 && tilt <= 90)) throw new Error("balconyPv.tilt: degrees from the horizontal, 90 = upright.");
  const [len, high] = orientation === "landscape" ? [mod.length, mod.width] : [mod.width, mod.length];
  const alongX = side === "N" || side === "S";
  const fields = [], notes = [], short = [];
  for (const l of levels) {
    if (cfg.levels && !cfg.levels.includes(l.level)) continue;
    const balconies = l.ir.elements.filter((e) => e.kind === "outdoor" && e.surface === "balcony" && e.at && e.size && (e.rail ?? []).includes(edge))
      .sort((a, b) => (alongX ? a.at.x - b.at.x : a.at.y - b.at.y));
    const modules = [];
    balconies.forEach((b, k) => {
      const w = alongX ? b.size.w : b.size.h, p = alongX ? b.at.x : b.at.y;
      const fit = Math.max(0, Math.floor((w - 2 * margin + gap + 1e-6) / (len + gap))), n = Math.min(want, fit);
      if (n < want) short.push(`${b.label ?? b.id} (${l.name}): ${n} of ${want}, ${Math.round(w)} wide, ${want * len + (want - 1) * gap + 2 * margin} needed`);
      const q = { N: b.at.y, S: b.at.y + b.size.h, W: b.at.x, E: b.at.x + b.size.w }[side];
      for (let i = 0; i < n; i++) {
        const a = p + (w - n * len - (n - 1) * gap) / 2 + i * (len + gap);
        modules.push({ balcony: b.id, label: b.label ?? b.id, row: k + 1, col: i + 1, ...(alongX ? { x0: a, x1: a + len, y0: q, y1: q } : { x0: q, x1: q, y0: a, y1: a + len }) });
      }
    });
    if (balconies.length) fields.push({ level: l.level, name: l.name, side, tilt, module: mod, orientation, balconies: balconies.length, count: modules.length, kwp: (modules.length * mod.wp) / 1000, modules });
  }
  const total = fields.reduce((s, f) => s + f.count, 0);
  if (!fields.length) notes.push({ code: "W_PV_BALCONY_NONE", message: `balconyPv: the plan has no balcony with a railing on ${side}.` });
  else notes.push({ code: "N_PV_BALCONY", message: `PV on the balcony railings ${side}, ${tilt}°: ${total} modules ${mod.length} x ${mod.width} ${orientation} (${fields.map((f) => `${f.name}: ${f.count}`).join(", ")}), ${((total * mod.wp) / 1000).toFixed(2)} kWp; each ${high} high. A module that is the barrier itself needs its approval as one.` });
  if (short.length) notes.push({ code: "W_PV_BALCONY_SHORT", message: `balcony too narrow for the modules asked for: ${short.join("; ")}.` });
  return { fields, notes };
}
