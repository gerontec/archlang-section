// The timber frame of a gable dormer laid on the main roof (config dormers[].frame), so that it can be cut and put up:
//
//   front     a frame made up flat on the ground: two posts on the wall plate, a sill rail over the eaves pieces of the cut
//             rafters, a head rail, and a post under the dormer's ridge purlin; it goes up as one piece
//   ridge     a purlin on that post; its back end is cut to the main roof's slope and rests on the upper header
//   sides     a purlin each side on the head rail's end; its back end rests the same way on the trimming rafter; studs under it
//   valleys   boards flat on the main rafters, on which the jack rafters stand: no valley rafter, no trimming of the main roof
//   rafters   pairs with a plumb ridge cut, a birdsmouth on each purlin, or as jack rafters down to the valley board
//
// The opening in the main roof follows from it: it begins where the ridge purlin meets the main rafters' top.
// Local coordinates (mm): s = plan distance from the main ridge down the slope, w = across the dormer from its middle,
// z = height over the main rafters' top at the ridge line.

import { bar, partBody } from "./timber.js";

const rad = (d) => (d * Math.PI) / 180;
const SECTIONS = { rafter: [80, 100], ridge: [100, 160], side: [100, 120], post: [100, 100], rail: [100, 120], sill: [100, 80], valley: [240, 30] };

/** The sizes asked for, with what is not given ASSUMED. */
export function dormerFrameConfig(c, label) {
  const o = c === true ? {} : c, out = { spacing: o.spacing ?? 650, notch: o.notch ?? 20, lower: o.lower ?? 550, material: o.material ?? "C24", window: o.window };
  for (const [k, d] of Object.entries(SECTIONS)) {
    const q = o[k] ?? d;
    if (!Array.isArray(q) || q.length !== 2 || !q.every((x) => x > 0)) throw new Error(`${label}: frame.${k} is [width, height] in mm.`);
    out[k] = q;
  }
  for (const k of Object.keys(o)) if (!(k in out)) throw new Error(`${label}: frame.${k} is not known (${Object.keys(out).join(", ")}).`);
  return out;
}

/**
 * The heights and places that follow from the dormer's ridge. g: { pitch, dormerPitch, apex (s), clear (between the
 * trimming rafters), overhang, front (s of the roof's front edge), wall (s of the wall plate's axis), rafter (width of a main rafter) }
 */
export function dormerLines(g, f) {
  const t = Math.tan(rad(g.pitch)), tb = Math.tan(rad(g.dormerPitch)), cb = Math.cos(rad(g.dormerPitch));
  const zr = -g.apex * t, half = g.clear / 2 + g.overhang, axis = g.clear / 2 + f.side[0] / 2;
  const top = (w) => zr - Math.abs(w) * tb, under = (w) => top(w) - f.rafter[1] / cb;
  const mouth = Math.min(f.notch / cb, f.ridge[0] / 2 * tb, f.side[0] * tb);         // plumb depth of the birdsmouths
  // the back end lies on the main roof over one rafter width, short of the valley board
  const ca = Math.cos(rad(g.pitch)), board = (w) => g.apex + (w * tb) / t + f.valley[0] * Math.hypot(tb / (t * ca), 1) * ca + 5;
  const purlin = (w, sec) => { const z1 = under(w) + mouth, z0 = z1 - sec[1], seat = -z0 / t; return { top: z1, bottom: z0, seat, back: Math.max(seat - g.rafter, board(w)) }; };
  const ridge = purlin(f.ridge[0] / 2, f.ridge), side = purlin(axis + f.side[0] / 2, f.side);
  if (ridge.seat - ridge.back < 50 || side.seat - side.back < 50) throw new Error("dormer frame: the purlins' back ends find less than 50 mm on the main roof beside the valley boards; narrower valley boards or deeper purlins.");
  return { t, tb, cb, zr, half, axis, top, under, mouth, ridge, side, main: (s) => -s * t };
}

/** g of dormerLines() for a dormer opening of a laid out frame. */
export function dormerGeometry(frame, op) {
  const S = (u) => Math.abs(u - frame.ridge), pitch = typeof frame.pitch === "number" ? frame.pitch : frame.pitch[op.side];
  return { pitch, dormerPitch: op.dormerPitch, apex: S(op.apex), clear: op.v1 - op.v0, overhang: op.overhang, front: S(op.front), wall: S(op.wall), rafter: Math.round(Math.abs(op.headers[0].u1 - op.headers[0].u0)) };
}

