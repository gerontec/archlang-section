// PV modules upright on a whole facade, read off the plan: the outer wall on that side storey by
// storey, its windows and doors (sill, head), and the roof line over it. The modules are laid in rows
// or in columns, each landscape or portrait; the wall is cut in parts where that takes more modules,
// and what is left over is filled: the search is the tool's, the config only gives module and margins. Not a structural,
// electrical or fire-safety design: cladding a facade needs its own proofs.
//
// Coordinates on the facade: h along the wall (the plan's x or y), z up from the floor of level 0.
import { esc, halo } from "./svg.js";

const STEP = 10;                       // mm, the raster rows and columns may start on
const cut = (list, a, b) => list.flatMap(([p, q]) => [[p, Math.min(q, a)], [Math.max(p, b), q]]).filter(([p, q]) => q - p > 1);
const clip = (list, a, b) => list.map(([p, q]) => [Math.max(p, a), Math.min(q, b)]).filter(([p, q]) => q - p > 1);

/**
 * `# @roof ridge=… t=…` and `# @ground …` of the plan: heights ArchLang's own statements do not carry.
 * `# @ground <mm> side=E` is the ground along one side, the line without a side holds for the others.
 */
export function heightDirectives(source, side) {
  const roof = source.match(/^\s*#\s*@roof\s+(.*)$/m)?.[1] ?? "", num = (k) => { const m = roof.match(new RegExp(`\\b${k}=(-?[\\d.]+)`)); return m ? Number(m[1]) : undefined; };
  const g = [...source.matchAll(/^\s*#\s*@ground\s+(-?[\d.]+)(?:\s+side=([NSEW])\b)?/gm)];
  const mine = g.find((x) => x[2] === side) ?? g.find((x) => !x[2]);
  return { ridgeTop: num("ridge"), roofThickness: num("t"), ground: mine ? Number(mine[1]) : undefined };
}

/** The facade on `side`: wall stretch, openings and height a storey, as the plan has them. */
export function facadeOf(levels, side) {
  const vertical = side === "E" || side === "W", sign = side === "E" || side === "S" ? 1 : -1;
  const N = (p) => (vertical ? p.x : p.y), H = (p) => (vertical ? p.y : p.x);
  const rows = levels.map((l) => {
    const segs = l.ir.walls.filter((w) => w.category === "exterior").flatMap((w) => w.points.map((a, i) => ({ a, b: w.points[(i + 1) % w.points.length], t: w.thickness ?? 0, last: i === w.points.length - 1, closed: w.closed }))
      .filter((s) => (s.closed || !s.last) && Math.abs(N(s.a) - N(s.b)) < 1));
    return { l, segs };
  });
  const faces = rows.flatMap(({ segs }) => segs.map((s) => sign * N(s.a) + s.t / 2));
  if (!faces.length) throw new Error(`facadePv: the plan has no exterior wall on ${side}.`);
  const face = Math.max(...faces);
  // ArchLang counts elevations from the lowest storey; here z = 0 is the floor of level 0
  const zero = levels.find((l) => l.level === 0)?.ir.elevation ?? 0;
  const storeys = rows.map(({ l, segs }) => {
    const mine = segs.filter((s) => Math.abs(sign * N(s.a) + s.t / 2 - face) < 1);
    const z0 = (l.ir.elevation ?? 0) - zero, height = l.ir.storeyHeight ?? 2800;
    const openings = l.ir.elements.filter((e) => ["window", "door", "opening"].includes(e.kind) && e.at && e.host?.category === "exterior" && mine.some((s) => Math.abs(N(e.at) - N(s.a)) < 1))
      .map((e) => ({ kind: e.kind, id: e.id, h0: H(e.at) - e.width / 2, h1: H(e.at) + e.width / 2, z0: z0 + (e.sill ?? 0), z1: z0 + (e.head ?? height) }));
    // a balcony on this side takes its storey's stretch of the wall
    const out = l.ir.elements.filter((e) => e.kind === "outdoor" && e.surface === "balcony" && e.at && e.size)
      .map((e) => ({ kind: "balcony", id: e.id, h0: H(e.at), h1: H(e.at) + (vertical ? e.size.h : e.size.w), n0: N(e.at), n1: N(e.at) + (vertical ? e.size.w : e.size.h), z0: z0 - 300, z1: z0 + height }))
      .filter((b) => (sign > 0 ? b.n1 > face + 1 : -b.n0 > face + 1)).map(({ n0, n1, ...b }) => b);
    return { level: l.level, name: l.name, z0, z1: z0 + height, wall: mine.map((s) => [Math.min(H(s.a), H(s.b)) - s.t / 2, Math.max(H(s.a), H(s.b)) + s.t / 2]), openings: [...openings, ...out] };
  }).filter((s) => s.wall.length).sort((a, b) => a.z0 - b.z0);
  return { side, vertical, face: sign * face, storeys };
}

/**
 * @param {Array} levels  resolvePlan()'s storeys
 * @param {object} frame  { axis, ridge, pitch } of the roof over it
 * @param {object} cfg    { side, module, orientation (default: both), gap 20, tilt 90, ground, ridgeTop, roofThickness,
 *                        margins { edge 200, roof 200, opening 150, ground 300 } }
 */
export function layoutFacadePv(levels, frame, cfg) {
  const { side } = cfg;
  if (!["N", "S", "E", "W"].includes(side)) throw new Error("facadePv.side: N, S, E or W.");
  for (const [k, what] of [["ridgeTop", "the roof's top at the ridge"], ["ground", "the ground along the wall"]])
    if (typeof cfg[k] !== "number") throw new Error(`facadePv.${k}: ${what} over the floor of level 0, mm (or \`# @${k === "ground" ? "ground <mm>" : "roof ridge=<mm> t=<mm>"}\` in the plan).`);
  const F = facadeOf(levels, side), top = F.storeys.at(-1);
  const mod = { length: 1722, width: 1134, wp: 430, ...cfg.module }, gap = cfg.gap ?? 20, thick = cfg.roofThickness ?? 300;
  const m = { edge: 200, roof: 200, opening: 150, ground: 300, ...cfg.margins };
  const gable = F.vertical === (frame.axis === "x");
  const tanAt = (h) => { const p = frame.pitch; return Math.tan(((typeof p === "number" ? p : p[h < frame.ridge ? (F.vertical ? "N" : "W") : (F.vertical ? "S" : "E")]) * Math.PI) / 180); };
  // the roof's underside over the wall, and how far the margin m.roof (square to the slope) lowers it
  const roofZ = (h, off = 0) => {
    const u = gable ? h : F.face, t = tanAt(u);
    return cfg.ridgeTop - Math.abs(u - frame.ridge) * t - (thick + off) * Math.sqrt(1 + t * t);
  };
  // rows: the free stretches of the wall over the band z..z+b; columns: the free heights over h..h+b
  const holes = F.storeys.flatMap((s) => s.openings).map((o) => ({ h0: o.h0 - m.opening, h1: o.h1 + m.opening, z0: o.z0 - m.opening, z1: o.z1 + m.opening }));
  const zTop = (s) => (s === top ? Infinity : s.z1);
  const zMin = Math.max(cfg.ground + m.ground, F.storeys[0].z0);
  const hMin = Math.min(...F.storeys.flatMap((s) => s.wall.map((w) => w[0]))), hMax = Math.max(...F.storeys.flatMap((s) => s.wall.map((w) => w[1])));
  const ridgeIn = gable ? Math.min(Math.max(frame.ridge, hMin), hMax) : (hMin + hMax) / 2, zMax = roofZ(ridgeIn, m.roof);
  const rowFree = (z, b, R, taken) => {
    if (z < R.z0 || z + b > R.z1) return [];
    let free = [[R.h0, R.h1]];
    for (const s of F.storeys) if (s.z0 < z + b && zTop(s) > z) free = s.wall.flatMap(([p, q]) => clip(free, p + m.edge, q - m.edge));
    if (gable) {
      const reach = (sgn) => { const t = tanAt(frame.ridge + sgn); return (cfg.ridgeTop - (thick + m.roof) * Math.sqrt(1 + t * t) - z - b) / t; };
      free = clip(free, frame.ridge - reach(-1), frame.ridge + reach(1));
    }
    for (const list of [holes, taken]) for (const o of list) if (o.z0 < z + b && o.z1 > z) free = cut(free, o.h0, o.h1);
    return free;
  };
  const colFree = (h, b, R, taken) => {
    let free = [];
    for (const s of F.storeys) if (s.wall.some(([p, q]) => p + m.edge <= h && q - m.edge >= h + b)) {
      const last = free.at(-1);
      if (last && Math.abs(last[1] - s.z0) < 1) last[1] = zTop(s); else free.push([s.z0, zTop(s)]);
    }
    free = clip(free, R.z0, Math.min(R.z1, roofZ(h, m.roof), roofZ(h + b, m.roof)));
    for (const list of [holes, taken]) for (const o of list) if (o.h0 < h + b && o.h1 > h) free = cut(free, o.z0, o.z1);
    return free;
  };
  // the best sequence of bands from `from` to `to`: most modules, then fewest bands
  const kinds = (cfg.orientation ? [cfg.orientation] : ["landscape", "portrait"]);
  if (!kinds.every((k) => ["landscape", "portrait"].includes(k))) throw new Error('facadePv.orientation: "landscape" or "portrait".');
  const band = (way, R, taken, step) => {
    const free = way === "rows" ? rowFree : colFree, [from, to] = way === "rows" ? [R.z0, R.z1] : [R.h0, R.h1], n = Math.max(0, Math.floor((to - from) / step));
    const best = Array.from({ length: n + 2 }, () => ({ v: 0, pick: null }));
    const size = kinds.map((k) => { const [w, hh] = k === "landscape" ? [mod.length, mod.width] : [mod.width, mod.length]; return way === "rows" ? { k, b: hh, l: w } : { k, b: w, l: hh }; });
    for (let i = n; i >= 0; i--) {
      best[i] = { v: best[i + 1].v, pick: null };
      for (const { k, b, l } of size) {
        const at = from + i * step;
        if (at + b > to + 1e-6) continue;
        const f = free(at, b, R, taken).map(([p, q]) => ({ p, q, c: Math.floor((q - p + gap + 1e-6) / (l + gap)) })).filter((x) => x.c > 0);
        const c = f.reduce((s, x) => s + x.c, 0);
        if (!c) continue;
        const next = Math.min(n + 1, i + Math.ceil((b + gap) / step)), v = c - 1e-3 + best[next].v;
        if (v > best[i].v + 1e-9) best[i] = { v, pick: { at, b, l, k, f, next } };
      }
    }
    const modules = [];
    for (let i = 0; i <= n;) {
      const p = best[i].pick;
      if (!p) { i++; continue; }
      for (const x of p.f) for (let j = 0; j < x.c; j++) {
        const a = (x.p + x.q - x.c * p.l - (x.c - 1) * gap) / 2 + j * (p.l + gap);
        modules.push({ orientation: p.k, ...(way === "rows" ? { h0: a, h1: a + p.l, z0: p.at, z1: p.at + p.b } : { h0: p.at, h1: p.at + p.b, z0: a, z1: a + p.l }) });
      }
      i = p.next;
    }
    return modules;
  };
  const plain = (R, taken = [], step = STEP) => { const [a, b] = ["rows", "columns"].map((w) => band(w, R, taken, step)); return b.length > a.length ? b : a; };
  // one part of the wall: as it is, or cut in two (upright or level) where the halves take more
  const COARSE = 50, split = (R) => {
    const base = plain(R), least = Math.min(mod.length, mod.width), cuts = [];
    for (let h = R.h0 + least; h <= R.h1 - least; h += 2 * COARSE) cuts.push([{ ...R, h1: h }, { ...R, h0: h + gap }]);
    for (let z = R.z0 + least; z <= R.z1 - least; z += 2 * COARSE) cuts.push([{ ...R, z1: z }, { ...R, z0: z + gap }]);
    const top = cuts.map((c) => ({ c, n: plain(c[0], [], COARSE).length + plain(c[1], [], COARSE).length })).sort((a, b) => b.n - a.n).slice(0, 8)
      .map(({ c }) => ({ c, n: plain(c[0]).length + plain(c[1]).length })).sort((a, b) => b.n - a.n)[0];
    return top && top.n > base.length ? top.c.flatMap(split) : [base];
  };
  const whole = { h0: hMin + m.edge, h1: hMax - m.edge, z0: zMin, z1: zMax };
  const parts = split(whole);
  // what is left over: filled as long as a module fits
  for (;;) {
    const more = plain(whole, parts.flat().map((q) => ({ h0: q.h0 - gap, h1: q.h1 + gap, z0: q.z0 - gap, z1: q.z1 + gap })));
    if (!more.length) break;
    parts.push(more);
  }
  const best = { modules: parts.filter((p) => p.length).flatMap((p, i) => p.map((q, j) => ({ row: i + 1, col: j + 1, ...q }))) };
  const fieldsN = parts.filter((p) => p.length).length, kwp = (best.modules.length * mod.wp) / 1000;
  const n = (k) => best.modules.filter((q) => q.orientation === k).length;
  const area = F.storeys.reduce((s, x) => s + x.openings.length, 0);
  const notes = [{ code: best.modules.length ? "N_PV_FACADE" : "W_PV_FACADE_EMPTY", message: `PV on the facade ${side}, ${cfg.tilt ?? 90}°: ${best.modules.length} modules ${mod.length} x ${mod.width} (${n("landscape")} landscape, ${n("portrait")} portrait) in ${fieldsN} part${fieldsN === 1 ? "" : "s"}, ${kwp.toFixed(2)} kWp, round ${area} openings; margins edge ${m.edge}, roof ${m.roof}, opening ${m.opening}, ground ${m.ground}. Fixings, wind and the fire code's rules for a facade are not checked.` }];
  return {
    side, tilt: cfg.tilt ?? 90, module: mod, gap, margins: m, parts: fieldsN, count: best.modules.length, kwp, face: F.face, vertical: F.vertical, gable,
    ground: cfg.ground, storeys: F.storeys, roofLine: [hMin, ...(gable && frame.ridge > hMin && frame.ridge < hMax ? [frame.ridge] : []), hMax].map((h) => [h, roofZ(h)]), modules: best.modules, notes,
  };
}

/** The facade from outside, with its modules: an elevation at 1:`scale` (default 100). */
export function facadeSvg(f, o = {}) {
  const k = o.scale ?? 100, pen = (mm) => +(mm * k).toFixed(1);
  // seen from outside: E and N run right to left in plan coordinates
  const dir = f.side === "E" || f.side === "N" ? -1 : 1, X = (h) => dir * h, Y = (z) => -z;
  const hs = f.roofLine.map((p) => p[0]), hMin = Math.min(...hs), hMax = Math.max(...hs), zTop = Math.max(...f.roofLine.map((p) => p[1]));
  const left = Math.min(X(hMin), X(hMax)), W = hMax - hMin, x0 = left - 28 * k, y0 = Y(zTop) - 26 * k, w = Math.max(W + 40 * k, 150 * k), h = zTop - f.ground + 50 * k;
  const out = [], r = (x) => +x.toFixed(1);
  const text = (x, y, mm, s, attr = "") => `<text x="${r(x)}" y="${r(y)}" font-size="${pen(mm)}"${attr}>${esc(s)}</text>`;
  const rect = (q, cls) => `<rect class="${cls}" x="${r(Math.min(X(q.h0), X(q.h1)))}" y="${r(Y(q.z1))}" width="${r(q.h1 - q.h0)}" height="${r(q.z1 - q.z0)}"/>`;
  const line = (a, b, c, d, cls) => `<line class="${cls}" x1="${r(a)}" y1="${r(b)}" x2="${r(c)}" y2="${r(d)}"/>`;
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${(w / k).toFixed(1)}mm" height="${(h / k).toFixed(1)}mm" viewBox="${r(x0)} ${r(y0)} ${r(w)} ${r(h)}">`);
  out.push(`<style>
    text{font-family:"DejaVu Sans",Arial,sans-serif;fill:#222}
    .wall{fill:#f3efe6;stroke:none}
    .outline{fill:none;stroke:#444;stroke-width:${pen(0.35)}}
    .module{fill:#24365f;stroke:#fff;stroke-width:${pen(0.12)}}
    .no{fill:#dfe6f3}
    .open{fill:#fff;stroke:#2f6fb5;stroke-width:${pen(0.25)}}
    .open.door{stroke:#7a4a24}
    .floor{stroke:#999;stroke-width:${pen(0.15)};stroke-dasharray:${pen(2)} ${pen(1)}}
    .ground{stroke:#3f7a2f;stroke-width:${pen(0.5)}}
  </style>`);
  out.push(`<rect x="${r(x0)}" y="${r(y0)}" width="${r(w)}" height="${r(h)}" fill="#fff"/>`);
  out.push(text(x0 + 8 * k, y0 + 8 * k, 4.5, o.title ?? `PV on the facade ${f.side}, seen from outside`, ' font-weight="bold"'));
  out.push(text(x0 + 8 * k, y0 + 14 * k, 2.8, `${f.count} modules ${f.module.length} x ${f.module.width}, ${f.kwp.toFixed(2)} kWp, ${f.tilt}° from the horizontal; 1:${k}`));
  // the wall: each storey's stretch up to the roof line
  const last = f.storeys.at(-1), under = (h) => { const i = Math.max(1, f.roofLine.findIndex((p) => p[0] >= h - 1e-6)), [a, b] = [f.roofLine[i - 1], f.roofLine[i]]; return a[1] + ((h - a[0]) / (b[0] - a[0])) * (b[1] - a[1]); };
  for (const s of f.storeys) for (const [a, b] of s.wall) {
    const lo = Math.max(s.z0, f.ground), capped = (h) => (s === last ? under(h) : Math.min(s.z1, under(h)));
    if (Math.max(capped(a), capped(b), s === last ? zTop : 0) <= lo) continue;
    const mid = f.roofLine.slice(1, -1).map((p) => p[0]).filter((h) => h > a && h < b);
    out.push(`<polygon class="wall" points="${[[a, lo], ...[a, ...mid, b].map((h) => [h, capped(h)]), [b, lo]].map(([h, z]) => `${r(X(h))},${r(Y(z))}`).join(" ")}"/>`);
  }
  out.push(`<polyline class="outline" points="${[[hMin, f.ground], ...f.roofLine, [hMax, f.ground]].map(([h, z]) => `${r(X(h))},${r(Y(z))}`).join(" ")}"/>`);
  for (const s of f.storeys) {
    if (s.z0 >= f.ground) out.push(line(left - 4 * k, Y(s.z0), left + W, Y(s.z0), "floor"));
    if (s.z1 > f.ground) out.push(text(left - 26 * k, Y(Math.max(s.z0, f.ground)) - 1.2 * k, 2, s.name));
  }
  for (const s of f.storeys) for (const q of s.openings) if (q.z1 > f.ground) out.push(rect({ ...q, z0: Math.max(q.z0, f.ground) }, `open ${q.kind}`));
  for (const q of f.modules) {
    out.push(rect(q, "module"));
    out.push(text((X(q.h0) + X(q.h1)) / 2, Y((q.z0 + q.z1) / 2), 1.8, `${q.row}.${q.col}`, ' class="no" text-anchor="middle" dominant-baseline="middle"'));
  }
  out.push(line(left - 6 * k, Y(f.ground), left + W + 6 * k, Y(f.ground), "ground"));
  const ends = { E: ["S", "N"], N: ["E", "W"], W: ["N", "S"], S: ["W", "E"] }[f.side];
  out.push(halo(left, Y(f.ground) + 4 * k, 2.6, ends[0], k), halo(left + W, Y(f.ground) + 4 * k, 2.6, ends[1], k));
  const g = f.margins, ty = Y(f.ground) + 10 * k;
  out.push(text(x0 + 8 * k, ty, 2.2, `Margins: edge ${g.edge}, roof ${g.roof}, opening ${g.opening}, ground ${g.ground}. Module numbers are part.number, as in the .pv.csv.`));
  out.push(text(x0 + 8 * k, ty + 4 * k, 2.2, "A layout only: no fixings, wind, strings or yields, and no fire-safety design.", ' style="fill:#a00"'));
  out.push(text(x0 + 8 * k, ty + 8 * k, 2, "archlang-roof, an independent community package, not part of ArchLang.", ' style="fill:#666"'));
  out.push("</svg>");
  return out.join("\n");
}
