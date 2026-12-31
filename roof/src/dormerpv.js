// PV modules on a dormer's own roof. Works in the frame's local coordinates (u across the main ridge,
// v along it), with a = the plan distance from where the dormer's ridge (or a shed dormer's top) meets
// the main roof, out to its front edge, and t = the distance down the dormer's own slope.
// Not a structural or electrical design, like pv.js.

const rad = (d) => (d * Math.PI) / 180;

/** A dormer roof's plan geometry: its faces, and how far the valley has run at a given offset. */
export function dormerRoof(frame, op) {
  const lo = op.side === (frame.axis === "y" ? "W" : "N");
  const apex = op.apex ?? (lo ? op.u1 : op.u0), depth = Math.abs(op.front - apex);
  const main = typeof frame.pitch === "number" ? frame.pitch : frame.pitch[op.side];
  const ov = op.overhang, vm = (op.v0 + op.v1) / 2, half = (op.v1 - op.v0) / 2 + ov;
  // both roofs fall from the apex: at d beside the dormer's ridge its roof meets the main one here
  const valley = (d) => (op.dormerType === "gable" ? (d * Math.tan(rad(op.dormerPitch))) / Math.tan(rad(main)) : 0);
  const U = (a) => (lo ? apex - a : apex + a);
  const outline = op.dormerType === "gable"
    ? [[U(0), vm], [U(valley(half)), vm - half], [U(depth), vm - half], [U(depth), vm + half], [U(valley(half)), vm + half]]
    : [[U(0), vm - half], [U(depth), vm - half], [U(depth), vm + half], [U(0), vm + half]];
  return { depth, vm, half, valley, U, outline };
}

/**
 * @param {object} frame  layoutFrame() result
 * @param {object} op     a dormer opening with `front`, `overhang` and `pv` (module, orientation, gap,
 *                        margins {ridge, eaves, valley, front}, lift)
 */
export function layoutDormerPv(frame, op) {
  const pv = op.pv === true ? {} : op.pv;
  const mod = { length: 1722, width: 1134, wp: 430, ...pv.module };
  const gap = pv.gap ?? 20, m = { ridge: 50, eaves: 50, valley: 100, front: 100, ...pv.margins };
  const gable = op.dormerType === "gable", R = dormerRoof(frame, op), cos = Math.cos(rad(op.dormerPitch));
  const slope = (gable ? R.half : R.depth) / cos;
  const faces = gable ? (frame.axis === "y" ? ["N", "S"] : ["W", "E"]) : [op.side];

  const lay = (orientation) => {
    const [mt, ml] = orientation === "portrait" ? [mod.length, mod.width] : [mod.width, mod.length];
    const room = slope - m.ridge - m.eaves, rows = Math.max(0, Math.floor((room + gap + 1e-6) / (mt + gap)));
    const t0 = m.ridge + (room - rows * mt - (rows - 1) * gap) / 2;
    const modules = [];
    let row = 0;
    for (const [k, face] of faces.entries()) for (let r = 0; r < rows; r++) {
      row += 1;
      const d0 = (t0 + r * (mt + gap)) * cos, d1 = d0 + mt * cos;
      // along the dormer's ridge (gable), or across the whole width (shed)
      const [from, to] = gable ? [R.valley(d1) + m.valley, R.depth - m.front] : [R.vm - R.half + m.valley, R.vm + R.half - m.valley];
      const n = Math.max(0, Math.floor((to - from + gap + 1e-6) / (ml + gap)));
      const p0 = (from + to - n * ml - (n - 1) * gap) / 2;
      for (let c = 0; c < n; c++) {
        const p = p0 + c * (ml + gap);
        const [ua, ub] = gable ? [R.U(p), R.U(p + ml)] : [R.U(d0), R.U(d1)];
        const [va, vb] = !gable ? [p, p + ml] : k === 0 ? [R.vm - d1, R.vm - d0] : [R.vm + d0, R.vm + d1];
        const s0 = slope - (t0 + r * (mt + gap)) - mt;
        modules.push({ row, col: c + 1, s0, s1: s0 + mt, v0: va, v1: vb, side: op.side, face, u0: Math.min(ua, ub), u1: Math.max(ua, ub) });
      }
    }
    return { orientation, modules, rows: row };
  };
  const tried = (pv.orientation ? [pv.orientation] : ["portrait", "landscape"]).map(lay);
  const best = tried.reduce((a, b) => (b.modules.length > a.modules.length ? b : a));
  const { modules, rows, orientation } = best, kwp = (modules.length * mod.wp) / 1000;
  const size = `${Math.round(slope)} mm of slope${gable ? " a face" : ""}, ${Math.round(gable ? R.depth : 2 * R.half)} mm along it`;
  const notes = [modules.length
    ? { code: "N_PV_DORMER", message: `PV on ${op.label}: ${modules.length} modules ${mod.length} x ${mod.width} ${orientation}, ${faces.map((f) => `${modules.filter((q) => q.face === f).length} facing ${f}`).join(", ")}, ${kwp.toFixed(2)} kWp (${size}).` }
    : { code: "W_PV_DORMER_EMPTY", message: `PV on ${op.label}: no module ${mod.length} x ${mod.width} fits (${size}, margins ridge ${m.ridge}, eaves ${m.eaves}, valley ${m.valley}, front ${m.front}).` }];
  return {
    side: op.side, dormer: op.label, part: op.label, faces, pitch: op.dormerPitch, module: mod, orientation, gap, margins: m,
    lift: pv.lift ?? 120, rows, perRow: Array.from({ length: rows }, (_, i) => modules.filter((q) => q.row === i + 1).length),
    count: modules.length, kwp, shift: 0, modules, notes,
  };
}
