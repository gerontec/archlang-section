// Roof frame layout for a gable roof: ridge beam, rafters on a fixed clear spacing, and the
// headers (German "Wechsel") round everything that passes through the roof.
//
// Pure geometry, no ArchLang import: the input is plain numbers (see `layoutFrame`), so it can be
// tested without a plan. All lengths in millimetres, angles in degrees.
//
// Local frame: u runs ACROSS the ridge (eaves to eaves), v ALONG it. For a ridge parallel to the
// plan's y axis u = x and v = y; for one parallel to x, u = y and v = x.

const TOL = 2; // mm: a rafter must overlap an opening by more than this to be cut

/** Sides of the ridge, as compass letters, for a ridge along `axis`. ArchLang's y grows south. */
export function sideNames(axis) {
  return axis === "y" ? ["W", "E"] : ["N", "S"];
}

/** The bounding box of a ring of points, in the local frame. */
export function ringBox(ring, axis) {
  const us = ring.map((p) => (axis === "y" ? p.x : p.y));
  const vs = ring.map((p) => (axis === "y" ? p.y : p.x));
  return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
}

/** True when the ring is an axis-aligned rectangle (a plain gable roof). */
export function isRectangle(ring) {
  if (ring.length !== 4) return false;
  const xs = new Set(ring.map((p) => p.x));
  const ys = new Set(ring.map((p) => p.y));
  return xs.size === 2 && ys.size === 2;
}

/** Subtract intervals from [a, b]; returns the pieces left, each longer than 1 mm. */
function subtract(a, b, cuts) {
  let pieces = [[a, b]];
  for (const [c0, c1] of cuts) {
    const next = [];
    for (const [p0, p1] of pieces) {
      if (c1 <= p0 || c0 >= p1) { next.push([p0, p1]); continue; }
      if (c0 > p0) next.push([p0, c0]);
      if (c1 < p1) next.push([c1, p1]);
    }
    pieces = next;
  }
  return pieces.filter(([p0, p1]) => p1 - p0 > 1);
}

const r1 = (x) => Math.round(x);

/**
 * Fire walls (Brandwände) across the ridge, in the local frame: config `fireWalls`, each a number
 * (v of the wall's centre line along the ridge) or { v, thickness (default 300), what }. Returns
 * them sorted with their faces f0 < f1. No timber member runs across a fire wall.
 */
export function fireWallZones(list, box) {
  const zones = (list ?? []).map((w, i) => {
    const o = typeof w === "number" ? { v: w } : w;
    if (typeof o.v !== "number") throw new Error(`fireWalls[${i}]: give v, the wall's centre line along the ridge (mm).`);
    const t = o.thickness ?? 300;
    if (!(t > 0)) throw new Error(`fireWalls[${i}]: thickness must be > 0.`);
    return { v: o.v, thickness: t, what: o.what ?? `fire wall ${o.v}`, f0: o.v - t / 2, f1: o.v + t / 2 };
  }).sort((a, b) => a.v - b.v);
  for (const z of zones) {
    if (!(z.f0 > box.v0 && z.f1 < box.v1)) throw new Error(`${z.what}: lies outside the roof along the ridge (${r1(box.v0)} to ${r1(box.v1)}).`);
  }
  for (let i = 1; i < zones.length; i++) {
    if (zones[i].f0 < zones[i - 1].f1) throw new Error(`${zones[i - 1].what} and ${zones[i].what} overlap.`);
  }
  return zones;
}

/**
 * The stretch [a, b] along the ridge cut at the fire walls: the pieces a beam along the ridge
 * falls into, each with the fire wall at its ends (null at a verge or a free end).
 */
export function splitAtFireWalls(a, b, zones) {
  const pieces = [];
  let start = a, wallA = null;
  for (const z of zones ?? []) {
    if (z.f1 <= a || z.f0 >= b) continue;
    if (z.f0 - start > 1) pieces.push({ a: start, b: z.f0, wallA, wallB: z });
    start = z.f1; wallA = z;
  }
  if (b - start > 1) pieces.push({ a: start, b, wallA, wallB: null });
  return pieces;
}

/**
 * Lay out the frame.
 *
 * @param {object} o
 * @param {{u0:number,u1:number,v0:number,v1:number}} o.box  roof outline (eaves edges) in the local frame
 * @param {"x"|"y"} o.axis          the axis the ridge runs along
 * @param {number} o.ridge          the ridge line's u coordinate
 * @param {number|object} o.pitch  roof pitch in degrees: one number for both slopes, or one per
 *                                 side, e.g. { "W": 26, "E": 32 } (an asymmetric gable)
 * @param {{width:number,depth:number}} o.ridgeBeam
 * @param {{width:number,depth:number,clear:number}} o.rafter  clear = clear spacing between rafters
 * @param {number} [o.align]        v of the middle of one bay (e.g. a roof window's centre line)
 * @param {Array} [o.openings]      {label, kind, side, u0, u1, v0, v1} in the local frame
 */
