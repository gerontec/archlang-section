// The load points of the old way (purlins on posts) against the modern one (glulam ridge beams) for the same roof:
// the points stand in different places, so besides the points themselves the loads are summed by where they go down.
// delta = old way - modern, design loads Ed = 1.35 G + 1.5 S in kN.
const r2 = (v) => Math.round(v * 100) / 100;
const Ed = (q) => 1.35 * q.G + 1.5 * q.S;
const NEAR = 300; // mm: two points closer than this are one place

/** One point per place: members that meet on one support are summed. */
function places(list) {
  const out = [];
  for (const q of list) {
    const same = out.find((p) => p.on === q.on && Math.hypot(p.at.x - q.at.x, p.at.y - q.at.y) < 50);
    if (same) { same.under += ` + ${q.under}`; same.Ed += Ed(q); } else out.push({ at: q.at, under: q.under, on: q.on, stands: q.stands, Ed: Ed(q) });
  }
  return out;
}

/** The gable a point belongs to: on the wall parallel to it, or a post right at it (without a plan the gable wall is
 *  taken one overhang inside the verge, and the purlin's end support stands there). */
function gableOf(frame, q, ov) {
  if (q.stands === "outside") return null;
  let best = null;
  for (const g of frame.gables) {
    const xs = g.poly.map((p) => p.x), ys = g.poly.map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), alongY = x1 - x0 < y1 - y0;
    const within = alongY ? q.at.y > y0 - 1 && q.at.y < y1 + 1 : q.at.x > x0 - 1 && q.at.x < x1 + 1;
    const d = Math.abs(alongY ? q.at.x - x0 : q.at.y - y0);
    if (within && d < (q.on === "wall" ? 4000 : q.stands ? NEAR : ov + 50) && (!best || d < best.d)) best = { d, edge: g.edge };
  }
  return best && best.edge;
}

/** @returns {{points, groups, max, count, sum}} each { old, modern, delta } in kN (count: pieces) */
export function loadDelta(frame, old, modern, ov = 500) {
  const o = places(old.supports), m = places(modern.supports);
  const row = (a, b) => ({ old: r2(a), modern: r2(b), delta: r2(a - b) });
  // place by place: the modern points, and the old way's where they coincide
  const pairs = o.flatMap((p, i) => m.map((q, j) => ({ i, j, d: Math.hypot(p.at.x - q.at.x, p.at.y - q.at.y) }))).filter((k) => k.d < NEAR).sort((a, b) => a.d - b.d);
  const mate = new Map(), used = new Set();
  for (const k of pairs) if (!mate.has(k.i) && !used.has(k.j)) { mate.set(k.i, m[k.j]); used.add(k.j); }
  const points = [
    ...o.map((p, i) => ({ at: p.at, under: { old: p.under, modern: mate.get(i)?.under ?? null }, ...row(p.Ed, mate.get(i)?.Ed ?? 0) })),
    ...m.filter((_, j) => !used.has(j)).map((q) => ({ at: q.at, under: { old: null, modern: q.under }, ...row(0, q.Ed) })),
  ].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  // by where the load goes down
  const where = (q) => { const g = gableOf(frame, q, ov); return g !== null ? `gable ${g}` : q.stands === "outside" ? "overhang" : "inside"; };
  const sum = (list, key) => list.filter((q) => where(q) === key).reduce((s, q) => s + q.Ed, 0);
  const groups = [...frame.gables.map((g) => `gable ${g.edge}`), "inside", "overhang"].map((key) => ({ where: key, ...row(sum(o, key), sum(m, key)) })).filter((g) => g.old || g.modern);
  const eaves = (d) => Ed(d.plateSum) + d.feet.reduce((s, q) => s + Ed(q), 0);
  groups.push({ where: "eaves", ...row(eaves(old), eaves(modern)) });
  const all = (k) => groups.reduce((s, g) => s + g[k], 0), top = (l) => Math.max(0, ...l.map((q) => q.Ed));
  return { max: row(top(o), top(m)), count: { old: o.length, modern: m.length, delta: o.length - m.length }, groups, sum: row(all("old"), all("modern")), points };
}

/** What a frame is built of, for the comparison. */
export function frameSummary(d) {
  const sec = (q) => `${q.section.b}/${q.section.h}`, list = (l) => (l ?? []).map((q) => ({ label: q.label, section: sec(q), material: q.material, eta: q.eta }));
  return { rafters: { section: sec(d.rafters), material: d.rafters.material, eta: d.rafters.eta }, hipsValleys: list(d.hipsValleys), beams: [...list(d.ridgeBeams), ...list(d.purlins)],
    posts: d.posts?.length ?? d.supports.filter((q) => q.on === "post").length, collarTies: d.ties?.count ?? 0, fails: d.fails };
}

export function deltaCsv(delta) {
  const q = (v) => (v === null || v === undefined ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
  return ["kind,where,x_mm,y_mm,old_member,modern_member,old_Ed_kN,modern_Ed_kN,delta_kN",
    ...delta.points.map((p) => ["point", "", p.at.x, p.at.y, p.under.old, p.under.modern, p.old, p.modern, p.delta].map(q).join(",")),
    ...delta.groups.map((g) => ["sum", g.where, "", "", "", "", g.old, g.modern, g.delta].map(q).join(",")),
    ["sum", "all", "", "", "", "", delta.sum.old, delta.sum.modern, delta.sum.delta].join(",")].join("\n") + "\n";
}
