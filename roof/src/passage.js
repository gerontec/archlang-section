// The drive-through of a barn or hall, read from the plan: two gates that face each other in opposite exterior walls.
// Posts keep clear of the strip between them (src/simpleframe.js).

const GATE = 2400; // mm: a door or opening this wide is a gate, and two gates must share this much to drive through
/** mm from the passage's side to the axis of the posts and purlins beside it: half the largest section picked, 200; more for a larger given one. */
export const BESIDE = 100;

/** [{ axis, x0, y0, x1, y1, width, gates, head? }]: axis is the way one drives, width the clear width both gates leave. */
export function passages(ir, walls) {
  const gates = (ir?.elements ?? []).filter((q) => (q.kind === "door" || q.kind === "opening") && q.host && q.width >= GATE).flatMap((q) => {
    const { a, b } = q.host, wallAlong = Math.abs(a.x - b.x) < 1 ? "y" : Math.abs(a.y - b.y) < 1 ? "x" : null;
    const outer = wallAlong && walls.some((w) => w.exterior && Math.hypot(w.a.x - w.b.x, w.a.y - w.b.y) > 1
      && Math.abs((w.b.x - w.a.x) * (q.at.y - w.a.y) - (w.b.y - w.a.y) * (q.at.x - w.a.x)) / Math.hypot(w.a.x - w.b.x, w.a.y - w.b.y) < 5
      && Math.min(w.a[wallAlong], w.b[wallAlong]) <= q.at[wallAlong] && Math.max(w.a[wallAlong], w.b[wallAlong]) >= q.at[wallAlong]);
    return outer ? [{ id: q.id, axis: wallAlong === "y" ? "x" : "y", d: q.at[wallAlong === "y" ? "x" : "y"], lo: q.at[wallAlong] - q.width / 2, hi: q.at[wallAlong] + q.width / 2, head: q.head }] : [];
  });
  const out = [];
  gates.forEach((g, i) => gates.slice(i + 1).forEach((h) => {
    if (g.axis !== h.axis || Math.abs(g.d - h.d) < 2000) return;
    const lo = Math.max(g.lo, h.lo), hi = Math.min(g.hi, h.hi), d0 = Math.min(g.d, h.d), d1 = Math.max(g.d, h.d);
    if (hi - lo < GATE) return;
    const heads = [g.head, h.head].filter((v) => v > 0);
    out.push({ axis: g.axis, ...(g.axis === "x" ? { x0: d0, x1: d1, y0: lo, y1: hi } : { x0: lo, x1: hi, y0: d0, y1: d1 }), width: Math.round(hi - lo), gates: [g.id, h.id], ...(heads.length ? { head: Math.min(...heads) } : {}) });
  }));
  return out;
}