export function layoutFrame(o) {
  const { box, axis, ridge, pitch } = o;
  const rb = o.ridgeBeam, ra = o.rafter;
  const [sideLo0, sideHi0] = sideNames(axis);
  const pitchOf = (side) => (typeof pitch === "number" ? pitch : pitch[side]);
  for (const sd of [sideLo0, sideHi0]) {
    if (!(pitchOf(sd) > 0 && pitchOf(sd) < 75)) throw new Error(`pitch for side ${sd} must be in degrees (0-75).`);
  }
  const centres = ra.width + ra.clear;
  const notes = [];
  const [sideLo, sideHi] = sideNames(axis);

  // rafter centre lines: one bay is centred on `align`, so a rafter sits at align ± centres/2.
  // Fire walls cut the roof into stretches with a grid each: the one holding `align` keeps it, the
  // others start with a rafter flush against a fire wall's face; every fire wall face gets a rafter
  // flush against it (the boarding ends there), and a grid rafter closer than MIN_GAP to it goes.
  const MIN_GAP = 40;
  const zones = fireWallZones(o.fireWalls, box);
  const stretches = splitAtFireWalls(box.v0, box.v1, zones);
  const align = o.align ?? (box.v0 + box.v1) / 2;
  const grid = (s0, s1, anchor) => {
    const first = anchor + Math.ceil((s0 + ra.width / 2 - anchor) / centres) * centres;
    const out = [];
    for (let c = first; c + ra.width / 2 <= s1 + 1e-6; c += centres) out.push(c);
    return out;
  };
  const lines = [];
  for (const st of stretches) {
    const anchor = (align >= st.a && align <= st.b) || (!st.wallA && !st.wallB) ? align + centres / 2
      : st.wallA ? st.a + ra.width / 2 : st.b - ra.width / 2;
    let ls = grid(st.a, st.b, anchor);
    for (const [wall, edge] of [[st.wallA, st.a + ra.width / 2], [st.wallB, st.b - ra.width / 2]]) {
      if (!wall || ls.some((c) => Math.abs(c - edge) < 1)) continue;
      ls = ls.filter((c) => Math.abs(c - edge) - ra.width >= MIN_GAP);
      ls.push(edge);
    }
    lines.push(...ls.sort((p, q) => p - q));
  }
  const endLo = lines[0] - ra.width / 2 - box.v0, endHi = box.v1 - (lines.at(-1) + ra.width / 2);
  notes.push({
    code: "N_RAFTER_GRID",
    message: `${lines.length} rafters a slope, ${ra.clear} clear (${centres} centres); `
      + `${r1(endLo)} and ${r1(endHi)} from the last rafters to the verges.`,
  });
  for (const z of zones) {
    const below = lines.filter((c) => c < z.v).at(-1), above = lines.find((c) => c > z.v);
    const bay = (c, d) => (c === undefined || d === undefined ? null : r1(d - c - ra.width));
    const iB = lines.indexOf(below), iA = lines.indexOf(above);
    const near = [bay(lines[iB - 1], below), bay(above, lines[iA + 1])];
    notes.push({
      code: "N_FIREWALL",
      message: `${z.what} (${r1(z.f0)} to ${r1(z.f1)}): no member runs across it; ridge beam and purlins end at its faces, `
        + `a rafter flush against each face; next bays ${near.map((b) => (b === null ? "-" : `${b} clear`)).join(" and ")}.`,
    });
    for (const b of near) {
      if (b !== null && b > ra.clear + 1) notes.push({ code: "W_FIREWALL_BAY", message: `${z.what}: a bay beside it is ${b} clear, wider than ${ra.clear}: the rafters there carry more than a regular one (check them or add a rafter).` });
    }
  }

  const members = [];
  for (const [k, st] of stretches.entries()) {
    members.push({
      type: "ridge", label: stretches.length > 1 ? `ridge beam ${k + 1}` : "ridge beam", section: [rb.width, rb.depth],
      u0: ridge - rb.width / 2, u1: ridge + rb.width / 2, v0: st.a, v1: st.b,
      length: r1(st.b - st.a),
    });
  }
  for (const op of o.openings ?? []) {
    for (const z of zones) {
      if (op.v0 < z.f1 && op.v1 > z.f0) notes.push({ code: "W_FIREWALL_OPENING", message: `${op.label} overlaps ${z.what}: move it off the wall.` });
    }
  }

  const slopes = [
    { side: sideLo, from: box.u0, to: ridge - rb.width / 2 },
    { side: sideHi, from: ridge + rb.width / 2, to: box.u1 },
  ];
  for (const s of slopes) s.cos = Math.cos((pitchOf(s.side) * Math.PI) / 180);
  if (Math.abs((ridge - box.u0) - (box.u1 - ridge)) > 1 || pitchOf(sideLo) !== pitchOf(sideHi)) {
    const h = (s) => ((s.to - s.from) * Math.tan(Math.acos(s.cos)));
    notes.push({
      code: "N_ASYMMETRIC",
      message: `asymmetric gable: ${sideLo} ${pitchOf(sideLo)}° over ${r1(slopes[0].to - slopes[0].from)}, `
        + `${sideHi} ${pitchOf(sideHi)}° over ${r1(slopes[1].to - slopes[1].from)} (plan runs); `
        + `eaves edges ${r1(h(slopes[0]))} and ${r1(h(slopes[1]))} below the ridge beam's side.`,
    });
  }
  const openings = (o.openings ?? []).map((op) => ({ ...op }));

  for (const s of slopes) {
    const ops = openings.filter((op) => op.side === s.side);
    // which rafters each opening cuts, and the whole rafters either side that carry its headers
    for (const op of ops) {
      op.cuts = lines.filter((c) => Math.min(c + ra.width / 2, op.v1) - Math.max(c - ra.width / 2, op.v0) > TOL);
      const lo = lines.filter((c) => c + ra.width / 2 <= op.v0 + TOL && !op.cuts.includes(c)).at(-1);
      const hi = lines.find((c) => c - ra.width / 2 >= op.v1 - TOL && !op.cuts.includes(c));
      op.between = [lo, hi];
      const w = op.v1 - op.v0;
      if (op.cuts.length === 0) {
        op.fits = true;
        notes.push({ code: "N_IN_ONE_BAY", message: `${op.label}: ${r1(w)} wide, lies in one bay; no rafter cut, two headers.` });
      } else {
        op.fits = false;
        notes.push({
          code: op.kind === "chimney" ? "N_CHIMNEY_TRIMMED" : op.kind === "dormer" ? "N_DORMER_TRIMMED" : "W_WINDOW_CUTS_RAFTERS",
          message: `${op.label}: ${r1(w)} wide, cuts ${op.cuts.length} rafter(s); headers carry them onto the whole rafters either side.`
            + (op.kind === "window" ? ` A window ${ra.clear} wide set in one bay needs no rafter cut.` : ""),
        });
      }
      if (lo === undefined || hi === undefined) {
        notes.push({ code: "W_NO_RAFTER_BESIDE", message: `${op.label}: no whole rafter on one side (too near the verge); headers not placed.` });
        op.headers = [];
        continue;
      }
      // headers at the opening's two edges across the slope, between the carrying rafters' inner faces
      const hv0 = lo + ra.width / 2, hv1 = hi - ra.width / 2;
      op.headers = [
        { u0: op.u0 - ra.width, u1: op.u0 },
        { u0: op.u1, u1: op.u1 + ra.width },
      ].map((h) => ({ ...h, v0: hv0, v1: hv1 }));
      for (const h of op.headers) {
        members.push({ type: "header", label: `header, ${op.label}`, side: s.side, section: [ra.width, ra.depth], ...h, length: r1(hv1 - hv0) });
      }
    }
    for (const c of lines) {
      const cut = ops.filter((op) => op.cuts.includes(c)).map((op) => [op.u0 - ra.width, op.u1 + ra.width]);
      const pieces = subtract(s.from, s.to, cut);
      for (const [p0, p1] of pieces) {
        members.push({
          type: cut.length ? "rafter-cut" : "rafter", label: cut.length ? "rafter, cut at an opening" : "rafter",
          side: s.side, section: [ra.width, ra.depth],
          u0: p0, u1: p1, v0: c - ra.width / 2, v1: c + ra.width / 2,
          length: r1((p1 - p0) / s.cos), // along the slope
        });
      }
    }
  }
  return { axis, ridge, pitch, box, centres, lines, members, openings, notes, ...(zones.length ? { fireWalls: zones } : {}) };
}

/** Group the members into a cut list: type, section and length (to 10 mm) with a count. */
export function cutList(members) {
  const rows = new Map();
  for (const m of members) {
    const len = Math.ceil(m.length / 10) * 10;
    const key = `${m.type}|${m.section.join("x")}|${len}`;
    const row = rows.get(key) ?? { type: m.type, section: m.section.join(" x "), length: len, count: 0 };
    row.count++;
    rows.set(key, row);
  }
  const order = { ridge: 0, purlin: 0.5, plate: 0.7, rafter: 1, "rafter-cut": 2, header: 3, post: 4, brace: 5 };
  return [...rows.values()].sort((a, b) => order[a.type] - order[b.type] || b.length - a.length);
}
