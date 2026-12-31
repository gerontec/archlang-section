// Dormers read from the 2D plan of the storey under the roof.
//
// Under a pitched roof the habitable rooms end at a knee line (Drempel- or Abseitenlinie) some way in
// from the eaves wall; what lies beyond it is too low to stand in and is storage (Abseite) or nothing.
// Where a habitable room reaches past that line towards the eaves, between two walls across the
// ridge, the roof above must rise: a dormer. This reads those places off the rooms' outlines alone,
// so it needs no heights: per slope it finds the knee line as the line most of the habitable rooms
// end at, and every stretch along the ridge where one reaches at least `minDepth` further out.
//
// Not habitable here: storage, circulation (a stairwell's own roof is another matter), void,
// outdoor, technical and parking uses.

const NOT_HABITABLE = new Set(["storage", "circulation", "void", "outdoor", "technical", "utility", "parking", "garage", "shaft"]);
/** A room people live in: it has uses, and not only storage, circulation and the like. */
export const habitable = (r) => (r.uses ?? []).length > 0 && !r.uses.every((u) => NOT_HABITABLE.has(u));

/** u-intervals where the line v = const crosses the polygon (local u/v points). */
function crossings(poly, v) {
  const us = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if ((a.v <= v && b.v > v) || (b.v <= v && a.v > v)) us.push(a.u + ((v - a.v) / (b.v - a.v)) * (b.u - a.u));
  }
  return us.sort((p, q) => p - q);
}

/**
 * @param {object} ir      the level's resolved IR (elements, walls)
 * @param {"x"|"y"} axis   the ridge's axis
 * @param {number} ridge   the ridge's u
 * @param {{u0,u1,v0,v1}} box  the roof outline
 * @param {object} [o]     { minDepth (mm, default 300), minWidth (800), maxWidth (half the roof), step (50), sides,
 *                         eaves {lo, hi} (u of the eaves walls' centre lines), eavesTol (400) }
 * @returns {{ found: Array<{side, from, to, depth, knee, rooms, wallFrom, wallTo}>, knee: object }}
 */
