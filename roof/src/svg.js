// The framing plan: the roof frame seen from above, over the storey's walls, at 1:50.

import { dormerRoof } from "./dormerpv.js";

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** About how wide a text is, paper mm (DejaVu Sans). */
export const textWidth = (s, mm) => String(s).length * mm * 0.62;

/** A centred text with a white halo, drawn as two texts: not every SVG reader knows `paint-order`. */
export function halo(x, y, mm, s, k, attr = "") {
  const a = `x="${x}" y="${y}" font-size="${(mm * k).toFixed(0)}" text-anchor="middle" dominant-baseline="middle"${attr}`;
  return `<text ${a} stroke="#fff" stroke-width="${(0.8 * k).toFixed(1)}" stroke-linejoin="round">${esc(s)}</text><text ${a}>${esc(s)}</text>`;
}

/**
 * What to write on each opening: its label, or a number with a list where the labels would run into
 * one another (`tight`: where one is wider than its opening). Texts are `mm` high at 1:`k`.
 */
export function openingLabels(frame, k, mm, tight = false) {
  const ops = frame.openings;
  const boxes = ops.map((op) => {
    const u = (op.u0 + op.u1) / 2, v = (op.v0 + op.v1) / 2;
    const [x, y] = frame.axis === "y" ? [u, v] : [v, u];
    return { x, y, w: textWidth(op.label, mm) * k, room: frame.axis === "y" ? op.u1 - op.u0 : op.v1 - op.v0 };
  });
  const clash = boxes.some((a, i) => (tight && a.w > a.room)
    || boxes.some((b, j) => j > i && Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < 2.4 * mm * k));
  const no = new Map(ops.map((op, i) => [op, i + 1]));
  return {
    numbered: clash,
    of: (op) => (clash ? String(no.get(op)) : op.label),
    list: clash ? ops.map((op, i) => `${i + 1}  ${op.label}`) : [],
  };
}

/**
 * @param {object} frame  the result of `planFrame`
 * @param {{scale?: number, title?: string}} [o]
 */
