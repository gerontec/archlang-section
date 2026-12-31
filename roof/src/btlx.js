// A rudimentary BTLx export of the frame (BTLx 2.1.0, design2machine.com, the open exchange format
// that joinery machines and their software read). Every member is one part with its position in
// the project; rafters get their end cuts (JackRafterCut): plumb at the eaves edge and at the ridge
// beam, square where they end at a header, and a birdsmouth (BirdsMouth, German Kerve) over every
// support they cross: the wall plates, the purlins and, with ridgeJoint "birdsmouth", the ridge beam.
// No laps, tenons, drillings or fixings. Check the file in a BTLx viewer before it goes to a machine.
//
// Status: whether a member is new, existing (Bestand) or an existing one modified (cut on site), from
// the frame: a new roof is new throughout; in an existing roof (frame.roofStatus, from the plan's
// `roof … status existing` or the config) ridge beam, purlins and rafters are existing, the headers
// of a new opening new, the rafters cut for it modified, and a trimming rafter that needs more width
// keeps its existing part and gets a new doubling beside it, away from the opening. o.status (a
// string or a map by kind) overrides. Written as Package and as a UserAttribute "Status".
// Only the new parts are exported (o.exportExisting: all, with their status), so the file holds
// what is to be made. Hardware: what the new members need to be fixed (joist hangers for headers
// and the rafters cut at them and, with the butt ridge joint, for the rafters at the ridge beam;
// a rafter anchor at each birdsmouth; bearings of a new beam; fixings of a doubling), per part as
// UserAttribute "Hardware" and in total as the result's `hardware` (BTLx has no element for it).
//
// Ridge joint: "butt" (default) - the rafters end at the ridge beam's side face with a plumb cut,
// their top flush with the beam's top edge (hung on hangers); "birdsmouth" - they run over the beam
// to the ridge line, notched onto it, and meet the opposite rafter with a plumb ridge cut; the beam
// then sits lower, its top at the notches' seat.
//
// Birdsmouth: a plumb cut at the support's downslope face and a level seat on its top; t is its depth
// plumb at that face, at most the seat across the whole support (t <= w tan a) and at most `depth`
// (perpendicular to the rafter, default h/4). BTLx (manual BTLx 2.1, BirdsMouth, pp. 26-27): cut into
// reference side 1 (the underside); the reference point is the notch's root line inside the part:
// StartX its X, StartDepth = Depth its depth perpendicular to the reference side, Angle 90 (square
// across), Width the part's width; Inclination1/2 are the two faces' angles at the root, measured
// from +X towards the reference side: the seat a, the plumb face 90 + a. Wall plates are not parts: their width is `plate` (default
// 140), centred on the eaves wall's centre line from the design (no design: no plate notches).
//
// Project coordinates (mm): x = plan x, y = -plan y (plan y points south in ArchLang), z up from
// the plan's datum; `ridgeTop` is the height of the rafters' top at the ridge line.
//
// Part coordinates (BTLx): X along the part, Y its height, Z its width; reference side 1 is the face
// at Y = 0 (a rafter's underside). JackRafterCut: Inclination is the angle between reference side 1
// on the side of the part that stays and the cut plane (90 = square).

import { randomUUID } from "node:crypto";
import { dormerGeometry, dormerParts } from "./dormerframe.js";
import { bodyVolume, partBody, placedBody } from "./timber.js";

