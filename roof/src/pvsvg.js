// The PV layout plan: the roof from above with the modules, what they keep clear of, and a table.
import { esc, halo, textWidth, openingLabels } from "./svg.js";
import { dormerRoof } from "./dormerpv.js";

const SCALES = [50, 100, 150, 200, 250, 500];
const MARGIN = 30;      // paper mm round the roof: the dimension chains and field names stand there
const LANE = 11;        // paper mm a dimension chain takes

/** Fields of one slope in lanes: fields whose stretches along the ridge overlap get a chain each. */
function lanesOf(fields) {
  const lanes = [];
  for (const f of [...fields].sort((a, b) => a.v0 - b.v0)) {
    const l = lanes.find((x) => x.at(-1).v1 <= f.v0);
    if (l) l.push(f); else lanes.push([f]);
  }
  return lanes;
}

/**
 * @param {object} frame  the result of `planFrame`, with PV fields
 * @param {{scale?: number, title?: string}} [o]  scale: default the finest of 1:50 to 1:500 that fits A3
 */
export function pvSvg(frame, o = {}) {
  const all = frame.pv ?? [], balc = [
    ...(frame.balconyPv ?? []).map((f) => ({ ...f, what: `balcony railings, ${f.name}`, how: `${f.orientation}, ${f.tilt}° from the horizontal`, on: `on ${new Set(f.modules.map((m) => m.balcony)).size} of ${f.balconies} balconies` })),
    // a facade is a line along its wall in plan; its own elevation shows the modules (facadeSvg)
    ...(frame.facadePv ?? []).map((f) => {
      const a = Math.min(...f.modules.map((m) => m.h0)), b = Math.max(...f.modules.map((m) => m.h1));
      return { ...f, what: `facade ${f.side}`, how: `${f.parts} part${f.parts === 1 ? "" : "s"}, ${f.tilt}° from the horizontal`, on: `on the facade: edge ${f.margins.edge}, roof ${f.margins.roof}, opening ${f.margins.opening}, ground ${f.margins.ground}`,
        modules: [f.vertical ? { x0: f.face, x1: f.face, y0: a, y1: b } : { x0: a, x1: b, y0: f.face, y1: f.face }] };
    }),
  ].filter((f) => f.count);
  if (!all.length && !balc.length) throw new Error("pvSvg: the frame has no PV fields.");
  const { box, axis } = frame;
  const P = (u, v) => (axis === "y" ? [u, v] : [v, u]);
  const letter = (i) => (i < 26 ? String.fromCharCode(65 + i) : `F${i + 1}`);
  const fields = all.map((f, i) => ({
    ...f, id: letter(i),
    v0: Math.min(...f.modules.map((m) => m.v0)), v1: Math.max(...f.modules.map((m) => m.v1)),
  }));
  balc.forEach((f, i) => { balc[i] = { ...f, id: letter(all.length + i) }; });
  const drawn = fields.filter((f) => f.modules.length);
  const low = axis === "y" ? "W" : "N"; // the slope on the side of box.u0
  const lanes = { lo: lanesOf(drawn.filter((f) => f.side === low)), hi: lanesOf(drawn.filter((f) => f.side !== low)) };
  // modules on balcony railings (a line in plan, the storeys one over the other): how far they stand
  // out past the roof edge, so that the dimension chains start beyond them
  const uv = (m) => (axis === "y" ? { u0: m.x0, u1: m.x1, v0: m.y0, v1: m.y1 } : { u0: m.y0, u1: m.y1, v0: m.x0, v1: m.x1 });
  const bars = balc.flatMap((f) => f.modules.map((m) => ({ ...uv(m), f })));
  const outLo = Math.max(0, ...bars.map((b) => box.u0 - b.u0)), outHi = Math.max(0, ...bars.map((b) => b.u1 - box.u1));
  const pastLo = (s) => (outLo ? outLo / s + 5 : 0), pastHi = (s) => (outHi ? outHi / s + 5 : 0);
  const mLoOf = (s) => MARGIN + LANE * Math.max(0, lanes.lo.length - 1) + pastLo(s), mHiOf = (s) => MARGIN + LANE * Math.max(0, lanes.hi.length - 1) + pastHi(s);

  // the page in paper mm: the roof with its margins, the title above, the table below
  const size = (s) => {
    const across = (box.u1 - box.u0) / s + mLoOf(s) + mHiOf(s), along = (box.v1 - box.v0) / s + 2 * MARGIN;
    return axis === "y" ? [across, along] : [along, across];
  };
  const fitsA3 = (s) => { const [a, b] = size(s).sort((x, y) => x - y); return a <= 297 && b <= 420; };
  const k = o.scale ?? SCALES.find(fitsA3) ?? SCALES.at(-1);
  const mLo = mLoOf(k);
  const pen = (mm) => +(mm * k).toFixed(1);
  const labels = openingLabels(frame, k, 2.2, true);
  const [rw, rh] = size(k);
  const pw = Math.max(rw, 250), top = 20;
  const keyCols = Math.max(1, Math.floor((pw - 20) / 75)), keyRows = Math.ceil(labels.list.length / keyCols);
  const ph = top + rh + 16 + (fields.length + balc.length + 2) * 4.2 + (keyRows ? 8 + keyRows * 4 : 0) + 16;
  const [rx, ry] = axis === "y" ? [box.u0 - mLo * k, box.v0 - MARGIN * k] : [box.v0 - MARGIN * k, box.u0 - mLo * k];
  const x0 = rx - ((pw - rw) / 2) * k, y0 = ry - top * k;

  const out = [];
  const text = (x, y, mm, s, attr = "") => `<text x="${+x.toFixed(1)}" y="${+y.toFixed(1)}" font-size="${pen(mm)}"${attr}>${esc(s)}</text>`;
  const rect = (m, cls) => {
    const [xa, ya] = P(m.u0, m.v0), [xb, yb] = P(m.u1, m.v1);
    return `<rect class="${cls}" x="${+xa.toFixed(1)}" y="${+ya.toFixed(1)}" width="${+(xb - xa).toFixed(1)}" height="${+(yb - ya).toFixed(1)}"/>`;
  };
  const line = (cls, u0, v0, u1, v1) => {
    const [xa, ya] = P(u0, v0), [xb, yb] = P(u1, v1);
    return `<line class="${cls}" x1="${+xa.toFixed(1)}" y1="${+ya.toFixed(1)}" x2="${+xb.toFixed(1)}" y2="${+yb.toFixed(1)}"/>`;
  };
  // a text along the ridge, centred on (u, v)
  const along = (u, v, mm, s, attr = "") => {
    const [x, y] = P(u, v);
    return text(x, y, mm, s, ` text-anchor="middle" dominant-baseline="middle"${axis === "y" ? ` transform="rotate(-90 ${+x.toFixed(1)} ${+y.toFixed(1)})"` : ""}${attr}`);
  };

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${pw.toFixed(1)}mm" height="${ph.toFixed(1)}mm" viewBox="${+x0.toFixed(1)} ${+y0.toFixed(1)} ${+(pw * k).toFixed(1)} ${+(ph * k).toFixed(1)}">`);
  out.push(`<style>
    text{font-family:"DejaVu Sans",Arial,sans-serif;fill:#222}
    .roof{fill:#f6e9e2;stroke:#444;stroke-width:${pen(0.35)}}
    .ridgeline{stroke:#7a4a24;stroke-width:${pen(0.6)}}
    .module{fill:#24365f;stroke:#fff;stroke-width:${pen(0.12)}}
    .no{fill:#dfe6f3}
    .rail{stroke:#24365f;stroke-width:${pen(0.9)}}
    .open{fill:#fff;stroke:#2f6fb5;stroke-width:${pen(0.3)}}
    .open.chimney{fill:#bbb;stroke:#444}
    .firewall{fill:#e9a3a3;stroke:#b00;stroke-width:${pen(0.3)}}
    .dim{stroke:#222;stroke-width:${pen(0.15)}}
    .rule{stroke:#999;stroke-width:${pen(0.15)}}
  </style>`);
  out.push(`<rect x="${+x0.toFixed(1)}" y="${+y0.toFixed(1)}" width="${+(pw * k).toFixed(1)}" height="${+(ph * k).toFixed(1)}" fill="#fff"/>`);
  const lx = x0 + 10 * k, total = [...fields, ...balc].reduce((s, f) => s + f.count, 0), kwp = [...fields, ...balc].reduce((s, f) => s + f.kwp, 0);
  out.push(text(lx, y0 + 9 * k, 5, o.title ?? `PV layout${frame.levelName ? ", roof over " + frame.levelName : ""}`, ' font-weight="bold"'));
  out.push(text(lx, y0 + 15 * k, 3, `${total} modules, ${kwp.toFixed(2)} kWp; 1:${k}, seen from above (lengths across the ridge foreshortened by the pitch)`));

  out.push(rect(box, "roof"));
  for (const z of frame.fireWalls ?? []) out.push(rect({ u0: box.u0, u1: box.u1, v0: z.f0, v1: z.f1 }, "firewall"));
  // the modules on the main slopes, then the dormers' own roofs over them with theirs
  const roofed = frame.openings.filter((op) => op.kind === "dormer" && op.overhang !== undefined);
  for (const f of [...drawn.filter((q) => !q.dormer), null, ...drawn.filter((q) => q.dormer)]) {
    if (!f) {
      for (const op of roofed) {
        const R = dormerRoof(frame, op);
        out.push(`<polygon class="roof" points="${R.outline.map(([u, v]) => P(u, v).map((x) => +x.toFixed(1)).join(",")).join(" ")}"/>`);
        if (op.dormerType === "gable") out.push(line("ridgeline", R.U(0), R.vm, R.U(R.depth), R.vm));
      }
      continue;
    }
    for (const m of f.modules) {
      out.push(rect(m, "module"));
      const no = `${m.row}.${m.col}`, [a, b] = P(m.u1 - m.u0, m.v1 - m.v0);
      if (textWidth(no, 1.8) * k < a * 0.9 && 2.4 * k < b) {
        const [x, y] = P((m.u0 + m.u1) / 2, (m.v0 + m.v1) / 2);
        out.push(text(x, y, 1.8, no, ' class="no" text-anchor="middle" dominant-baseline="middle"'));
      }
    }
  }
  out.push(line("ridgeline", frame.ridge, box.v0, frame.ridge, box.v1));
  for (const op of frame.openings) {
    if (roofed.includes(op)) {
      const R = dormerRoof(frame, op), [x, y] = P(R.U(R.valley(R.half) * 0.65), R.vm);
      out.push(halo(x, y, 2.2, labels.of(op), k));
      continue;
    }
    out.push(rect(op, `open ${op.kind}`));
    const [x, y] = P((op.u0 + op.u1) / 2, (op.v0 + op.v1) / 2);
    out.push(halo(x, y, 2.2, labels.of(op), k));
  }
  for (const z of frame.fireWalls ?? []) {
    // across the ridge, inside the wall's strip
    const [x, y] = P((box.u0 + frame.ridge) / 2, z.v);
    out.push(halo(x, y, 2.2, z.what, k, axis === "y" ? "" : ` transform="rotate(-90 ${x} ${y})"`));
  }

  // the railing modules, once for all the storeys that have one there
  const at = new Map();
  for (const b of bars) {
    const key = [b.u0, b.u1, b.v0, b.v1].map(Math.round).join();
    at.set(key, { b, names: [...(at.get(key)?.names ?? []), b.f.id] });
  }
  for (const { b, names } of at.values()) {
    out.push(line("rail", b.u0, b.v0, b.u1, b.v1));
    const sign = b.u0 > frame.ridge ? 1 : -1;
    if (Math.abs(b.u1 - b.u0) < 1) out.push(along(b.u0 + sign * 2 * k, (b.v0 + b.v1) / 2, 2.1, names.join(" ")));
    else { const [x, y] = P((b.u0 + b.u1) / 2, b.v0 > (box.v0 + box.v1) / 2 ? b.v0 + 2 * k : b.v0 - 2 * k); out.push(halo(x, y, 2.4, names.join(" "), k)); }
  }

  // a chain per lane outside the eaves: verge, field, fire wall, field, verge
  for (const [sign, edge, ls] of [[-1, box.u0 - pastLo(k) * k, lanes.lo], [1, box.u1 + pastHi(k) * k, lanes.hi]]) {
    ls.forEach((lane, i) => {
      const u = edge + sign * (6 + i * LANE) * k;
      const ticks = [...new Set([box.v0, box.v1, ...lane.flatMap((f) => [f.v0, f.v1]), ...(frame.fireWalls ?? []).flatMap((z) => [z.f0, z.f1])]
        .map((v) => Math.round(v)))].sort((a, b) => a - b);
      out.push(line("dim", u, ticks[0], u, ticks.at(-1)));
      ticks.forEach((v) => out.push(line("dim", u - 1.2 * k, v, u + 1.2 * k, v)));
      ticks.slice(1).forEach((v, j) => {
        const a = ticks[j], n = String(v - a);
        // a number wider than its span goes to the other side of the line
        const fits = textWidth(n, 2.1) * k < v - a;
        out.push(along(u + (fits ? -sign : sign) * 2 * k, (a + v) / 2, 2.1, n));
      });
      for (const f of lane) {
        const long = `${f.id}: ${f.count} modules, ${f.kwp.toFixed(2)} kWp`;
        out.push(along(u + sign * 4.6 * k, (f.v0 + f.v1) / 2, 2.8, textWidth(long, 2.8) * k < f.v1 - f.v0 ? long : f.id, ' font-weight="bold"'));
      }
    });
  }

  // the fields
  let ty = ry + (rh + 8) * k;
  const cols = [0, 14, 30, 88, 106, 124, 160, 200];
  const row = (cells, attr = "") => cells.map((c, i) => (c === "" ? "" : text(lx + cols[i] * k, ty, 2.4, c, attr))).join("");
  out.push(row(["Field", "Slope", "Stretch", "Modules", "kWp", "Module", "Rows (from the eaves)", "Eaves as laid, margins: ridge / verge / opening" + (frame.fireWalls?.length ? " / fire wall" : "")], ' font-weight="bold"'));
  out.push(`<line class="rule" x1="${+lx.toFixed(1)}" y1="${+(ty + 1.4 * k).toFixed(1)}" x2="${+(x0 + (pw - 10) * k).toFixed(1)}" y2="${+(ty + 1.4 * k).toFixed(1)}"/>`);
  for (const f of fields) {
    ty += 4.2 * k;
    const g = f.margins;
    out.push(row([f.id, f.dormer && f.faces.length > 1 ? f.faces.join(" + ") : f.side, f.part ?? "", String(f.count), f.kwp.toFixed(2), `${f.module.length} x ${f.module.width}`, `${f.perRow.join(" / ")} ${f.orientation}`,
      f.dormer ? `on the dormer ${f.pitch}°: ridge ${g.ridge}, eaves ${g.eaves}, valley ${g.valley}, front ${g.front}` : [f.modules.length ? Math.round(Math.min(...f.modules.map((m) => m.s0))) : g.eaves, g.ridge, g.verge, g.opening, ...(frame.fireWalls?.length ? [f.part ? g.fireWall ?? 500 : "-"] : [])].join(" / ")]));
  }
  for (const f of balc) {
    ty += 4.2 * k;
    out.push(row([f.id, f.side, f.what, String(f.count), f.kwp.toFixed(2), `${f.module.length} x ${f.module.width}`, f.how, f.on]));
  }
  ty += 4.2 * k;
  out.push(row(["Total", "", "", String(total), kwp.toFixed(2), "", "", ""], ' font-weight="bold"'));

  // the openings by number
  if (keyRows) {
    ty += 8 * k;
    out.push(text(lx, ty, 2.4, "Openings", ' font-weight="bold"'));
    labels.list.forEach((s, i) => out.push(text(lx + Math.floor(i / keyRows) * 75 * k, ty + ((i % keyRows) + 1) * 4 * k, 2.2, s)));
    ty += keyRows * 4 * k;
  }
  ty += 7 * k;
  out.push(text(lx, ty, 2.3, "A layout only: no fixings, strings, yields, wind or snow check, and no fire-safety design. Module numbers are row.column, as in the .pv.csv.", ' style="fill:#a00"'));
  out.push(text(lx, ty + 3.4 * k, 2.1, "archlang-roof, an independent community package, not part of ArchLang and not reviewed by its maintainers.", ' style="fill:#666"'));
  out.push("</svg>");
  return out.join("\n");
}
