// PV modules on a slope of the gable roof: rows from the eaves (or from just below a roof window)
// up to the ridge, modules left out near roof windows and chimneys, optional maintenance lanes,
// and the field slid along the ridge to keep the most modules.
//
// Works in the frame's local coordinates (u across the ridge, v along it, see layout.js) and in
// the slope distance s, measured along the slope from the eaves edge up. Not a structural or
// electrical design: no loads, fixings, strings or yields.

const r1 = (x) => Math.round(x);

/**
 * @param {object} frame  the result of `layoutFrame` (box, ridge, pitch, axis, openings)
 * @param {object} pv     one field: see README, "PV"
 * @param {number} ridgeBeamWidth
 */
export function layoutPv(frame, pv, ridgeBeamWidth) {
  const { box, ridge, axis } = frame;
  const side = pv.side;
  const pitch = typeof frame.pitch === "number" ? frame.pitch : frame.pitch[side];
  const cos = Math.cos((pitch * Math.PI) / 180);
  const lo = side === (axis === "y" ? "W" : "N");
  const notes = [];

  const mod = { length: 1722, width: 1134, wp: 430, ...pv.module };
  const portrait = (pv.orientation ?? "portrait") === "portrait";
  const ms = portrait ? mod.length : mod.width;   // along the slope
  const mv = portrait ? mod.width : mod.length;   // along the ridge
  const gap = pv.gap ?? 20;
  // opening: round roof windows; chimney: on top of the chimney's own clearance (in the opening)
  const m = { eaves: 300, ridge: 300, verge: 300, opening: 300, chimney: 0, ...pv.margins };

  // slope distance from the eaves edge <-> plan u
  const sOf = (u) => (lo ? (u - box.u0) / cos : (box.u1 - u) / cos);
  const uOf = (s) => (lo ? box.u0 + s * cos : box.u1 - s * cos);
  const sTop = (lo ? ridge - ridgeBeamWidth / 2 - box.u0 : box.u1 - ridge - ridgeBeamWidth / 2) / cos - m.ridge;

  // the openings on this slope, in (s, v)
  const ops = frame.openings.filter((o) => o.side === side).map((o) => {
    const sa = sOf(o.u0), sb = sOf(o.u1);
    return { label: o.label, kind: o.kind, s0: Math.min(sa, sb), s1: Math.max(sa, sb), v0: o.v0 - (o.overhang ?? 0), v1: o.v1 + (o.overhang ?? 0) }; // a dormer's roof past its cheeks
  });
  const find = (label) => {
    const o = ops.find((x) => x.label === label || x.label.endsWith(" " + label));
    if (!o) throw new Error(`pv: no opening "${label}" on side ${side} (have: ${ops.map((x) => x.label).join(", ")})`);
    return o;
  };

  // the stretch along the ridge the field may use: numbers, or an opening's far edge
  const edge = (x, towardsHigh) => (typeof x === "number" ? x : towardsHigh ? find(x).v1 : find(x).v0);
  let a0 = pv.along?.from !== undefined ? edge(pv.along.from, true) : box.v0;
  let a1 = pv.along?.to !== undefined ? edge(pv.along.to, false) : box.v1;
  if (a0 > a1) [a0, a1] = [a1, a0];
  const maxCols = Math.floor((a1 - a0 - 2 * m.verge + gap) / (mv + gap));
  const cols = pv.columns ?? maxCols;
  const fw = cols * mv + (cols - 1) * gap;
  const end = (a1 - a0 - fw) / 2;
  if (end < m.verge - 0.5) throw new Error(`pv: ${cols} modules of ${mv} do not fit along ${r1(a1 - a0)} with ${m.verge} at the ends (${r1(end)} left).`);

  // rows: the first one at the eaves margin, or with its top `gap` below a roof window
  let below = null, s1;
  if (pv.firstRow?.below) {
    below = find(pv.firstRow.below);
    s1 = below.s0 - (pv.firstRow.gap ?? m.opening) - ms;
    if (s1 < (pv.firstRow.eavesMin ?? 50)) throw new Error(`pv: the first row does not fit below ${below.label} (${r1(s1)} from the eaves edge).`);
  } else {
    s1 = m.eaves;
  }
  const feet = [];
  for (let s = s1; s + ms <= sTop + 1e-6; s += ms + gap) feet.push(s);
  if (pv.rows) feet.length = Math.min(feet.length, pv.rows);
  if (!feet.length) throw new Error("pv: no row fits between the eaves and the ridge.");

  const lanes = (pv.lanes ?? []).map((l) => ({ op: find(l.from), towards: l.towards }));
  const north = (t) => (axis === "y" ? t === "N" : t === "W"); // towards smaller v

  // the gap kept below an opening: the first row's own gap under the window it starts below
  const lowGap = (o) => (o === below ? (pv.firstRow.gap ?? m.opening) : o.kind === "chimney" ? m.chimney : m.opening);
  function place(v0) {
    const cells = [];
    feet.forEach((sf, row) => {
      for (let k = 0; k < cols; k++) {
        const va = v0 + k * (mv + gap), vb = va + mv, sa = sf, sb = sf + ms;
        const near = ops.some((o) => {
          const mg = o.kind === "chimney" ? m.chimney : m.opening;
          return sb > o.s0 - lowGap(o) && sa < o.s1 + mg && vb > o.v0 - mg && va < o.v1 + mg;
        });
        if (near) continue;
        const inLane = lanes.some(({ op, towards }) => sb > op.s0 - lowGap(op) && sa < op.s1 + m.opening
          && (north(towards) ? vb <= op.v0 - m.opening + 1e-6 : va >= op.v1 + m.opening - 1e-6));
        if (inLane) continue;
        cells.push({ row: row + 1, col: k + 1, s0: sa, s1: sb, v0: va, v1: vb });
      }
    });
    return cells;
  }

  // slide the field along the ridge, within what the verge margin allows, for the most modules
  const base = a0 + end;
  const slack = Math.max(0, end - m.verge);
  let best = { shift: 0, cells: place(base) };
  if (pv.slide !== false) {
    for (let d = 5; d <= slack; d += 5) {
      for (const sh of [-d, d]) {
        const c = place(base + sh);
        if (c.length > best.cells.length) best = { shift: sh, cells: c };
      }
    }
  }
  const cells = best.cells;
  const perRow = feet.map((_, i) => cells.filter((c) => c.row === i + 1).length);
  const modules = cells.map((c) => {
    const ua = uOf(c.s0), ub = uOf(c.s1);
    return { ...c, side, u0: Math.min(ua, ub), u1: Math.max(ua, ub) };
  });
  const kwp = (modules.length * mod.wp) / 1000;
  notes.push({
    code: "N_PV_FIELD",
    message: `PV ${side}: ${modules.length} modules ${mod.length} x ${mod.width} ${portrait ? "portrait" : "landscape"} in ${feet.length} rows (${perRow.join(" / ")}), ${kwp.toFixed(2)} kWp at ${mod.wp} Wp`
      + (best.shift ? `; slid ${best.shift > 0 ? "+" : ""}${best.shift} along the ridge` : "") + ".",
  });
  if (sTop - (feet.at(-1) + ms) > ms + gap) notes.push({ code: "N_PV_ROOM_LEFT", message: `PV ${side}: room for another row below the ridge.` });
  return {
    side, pitch, module: mod, orientation: portrait ? "portrait" : "landscape", gap, margins: m, lift: pv.lift ?? 120,
    rows: feet.length, perRow, count: modules.length, kwp, shift: best.shift, eaves: lo ? box.u0 : box.u1,
    modules, notes,
  };
}