/**
 * The dormer's timbers: [{ kind, name, part }]; plateTop = the wall plate's top (z). P maps a point, Pd a direction from
 * local coordinates to where the parts are wanted (default: local); it may mirror, the parts stay right-handed.
 */
export function dormerParts(g, f, plateTop, P = (p) => p, Pd = (d) => d) {
  const q = dormerLines(g, f), out = [], { t, tb, cb } = q, sb = tb * cb, ca = Math.cos(rad(g.pitch)), sa = t * ca;
  const add = (kind, name, o) => out.push({ kind, name, part: bar({ ...o, O: P(o.O), X: Pd(o.X), Y: Pd(o.Y),
    cuts: (o.cuts ?? []).map((c) => ({ ...c, p: P(c.p), n: Pd(c.n) })), mouths: (o.mouths ?? []).map((m) => ({ ...m, face: P(m.face) })) }) });
  const Zu = [0, 0, 1], S = [1, 0, 0], W = [0, 1, 0], neg = (v) => v.map((x) => -x);
  const roof = [-sa, 0, -ca];                                      // out of a timber that stands on the main roof
  const [pb, ph] = f.post, front = g.front;
  // level timbers along s: purlins, back end on the main roof
  const purlin = (kind, name, w, p, sec) => add(kind, name, { O: [0, w, p.bottom], X: S, Y: Zu, b: sec[0], h: sec[1], from: p.back - 500, to: front + 500,
    cuts: [{ p: [p.back, w, 0], n: neg(S), what: "square cut, back end" }, { p: [p.seat, w, p.bottom], n: roof, what: "seat on the main roof" }, { p: [front, w, 0], n: S, what: "square cut, front" }] });
  purlin("dormer ridge purlin", "dormer ridge purlin", 0, q.ridge, f.ridge);
  for (const k of [-1, 1]) purlin("dormer side purlin", "dormer side purlin", k * q.axis, q.side, f.side);
  // the front frame
  const rail = { top: q.side.bottom, bottom: q.side.bottom - f.rail[1] }, wp = g.clear / 2 - pb / 2;
  const across = (kind, w1, z0, sec) => add(kind, kind, { O: [g.wall, 0, z0], X: W, Y: Zu, b: sec[0], h: sec[1], from: -w1 - 500, to: w1 + 500, cuts: [{ p: [0, -w1, 0], n: neg(W), what: "square cut" }, { p: [0, w1, 0], n: W, what: "square cut" }] });
  const upright = (kind, name, s, w, z0, z1, onRoof) => add(kind, name, { O: [s - ph / 2, w, 0], X: Zu, Y: S, b: pb, h: ph, from: z0 - 500, to: z1 + 500,
    cuts: [onRoof ? { p: [s, w, q.main(s)], n: roof, what: "foot on the trimming rafter" } : { p: [0, 0, z0], n: neg(Zu), what: "square cut, foot" }, { p: [0, 0, z1], n: Zu, what: "square cut, head" }] });
  const sill = q.main(g.wall - f.sill[0] / 2) + 10;                // clear of the eaves pieces under it
  const window = { width: 2 * (wp - pb / 2), height: rail.bottom - sill - f.sill[1], sill: sill + f.sill[1] };
  if (!(window.height > 0)) throw new Error("dormer frame: no height left between the main roof and the head rail; a smaller `top` lifts the dormer.");
  for (const k of [-1, 1]) upright("dormer post", "front post on the wall plate", g.wall, k * wp, plateTop, rail.bottom);
  across("dormer sill rail", wp - pb / 2, sill, f.sill); across("dormer head rail", q.axis + f.side[0] / 2, rail.bottom, f.rail);
  upright("dormer post", "post under the ridge purlin", g.wall, 0, rail.top, q.ridge.bottom);
  // studs of the cheeks: at the front under the head rail, then under the side purlin
  const run = g.wall - q.side.seat, n = Math.max(1, Math.ceil(run / 800));
  for (const k of [-1, 1]) for (let i = 0; i < n; i++) {
    const s = g.wall - (i * run) / n, z1 = i ? q.side.bottom : rail.bottom;
    if (z1 - q.main(s) > 200) upright("dormer stud", "stud of the cheek", s, k * q.axis, q.main(s) - 200, z1, true);
  }
  // valley boards: their outer edge on the valley, flat on the main rafters
  const tv = f.valley[1], D = [tb / t, 0, -tb], l = Math.hypot(tb / t, 1, tb);
  for (const k of [-1, 1]) {
    const X = [D[0] / l, k / l, D[2] / l], N = [sa, 0, ca], c = [N[1] * X[2] - N[2] * X[1], N[2] * X[0] - N[0] * X[2], N[0] * X[1] - N[1] * X[0]], I = c[0] > 0 ? c : neg(c);
    add("valley board", "valley board", { O: [g.apex, 0, q.zr].map((x, i) => x + (I[i] * f.valley[0]) / 2), X, Y: N, b: f.valley[0], h: tv, from: -1000, to: q.half * l + 1000,
      cuts: [{ p: [0, 0, 0], n: [0, -k, 0], what: "plumb cut, the other valley board" }, { p: [0, k * q.half, 0], n: [0, k, 0], what: "plumb cut, eaves" }] });
  }
  // rafters: pairs from the front edge back
  const [rb, rh] = f.rafter, pairs = [], onBoard = tv / ca;
  for (let s = front - rb / 2; s - rb / 2 > g.apex; s -= f.spacing) {
    const back = q.main(s - rb / 2) + onBoard, foot = (q.under(0) - back) / tb;      // where its underside meets the valley board
    if (Math.min(foot, q.half) < 250) break;
    pairs.push(s);
    const rests = (w) => back < q.under(w);
    for (const k of [-1, 1]) {
      const X = [0, -k * cb, sb], Y = [0, k * sb, cb], low = [s, k * q.half, q.top(q.half)], mouths = [];
      const at = (w, what) => mouths.push({ face: [s, k * w, q.under(w)], t: q.mouth, a: g.dormerPitch, what });
      if (rests(q.axis + f.side[0] / 2)) at(q.axis + f.side[0] / 2, "birdsmouth, side purlin");
      if (s + rb / 2 > q.ridge.back) at(f.ridge[0] / 2, "birdsmouth, ridge purlin");
      const jack = !rests(q.half);
      add(jack ? "dormer jack rafter" : "dormer rafter", jack ? "jack rafter on the valley board" : "dormer rafter", { O: low.map((x, i) => x - rh * Y[i]), X, Y, b: rb, h: rh, from: -500, to: q.half / cb + 500, mouths,
        cuts: [{ p: [0, k * q.half, 0], n: [0, k, 0], what: "plumb cut, eaves" }, { p: [s - rb / 2, 0, back], n: roof, what: "foot on the valley board" }, { p: [0, 0, 0], n: [0, -k, 0], what: "plumb cut, ridge" }] });
    }
  }
  return { parts: out, lines: q, window, pairs, rail };
}

