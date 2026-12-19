// Bestand and delta: compare the frame to be built with the frame that stands (both laid out by this
// package, the existing one from the as-built plan and its own config), member by member, by geometry.
//
// Two members are the same timber when they run the same way on the same line (a rafter: same side,
// centre within `tolV` along the ridge; a beam along the ridge: centre within `tolU` across it), the
// roof planes over them agree within `tolZ` (the existing roof may sit a little lower: packing) and
// their ranges overlap. A ridge beam that stands may become a purlin of the new roof, and the other
// way round. Then:
// - a new member covered by an existing one: `existing` (it stays);
// - partly covered: its covered part `existing`, the rest a new piece (`extension`) that joins it,
//   over a support where there is one (a splice: hardware);
// - not covered: `new`;
// - an existing member's part that no new member covers: demolition (`demolish`, cut back or out).
// The existing frame's sections are what its config says (ASSUMED unless measured): an existing member
// thinner than the design asks is flagged (W_BESTAND_SECTION).

const r1 = (x) => Math.round(x);

/** top of the roof (the config's roofTop at the ridge line) at u, per frame */
const planeOf = (frame, roofTop) => {
  const t = (sd) => Math.tan(((typeof frame.pitch === "number" ? frame.pitch : frame.pitch[sd]) * Math.PI) / 180);
  const [sLo, sHi] = frame.axis === "y" ? ["W", "E"] : ["N", "S"];
  return (u) => roofTop - Math.abs(u - frame.ridge) * t(u < frame.ridge ? sLo : sHi);
};

const along = (m) => (m.type === "ridge" || m.type === "purlin" ? "v" : m.type === "header" ? "v" : "u");

/**
 * @param {object} next  planFrame() of the roof to be built
 * @param {object} old   planFrame() of the roof that stands
 * @param {object} o     { roofTop: {next, old} (mm, same datum), tolU, tolV, tolZ, minPiece }
 * @returns {{ members: object[], demolish: object[], notes: object[], summary: object }}
 */
