// Posts (Säulen, Stiele) and head braces (Kopfbänder) under the ridge beam and the purlins of a gable
// roof: `design.posts`. The way a big barn with a flat purlin roof was and is framed: the braces shorten
// the beam's spans and stiffen the frame along the ridge.
//
// One beam line is one plane frame: the beam in its pieces, the posts pinned at their foot, the braces
// pinned at both ends. The braces and the post heads are carpenter's joints: they press, they do not pull,
// so a brace in tension and a beam that lifts off its post drop out. How much a joint gives is not
// known, nor how firmly the building holds the frame along the ridge: so everything is reckoned with rigid
// and with yielding brace joints and with joints that slip first, held and free to slide, and the worst counts.
//
// Units inside: kN, m, kNm; sections in mm; strengths in N/mm2. w and loads downwards positive.

export const POST_SIZES = [120, 140, 160, 180, 200, 220, 240, 260, 280, 300];
export const BRACE_SIZES = [100, 120, 140, 160, 180, 200];
// C24 after EN 338, for posts and braces
const C24 = { fc0k: 21, fc90k: 2.5, fvk: 4.0, fmk: 24, E0mean: 11000, E005: 7400, weight: 4.2 };
const HARD = 1e9; // kN/m, a rigid support

/** kc, the buckling factor (EN 1995-1-1, 6.3.2): l in mm, h the section's depth in mm. */
export function bucklingFactor(l, h, { fc0k = C24.fc0k, E005 = C24.E005, betaC = 0.2 } = {}) {
  const lam = (l * Math.sqrt(12)) / h / Math.PI * Math.sqrt(fc0k / E005);
  if (lam <= 0.3) return 1;
  const k = 0.5 * (1 + betaC * (lam - 0.3) + lam * lam);
  return Math.min(1, 1 / (k + Math.sqrt(k * k - lam * lam)));
}

/** Compression strength at an angle to the grain in a notch (DIN EN 1995-1-1/NA, NA.163), N/mm2, characteristic. */
export function notchStrength(alphaDeg) {
  const s = Math.sin((alphaDeg * Math.PI) / 180), c = Math.cos((alphaDeg * Math.PI) / 180);
  const { fc0k: f0, fc90k: f90, fvk: fv } = C24;
  return f0 / Math.sqrt(((f0 / (2 * f90)) * s * s) ** 2 + ((f0 / (2 * fv)) * s * c) ** 2 + c ** 4);
}

/** Force a front notch (Stirnversatz) takes along the brace, kN, characteristic: b, tv in mm, gamma = angle between the timbers. */
export const notchCapacity = (b, tv, gamma) => notchStrength(gamma / 2) * b * tv / Math.cos((gamma / 2 * Math.PI) / 180) ** 2 / 1000;

/** Banded symmetric factorisation; returns solve(F). */
function factor(K, n, B) {
  for (let i = 0; i < n; i++) {
    const piv = K[i][0];
    if (!(piv > 1e-9)) throw new Error("braced frame: not stable (check posts, braces and supports).");
    const top = Math.min(B, n - 1 - i);
    for (let r = 1; r <= top; r++) {
      const f = K[i][r] / piv;
      if (f === 0) continue;
      const row = K[i + r], src = K[i];
      for (let c = r; c <= top; c++) row[c - r] -= f * src[c];
    }
  }
  return (F0) => {
    const F = Float64Array.from(F0);
    for (let i = 0; i < n; i++) { const f = F[i] / K[i][0]; for (let r = 1; r <= Math.min(B, n - 1 - i); r++) F[i + r] -= f * K[i][r]; }
    for (let i = n - 1; i >= 0; i--) { let s = F[i]; for (let r = 1; r <= Math.min(B, n - 1 - i); r++) s -= K[i][r] * F[i + r]; F[i] = s / K[i][0]; }
    return F;
  };
}

