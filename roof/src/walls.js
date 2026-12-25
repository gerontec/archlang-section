// The masonry under a polygon roof, for the framing plan: the bearing walls of the roof's storey and of the one
// below it (where the posts stand), drawn dashed as hidden edges so that the bearings can be read off.
import { segDist, wallSegs } from "./polydesign.js";

const BEARING = 200; // mm: as in src/simpleframe.js

/** The bearing walls as plan bands: thick ones, and on the roof's own storey every exterior one (a timber wall carries the
 *  eaves too); joined ends of a wall run on to its corner. */
export function wallsUnder(plan, level) {
  if (!plan) return [];
  const own = plan.levels.find((l) => l.level === level);
  const below = plan.levels.filter((l) => l.level < level).sort((a, b) => b.level - a.level)[0];
  // of the storey below only what stands under the roof's storey: no bays or annexes outside its walls
  const rings = (own?.ir.walls ?? []).filter((w) => w.closed && w.category === "exterior").map((w) => w.points);
  const under = (p) => !rings.length || rings.some((r) => inside(r, p.x, p.y) || r.some((q, i) => segDist(p, q, r[(i + 1) % r.length]) < BEARING / 2));
  const same = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 1;
  return [own, below].filter(Boolean).flatMap((l) => {
    const segs = wallSegs(l.ir).filter((w) => w.t > 0 && Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > 1);
    return segs.filter((w) => (l === own ? w.exterior || w.t >= BEARING : w.t >= BEARING && under(w.a) && under(w.b))).map((w) => {
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
      const on = (p) => (segs.some((o) => o !== w && o.id === w.id && (same(o.a, p) || same(o.b, p))) ? w.t / 2 : 0);
      const ea = on(w.a), eb = on(w.b), r = Math.round;
      return { level: l.level, id: w.id, t: w.t, exterior: !!w.exterior, a: { x: r(w.a.x - u.x * ea), y: r(w.a.y - u.y * ea) }, b: { x: r(w.b.x + u.x * eb), y: r(w.b.y + u.y * eb) } };
    });
  });
}

const inside = (ring, x, y) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p = ring[i], q = ring[j];
    if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) c = !c;
  }
  return c;
};

/** The outline of all bands together, inside the roof's outline: line pieces [{ a, b }] without the seams between them. */
export function wallEdges(walls, ring) {
  const out = [], rects = [];
  for (const w of walls) {
    const h = w.t / 2;
    if (Math.abs(w.a.x - w.b.x) < 1) rects.push([w.a.x - h, Math.min(w.a.y, w.b.y), w.a.x + h, Math.max(w.a.y, w.b.y)]);
    else if (Math.abs(w.a.y - w.b.y) < 1) rects.push([Math.min(w.a.x, w.b.x), w.a.y - h, Math.max(w.a.x, w.b.x), w.a.y + h]);
    else if (inside(ring, w.a.x, w.a.y) && inside(ring, w.b.x, w.b.y)) { // a slanting wall: its two faces
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), n = { x: (-(w.b.y - w.a.y) / L) * h, y: ((w.b.x - w.a.x) / L) * h };
      for (const s of [1, -1]) out.push({ a: { x: w.a.x + s * n.x, y: w.a.y + s * n.y }, b: { x: w.b.x + s * n.x, y: w.b.y + s * n.y } });
    }
  }
  const axis = (v) => [...new Set(v)].sort((p, q) => p - q);
  const xs = axis([...rects.flatMap((r) => [r[0], r[2]]), ...ring.map((p) => p.x)]), ys = axis([...rects.flatMap((r) => [r[1], r[3]]), ...ring.map((p) => p.y)]);
  const cell = (i, j) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2;
    return rects.some((r) => x > r[0] && x < r[2] && y > r[1] && y < r[3]) && inside(ring, x, y);
  };
  const full = xs.map((_, i) => ys.map((__, j) => cell(i, j))), at = (i, j) => !!full[i]?.[j];
  const run = (n, edge, make) => { for (let k = 0, s = -1; k <= n; k++) { const e = k < n && edge(k); if (e && s < 0) s = k; if (!e && s >= 0) { out.push(make(s, k)); s = -1; } } };
  xs.forEach((x, i) => run(ys.length - 1, (j) => at(i - 1, j) !== at(i, j), (s, e) => ({ a: { x, y: ys[s] }, b: { x, y: ys[e] } })));
  ys.forEach((y, j) => run(xs.length - 1, (i) => at(i, j - 1) !== at(i, j), (s, e) => ({ a: { x: xs[s], y }, b: { x: xs[e], y } })));
  return out;
}

/** Where a beam lies on a wall: the plan rectangle of the bearing [x0, y0, x1, y1], or null. */
export function bearingRect(q, frame) {
  const m = frame.members.find((o) => ["purlin", "ridge beam"].includes(o.kind) && onLine(q.at, o));
  if (!m) return null;
  const alongX = Math.abs(m.a.y - m.b.y) < 1, k = alongX ? "x" : "y", o = alongX ? "y" : "x";
  const w = (frame.walls ?? []).filter((s) => Math.abs(s.a[k] - s.b[k]) < 1 && Math.abs(s.a[k] - q.at[k]) <= s.t / 2 + 1 && q.at[o] >= Math.min(s.a[o], s.b[o]) && q.at[o] <= Math.max(s.a[o], s.b[o])).sort((a, b) => b.level - a.level || b.t - a.t)[0];
  if (!w) return null;
  const h = w.t / 2, b = m.width / 2, c = w.a[k];
  return alongX ? [c - h, q.at.y - b, c + h, q.at.y + b] : [q.at.x - b, c - h, q.at.x + b, c + h];
}
const onLine = (p, m) => {
  const dx = m.b.x - m.a.x, dy = m.b.y - m.a.y, L = Math.hypot(dx, dy), u = ((p.x - m.a.x) * dx + (p.y - m.a.y) * dy) / L;
  return u > -1 && u < L + 1 && Math.abs((p.x - m.a.x) * dy - (p.y - m.a.y) * dx) / L < 5;
};