const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
const f3 = (x) => String(Math.round(x * 1000) / 1000);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const guid = () => `{${randomUUID()}}`;
const add = (a, b, k = 1) => a.map((x, i) => x + k * b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * @param {object} frame  planFrame() result (with design, if any)
 * @param {object} [o]    { ridgeTop (mm, default 0), project, fileName, date (Date) }
 * @returns {{xml: string, parts: object[]}}
 */
export function frameBtlx(frame, o = {}) {
  const { axis, ridge, box } = frame;
  const ridgeTop = o.ridgeTop ?? 0;
  const ridgeJoint = o.ridgeJoint ?? "butt";
  if (!["butt", "birdsmouth"].includes(ridgeJoint)) throw new Error(`btlx.ridgeJoint: "butt" or "birdsmouth", not "${ridgeJoint}"`);
  const STATUS = ["new", "existing", "modified"];
  const existingRoof = frame.roofStatus === "existing";
  const openingOf = (label) => (frame.openings ?? []).find((op) => label === `header, ${op.label}` || label === op.label);
  // a member's status as derived from the roof and its openings (before any override)
  const derived = (m, extra) => {
    if (m.status) return m.status;                 // from the comparison with the existing frame (against)
    if (!existingRoof) return "new";
    if (extra.doubling) return "new";
    if (extra.dormerPurlin || extra.dormerFrame) return extra.opening?.status ?? "new";
    if (m.type === "header") return openingOf(m.label)?.status ?? "existing";
    if (m.type === "rafter-cut") return extra.atNewHeader ? "modified" : "existing";
    return "existing";
  };
  const statusOf = (kind, m, extra) => {
    const st = o.status;
    const v = st === undefined ? derived(m, extra)
      : typeof st === "string" ? st : st[kind] ?? (kind === "trimmer" ? st.rafter : undefined) ?? st.default ?? derived(m, extra);
    if (!STATUS.includes(v)) throw new Error(`btlx.status: ${STATUS.join(", ")}, not "${v}" (${kind})`);
    return v;
  };
  const headers = frame.members.filter((m) => m.type === "header");
  // the header a cut rafter ends at (its square cut), if any
  const headerAt = (m, uEnd) => headers.find((hd) => hd.side === m.side && (Math.abs(hd.u0 - uEnd) < 1 || Math.abs(hd.u1 - uEnd) < 1)
    && hd.v0 - 1 <= (m.v0 + m.v1) / 2 && (m.v0 + m.v1) / 2 <= hd.v1 + 1);
  const bm = o.birdsmouth === false ? null : { plate: 140, ...(o.birdsmouth ?? {}) };
  const visible = !!frame.buildUp?.exposed;
  const pitchOf = (sd) => (typeof frame.pitch === "number" ? frame.pitch : frame.pitch[sd]);
  const [sLo, sHi] = axis === "y" ? ["W", "E"] : ["N", "S"];
  // local (u across the ridge, v along it, z) -> project (x, y, z)
  const P = (u, v, z) => (axis === "y" ? [u, -v, z] : [v, -u, z]);
  const Pd = (du, dv, dz) => (axis === "y" ? [du, -dv, dz] : [dv, -du, dz]);
  const rb = frame.members.find((m) => m.type === "ridge")?.section[0] ?? 0;
  // top of the rafters at u
  const zTop = (u) => ridgeTop - Math.abs(u - ridge) * Math.tan((pitchOf(u < ridge ? sLo : sHi) * Math.PI) / 180);
  const D = frame.design;
  const hdrSec = new Map((D?.headers ?? []).map((h) => [`${h.side}|${Math.round(h.at)}`, h.section]));
  const trimW = new Map((D?.trimmers ?? []).map((t) => [`${t.side}|${Math.round(t.line)}`, t.needsWidth]));
  const rafterH = frame.members.find((m) => m.type === "rafter")?.section[1] ?? 0;
  const deg = (x) => (x * 180) / Math.PI;
  const tanOf = (sd) => Math.tan((pitchOf(sd) * Math.PI) / 180);
  // underside of a regular rafter at u (plumb under the top)
  const zUnder = (u, sd) => zTop(u) - rafterH / Math.cos(Math.atan(tanOf(sd)));
  // a birdsmouth's plumb depth on a support [s0, s1] (plan u) for a rafter of depth h on side sd
  const notchDepth = (s0, s1, sd, h) => {
    const a = Math.atan(tanOf(sd));
    const tMax = (bm?.depth ?? h / 4) / Math.cos(a);
    return Math.min(tMax, (s1 - s0) * Math.tan(a));
  };
  // the supports the rafters bear on, per side: { s0, s1, what, top } (top = the seat's height)
  const supports = { [sLo]: [], [sHi]: [] };
  const seatTop = (s0, s1, sd) => {
    const down = sd === sLo ? s0 : s1; // downslope face
    return zUnder(down, sd) + notchDepth(s0, s1, sd, rafterH);
  };
  if (bm) {
    for (const pl of D?.plates ?? []) {
      const s0 = pl.u - bm.plate / 2, s1 = pl.u + bm.plate / 2;
      supports[pl.side]?.push({ s0, s1, what: `wall plate ${pl.side}`, top: seatTop(s0, s1, pl.side) });
    }
    for (const m of frame.members.filter((q) => q.type === "purlin")) {
      supports[m.side]?.push({ s0: m.u0, s1: m.u1, what: m.label ?? `purlin ${m.side}`, top: seatTop(m.u0, m.u1, m.side), member: m });
    }
  }
  // ridge beam top: flush with the rafters' top at its faces (butt) or at the seat of the notches
  let ridgeBeamTop = ridgeTop - (rb / 2) * tanOf(sLo);
  if (ridgeJoint === "birdsmouth") {
    ridgeBeamTop = seatTop(ridge - rb / 2, ridge, sLo);
    for (const sd of [sLo, sHi]) {
      const [s0, s1] = sd === sLo ? [ridge - rb / 2, ridge] : [ridge, ridge + rb / 2];
      supports[sd].push({ s0, s1, what: "ridge beam", top: ridgeBeamTop, ridge: true });
    }
  }

  const parts = [];
  let n = 0;
  // a part: origin (project), X and Y unit vectors, the plan v-range it must cover along Z
  const part = (m, L, b, h, origin, X, Y, procs, extra = {}) => {
    n += 1;
    parts.push({ n, m, L, b, h, origin, X, Y, procs, ...extra });
  };
  // place the width (Z = X x Y) over the plan strip [w0, w1] along direction `wdir` (project)
  const fitZ = (origin, X, Y, wdir, w0, w1) => {
    const Z = cross(X, Y);
    return dot(Z, wdir) > 0 ? add(origin, wdir, w0) : add(origin, wdir, w1);
  };

  for (const m of frame.members) {
    const [b0, h] = m.section;
    if (m.type === "rafter" || m.type === "rafter-cut") {
      const sd = m.side, a = (pitchOf(sd) * Math.PI) / 180, ta = Math.tan(a), c = Math.cos(a), s = Math.sin(a);
      const lo = sd === sLo;
      const uLow = lo ? m.u0 : m.u1, uHigh = lo ? m.u1 : m.u0, d = lo ? 1 : -1;
      const L = Math.abs(uHigh - uLow) / c;
      const eaves = lo ? box.u0 : box.u1, rface = ridge - d * (rb / 2);
      const plumbLo = Math.abs(uLow - eaves) < 1, plumbHi = Math.abs(uHigh - rface) < 1;
      const xmin = plumbLo ? -h * ta : 0;
      // with a birdsmouth at the ridge the rafter runs on to the ridge line
      const ext = plumbHi && ridgeJoint === "birdsmouth" ? (rb / 2) / c : 0;
      const Lr = L + ext;
      const len = Lr - xmin;
      const X = Pd(d * c, 0, s), Y = Pd(-d * s, 0, c);
      const topLow = P(uLow, 0, zTop(uLow));
      let origin = add(add(topLow, X, xmin), Y, -h);
      const line = Math.round((m.v0 + m.v1) / 2);
      const bNeed = trimW.get(`${sd}|${line}`) ?? b0;
      const trimmer = D?.trimmers?.find((t) => t.side === sd && Math.round(t.line) === line && t.needsWidth > b0);
      // a new opening's trimming rafter in an existing roof: the existing rafter stays, a doubling is new
      const newOps = (trimmer?.carries ?? []).map((l) => openingOf(l)).filter((op) => op?.status === "new");
      const doubling = existingRoof && trimmer && newOps.length > 0 ? bNeed - b0 : 0;
      const b = existingRoof && trimmer ? b0 : bNeed;
      // a widened trimming rafter grows away from its opening: keep it centred on its line here
      const vc = (m.v0 + m.v1) / 2;
      const origin0 = origin;
      origin = fitZ(origin, X, Y, Pd(0, 1, 0), vc - b / 2, vc + b / 2);
      const procs = [
        { kind: "JackRafterCut", orient: "start", x: 0, incl: plumbLo ? 90 - deg(a) : 90, what: plumbLo ? "plumb cut, eaves" : "square cut at a header" },
        { kind: "JackRafterCut", orient: "end", x: plumbHi ? Lr - h * ta - xmin : Lr - xmin, incl: plumbHi ? 90 + deg(a) : 90,
          what: plumbHi ? (ridgeJoint === "birdsmouth" ? "plumb ridge cut, ridge line" : "plumb cut, ridge beam") : "square cut at a header" },
      ];
      // part X of the underside point plumb under/over plan u (X = 0 at the start cut's underside)
      const xAt = (u) => (d * (u - uLow) - c * xmin - s * h) / c;
      // plan u of the underside's end (the end cut's foot on reference side 1)
      const uEnd = uLow + d * (c * xmin + s * h) + d * c * procs[1].x;
      for (const sp of supports[sd]) {
        const down = lo ? sp.s0 : sp.s1, up = lo ? sp.s1 : sp.s0;
        const zU = zTop(down) - h / c; // this rafter's underside at the downslope face
        const t = sp.top - zU;
        if (t <= 0) continue;
        const seatEnd = down + d * (t / ta);
        // the notch must lie on this rafter's underside, between its end cuts
        const inside = (uu) => d * (uu - uLow) >= -0.5 && d * (uEnd - uu) >= -0.5;
        if (!inside(down) || !inside(seatEnd)) continue;
        // x: where the plumb face meets the underside; root: the notch's root (plumb over it by t)
        procs.push({ kind: "BirdsMouth", x: xAt(down), root: xAt(down) + t * s, t, depth: t * c, incl1: deg(a), incl2: 90 + deg(a),
          support: Math.abs(up - down), what: `birdsmouth, ${sp.what}` });
      }
      // let in for the boards, so that they lie flush: at the eaves up to the wall, over the verges all along
      const nt = frame.boarding?.notch, bs = frame.boarding?.sides.find((q) => q.side === sd);
      if (nt && nt.verge.some((q) => Math.abs(q - line) < 1)) procs.push({ kind: "Lap", x: 0, length: len, depth: nt.depth, what: "notch for the verge boards" });
      else if (nt && plumbLo) procs.push({ kind: "Lap", x: 0, length: bs.slope - xmin, depth: nt.depth, what: "notch for the eaves boards" });
      const atNewHeader = m.type === "rafter-cut" && [uLow, uHigh].some((ue) => {
        const hd = headerAt(m, ue);
        return hd && (!existingRoof || openingOf(hd.label)?.status === "new");
      });
      const cutAt = m.type === "rafter-cut" ? [uLow, uHigh].map((ue) => headerAt(m, ue)).filter(Boolean) : [];
      if (o.trimmers === "double" && !existingRoof && b > b0) {
        // on its line and beside it away from the opening, each as wide as a rafter
        const op = openingOf(trimmer.carries[0]), sgn = vc >= (op.v0 + op.v1) / 2 ? 1 : -1;
        for (let k = 0; k < Math.ceil(b / b0 - 1e-6); k++) {
          const c = vc + sgn * k * b0;
          part(m, len, b0, h, fitZ(origin0, X, Y, Pd(0, 1, 0), c - b0 / 2, c + b0 / 2), X, Y, procs, { trimmer: true, atNewHeader, cutAt, plumbHi });
        }
      } else part(m, len, b, h, origin, X, Y, procs, { trimmer: b !== b0, atNewHeader, cutAt, plumbHi });
      if (doubling > 0) {
        // beside the existing rafter, on the side away from the new opening
        const opv = (newOps[0].v0 + newOps[0].v1) / 2, sgn = vc >= opv ? 1 : -1;
        const w0 = vc + sgn * (b0 / 2), w1 = vc + sgn * (b0 / 2 + doubling);
        const o2 = fitZ(origin0, X, Y, Pd(0, 1, 0), Math.min(w0, w1), Math.max(w0, w1));
        part(m, len, doubling, h, o2, X, Y, procs, { doubling: true, carries: newOps.map((op) => op.label), plumbHi });
      }
    } else if (m.type === "ridge" || m.type === "purlin") {
      const a = (pitchOf(m.type === "ridge" ? sLo : m.side) * Math.PI) / 180;
      const uc = (m.u0 + m.u1) / 2;
      const own = Object.values(supports).flat().find((sp) => sp.member === m);
      const top = m.type === "ridge" ? ridgeBeamTop : own ? own.top : zTop(uc) - rafterH / Math.cos(a);
      const X = Pd(0, 1, 0), Y = [0, 0, 1];
      const origin = fitZ(P(0, m.v0, top - h), X, Y, Pd(1, 0, 0), m.u0, m.u1);
      const sups = m.type === "ridge" ? D?.ridge?.supports : D?.purlins?.find((q) => q.label === m.label || q.side === m.side)?.supports;
      // a piece between fire walls counts only the supports under it
      const mine = frame.fireWalls?.length ? sups?.filter((sp) => sp.v >= m.v0 - 1 && sp.v <= m.v1 + 1) : sups;
      part(m, m.v1 - m.v0, b0, h, origin, X, Y, [], { supports: mine?.length });
    } else if (m.type === "header") {
      const uc = (m.u0 + m.u1) / 2;
      const sec = hdrSec.get(`${m.side}|${Math.round(uc)}`);
      const b = sec?.b ?? b0, hh = sec?.h ?? h;
      const a = (pitchOf(m.side) * Math.PI) / 180, d = m.side === sLo ? 1 : -1;
      const X = Pd(0, 1, 0), Y = Pd(-d * Math.sin(a), 0, Math.cos(a));
      const up = Pd(d * Math.cos(a), 0, Math.sin(a)); // up the slope, in the roof plane
      const top = P(m.u0 + (m.u1 - m.u0) / 2, m.v0, zTop(uc));
      let origin = add(add(top, Y, -hh), up, -b / 2);
      if (dot(cross(X, Y), up) < 0) origin = add(origin, up, b);
      part(m, m.v1 - m.v0, b, hh, origin, X, Y, []);
    }
  }
  // a gable dormer's ridge purlin (designed, D.dormers[].purlin): level, square to the main ridge, on
  // the dormer's centre line from its front (the eaves edge) to the upper header, its top flush with
  // the header's (on which it bears). Its foot purlins and rafters are not designed and not exported.
  for (const op of (frame.openings ?? []).filter((q) => q.kind === "dormer" && q.dormerType === "gable" && !q.framing)) {
    const dq = (D?.dormers ?? []).find((x) => x.label === op.label && x.purlin?.section);
    if (!dq) continue;
    const lo = op.side === sLo, d = lo ? 1 : -1;
    const hdr = op.headers?.[lo ? 1 : 0];                       // the upper header (nearer the ridge)
    const uFace = hdr ? (lo ? hdr.u0 : hdr.u1) : lo ? op.u1 : op.u0;  // its face towards the eaves
    const { b, h } = dq.purlin.section;
    const vc = (op.v0 + op.v1) / 2;
    const L = dq.purlin.span;                                   // the design's span: upper header face to the front wall
    const X = Pd(-d, 0, 0), Y = [0, 0, 1];                       // from the header face down to the front
    const top = zTop(uFace);
    const origin = fitZ(P(uFace, 0, top - h), X, Y, Pd(0, 1, 0), vc - b / 2, vc + b / 2);
    const m = { type: "purlin", label: "dormer ridge purlin", side: op.side, section: [b, h] };
    part(m, L, b, h, origin, X, Y, [], { dormerPurlin: true, opening: op, grade: dq.purlin.material, check: "position: top flush with the upper header, check against the dormer's own framing" });
  }

  // a framed dormer: all its timbers (dormerframe.js), square on the wall plate
  for (const op of (frame.openings ?? []).filter((q) => q.framing && q.headers?.length)) {
    const seat = supports[op.side].find((q) => q.what === `wall plate ${op.side}`);
    if (!seat) throw new Error("btlx: a framed dormer stands on the wall plate: it needs a design and birdsmouths.");
    const d = op.side === sLo ? -1 : 1, vm = (op.v0 + op.v1) / 2;
    const placed = dormerParts(dormerGeometry(frame, op), op.framing, seat.top - ridgeTop, ([s, w, z]) => P(ridge + d * s, vm + w, z + ridgeTop), ([s, w, z]) => Pd(d * s, w, z));
    for (const q of placed.parts) part({ type: q.kind, label: q.name, side: op.side, section: [q.part.b, q.part.h] }, q.part.L, q.part.b, q.part.h, q.part.origin, q.part.X, q.part.Y, q.part.procs, { dormerFrame: true, opening: op, grade: op.framing.material });
  }
  // wall plates and posts, on request (o.supports): plain bars
  if (o.supports) for (const m of frame.members) {
    const [b, h] = m.section;
    if (m.type === "plate") {
      const seat = supports[m.side].find((q) => q.what === `wall plate ${m.side}`);
      if (!seat || Math.abs(seat.s1 - seat.s0 - b) > 0.5) throw new Error(`btlx.supports: birdsmouth.plate must be the wall plate's width ${b}.`);
      part(m, m.v1 - m.v0, b, h, fitZ(P(0, m.v0, seat.top - h), Pd(0, 1, 0), [0, 0, 1], Pd(1, 0, 0), m.u0, m.u1), Pd(0, 1, 0), [0, 0, 1], [], { grade: D.plates.find((q) => q.side === m.side).material });
    } else if (m.type === "post") {
      const top = ridgeBeamTop - frame.members.find((q) => q.type === "ridge").section[1];
      if (Math.abs((m.u0 + m.u1) / 2 - ridge) > 1) continue;
      part(m, m.length, b, h, fitZ(P(m.u0, 0, top - m.length), [0, 0, 1], Pd(1, 0, 0), Pd(0, 1, 0), m.v0, m.v1), [0, 0, 1], Pd(1, 0, 0), [], { grade: "C24" });
    }
  }

  // status and hardware of every part
  const hardware = new Map();
  const need = (p, item, count) => {
    p.hardware.push(`${count} x ${item}`);
    const k = item;
    hardware.set(k, (hardware.get(k) ?? 0) + count);
  };
  for (const p of parts) {
    p.volume = bodyVolume(partBody(p));
    const kind = p.doubling ? "doubling" : p.trimmer ? "trimmer" : p.m.type;
    p.status = statusOf(kind, p.m, p);
    p.hardware = [];
    const sec = `${Math.round(p.b)}/${Math.round(p.h)}`;
    if (p.status === "new") {
      if (p.m.type === "header") need(p, `joist hanger (Balkenschuh) ${sec}, header to trimming rafter`, 2);
      if ((p.m.type === "rafter" || p.m.type === "rafter-cut") && !p.doubling) {
        if (p.plumbHi && ridgeJoint === "butt") need(p, `joist hanger (Balkenschuh) ${sec}, rafter to ridge beam`, 1);
        const n = p.procs.filter((q) => q.kind === "BirdsMouth").length;
        if (n) need(p, "rafter anchor (Sparrenpfettenanker), rafter on its support", n);
      }
      if (p.m.extension) need(p, `splice: extension ${sec} to the existing ${p.m.type === "ridge" || p.m.type === "purlin" ? "beam" : "rafter"} (side laps or nail plates, per engineer)`, 1);
      const per = "per engineer";
      if (p.m.type === "dormer ridge purlin" || p.m.type === "dormer side purlin") need(p, `screws or angle brackets, back end of the ${p.m.type} on the ${p.m.type === "dormer ridge purlin" ? "upper header" : "trimming rafter"} (${per})`, 1);
      if (p.dormerFrame && ["dormer post", "dormer stud"].includes(p.m.type)) need(p, `angle bracket, foot and head of the ${p.m.type}s (${per})`, 2);
      if (p.m.type === "dormer sill rail") need(p, `joint, sill rail to the front posts (${per})`, 2);
      if (p.dormerFrame && /rafter$/.test(p.m.type)) need(p, p.m.type === "dormer rafter" ? "rafter screw, dormer rafter on its purlins" : "rafter screw, jack rafter at ridge and valley board", 2);
      if (p.doubling) need(p, `fixings doubling ${sec} to the existing rafter (screws/nails per engineer)`, 1);
      if (p.dormerPurlin) {
        need(p, `joist hanger (Balkenschuh) ${sec}, dormer ridge purlin to upper header`, 1);
        need(p, `bearing, dormer ridge purlin ${sec} on the front wall (per engineer)`, 1);
      }
      if ((p.m.type === "ridge" || p.m.type === "purlin") && p.supports)
        need(p, `bearing / post base, ${p.m.type === "ridge" ? "ridge beam" : "purlin"} ${sec} (per engineer)`, p.supports);
    }
    // a cut rafter (new, or existing and cut on site) hangs on the header it ends at, when that is new
    if (p.m.type === "rafter-cut" && (p.status === "new" || p.status === "modified"))
      for (const hd of p.cutAt ?? []) {
        const hs = !existingRoof || openingOf(hd.label)?.status === "new";
        if (hs) need(p, `joist hanger (Balkenschuh) ${Math.round(p.b)}/${Math.round(p.h)}, cut rafter to header`, 1);
      }
  }
  const exported = o.exportExisting ? parts : parts.filter((p) => p.status === "new" || p.hardware.length > 0 && p.status === "new");

  const now = o.date ?? new Date();
  const date = now.toISOString().slice(0, 10), time = now.toISOString().slice(11, 19);
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<BTLx xmlns="https://www.design2machine.com" Version="2.1.0" Language="en">');
  L.push("  <FileHistory>");
  L.push(`    <InitialExportProgram CompanyName="archlang-roof (community package)" ProgramName="archlang-roof" ProgramVersion="${esc(o.version ?? "")}" FileName="${esc(o.fileName ?? "")}" Date="${date}" Time="${time}" Comment="Rudimentary export: parts, positions, rafter end cuts and birdsmouths (ridge joint ${ridgeJoint}). Preliminary, not checked by a structural engineer."/>`);
  L.push("  </FileHistory>");
  L.push(`  <Project Name="${esc(o.project ?? "roof frame")}" GUID="${guid()}" SourceFile="${esc(o.sourceFile ?? "")}" Comment="ridge ${axis === "y" ? "x" : "y"} = ${ridge}, pitch ${typeof frame.pitch === "number" ? frame.pitch : JSON.stringify(frame.pitch)}; x = plan x, y = -plan y, z from the datum (rafter top at the ridge line ${ridgeTop})">`);
  // what is made and what it needs: the hardware in total (BTLx has no element for it)
  L.push("    <UserAttributes>");
  L.push(`      <UserAttribute Name="Roof" Value="${existingRoof ? "existing" : "new"}"/>`);
  L.push(`      <UserAttribute Name="Parts" Value="${exported.length} of ${parts.length}${o.exportExisting ? " (all, with their status)" : " (new only)"}"/>`);
  for (const [item, count] of hardware) L.push(`      <UserAttribute Name="Hardware" Value="${count} x ${esc(item)}"/>`);
  L.push("    </UserAttributes>");
  L.push("    <Parts>");
  const beamGrade = D?.basis?.materials?.ridge?.name ?? "GL24h", rafterGrade = D?.basis?.materials?.rafter?.name ?? "C24";
  const MAT = { ridge: beamGrade, purlin: beamGrade, rafter: rafterGrade, "rafter-cut": rafterGrade };
  for (const p of exported) {
    const grade = p.grade ?? (p.m.type === "header" ? (p.h > rafterH ? beamGrade : rafterGrade) : MAT[p.m.type]);
    const desig = p.dormerPurlin ? "dormer ridge purlin" : p.doubling ? "doubling, trimming rafter" : p.m.type === "rafter-cut" ? "rafter (cut)" : p.trimmer ? "trimming rafter" : p.m.type === "ridge" ? "ridge beam" : p.m.type === "plate" ? "wall plate" : p.m.type;
    p.designation = desig; p.material = grade;
    L.push(`      <Part SingleMemberNumber="${p.n}" Designation="${esc(desig)}" Annotation="${esc(p.m.label)}${p.m.side ? " " + p.m.side : ""}" Group="roof" Material="timber" TimberGrade="${grade}" Package="${p.status}" Count="1"${visible ? ' ProcessingQuality="visible"' : ""} Length="${f1(p.L)}" Height="${f1(p.h)}" Width="${f1(p.b)}">`);
    L.push("        <Transformations>");
    L.push(`          <Transformation GUID="${guid()}">`);
    L.push("            <Position>");
    L.push(`              <ReferencePoint X="${f1(p.origin[0])}" Y="${f1(p.origin[1])}" Z="${f1(p.origin[2])}"/>`);
    L.push(`              <XVector X="${p.X[0].toFixed(6)}" Y="${p.X[1].toFixed(6)}" Z="${p.X[2].toFixed(6)}"/>`);
    L.push(`              <YVector X="${p.Y[0].toFixed(6)}" Y="${p.Y[1].toFixed(6)}" Z="${p.Y[2].toFixed(6)}"/>`);
    L.push("            </Position>");
    L.push("          </Transformation>");
    L.push("        </Transformations>");
    L.push("        <UserAttributes>");
    L.push(`          <UserAttribute Name="Status" Value="${p.status}"/>`);
    if (p.hardware.length) L.push(`          <UserAttribute Name="Hardware" Value="${esc(p.hardware.join("; "))}"/>`);
    if (p.check) L.push(`          <UserAttribute Name="Check" Value="${esc(p.check)}"/>`);
    L.push("        </UserAttributes>");
    if (p.procs.length) {
      L.push("        <Processings>");
      p.procs.forEach((q, i) => {
        if (q.kind === "BirdsMouth") {
          L.push(`          <BirdsMouth Name="${esc(q.what)}" ProcessID="${i + 1}" ReferencePlaneID="1">`);
          L.push("            <Orientation>start</Orientation>");
          L.push(`            <StartX>${f1(q.root)}</StartX>`);
          L.push("            <StartY>0.0</StartY>");
          L.push(`            <StartDepth>${f1(q.depth)}</StartDepth>`);
          L.push("            <Angle>90.0</Angle>");
          L.push(`            <Inclination1>${f1(q.incl1)}</Inclination1>`);
          L.push(`            <Inclination2>${f1(q.incl2)}</Inclination2>`);
          L.push(`            <Depth>${f1(q.depth)}</Depth>`);
          L.push(`            <Width>${f1(p.b)}</Width>`);
          L.push("            <WidthCounterPartLimited>no</WidthCounterPartLimited>");
          L.push("            <HeightCounterPartLimited>no</HeightCounterPartLimited>");
          L.push("          </BirdsMouth>");
          return;
        }
        if (q.kind === "Lap") {        // from the top, across the whole width
          L.push(`          <Lap Name="${esc(q.what)}" ProcessID="${i + 1}" ReferencePlaneID="3">`);
          for (const [k, v] of Object.entries({ Orientation: "start", StartX: f1(q.x), StartY: "0.0", Angle: "90.0", Inclination: "90.0", Slope: "0.0", Length: f1(q.length), Width: f1(p.b), Depth: f1(q.depth) })) L.push(`            <${k}>${v}</${k}>`);
          L.push("          </Lap>");
          return;
        }
        L.push(`          <JackRafterCut Name="${esc(q.what)}" ProcessID="${i + 1}" ReferencePlaneID="1">`);
        L.push(`            <Orientation>${q.orient}</Orientation>`);
        L.push(`            <StartX>${f1(q.x)}</StartX>`);
        L.push("            <StartY>0.0</StartY>");
        L.push("            <StartDepth>0.0</StartDepth>");
        L.push(`            <Angle>${q.angle === undefined ? "90.0" : f3(q.angle)}</Angle>`);
        L.push(`            <Inclination>${q.angle === undefined ? f1(q.incl) : f3(q.incl)}</Inclination>`);
        L.push("          </JackRafterCut>");
      });
      L.push("        </Processings>");
    }
    L.push("      </Part>");
  }
  L.push("    </Parts>");
  L.push("  </Project>");
  L.push("</BTLx>");
  const hw = [...hardware].map(([item, count]) => ({ item, count }));
  // the same timbers as bodies, for whoever wants to see or check them (mm, project coordinates)
  const timbers = exported.map((p) => ({ n: p.n, designation: p.designation, label: p.m.label, side: p.m.side ?? null, material: p.material, section: [p.b, p.h], length: Math.round(p.L * 10) / 10, volume: Math.round(p.volume), ...placedBody(p) }));
  return { timbers, xml: L.join("\n") + "\n", parts, exported, hardware: hw };
}