export function frameSvg(frame, o = {}) {
  const scale = o.scale ?? 50;
  const k = scale / 1; // plan mm per paper mm
  const pen = (mm) => (mm * k).toFixed(1);
  const axis = frame.axis;
  // local (u across the ridge, v along it) -> plan (x, y)
  const P = (u, v) => (axis === "y" ? [u, v] : [v, u]);
  const rect = (m, cls) => {
    const [xa, ya] = P(m.u0, m.v0), [xb, yb] = P(m.u1, m.v1);
    return `<rect class="${cls}" x="${Math.min(xa, xb)}" y="${Math.min(ya, yb)}" width="${Math.abs(xb - xa)}" height="${Math.abs(yb - ya)}"/>`;
  };

  const xs = frame.ring.map((p) => p.x), ys = frame.ring.map((p) => p.y);
  const labels = openingLabels(frame, k, 2.4);
  const perCol = Math.max(1, Math.floor(((Math.max(...xs) - Math.min(...xs)) / k + 50 - 130) / 85));
  const listRows = Math.max(frame.cutList.length, Math.ceil(labels.list.length / perCol));
  const margin = 25 * k, legendH = (30 + (listRows + 2) * 3.8 + ((frame.pv ?? []).length ? 6 : 0) + (frame.members.some((m) => m.type === "post") ? 6 : 0) + (frame.boarding || frame.members.some((m) => m.type === "plate") || frame.openings.some((q) => q.front !== undefined) ? 6 : 0)) * k;
  const x0 = Math.min(...xs) - margin, y0 = Math.min(...ys) - margin - 14 * k;
  const w = Math.max(...xs) - Math.min(...xs) + 2 * margin;
  const h = Math.max(...ys) - Math.min(...ys) + 2 * margin + 14 * k + legendH;
  const fs = (mm) => (mm * k).toFixed(0);

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${(w / k).toFixed(1)}mm" height="${(h / k).toFixed(1)}mm" viewBox="${x0} ${y0} ${w} ${h}">`);
  out.push(`<style>
    text{font-family:"DejaVu Sans",Arial,sans-serif;fill:#222}
    .wall{fill:none;stroke:#bbb;stroke-linejoin:miter}
    .ring{fill:none;stroke:#444;stroke-width:${pen(0.35)};stroke-dasharray:${pen(3)} ${pen(1.5)}}
    .ridge{fill:#a8743f;stroke:#3b2a17;stroke-width:${pen(0.25)}}
    .rafter{fill:#e2c79a;stroke:#5a4126;stroke-width:${pen(0.18)}}
    .rafter-cut{fill:#e2c79a;stroke:#5a4126;stroke-width:${pen(0.18)}}
    .header{fill:#c0392b;stroke:#6e1d14;stroke-width:${pen(0.18)}}
    .open{fill:rgba(52,120,200,.12);stroke:#2f6fb5;stroke-width:${pen(0.3)};stroke-dasharray:${pen(1.2)} ${pen(0.8)}}
    .open.chimney{fill:rgba(120,120,120,.18);stroke:#555}
    .boards{fill:#f3e3c3;stroke:none}
    .verge{fill:rgba(217,180,110,.35);stroke:#b8934f;stroke-width:${pen(0.18)}}
    .dormer{fill:none;stroke:#7a2d8f;stroke-width:${pen(0.35)};stroke-dasharray:${pen(4)} ${pen(1)}}
    .dim{stroke:#222;stroke-width:${pen(0.18)};fill:none}
    .pv{fill:#d3dbec;stroke:#7f8fb3;stroke-width:${pen(0.18)}}
${frame.members.some((m) => m.type === "post") ? `    .post{fill:#4a2f14;stroke:#1d1208;stroke-width:${pen(0.25)}}
    .brace{fill:none;stroke:#1d1208;stroke-width:${pen(0.25)};stroke-dasharray:${pen(1)} ${pen(0.6)}}\n` : ""}${(frame.fireWalls ?? []).length ? `    .firewall{fill:rgba(200,30,30,.28);stroke:#b00;stroke-width:${pen(0.35)}}\n` : ""}  </style>`);
  out.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#fff"/>`);
  const title = o.title ?? `Roof frame, level ${frame.level}${frame.levelName ? " (" + frame.levelName + ")" : ""}`;
  out.push(`<text x="${x0 + 10 * k}" y="${y0 + 9 * k}" font-size="${fs(5)}" font-weight="bold">${esc(title)}</text>`);
  out.push(`<text x="${x0 + 10 * k}" y="${y0 + 15 * k}" font-size="${fs(3)}">gable roof ${typeof frame.pitch === "number" ? frame.pitch + "°" : Object.entries(frame.pitch).map(([k, v]) => k + " " + v + "°").join(", ")}, ridge ${axis === "y" ? "x" : "y"} = ${frame.ridge}, 1:${scale}</text>`);

  // the storey's walls, faint, for orientation; clipped to the roof outline, since a storey may
  // also carry another building that this roof does not cover
  out.push(`<clipPath id="roofclip"><polygon points="${frame.ring.map((p) => `${p.x},${p.y}`).join(" ")}"/></clipPath><g clip-path="url(#roofclip)">`);
  for (const wl of frame.walls) {
    const pts = wl.points.map((p) => `${p.x},${p.y}`).join(" ");
    out.push(`<poly${wl.closed ? "gon" : "line"} class="wall" stroke-width="${wl.thickness ?? 100}" points="${pts}"/>`);
  }
  out.push("</g>");
  out.push(`<polygon class="ring" points="${frame.ring.map((p) => `${p.x},${p.y}`).join(" ")}"/>`);
  // fire walls across the roof: nothing runs across them
  for (const z of frame.fireWalls ?? []) {
    out.push(rect({ u0: frame.box.u0, u1: frame.box.u1, v0: z.f0, v1: z.f1 }, "firewall"));
    const [tx, ty] = P(frame.box.u0 - 150, z.v);
    out.push(`<text x="${tx}" y="${ty}" font-size="${fs(2.4)}" text-anchor="${axis === "y" ? "end" : "start"}" dominant-baseline="middle" style="fill:#b00"${axis === "y" ? "" : ` transform="rotate(-90 ${tx} ${ty})"`}>${esc(z.what)}</text>`);
  }
  // the PV modules under the timber: the frame stays readable (the PV plan is pvSvg)
  for (const f of frame.pv ?? []) for (const mo of f.modules) out.push(rect(mo, "pv"));
  // the boarding over the eaves, seen between the rafters
  for (const s of frame.boarding?.sides ?? []) {
    out.push(rect(s, "boards"));
    const lo = s.side === "N" || s.side === "W", step = frame.boarding.cover * s.cos;
    for (let i = 1; i < s.rows; i++) { const u = lo ? s.u0 + i * step : s.u1 - i * step, [xa, ya] = P(u, s.v0), [xb, yb] = P(u, s.v1); out.push(`<line class="dim" x1="${xa}" y1="${ya}" x2="${xb}" y2="${yb}" style="stroke:#c9ab74"/>`); }
  }
  for (const op of frame.openings) out.push(rect(op, `open ${op.kind}`));
  for (const m of frame.members) if (!["ridge", "purlin", "plate", "post", "brace"].includes(m.type)) out.push(rect(m, m.type));
  for (const m of frame.members) if (m.type === "ridge" || m.type === "purlin" || m.type === "plate") out.push(rect(m, "ridge"));
  // under the beams: the head braces dashed, the posts as squares
  for (const t of ["brace", "post"]) for (const m of frame.members) if (m.type === t) out.push(rect(m, t));

  for (const df of frame.dormerFrames ?? []) for (const t of df.timbers) if (!/post|stud/.test(t.kind)) out.push(`<polygon class="${/valley/.test(t.kind) ? "boards" : "rafter"}" points="${t.plan.map(([u, v]) => P(u, v).join(",")).join(" ")}"/>`);
  for (const s of frame.boarding?.verges ?? []) out.push(rect(s, "verge"));
  // a dormer's own roof, where its overhang is given: outline with the valleys, and its ridge
  for (const op of frame.openings) if (op.front !== undefined) {
    const R = dormerRoof(frame, op), line = (q) => q.map(([u, v]) => P(u, v).join(",")).join(" ");
    out.push(`<polygon class="dormer" points="${line(R.outline)}"/>`);
    if (op.dormerType === "gable") out.push(`<polyline class="dormer" points="${line([[R.U(0), R.vm], [R.U(R.depth), R.vm]])}"/>`);
  }

  // opening labels, outside the opening on the eaves side
  for (const op of frame.openings) {
    const [cx, cy] = P((op.u0 + op.u1) / 2, (op.v0 + op.v1) / 2);
    const fits = op.fits ? "in one bay" : `${op.cuts.length} rafter(s) cut`;
    out.push(halo(cx, cy, labels.numbered ? 3 : 2.4, labels.of(op), k));
    if (!labels.numbered) out.push(halo(cx, cy + 3.2 * k, 2, fits, k));
  }

  // one bay dimensioned, on the low side near the eaves, at the middle of the rafter field
  const mid = frame.lines[Math.floor(frame.lines.length / 2)];
  const rw = frame.members.find((m) => m.type === "rafter").v1 - frame.members.find((m) => m.type === "rafter").v0;
  if (mid !== undefined) {
    const a = mid + rw / 2, b = mid + frame.centres - rw / 2, u = frame.box.u0 + 400;
    const [xa, ya] = P(u, a), [xb, yb] = P(u, b);
    out.push(`<line class="dim" x1="${xa}" y1="${ya}" x2="${xb}" y2="${yb}"/>`);
    const [tx, ty] = P(u - 120, (a + b) / 2);
    out.push(`<text x="${tx}" y="${ty}" font-size="${fs(2.4)}" text-anchor="middle" stroke="#fff" stroke-width="${pen(0.8)}" paint-order="stroke"${axis === "y" ? ` transform="rotate(-90 ${tx} ${ty})"` : ""}>${b - a} clear</text>`);
  }

  // legend, cut list and the caveat below the drawing
  let ly = Math.max(...ys) + margin + 4 * k;
  const lx = x0 + 10 * k;
  const sw = (cls, label, i) => {
    const x = lx + i * 48 * k;
    return `<rect class="${cls}" x="${x}" y="${ly}" width="${8 * k}" height="${3.5 * k}"/><text x="${x + 10 * k}" y="${ly + 3 * k}" font-size="${fs(2.6)}">${esc(label)}</text>`;
  };
  out.push(sw("ridge", "ridge beam", 0) + sw("rafter", "rafter", 1) + sw("header", "header (Wechsel)", 2) + sw("open", "opening", 3) + ((frame.fireWalls ?? []).length ? sw("firewall", "fire wall", 4) : ""));
  if (frame.members.some((m) => m.type === "post")) {
    ly += 6 * k;
    out.push(sw("post", "post", 0) + (frame.members.some((m) => m.type === "brace") ? sw("brace", "head brace, under the beam", 1) : ""));
  }
  const extra = [...(frame.members.some((m) => m.type === "plate") ? [["ridge", "wall plate (outer beams)"]] : []), ...(frame.boarding ? [["boards", `eaves boards ${frame.boarding.thickness} mm`]] : []),
    ...(frame.openings.some((q) => q.front !== undefined) ? [["dormer", "dormer roof, valleys"]] : [])];
  if (extra.length) {
    ly += 6 * k;
    out.push(extra.map(([c, t], i) => sw(c, t, i)).join(""));
  }
  if ((frame.pv ?? []).length) {
    ly += 6 * k;
    out.push(sw("pv", frame.pv.map((f) => `PV ${f.dormer ? "on " + f.dormer : f.side}: ${f.count} modules ${f.module.length} x ${f.module.width}, ${f.kwp.toFixed(2)} kWp`).join("; "), 0));
  }
  ly += 9 * k;
  out.push(`<text x="${lx}" y="${ly}" font-size="${fs(2.8)}" font-weight="bold">Cut list</text>`);
  frame.cutList.forEach((r, i) => {
    const y = ly + (i + 1) * 3.8 * k;
    out.push(`<text x="${lx}" y="${y}" font-size="${fs(2.5)}">${r.count} ×</text>`
      + `<text x="${lx + 12 * k}" y="${y}" font-size="${fs(2.5)}">${esc(r.type)}</text>`
      + `<text x="${lx + 40 * k}" y="${y}" font-size="${fs(2.5)}">${esc(r.section)}</text>`
      + `<text x="${lx + 70 * k}" y="${y}" font-size="${fs(2.5)}">${r.length} mm</text>`);
  });
  // the numbered openings, beside the cut list
  if (labels.numbered) {
    out.push(`<text x="${lx + 110 * k}" y="${ly}" font-size="${fs(2.8)}" font-weight="bold">Openings</text>`);
    frame.openings.forEach((op, i) => out.push(`<text x="${lx + (110 + Math.floor(i / listRows) * 85) * k}" y="${ly + ((i % listRows) + 1) * 3.8 * k}" font-size="${fs(2.5)}">${esc(labels.list[i])}: ${op.fits ? "in one bay" : `${op.cuts.length} rafter(s) cut`}</text>`));
  }
  const cy = ly + (listRows + 2) * 3.8 * k;
  out.push(`<text x="${lx}" y="${cy}" font-size="${fs(2.3)}" fill="#a00">${frame.design ? "Sections from a preliminary design (see design.md), not a structural proof: the structural engineer checks and signs." : "Not a structural design or check: sections and spacing are as given; have the frame designed by a carpenter or engineer."}</text>`);
  out.push(`<text x="${lx}" y="${cy + 3.4 * k}" font-size="${fs(2.1)}" fill="#666">archlang-roof, an independent community package, not part of ArchLang and not reviewed by its maintainers. Lengths along the slope, without cuts at ridge and eaves.</text>`);
  out.push("</svg>");
  return out.join("\n");
}