/** Stiffness of a plane frame element (EA, EI, length L, direction (cx, cz)) in global u, w, theta. */
function element(EA, EI, L, cx, cz) {
  const a = EA / L, b = (12 * EI) / L ** 3, c = (6 * EI) / L ** 2, d = (4 * EI) / L, e = (2 * EI) / L;
  const k = [[a, 0, 0, -a, 0, 0], [0, b, c, 0, -b, c], [0, c, d, 0, -c, e], [-a, 0, 0, a, 0, 0], [0, -b, -c, 0, b, -c], [0, c, e, 0, -c, d]];
  const T = [[cx, cz, 0], [-cz, cx, 0], [0, 0, 1]];
  const t = (i, j) => (Math.floor(i / 3) === Math.floor(j / 3) ? T[i % 3][j % 3] : 0);
  const kT = k.map((r) => r.map((_, j) => r.reduce((s, v, m) => s + v * t(m, j), 0)));
  return { kT, K: kT.map((_, i) => kT.map((__, j) => kT.reduce((s, r, m) => s + t(m, i) * r[j], 0))) };
}

/** What result a adds to result b, number by number; positions and names stay. */
function minus(a, b) {
  if (typeof a === "number") return a - b;
  if (Array.isArray(a)) return a.map((v, i) => minus(v, b[i]));
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, ["x", "post", "side"].includes(k) ? v : minus(v, b[k])]));
}

/**
 * Solve one beam line as a plane frame.
 *
 * @param {object} o
 * @param {{a:number,b:number}[]} o.pieces  the beam's pieces, m along the ridge
 * @param {number} o.EI  beam (kNm2)
 * @param {number} o.EA  beam (kN)
 * @param {number[]} o.walls  bearings on walls (rigid, free to slide)
 * @param {{x:number, L:number, sides:number[]}[]} o.posts  L = height; sides: -1 and/or 1, where a brace goes
 * @param {{EA:number, EI:number}} o.post
 * @param {{reach:number, drop:number, k:number, slip?:number}} o.brace  k = axial stiffness incl. its joints, kN/m;
 *   slip = how far the brace shortens before it presses, m (both joints together). With slip the frame is not linear: each
 *   sum of cases (the first, the first two, ...) is solved for itself, and a case is what it adds to the one before;
 *   the sums under their load factors are solved apart, in `factored`, for the slip does not grow with the load
 * @param {boolean} [o.held]  the beam cannot move along the ridge
 * @param {{q:number, points:{x:number,P:number}[]}[]} o.cases  characteristic load cases
 * @param {number[]} o.factors  the cases' factors in the combination that decides which joints press
 * @returns {{cases: object[], slack: string[], lifted: number[]}}  per case the beam result (x, w times EI, M, V, N per node),
 *   `posts` [{x, foot, H, N, M, head}] and `braces` [{post, side, N}] (compression positive)
 */
