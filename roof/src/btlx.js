// A rudimentary BTLx export of the frame (BTLx 2.1.0, design2machine.com, the open exchange format
// that joinery machines and their software read). Every member is one part with its position in
// the project; rafters get their end cuts (JackRafterCut): plumb at the eaves edge and at the ridge
// beam, square where they end at a header, and a birdsmouth (BirdsMouth, German Kerve) over every
// support they cross: the wall plates, the purlins and, with ridgeJoint "birdsmouth", the ridge beam.
// No laps, tenons, drillings or fixings. Check the file in a BTLx viewer before it goes to a machine.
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

const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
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
      const b = trimW.get(`${sd}|${line}`) ?? b0;
      // a widened trimming rafter grows away from its opening: keep it centred on its line here
      const vc = (m.v0 + m.v1) / 2;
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
      part(m, len, b, h, origin, X, Y, procs, { trimmer: b !== b0 });
    } else if (m.type === "ridge" || m.type === "purlin") {
      const a = (pitchOf(m.type === "ridge" ? sLo : m.side) * Math.PI) / 180;
      const uc = (m.u0 + m.u1) / 2;
      const own = Object.values(supports).flat().find((sp) => sp.member === m);
      const top = m.type === "ridge" ? ridgeBeamTop : own ? own.top : zTop(uc) - rafterH / Math.cos(a);
      const X = Pd(0, 1, 0), Y = [0, 0, 1];
      const origin = fitZ(P(0, m.v0, top - h), X, Y, Pd(1, 0, 0), m.u0, m.u1);
      part(m, m.v1 - m.v0, b0, h, origin, X, Y, []);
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

  const now = o.date ?? new Date();
  const date = now.toISOString().slice(0, 10), time = now.toISOString().slice(11, 19);
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<BTLx xmlns="https://www.design2machine.com" Version="2.1.0" Language="en">');
  L.push("  <FileHistory>");
  L.push(`    <InitialExportProgram CompanyName="archlang-roof (community package)" ProgramName="archlang-roof" ProgramVersion="${esc(o.version ?? "")}" FileName="${esc(o.fileName ?? "")}" Date="${date}" Time="${time}" Comment="Rudimentary export: parts, positions, rafter end cuts and birdsmouths (ridge joint ${ridgeJoint}). Preliminary, not checked by a structural engineer."/>`);
  L.push("  </FileHistory>");
  L.push(`  <Project Name="${esc(o.project ?? "roof frame")}" GUID="${guid()}" SourceFile="${esc(o.sourceFile ?? "")}" Comment="ridge ${axis === "y" ? "x" : "y"} = ${ridge}, pitch ${typeof frame.pitch === "number" ? frame.pitch : JSON.stringify(frame.pitch)}; x = plan x, y = -plan y, z from the datum (rafter top at the ridge line ${ridgeTop})">`);
  L.push("    <Parts>");
  const MAT = { ridge: "GL24h", purlin: "GL24h", rafter: "C24", "rafter-cut": "C24" };
  for (const p of parts) {
    const grade = p.m.type === "header" ? (p.h > rafterH ? "GL24h" : "C24") : MAT[p.m.type];
    const desig = p.m.type === "rafter-cut" ? "rafter (cut)" : p.trimmer ? "trimming rafter" : p.m.type === "ridge" ? "ridge beam" : p.m.type;
    L.push(`      <Part SingleMemberNumber="${p.n}" Designation="${esc(desig)}" Annotation="${esc(p.m.label)}${p.m.side ? " " + p.m.side : ""}" Group="roof" Material="timber" TimberGrade="${grade}" Count="1"${visible ? ' ProcessingQuality="visible"' : ""} Length="${f1(p.L)}" Height="${f1(p.h)}" Width="${f1(p.b)}">`);
    L.push("        <Transformations>");
    L.push(`          <Transformation GUID="${guid()}">`);
    L.push("            <Position>");
    L.push(`              <ReferencePoint X="${f1(p.origin[0])}" Y="${f1(p.origin[1])}" Z="${f1(p.origin[2])}"/>`);
    L.push(`              <XVector X="${p.X[0].toFixed(6)}" Y="${p.X[1].toFixed(6)}" Z="${p.X[2].toFixed(6)}"/>`);
    L.push(`              <YVector X="${p.Y[0].toFixed(6)}" Y="${p.Y[1].toFixed(6)}" Z="${p.Y[2].toFixed(6)}"/>`);
    L.push("            </Position>");
    L.push("          </Transformation>");
    L.push("        </Transformations>");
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
        L.push(`          <JackRafterCut Name="${esc(q.what)}" ProcessID="${i + 1}" ReferencePlaneID="1">`);
        L.push(`            <Orientation>${q.orient}</Orientation>`);
        L.push(`            <StartX>${f1(q.x)}</StartX>`);
        L.push("            <StartY>0.0</StartY>");
        L.push("            <StartDepth>0.0</StartDepth>");
        L.push("            <Angle>90.0</Angle>");
        L.push(`            <Inclination>${f1(q.incl)}</Inclination>`);
        L.push("          </JackRafterCut>");
      });
      L.push("        </Processings>");
    }
    L.push("      </Part>");
  }
  L.push("    </Parts>");
  L.push("  </Project>");
  L.push("</BTLx>");
  return { xml: L.join("\n") + "\n", parts };
}
