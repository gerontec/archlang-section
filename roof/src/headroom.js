// Standing room under a polygon roof: a carpenter pitches the roof so that one can just stand at the edges of the attic
// rooms. Heights are taken at the inner face of each room's walls, up to the underside of the rafters.
import { habitable } from "./dormers.js";
import { wallSegs } from "./polydesign.js";

const inside = (poly, x, y) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[i], q = poly[j];
    if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) c = !c;
  }
  return c;
};
const area2 = (r) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p.x * q.y - q.x * p.y; }, 0);

/** Per habitable room of the storey the points just inside its walls: [{ room, points }]. */
export function roomEdges(ir) {
  const walls = wallSegs(ir);
  return ir.elements.filter((e) => e.kind === "room" && (e.poly || e.size) && habitable(e)).map((r) => {
    const poly = r.poly ?? [r.at, { x: r.at.x + r.size.w, y: r.at.y }, { x: r.at.x + r.size.w, y: r.at.y + r.size.h }, { x: r.at.x, y: r.at.y + r.size.h }];
    const turn = Math.sign(area2(poly)), points = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1000) return; // a jog, not a room's edge
      const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = { x: -u.y * turn, y: u.x * turn };
      const off = (p) => Math.abs((p.x - a.x) * n.x + (p.y - a.y) * n.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const w = walls.find((s) => off(s.a) < 1 && off(s.b) < 1 && ((s.a.x - mid.x) * u.x + (s.a.y - mid.y) * u.y) * ((s.b.x - mid.x) * u.x + (s.b.y - mid.y) * u.y) <= 0);
      const t = (w?.t ?? 0) / 2 + 1;
      for (let d = 300; d <= L - 300; d += 100) points.push({ x: a.x + u.x * d + n.x * t, y: a.y + u.y * d + n.y * t });
    });
    return { room: r.label ?? r.id, points };
  }).filter((r) => r.points.length);
}

/** The run up the slope (mm in plan from the eaves line) and the slope over a plan point, or null outside the roof. */
function slopeAt(frame, p) {
  const f = frame.faces.find((q) => inside(q.poly, p.x, p.y));
  if (!f) return null;
  const e = frame.edges[f.eave], L = Math.hypot(e.to.x - e.from.x, e.to.y - e.from.y);
  return { run: Math.abs((p.x - e.from.x) * (e.to.y - e.from.y) - (p.y - e.from.y) * (e.to.x - e.from.x)) / L, tan: Math.tan(((f.pitch ?? frame.pitch) * Math.PI) / 180) };
}

/** Clear height at the lowest edge of each room: [{ room, clear, at, run }], mm above the floor. */
export function headrooms(frame, ir, depth) {
  return roomEdges(ir).flatMap(({ room, points }) => {
    let low = null;
    for (const p of points) {
      const s = slopeAt(frame, p);
      if (!s) continue;
      const clear = frame.eaves + s.run * s.tan - depth * Math.hypot(1, s.tan);
      if (!low || clear < low.clear) low = { room, clear: Math.round(clear), at: { x: Math.round(p.x), y: Math.round(p.y) }, run: s.run };
    }
    return low ? [low] : [];
  });
}

/**
 * The pitch (degrees, to half a degree) that leaves `headroom` at the lowest room edge under rafters `depth` deep, with the
 * eaves line or the highest ridge at a given height. `frame` is the same roof at any one pitch: runs do not depend on it.
 */
export function pitchForRooms(frame, ir, { headroom, depth, eaves, ridgeHeight }) {
  const rooms = headrooms(frame, ir, 0);
  if (!rooms.length) return null;
  const tan0 = Math.tan((frame.pitch * Math.PI) / 180), top = Math.max(...frame.lines.flatMap((l) => [l.a.z, l.b.z])), R = (top - frame.eaves) / tan0;
  const clear = (deg) => { // at the edge nearest the eaves: the lowest at any pitch
    const t = Math.tan((deg * Math.PI) / 180), foot = eaves ?? ridgeHeight - R * t;
    return Math.min(...rooms.map((r) => foot + r.run * t)) - depth * Math.hypot(1, t);
  };
  const at = []; // every half degree a carpenter would build
  for (let deg = 20; deg <= 70; deg += 0.5) at.push({ deg, off: Math.abs(clear(deg) - headroom) });
  const best = at.reduce((p, q) => (q.off < p.off ? q : p));
  return best.off <= 60 ? best.deg : { none: true, low: Math.round(clear(20)), high: Math.round(clear(70)) };
}
