// The shop drawing of a panel: raw board, contour, cutouts, grooves, holes, dimensions and a table.
import { sweep, segLength } from "./panel.js";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f1 = (v) => (Math.round(v * 10) / 10).toString();

/** @param {object} panel planPanel() result  @param {{scale?: number, paths?: boolean}} [o] scale 1:n (default 10); paths false leaves the lead-ins out */
export function panelSvg(panel, o = {}) {
  const k = o.scale ?? 10, L = panel.length / k, W = panel.width / k, ox = 26, oy = 24;
  const X = (x) => (ox + x / k).toFixed(3), Y = (y) => (oy + W - y / k).toFixed(3);
  const d = (segs, close) => `M${X(segs[0].a.x)} ${Y(segs[0].a.y)}` + segs.map((s) => {
    if (!s.c) return `L${X(s.b.x)} ${Y(s.b.y)}`;
    const r = (Math.hypot(s.a.x - s.c.x, s.a.y - s.c.y) / k).toFixed(3);
    return `A${r} ${r} 0 ${Math.abs(sweep(s)) > Math.PI + 1e-6 ? 1 : 0} ${s.ccw ? 0 : 1} ${X(s.b.x)} ${Y(s.b.y)}`;
  }).join("") + (close ? "Z" : "");
  const out = [], text = (x, y, s, a = "") => out.push(`<text x="${x}" y="${y}" ${a}>${esc(s)}</text>`);
  out.push(`<rect x="${ox}" y="${oy}" width="${L}" height="${W}" class="raw"/>`);
  out.push(`<path class="board" fill-rule="evenodd" d="${[panel.outline, ...panel.cutouts].map((c) => d(c.segs, true)).join("")}"/>`);
  for (const g of panel.grooves) out.push(`<path class="groove" stroke-width="${g.width / k}" d="${d(g.segs, g.closed)}"/><path class="axis" d="${d(g.segs, g.closed)}"/>`);
  for (const h of panel.holes) out.push(`<circle class="${h.through ? "hole" : "blind"}" cx="${X(h.x)}" cy="${Y(h.y)}" r="${(h.d / 2 / k).toFixed(3)}"/>`, `<path class="axis" d="M${X(h.x - h.d / 2 - 8)} ${Y(h.y)}H${X(h.x + h.d / 2 + 8)}M${X(h.x)} ${Y(h.y - h.d / 2 - 8)}V${Y(h.y + h.d / 2 + 8)}"/>`);
  const ops = [...panel.cutouts, panel.outline];
  if (o.paths !== false) for (const q of ops.flatMap((c) => c.runs)) out.push(`<path class="lead" d="M${X(q.from.x)} ${Y(q.from.y)}L${X(q.segs[0].a.x)} ${Y(q.segs[0].a.y)}"/><circle class="start" cx="${X(q.from.x)}" cy="${Y(q.from.y)}" r="0.9"/>`);
  // numbers in the drawing, names in the table
  const tag = (x, y, s) => { out.push(`<circle class="tag" cx="${x}" cy="${y}" r="2.6"/>`); text(x, (Number(y) + 1).toFixed(3), s, 'class="num" text-anchor="middle"'); };
  const mid = (pts) => { const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; };
  const rows = [];
  panel.cutouts.forEach((c, i) => {
    const [x, y] = mid(c.ring), xs = c.ring.map((p) => p.x), ys = c.ring.map((p) => p.y);
    tag(X(x), Y(y), i + 1);
    rows.push([i + 1, c.label, `${f1(Math.max(...xs) - Math.min(...xs))} x ${f1(Math.max(...ys) - Math.min(...ys))} overall, x ${f1(Math.min(...xs))} to ${f1(Math.max(...xs))}, y ${f1(Math.min(...ys))} to ${f1(Math.max(...ys))}`]);
  });
  panel.grooves.forEach((g) => {
    const s = [...g.segs].sort((a, b) => segLength(b) - segLength(a))[0], n = rows.length + 1;
    tag(X((s.a.x + s.b.x) / 2), (Number(Y((s.a.y + s.b.y) / 2)) - 4).toFixed(3), n);
    rows.push([n, g.label, `${f1(g.width)} wide, ${f1(g.depth)} deep, ${f1(g.segs.reduce((q, v) => q + segLength(v), 0))} long`]);
  });
  const kinds = new Map();
  for (const h of panel.holes) { const key = `${h.label}|${h.d}|${h.through ? "through" : `${f1(h.depth)} deep`}`; kinds.set(key, (kinds.get(key) ?? 0) + 1); }
  for (const [key, n] of kinds) { const [l, dia, how] = key.split("|"); rows.push(["", l, `${n} x dia. ${dia}, ${how}`]); }
  // dimension chains at the contour's corners
  const uniq = (v) => [...new Set(v.map((q) => Math.round(q * 10) / 10))].sort((a, b) => a - b);
  const corners = panel.outline.segs.map((s) => s.a);
  const chain = (vals, horizontal, at) => {
    out.push(horizontal ? `<path class="dim" d="M${X(vals[0])} ${at}H${X(vals.at(-1))}"/>` : `<path class="dim" d="M${at} ${Y(vals[0])}V${Y(vals.at(-1))}"/>`);
    vals.forEach((v, i) => {
      out.push(horizontal ? `<path class="dim" d="M${X(v)} ${at - 1.5}V${at + 1.5}"/>` : `<path class="dim" d="M${at - 1.5} ${Y(v)}H${at + 1.5}"/>`);
      if (!i) return;
      const m = (v + vals[i - 1]) / 2, s = f1(v - vals[i - 1]);
      if ((v - vals[i - 1]) / k < 6) return;
      if (horizontal) text(X(m), at - 1, s, 'class="d" text-anchor="middle"');
      else text(at - 1, Y(m), s, `class="d" text-anchor="middle" transform="rotate(-90 ${at - 1} ${Y(m)})"`);
    });
  };
  chain(uniq([0, ...corners.map((q) => q.x), panel.length]), true, oy + W + 9);
  chain([0, panel.length], true, oy + W + 16);
  chain(uniq([0, ...corners.map((q) => q.y), panel.width]), false, ox - 9);
  chain([0, panel.width], false, ox - 16);
  text(ox, 10, panel.name, 'class="title"');
  text(ox, 16, `${panel.material ? panel.material + ", " : ""}raw board ${panel.length} x ${panel.width} x ${panel.thickness} mm; net ${panel.area.toFixed(2)} m²${panel.weight ? `, about ${panel.weight.toFixed(0)} kg` : ""}; scale 1:${k}, seen from the machined face`, 'class="sub"');
  let y = oy + W + 26;
  for (const [n, a, b] of rows) { if (n) tag(ox + 3, (y - 1).toFixed(3), n); text(ox + 9, y, a, 'class="t"'); text(ox + 75, y, b, 'class="t"'); y += 6; }
  text(ox, y + 1, `Contour cutter ${panel.tools.contour.diameter} mm, ${panel.grooves.length ? `groove cutter ${panel.tools.groove.diameter} mm, ` : ""}${panel.passes.length} pass(es) to ${f1(panel.passes.at(-1))} mm deep. Red: lead-in. Dashed: raw board. Unlabelled dimensions are under ${6 * k} mm.`, 'class="sub"');
  const w = Math.max(L + ox + 12, 230), h = y + 7;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" font-family="DejaVu Sans, Arial, sans-serif">
<style>.raw{fill:none;stroke:#999;stroke-width:.2;stroke-dasharray:2 1}.board{fill:#ecd9b4;stroke:#222;stroke-width:.4}.groove{fill:none;stroke:#b98a4a;stroke-linecap:round;stroke-linejoin:round}.axis{fill:none;stroke:#555;stroke-width:.1}.hole{fill:#fff;stroke:#222;stroke-width:.2}.blind{fill:#d3b27a;stroke:#222;stroke-width:.2}.lead{stroke:#c00;stroke-width:.35}.start{fill:#c00}.dim{fill:none;stroke:#333;stroke-width:.15}.tag{fill:#fff;stroke:#246;stroke-width:.25}.num{font-size:2.8px;fill:#246}.d{font-size:2.6px}.t{font-size:3px}.sub{font-size:2.8px;fill:#444}.title{font-size:5px;font-weight:bold}</style>
<rect width="100%" height="100%" fill="#fff"/>
${out.join("\n")}
</svg>
`;
}
