// The eaves outline read off the plan's exterior walls, and the overhang measured between a drawn outline and those walls.
import { wallSegs } from "./polydesign.js";

export const OVERHANG = 500; // mm, where nothing says otherwise

const area2 = (r) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p.x * q.y - q.x * p.y; }, 0);
const unit = (a, b) => { const L = Math.hypot(b.x - a.x, b.y - a.y); return { x: (b.x - a.x) / L, y: (b.y - a.y) / L, L }; };

/** The storey's largest closed exterior wall, its outer face moved out by `overhang`: an outline ring, or null without one. */
export function outlineFromWalls(ir, overhang) {
  const w = (ir.walls ?? []).filter((q) => q.closed && q.category === "exterior" && q.points.length > 2)
    .sort((p, q) => Math.abs(area2(q.points)) - Math.abs(area2(p.points)))[0];
  if (!w) return null;
  // corners only: points in line with their neighbours carry no edge of their own
  const P = w.points.filter((p, i, a) => {
    const u = unit(a.at(i - 1), p), v = unit(p, a[(i + 1) % a.length]);
    return Math.abs(u.x * v.y - u.y * v.x) > 1e-6;
  });
  const s = Math.sign(area2(P)), d = (w.thickness ?? 0) / 2 + overhang, n = P.length;
  const ring = P.map((p, i) => { // both edges at the corner moved out by d
    const u = unit(P[(i + n - 1) % n], p), v = unit(p, P[(i + 1) % n]), k = (s * d) / (u.x * v.y - u.y * v.x);
    return { x: Math.round(p.x + (u.x - v.x) * k), y: Math.round(p.y + (u.y - v.y) * k) };
  });
  const turned = P.some((p, i) => { const u = unit(p, P[(i + 1) % n]), a = ring[i], b = ring[(i + 1) % n]; return (b.x - a.x) * u.x + (b.y - a.y) * u.y <= 0; });
  if (turned) throw new Error(`polygonRoof: a recess in wall ${w.id} is narrower than twice the overhang of ${overhang} mm; give polygonRoof.outline.`);
  return { ring, wall: w.id };
}

/**
 * The overhang at the eaves: from the outline in to the outer face of the nearest exterior wall along it. Returns what most
 * of the eaves' length has, with the least and the greatest: { overhang, min, max }, or null where no wall runs along them.
 */
export function measureOverhang(ring, edges, ir) {
  const segs = wallSegs(ir).filter((w) => w.exterior && Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > 1), s = Math.sign(area2(ring)), bins = new Map();
  ring.forEach((a, i) => {
    if (edges[i] !== "eave") return;
    const u = unit(a, ring[(i + 1) % ring.length]), n = { x: -u.y * s, y: u.x * s }; // n points into the house
    const at = (p) => ({ t: (p.x - a.x) * u.x + (p.y - a.y) * u.y, d: (p.x - a.x) * n.x + (p.y - a.y) * n.y });
    const along = segs.map((w) => ({ p: at(w.a), q: at(w.b), h: w.t / 2 })).filter((w) => Math.abs(w.p.d - w.q.d) < 1);
    for (let t = 50; t < u.L; t += 100) {
      const d = Math.min(...along.filter((w) => t >= Math.min(w.p.t, w.q.t) - w.h && t <= Math.max(w.p.t, w.q.t) + w.h).map((w) => w.p.d - w.h).filter((v) => v >= -1));
      if (d <= 2000) { const k = Math.max(0, Math.round(d / 10) * 10); bins.set(k, (bins.get(k) ?? 0) + 1); }
    }
  });
  if (!bins.size) return null;
  const total = [...bins.values()].reduce((p, q) => p + q, 0), real = [...bins].filter(([, c]) => c >= total * 0.05).map(([k]) => k);
  return { overhang: [...bins].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0][0], min: Math.min(...real), max: Math.max(...real) };
}