/** The frame as plan drawing and cut list want it, in the frame's coordinates (u, v): { label, window, timbers }. */
export function dormerFramePlan(frame, op, plateTop) {
  const d = op.apex < frame.ridge ? -1 : 1, vm = (op.v0 + op.v1) / 2;
  const { parts, window, pairs } = dormerParts(dormerGeometry(frame, op), op.framing, plateTop, ([s, w, z]) => [frame.ridge + d * s, vm + w, z], ([s, w, z]) => [d * s, w, z]);
  const area = (r) => r.reduce((t, [u, v], i) => t + u * r[(i + 1) % r.length][1] - v * r[(i + 1) % r.length][0], 0) / 2;
  return { label: op.label, side: op.side, window, spacing: op.framing.spacing, pairs: pairs.length, timbers: parts.map(({ kind, name, part }) => {
    const Z = [part.X[1] * part.Y[2] - part.X[2] * part.Y[1], part.X[2] * part.Y[0] - part.X[0] * part.Y[2]];
    const rings = partBody(part).map((f) => f.map(([x, y, z]) => [0, 1].map((i) => Math.round((part.origin[i] + x * part.X[i] + y * part.Y[i] + z * Z[i]) * 10) / 10)));
    return { kind, name, section: [part.b, part.h], length: Math.round(part.L), plan: rings.reduce((m, r) => (Math.abs(area(r)) > Math.abs(area(m)) ? r : m)) };
  }) };
}
