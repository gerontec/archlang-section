// Support search for a level beam (ridge beam, purlin): which of the candidate supports along its
// line to use so that the beam plus its supports cost least. A recursive depth-first search over
// the candidates in order along the line (branch and bound), with these abort conditions:
//
//   1. bound: the cost so far plus the cheapest beam reaches the k-th best solution found;
//   2. overhang: the first support lies so far from the beam's start that the cantilever fails
//      even for the deepest section allowed (every later candidate lies further away);
//   3. gap: the span between the last two supports fails even for the deepest section and the
//      most favourable continuity (|M| >= qL²/16, V >= qL/2): later candidates only widen it;
//   4. count: the set has maxSupports supports.
//
// Each set of two or more supports is designed in full (continuous beam, the smallest section that
// passes, see designRoof); the far overhang is part of that check. Pure: no ArchLang import.

/**
 * @param {object} o
 * @param {number} o.x0  beam start (m)
 * @param {number} o.x1  beam end (m)
 * @param {{v:number, what:string, cost:number}[]} o.candidates  v in m, cost in the unit of beamCost
 * @param {(vs:number[]) => ({section:{b:number,h:number}, eta:number} | null)} o.evaluate
 *        smallest section passing on supports vs (sorted), or null
 * @param {(len:number) => boolean} o.cantileverOk   can any section carry a cantilever of len m
 * @param {(len:number) => boolean} o.gapOk          can any section span a gap of len m (bound)
 * @param {(sec:{b:number,h:number}) => number} o.beamCost
 * @param {number} o.minBeamCost  cost of the cheapest section
 * @param {number} [o.maxSupports]  default 4
 * @param {number} [o.keep]  how many of the best solutions to keep, default 3
 */
export function searchSupports(o) {
  const cands = [...o.candidates].sort((a, b) => a.v - b.v);
  const maxN = o.maxSupports ?? 4, keep = o.keep ?? 3;
  const best = [];   // sorted by cost, at most `keep`
  const stats = { sets: 0, designed: 0, pruned: { bound: 0, overhang: 0, gap: 0, count: 0 } };
  const limit = () => (best.length < keep ? Infinity : best.at(-1).cost);

  const rec = (i, chosen, cost) => {
    stats.sets++;
    if (cost + o.minBeamCost >= limit()) { stats.pruned.bound++; return; }            // 1
    if (chosen.length >= 2) {
      stats.designed++;
      const r = o.evaluate(chosen.map((c) => c.v));
      if (r) {
        const total = cost + o.beamCost(r.section);
        if (total < limit()) {
          best.push({ cost: total, supportCost: cost, supports: chosen, ...r });
          best.sort((a, b) => a.cost - b.cost || a.supports.length - b.supports.length);
          if (best.length > keep) best.pop();
        }
      }
    }
    if (chosen.length >= maxN) { stats.pruned.count++; return; }                       // 4
    for (let k = i; k < cands.length; k++) {
      const c = cands[k];
      if (chosen.length === 0 && !o.cantileverOk(c.v - o.x0)) { stats.pruned.overhang++; break; } // 2
      if (chosen.length > 0 && !o.gapOk(c.v - chosen.at(-1).v)) { stats.pruned.gap++; break; }    // 3
      rec(k + 1, [...chosen, c], cost + c.cost);
    }
  };
  rec(0, [], 0);
  return { best, stats, candidates: cands };
}

/**
 * Candidate supports on a line u = at (plan mm, frame's local u/v) read from the plan: exterior
 * walls across it (gables, cost costs.exterior), other walls across it (posts on them, cost
 * costs.partition) and the plan's columns on it (costs.column). Chimneys are left out.
 */
export function lineCandidates(ir, axis, at, width, costs) {
  const L = (p) => (axis === "y" ? { u: p.x, v: p.y } : { u: p.y, v: p.x });
  const out = [];
  for (const w of ir.walls.filter((w) => w.category !== "chimney")) {
    const pts = w.points.map(L), n = w.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (Math.abs(a.v - b.v) >= 1) continue;   // only walls square to the line
      if (Math.min(a.u, b.u) - width / 2 > at || Math.max(a.u, b.u) + width / 2 < at) continue;
      const ext = w.category === "exterior";
      out.push({ v: a.v, what: `${ext ? "exterior wall" : "wall"} ${w.id ?? ""}`.trim(), kind: ext ? "exterior" : "partition", cost: ext ? costs.exterior : costs.partition });
    }
  }
  for (const e of ir.elements.filter((e) => e.kind === "column")) {
    const sz = e.size ?? { w: 0, h: 0 };
    const p = L({ x: e.at.x + sz.w / 2, y: e.at.y + sz.h / 2 });
    if (Math.abs(p.u - at) <= (axis === "y" ? sz.w : sz.h) / 2 + width / 2) out.push({ v: p.v, what: `post ${e.id ?? ""}`.trim(), kind: "column", cost: costs.column });
  }
  return out;
}
