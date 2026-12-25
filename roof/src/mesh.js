// The roof of a polygon frame (src/hipped.js) as one closed solid: the faces' tops as the skeleton
// computed them, the same surface `thickness` lower, and the rim between. The faces meet along the
// ridges, hips and valleys, so there is no gap at a ridge crossing. For a 3D view, not for joinery.

const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1.5;

/** Ear clipping of a simple plan polygon: triples of indices into it. */
function triangulate(poly) {
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const area = poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p.x * q.y - q.x * p.y; }, 0);
  const sg = Math.sign(area), idx = poly.map((_, i) => i), out = [];
  while (idx.length > 3) {
    let best = -1, bestQ = 0;
    for (let i = 0; i < idx.length; i++) {
      const [ia, ib, ic] = [idx.at(i - 1), idx[i], idx[(i + 1) % idx.length]], [a, b, c] = [poly[ia], poly[ib], poly[ic]];
      const ar = sg * cross(a, b, c);
      if (ar <= 1) continue; // reflex or in line
      if (idx.some((k) => k !== ia && k !== ib && k !== ic && sg * cross(a, b, poly[k]) >= 0 && sg * cross(b, c, poly[k]) >= 0 && sg * cross(c, a, poly[k]) >= 0)) continue;
      // the fattest ear first: no triangle is left without area where points lie in line
      const q = ar / Math.max(Math.hypot(a.x - b.x, a.y - b.y), Math.hypot(b.x - c.x, b.y - c.y), Math.hypot(c.x - a.x, c.y - a.y)) ** 2;
      if (q > bestQ) { best = i; bestQ = q; }
    }
    if (best < 0) throw new Error("roofMesh: a roof face is not a simple polygon.");
    out.push([idx.at(best - 1), idx[best], idx[(best + 1) % idx.length]]);
    idx.splice(best, 1);
  }
  out.push([...idx]);
  return out;
}

/**
 * @param {object} frame planPolygonRoof() result
 * @param {{thickness?: number}} [o] vertical thickness of the solid, mm (default 200)
 * @returns {{positions:[number,number,number][], triangles:[number,number,number][], thickness:number}}
 *   plan x and y (y down, as ArchLang's) and z above the storey's floor, mm; the triangles run
 *   counter-clockwise seen from outside in the right-handed axes (x, z up, y)
 */
export function roofMesh(frame, o = {}) {
  if (frame.type !== "polygon") throw new Error("roofMesh: only a polygon roof's frame.");
  const th = o.thickness ?? 200;
  const top = [];
  const vid = (p) => { 
    const i = top.findIndex((q) => near(p, q));
    if (i < 0) return top.push({ x: p.x, y: p.y, z: p.z }) - 1;
    if (Math.abs(top[i].z - p.z) > 5) throw new Error(`roofMesh: two faces meet at (${p.x}, ${p.y}) at different heights (${top[i].z} / ${p.z}).`);
    return i;
  };
  const rings = frame.faces.map((f) => f.poly.map(vid).filter((v, i, a) => v !== a.at(i - 1)));
  // a corner of one face on another's straight edge: give that edge the point too
  const full = rings.map((r) => r.flatMap((a, i) => {
    const b = r[(i + 1) % r.length], A = top[a], B = top[b], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
    const on = top.map((p, k) => ({ k, u: ((p.x - A.x) * dx + (p.y - A.y) * dy) / L, d: Math.abs((p.x - A.x) * dy - (p.y - A.y) * dx) / L }))
      .filter((q) => q.k !== a && q.k !== b && q.d < 1.5 && q.u > 0 && q.u < L && !r.includes(q.k)).sort((p, q) => p.u - q.u);
    return [a, ...on.map((q) => q.k)];
  }));
  const N = top.length, triangles = [], used = new Set();
  for (const r of full) {
    const poly = r.map((i) => top[i]);
    for (const t of triangulate(poly)) {
      let [a, b, c] = t.map((i) => r[i]);
      // up is the outside of the top: with y down, that is a clockwise triangle in (x, y)
      if ((top[b].x - top[a].x) * (top[c].y - top[a].y) - (top[b].y - top[a].y) * (top[c].x - top[a].x) > 0) [b, c] = [c, b];
      triangles.push([a, b, c], [a + N, c + N, b + N]);
      for (const [p, q] of [[a, b], [b, c], [c, a]]) used.add(`${p},${q}`);
    }
  }
  for (const k of used) {
    const [p, q] = k.split(",").map(Number);
    if (used.has(`${q},${p}`)) continue;
    triangles.push([q, p, p + N], [q, p + N, q + N]); // the rim
  }
  return { positions: [...top.map((p) => [p.x, p.y, p.z]), ...top.map((p) => [p.x, p.y, p.z - th])], triangles, thickness: th };
}

/** Wavefront OBJ of the mesh: metres, y up. */
export function roofObj(mesh, name = "roof") {
  const f = (v) => (v / 1000).toFixed(4);
  return `# archlang-roof, metres, y up\no ${name}\n${mesh.positions.map(([x, y, z]) => `v ${f(x)} ${f(z)} ${f(y)}`).join("\n")}\n${mesh.triangles.map((t) => `f ${t.map((i) => i + 1).join(" ")}`).join("\n")}\n`;
}