export function bracedFrame(o) {
  const { reach, drop } = o.brace, h = o.h ?? 0.1;
  const nodes = [], els = [], trusses = [], links = [];
  const node = (x, z, tag) => { nodes.push({ x, z, tag }); return nodes.length - 1; };
  const at = new Map(); // piece|x -> node
  const key = (k, x) => `${k}|${Math.round(x * 1e5)}`;
  const inPiece = (p, x) => x >= p.a - 1e-6 && x <= p.b + 1e-6;
  o.pieces.forEach((p, k) => {
    const brk = [p.a, p.b, ...o.walls, ...o.posts.flatMap((q) => [q.x, ...q.sides.map((s) => q.x + s * reach)]), ...o.cases.flatMap((c) => c.points.map((q) => q.x))]
      .filter((x) => inPiece(p, x)).map((x) => Math.round(x * 1e5) / 1e5);
    const ks = [...new Set(brk)].sort((a, b) => a - b);
    let last = null;
    for (let i = 0; i < ks.length; i++) {
      if (i) {
        const n = Math.max(1, Math.ceil((ks[i] - ks[i - 1]) / h - 1e-6));
        for (let j = 1; j < n; j++) { const m = node(ks[i - 1] + ((ks[i] - ks[i - 1]) * j) / n, 0, "beam"); els.push({ i: last, j: m, beam: true, piece: k }); last = m; }
      }
      const m = node(ks[i], 0, "beam");
      at.set(key(k, ks[i]), m);
      if (i) els.push({ i: last, j: m, beam: true, piece: k });
      last = m;
    }
  });
  const spring = [];
  const postRefs = o.posts.map((q, pi) => {
    const foot = node(q.x, q.L, "foot"), knee = node(q.x, drop, "knee"), head = node(q.x, 0, "head");
    els.push({ i: foot, j: knee, post: pi }, { i: knee, j: head, post: pi });
    spring.push({ n: foot, d: 0, k: HARD }, { n: foot, d: 1, k: HARD });
    o.pieces.forEach((p, k) => { if (inPiece(p, q.x)) links.push({ id: `head ${pi}|${k}`, post: pi, a: head, b: at.get(key(k, q.x)) }); });
    for (const s of q.sides) {
      const x = q.x + s * reach, k = o.pieces.findIndex((p) => inPiece(p, x) && inPiece(p, q.x));
      if (k >= 0) trusses.push({ id: `brace ${pi}|${s}`, post: pi, side: s, a: knee, b: at.get(key(k, x)) });
    }
    return { foot, knee, head };
  });
  const wallSprings = [];
  for (const x of o.walls) o.pieces.forEach((p, k) => { if (inPiece(p, x)) { const s = { n: at.get(key(k, x)), d: 1, k: HARD, x }; spring.push(s); wallSprings.push(s); } });
  // along the ridge: held (o.held: by the walls or a braced bay), or free to slide on posts and braces, with a
  // spring too soft to take a load worth naming
  o.pieces.forEach((p, k) => spring.push({ n: at.get(key(k, Math.round(p.a * 1e5) / 1e5)), d: 0, k: !o.held && o.posts.some((q) => inPiece(p, q.x)) ? 1 : HARD }));

  // number the nodes along the line: a narrow band
  const order = nodes.map((_, i) => i).sort((a, b) => nodes[a].x - nodes[b].x || a - b);
  const no = []; order.forEach((n, i) => { no[n] = i; });
  const dof = (n, d) => 3 * no[n] + d;
  const n = 3 * nodes.length;
  const pairs = [...els.map((e) => [e.i, e.j]), ...trusses.map((t) => [t.a, t.b]), ...links.map((l) => [l.a, l.b])];
  const B = 3 * pairs.reduce((m, [a, b]) => Math.max(m, Math.abs(no[a] - no[b])), 0) + 2;
  for (const e of els) {
    const A = nodes[e.i], C = nodes[e.j], L = Math.hypot(C.x - A.x, C.z - A.z);
    Object.assign(e, { L }, element(e.beam ? o.EA : o.post.EA, e.beam ? o.EI : o.post.EI, L, (C.x - A.x) / L, (C.z - A.z) / L));
  }
  for (const t of trusses) { const A = nodes[t.a], C = nodes[t.b], L = Math.hypot(C.x - A.x, C.z - A.z); t.c = [(C.x - A.x) / L, (C.z - A.z) / L]; }

  const load = (cs) => {
    const F = new Float64Array(n);
    for (const e of els) if (e.beam) { const { L } = e; [[e.i, 1], [e.j, -1]].forEach(([m, s]) => { F[dof(m, 1)] += cs.q * L / 2; F[dof(m, 2)] += s * cs.q * L * L / 12; }); }
    for (const p of cs.points) { const k = o.pieces.findIndex((q) => inPiece(q, p.x)); if (k >= 0) F[dof(at.get(key(k, Math.round(p.x * 1e5) / 1e5)), 1)] += p.P; }
    return F;
  };
  const Fs = o.cases.map(load);
  const Fd = Fs[0].map((_, i) => Fs.reduce((s, F, k) => s + o.factors[k] * F[i], 0));
  const KL = HARD / 10;
  const slip = o.brace.slip ?? 0;
  const force = (t, u) => -o.brace.k * (t.c[0] * (u[dof(t.b, 0)] - u[dof(t.a, 0)]) + t.c[1] * (u[dof(t.b, 1)] - u[dof(t.a, 1)]) + slip); // compression +
  const press = (l, u) => KL * (u[dof(l.b, 1)] - u[dof(l.a, 1)]);   // the beam presses on the post +
  // which joints press under the loads F, and the solution with them
  const contact = (F0) => {
  const off = new Set();
  let solve, u;
  for (let it = 0; it < 12; it++) {
    const K = Array.from({ length: n }, () => new Float64Array(B + 1));
    const add = (i, j, v) => { if (j >= i) K[i][j - i] += v; };
    for (const e of els) { const d = [0, 1, 2].map((q) => dof(e.i, q)).concat([0, 1, 2].map((q) => dof(e.j, q))); for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) add(d[a], d[b], e.K[a][b]); }
    const tie = (a, b, c, k) => { const d = [dof(a, 0), dof(a, 1), dof(b, 0), dof(b, 1)], g = [-c[0], -c[1], c[0], c[1]]; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) add(d[i], d[j], k * g[i] * g[j]); };
    for (const t of trusses) if (!off.has(t.id)) tie(t.a, t.b, t.c, o.brace.k);
    for (const l of links) { tie(l.a, l.b, [1, 0], KL); if (!off.has(l.id)) tie(l.a, l.b, [0, 1], KL); }
    for (const s of spring) add(dof(s.n, s.d), dof(s.n, s.d), s.k);
    solve = factor(K, n, B);
    const F = Float64Array.from(F0);
    if (slip) for (const t of trusses) if (!off.has(t.id)) [[t.b, -1], [t.a, 1]].forEach(([m, s]) => { for (const d of [0, 1]) F[dof(m, d)] += s * o.brace.k * slip * t.c[d]; });
    u = solve(F);
    // open what pulls, close again what would be pressed together
    let changed = false;
    for (const [list, f, gap] of [[trusses, force, force], [links, press, press]]) for (const t of list) {
      if (!off.has(t.id) && f(t, u) < -1e-6) { off.add(t.id); changed = true; }
      else if (off.has(t.id) && it < 8 && gap(t, u) > 1e-3) { off.delete(t.id); changed = true; }
    }
    if (!changed) break;
  }
  return { off, solve, u };
  };

  const beamNodes = nodes.map((q, i) => (q.tag === "beam" ? i : -1)).filter((i) => i >= 0);
  const forces = (cs, u, off) => {
    const M = new Map(), V = new Map(), N = new Map();
    const up = (map, k, v) => { if (!map.has(k) || Math.abs(v) > Math.abs(map.get(k))) map.set(k, v); };
    const pm = o.posts.map(() => ({ N: 0, M: 0, H: 0 }));
    for (const e of els) {
      const d = [0, 1, 2].map((q) => u[dof(e.i, q)]).concat([0, 1, 2].map((q) => u[dof(e.j, q)]));
      const f = e.kT.map((r) => r.reduce((s, v, i) => s + v * d[i], 0));
      if (e.beam) {
        const { L } = e; f[1] -= cs.q * L / 2; f[2] -= cs.q * L * L / 12; f[4] -= cs.q * L / 2; f[5] += cs.q * L * L / 12;
        up(M, e.i, f[2]); up(M, e.j, -f[5]); up(V, e.i, f[1]); up(V, e.j, f[4]); up(N, e.i, -f[0]); up(N, e.j, f[3]);
      } else {
        const p = pm[e.post];
        p.N = Math.max(p.N, f[0]); p.M = Math.max(p.M, Math.abs(f[2]), Math.abs(f[5]));
        if (e.i === postRefs[e.post].foot) p.H = Math.abs(f[1]);
      }
    }
    return {
      x: beamNodes.map((i) => nodes[i].x), w: beamNodes.map((i) => u[dof(i, 1)] * o.EI),
      M: beamNodes.map((i) => M.get(i)), V: beamNodes.map((i) => Math.abs(V.get(i))), N: beamNodes.map((i) => N.get(i)),
      posts: o.posts.map((q, i) => ({ x: q.x, foot: HARD * u[dof(postRefs[i].foot, 1)], ...pm[i],
        head: links.filter((l) => l.post === i).map((l) => (off.has(l.id) ? 0 : press(l, u))) })),
      braces: trusses.map((t) => ({ post: t.post, side: t.side, N: off.has(t.id) ? 0 : force(t, u) })),
      walls: wallSprings.map((s) => ({ x: s.x, R: HARD * u[dof(s.n, 1)] })),
    };
  };
  let cases, off, factored;
  if (!slip) {
    const c = contact(Fd);
    off = c.off;
    cases = o.cases.map((cs, i) => forces(cs, c.solve(Fs[i]), off));
  } else {
    const sums = (factors) => {
      let F = new Float64Array(n), q = 0;
      return o.cases.map((cs, i) => {
        F = F.map((v, j) => v + factors[i] * Fs[i][j]); q += factors[i] * cs.q;
        const c = contact(F);
        off = c.off;
        return forces({ q }, c.u, c.off);
      });
    };
    cases = sums(o.cases.map(() => 1)).map((r, i, all) => (i ? minus(r, all[i - 1]) : r));
    factored = sums(o.factors);
  }
  return { cases, ...(factored ? { factored } : {}), slack: trusses.filter((t) => off.has(t.id)).map((t) => ({ post: t.post, side: t.side })), lifted: [...new Set(links.filter((l) => off.has(l.id)).map((l) => l.post))] };
}

