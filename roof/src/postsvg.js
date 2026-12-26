// The posts and head braces of a gable roof seen from the side, along the ridge: one strip per beam.
import { esc } from "./svg.js";

/** SVG at 1:`scale` (default 100) of every beam line with its posts and braces; null without posts. */
export function postsSvg(frame, o = {}) {
  const lines = frame.design?.posts?.lines ?? [];
  if (!lines.length) return null;
  const k = o.scale ?? 100, { v0, v1 } = frame.box, pad = 14 * k, gap = 26 * k, d = frame.design;
  const beamOf = (l) => (l.beam === "ridge beam" ? { ...d.ridge, v0, v1, material: d.basis.materials.ridge.name } : d.purlins.find((p) => p.label === l.beam));
  const W = v1 - v0 + 2 * pad, tops = [];
  let H = pad + 6 * k;
  for (const l of lines) { tops.push(H + gap / 2); H += l.height + beamOf(l).section.h + gap; }
  const fs = (mm) => (mm * k).toFixed(0), r1 = (x) => Math.round(x * 10) / 10;
  const text = (x, y, s, mm = 2.5, more = "") => `<text x="${r1(x)}" y="${r1(y)}" font-size="${fs(mm)}"${more}>${esc(s)}</text>`;
  const mid = ' text-anchor="middle"';
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${r1(W / k)}mm" height="${r1((H + 14 * k) / k)}mm" viewBox="${v0 - pad} 0 ${W} ${H + 14 * k}">`,
    `<style>text{font-family:"DejaVu Sans",Arial,sans-serif;fill:#222}.t{fill:#e2c79a;stroke:#3b2a17;stroke-width:${0.25 * k}}.b{fill:#a8743f;stroke:#3b2a17;stroke-width:${0.25 * k}}.g{stroke:#444;stroke-width:${0.35 * k}}.w{fill:#ddd;stroke:#888;stroke-width:${0.2 * k}}</style>`,
    `<rect x="${v0 - pad}" y="0" width="${W}" height="${H + 14 * k}" fill="#fff"/>`,
    text(v0, pad * 0.7, o.title ?? "Posts and head braces, seen along the ridge", 4, ' font-weight="bold"')];
  lines.forEach((l, i) => {
    const bm = beamOf(l), y = tops[i], h = bm.section.h, foot = y + h + l.height, s = l.section.b, br = l.braces;
    out.push(text(v0, y - 5 * k, `${l.beam} ${bm.section.b}/${h} ${bm.material}, posts ${s}/${s}, ${l.height} high${br ? `, head braces ${br.section.b}/${br.section.h}, ${l.clear} clear under them` : ""}`, 2.8, ' font-weight="bold"'));
    for (const q of br?.items ?? []) {
      const e = Math.sign(q.to - q.v), y1 = y + h + br.drop, y0 = y + h, c = br.reach / Math.hypot(br.reach, br.drop), n = br.drop / Math.hypot(br.reach, br.drop), t = br.section.h / 2;
      // its axis runs from the post's axis to the beam's underside; drawn from the post's face to the beam
      const lo = [q.v + e * t * n, y1 + t * c], hi = [q.v - e * t * n, y1 - t * c];
      const cut = ([x, yy]) => [x + e * ((yy - y0) / n) * c, y0];
      out.push(`<polygon class="t" points="${[lo, cut(lo), cut(hi), hi].map((p) => p.map(r1).join(",")).join(" ")}"/>`);
    }
    for (const q of l.items) {
      out.push(`<rect class="t" x="${r1(q.v - s / 2)}" y="${y + h}" width="${s}" height="${l.height}"/>`);
      out.push(text(q.v, foot + 4 * k, `${Math.round(q.design)} kN`, 2.3, mid));
    }
    for (const q of bm.supports.filter((x) => !l.items.some((p) => Math.abs(p.v - x.v) < 1)))
      out.push(`<rect class="w" x="${r1(q.v - 100)}" y="${y + h}" width="200" height="${l.height}"/>`, text(q.v, foot + 4 * k, q.what === "given" || q.what === "post" ? "wall" : q.what, 2.3, mid));
    for (const p of bm.pieces ?? [bm]) out.push(`<rect class="b" x="${r1(p.v0)}" y="${y}" width="${r1(p.v1 - p.v0)}" height="${h}"/>`);
    out.push(`<line class="g" x1="${v0}" y1="${foot}" x2="${v1}" y2="${foot}"/>`);
  });
  out.push(text(v0, H + 6 * k, "kN: design load at the post's foot. Preliminary design, not a structural proof: the structural engineer checks and signs.", 2.3, ' style="fill:#a00"'), "</svg>");
  return out.join("\n");
}