export function compareFrames(next, old, o = {}) {
  if (next.axis !== old.axis) throw new Error("against: the existing roof's ridge runs the other way: no member can be the same.");
  const tolU = o.tolU ?? 60, tolV = o.tolV ?? 40, tolZ = o.tolZ ?? 50, minPiece = o.minPiece ?? 100;
  const zN = planeOf(next, o.roofTop?.next ?? 0), zO = planeOf(old, o.roofTop?.old ?? 0);
  const notes = [];
  const beams = (m) => m.type === "ridge" || m.type === "purlin";
  const rafters = (m) => m.type === "rafter" || m.type === "rafter-cut";
  // the same line and plane?
  const sameLine = (n, e) => {
    if (rafters(n) && rafters(e)) return n.side === e.side && Math.abs((n.v0 + n.v1) / 2 - (e.v0 + e.v1) / 2) <= tolV;
    if (beams(n) && beams(e)) return Math.abs((n.u0 + n.u1) / 2 - (e.u0 + e.u1) / 2) <= tolU;
    if (n.type === "header" && e.type === "header") return n.side === e.side && Math.abs((n.u0 + n.u1) / 2 - (e.u0 + e.u1) / 2) <= tolU;
    return false;
  };
  const range = (m) => (along(m) === "u" ? [m.u0, m.u1] : [m.v0, m.v1]);
  const used = new Map(old.members.map((e) => [e, []]));     // the parts of each existing member that stay
  const out = [];
  let offsets = [];
  for (const n of next.members) {
    const [a, b] = range(n);
    const cover = [];
    for (const e of old.members) {
      if (!sameLine(n, e)) continue;
      const [c, d] = range(e);
      const lo = Math.max(a, c), hi = Math.min(b, d);
      if (hi - lo < minPiece) continue;
      // the planes over the overlap must agree
      const us = along(n) === "u" ? [lo, hi] : [(n.u0 + n.u1) / 2];
      const dz = Math.max(...us.map((u) => zN(u) - zO(u)));
      if (Math.abs(dz) > tolZ) continue;
      cover.push({ e, lo, hi, dz });
    }
    if (!cover.length) { out.push({ ...n, status: "new" }); continue; }
    cover.sort((p, q) => p.lo - q.lo);
    // pieces: covered (existing) and the gaps between (new)
    let at = a;
    const pieces = [];
    for (const c of cover) {
      if (c.lo - at >= minPiece) pieces.push({ lo: at, hi: c.lo, status: "new" });
      pieces.push({ lo: Math.max(at, c.lo), hi: c.hi, status: "existing", c });
      at = Math.max(at, c.hi);
    }
    if (b - at >= minPiece) pieces.push({ lo: at, hi: b, status: "new" });
    // a beam's end a little past the existing one is its bearing in the wall, not a new piece
    if (beams(n)) {
      const minEnd = o.minBeamEnd ?? 300;
      const ends = pieces.filter((p, i) => p.status === "new" && (i === 0 || i === pieces.length - 1) && p.hi - p.lo < minEnd);
      for (const e of ends) {
        pieces.splice(pieces.indexOf(e), 1);
        notes.push({ code: "N_BESTAND_BEARING", message: `${n.label}: its last ${r1(e.hi - e.lo)} mm past the existing ${cover[0].e.label} are its bearing (in the wall): not a new piece.` });
      }
      if (pieces.length === 1 && pieces[0].status === "existing") { pieces[0].lo = a; pieces[0].hi = b; }
    }
    for (const p of pieces) {
      const m = along(n) === "u" ? { ...n, u0: p.lo, u1: p.hi } : { ...n, v0: p.lo, v1: p.hi };
      m.length = r1((n.length ?? b - a) * (p.hi - p.lo) / (b - a));     // along the slope for a rafter
      if (p.status === "existing") {
        used.get(p.c.e).push([p.lo, p.hi]);
        m.status = "existing";
        m.bestand = { label: p.c.e.label, type: p.c.e.type, section: p.c.e.section, dz: r1(p.c.dz) };
        if (p.c.dz > 5) offsets.push(p.c.dz);
        const [bo, ho] = p.c.e.section, [bn, hn] = n.section;
        if (bo < bn || ho < hn) notes.push({ code: "W_BESTAND_SECTION", message: `${n.label}${n.side ? " " + n.side : ""}: the existing ${p.c.e.type} ${bo}/${ho} stays where the design asks for ${bn}/${hn}: check it or reinforce (the existing sections are ASSUMED unless measured).` });
      } else {
        m.status = "new";
        if (pieces.length > 1) { m.extension = true; m.label = `${n.label} (extension)`; }
      }
      if (pieces.length > 1) m.splitFrom = n.label;
      out.push(m);
    }
  }
  // what of the existing frame no new member keeps
  const demolish = [];
  for (const [e, parts] of used) {
    const [c, d] = range(e);
    parts.sort((p, q) => p[0] - q[0]);
    let at = c;
    const gaps = [];
    for (const [lo, hi] of parts) { if (lo - at >= minPiece) gaps.push([at, lo]); at = Math.max(at, hi); }
    if (d - at >= minPiece) gaps.push([at, d]);
    for (const [lo, hi] of gaps) demolish.push({ type: e.type, label: e.label, side: e.side, section: e.section, along: along(e), from: r1(lo), to: r1(hi), length: r1(hi - lo), whole: lo === c && hi === d });
  }
  if (offsets.length) {
    const mx = Math.max(...offsets);
    notes.push({ code: "N_BESTAND_PACKING", message: `the existing members lie up to ${r1(mx)} mm under the new roof plane: packing (Aufschiftung) on them.` });
  }
  const count = (s) => out.filter((m) => m.status === s).length;
  const summary = { existing: count("existing"), new: count("new"), extensions: out.filter((m) => m.extension).length, demolish: demolish.length, demolishWhole: demolish.filter((d) => d.whole).length };
  notes.push({ code: "N_BESTAND", message: `against the existing roof: ${summary.existing} members stay, ${summary.new} new (${summary.extensions} of them extensions of existing ones), ${summary.demolish} pieces of the existing frame come out (${summary.demolishWhole} whole).` });
  return { members: out, demolish, notes, summary };
}

export function demolishCsv(list) {
  return "type,label,side,section,from_mm,to_mm,length_mm,whole\n" + list.map((d) => `${d.type},"${d.label}",${d.side ?? ""},${d.section.join("x")},${d.from},${d.to},${d.length},${d.whole ? "yes" : "part"}`).join("\n") + "\n";
}