/**
 * A square post, s mm: compression with buckling over its whole height, bending from braces that do not
 * balance (6.3.2), the section left between the brace notches (6.2.4), the beam's bearing on its head (6.1.5).
 * loads: [{N (kN, own weight included), M (kNm), heads (kN each), kmod}]
 */
export function checkPost({ s, L, loads, tv = 0, notches = 0, beamWidth, glulam, gammaM }) {
  const kc = bucklingFactor(L * 1000, s), A = s * s, net = s - notches * tv;
  let r = { eta: 0 };
  for (const q of loads) {
    const fc = (q.kmod * C24.fc0k) / gammaM, fm = (q.kmod * C24.fmk) / gammaM, f90 = (q.kmod * C24.fc90k) / gammaM;
    const buckling = (q.N * 1e3) / A / (kc * fc) + (q.M * 1e6) / (s ** 3 / 6) / fm;
    const netEta = notches ? ((q.N * 1e3) / (s * net) / fc) ** 2 + (q.M * 1e6) / (s * net * net / 6) / fm : 0;
    // bearing: 30 mm more on either side of the post along the grain; at a joint each end has half of it
    const len = q.heads.length > 1 ? s / 2 + 30 : s + 60;
    const bearing = Math.max(0, ...q.heads) * 1e3 / (Math.min(beamWidth, s) * len) / ((glulam ? 1.75 : 1.5) * f90);
    const eta = Math.max(buckling, netEta, bearing);
    if (eta >= r.eta) r = { eta, buckling, net: netEta, bearing, kc, N: q.N, M: q.M };
  }
  return { ...r, ok: r.eta <= 1 + 1e-9 };
}

/** A square brace, b mm (`bear`: the width it bears on, no more than the beam's and the post's): buckling between its joints and the front notches (Stirnversatz) at both ends. N in kN. */
export function checkBrace({ b, bear = b, L, loads, tv, gammas, gammaM }) {
  const kc = bucklingFactor(L * 1000, b), cap = Math.min(...gammas.map((g) => notchCapacity(bear, tv, g)));
  let r = { eta: 0 };
  for (const q of loads) {
    const buckling = (q.N * 1e3) / (b * b) / (kc * q.kmod * C24.fc0k / gammaM), notch = q.N / (cap * q.kmod / gammaM);
    const eta = Math.max(buckling, notch);
    if (eta >= r.eta) r = { eta, buckling, notch, N: q.N, kc };
  }
  return { ...r, ok: r.eta <= 1 + 1e-9 };
}

export const POST_TIMBER = C24;