export function dormersFromPlan(ir, axis, ridge, box, o = {}) {
  const L = (p) => (axis === "y" ? { u: p.x, v: p.y } : { u: p.y, v: p.x });
  const [sLo, sHi] = axis === "y" ? ["W", "E"] : ["N", "S"];
  const minDepth = o.minDepth ?? 300, minWidth = o.minWidth ?? 800, step = o.step ?? 50;
  const maxWidth = o.maxWidth ?? (box.v1 - box.v0) / 2;
  const rooms = ir.elements.filter((e) => e.kind === "room" && (e.poly || e.size))
    .filter(habitable)
    .map((r) => ({
      id: r.id ?? r.label,
      poly: (r.poly ?? [r.at, { x: r.at.x + r.size.w, y: r.at.y }, { x: r.at.x + r.size.w, y: r.at.y + r.size.h }, { x: r.at.x, y: r.at.y + r.size.h }]).map(L),
    }));
  const found = [], knee = {};
  const eaves = { [sLo]: o.eaves?.lo, [sHi]: o.eaves?.hi }, eavesTol = o.eavesTol ?? 400;
  for (const side of o.sides ?? [sLo, sHi]) {
    const lo = side === sLo;
    // per v sample: how far out towards this side's eaves the habitable rooms reach, and which room
    const prof = [];
    for (let v = box.v0 + step / 2; v < box.v1; v += step) {
      let best = null, who = null;
      for (const r of rooms) {
        const us = crossings(r.poly, v);
        if (us.length < 2) continue;
        const ext = lo ? us[0] : us.at(-1);
        if ((lo ? ext < ridge : ext > ridge) && (best === null || (lo ? ext < best : ext > best))) { best = ext; who = r.id; }
      }
      prof.push({ v, u: best, who });
    }
    // the knee line: the reach most samples share (10 mm bins)
    const bins = new Map();
    for (const p of prof) if (p.u !== null) { const k = Math.round(p.u / 10) * 10; bins.set(k, (bins.get(k) ?? 0) + 1); }
    if (!bins.size) continue;
    const K = [...bins.entries()].sort((a, b) => b[1] - a[1])[0][0];
    knee[side] = K;
    // stretches reaching at least minDepth beyond it
    let run = null;
    const close = () => {
      if (!run) return;
      const from = run.v0 - step / 2, to = run.v1 + step / 2, width = to - from;
      if (width >= minWidth && width <= maxWidth) found.push({ side, from, to, depth: Math.round(run.depth), knee: K, rooms: [...run.rooms] });
      run = null;
    };
    for (const p of prof) {
      const d = p.u === null ? 0 : (lo ? K - p.u : p.u - K);
      // a dormer's room reaches the eaves wall (its centre line within eavesTol); a room that merely
      // juts out a little (a deeper bay of a full storey) is no dormer
      const reach = eaves[side] === undefined || (p.u !== null && Math.abs(p.u - eaves[side]) <= eavesTol);
      if (d >= minDepth && reach) {
        if (!run) run = { v0: p.v, v1: p.v, depth: d, rooms: new Set([p.who]) };
        else { run.v1 = p.v; run.depth = Math.min(run.depth, d); run.rooms.add(p.who); }
      } else close();
    }
    close();
  }
  // the walls at a dormer's two ends (across the ridge, beside the protrusion): its cheeks; the
  // dormer's outer faces are their outer faces
  const segs = ir.walls.flatMap((w) => {
    const pts = w.points.map(L), n = w.closed ? pts.length : pts.length - 1;
    return Array.from({ length: n }, (_, i) => ({ a: pts[i], b: pts[(i + 1) % pts.length], t: w.thickness ?? 0 }));
  }).filter((s) => Math.abs(s.a.v - s.b.v) < 1);
  for (const d of found) {
    const out = d.side === sLo ? d.knee - d.depth : d.knee + d.depth;   // the protrusion's u range
    const [ua, ub] = [Math.min(d.knee, out), Math.max(d.knee, out)];
    const near = (v) => segs.filter((s) => Math.abs(s.a.v - v) <= Math.max(s.t / 2, step / 2) + 1
      && Math.max(s.a.u, s.b.u) > ua + 1 && Math.min(s.a.u, s.b.u) < ub - 1);
    const snap = (v) => {
      const s = near(v).sort((p, q) => Math.abs(p.a.v - v) - Math.abs(q.a.v - v))[0];
      return s ? { v: s.a.v, t: s.t } : null;
    };
    const wf = snap(d.from), wt = snap(d.to);
    if (wf) d.from = wf.v - wf.t / 2;
    if (wt) d.to = wt.v + wt.t / 2;
    d.wallFrom = wf?.t ?? null;
    d.wallTo = wt?.t ?? null;
    d.from = Math.round(d.from); d.to = Math.round(d.to);
  }
  return { found, knee };
}

/**
 * Gable dormers written in the plan, which ArchLang's own `dormer` (a shed dormer) has no form for:
 *   # @dormer <up|down|left|right> <from> <to> ridge <n> pitch <deg> [overhang <mm>] [front <mm>] [status new|existing] [label <name>]
 * All of it as seen in the plan (mm): from/to = the clear width along the eave, between the trimming rafters; ridge = where the
 * dormer's ridge meets the main roof, across the main ridge; overhang past the sides, front past the outer wall.
 */
export function dormerDirectives(source, axis) {
  return [...source.matchAll(/^[ \t]*#[ \t]*@dormer\b(.*)$/gm)].map((m, i) => {
    const bad = (why) => new Error(`# @dormer${m[1]}: ${why}`), w = m[1].trim().split(/\s+/), side = { up: "N", down: "S", left: "W", right: "E" }[w[0]];
    if (!side) throw bad("starts with up, down, left or right.");
    if ((axis === "y") !== (side === "W" || side === "E")) throw bad("this side is a gable, not an eave.");
    const [from, to] = [Number(w[1]), Number(w[2])];
    if (!(from < to)) throw bad("give the two coordinates along the eave, the smaller first.");
    const o = {};
    for (let k = 3; k < w.length; k += 2) {
      if (!["ridge", "pitch", "overhang", "front", "status", "label"].includes(w[k])) throw bad(`"${w[k]}" is not known.`);
      o[w[k]] = ["status", "label"].includes(w[k]) ? w[k + 1] : Number(w[k + 1]);
      if (o[w[k]] === undefined || Number.isNaN(o[w[k]])) throw bad(`${w[k]} needs a value.`);
    }
    if (o.ridge === undefined || o.pitch === undefined) throw bad("ridge and pitch are needed.");
    return { label: o.label ?? `${side}${i ? i + 1 : ""}`, side, type: "gable", from, to, ridge: o.ridge, pitch: o.pitch, overhang: o.overhang ?? 300, front: o.front ?? 300, status: o.status };
  });
}
