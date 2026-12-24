// A roof of one pitch over an orthogonal outline with gables, hips and valleys (src/skeleton.js), and
// its timber frame: ridge beams, hip and valley rafters, and on every face the rafters at a clear
// spacing, cut where they meet a hip (hip jacks) or start on a valley (valley jacks).
//
// Config (`polygonRoof` in the frame config):
//   level     the plan level whose roof outline is used (default: the top level)
//   roof      index of the roof on that level (default 0), or
//   outline   [[x, y], ...] the eaves line in plan mm, instead of the plan's roof
//   edges     one per outline edge: "eave" | "gable"
//   pitch     degrees, one for the whole roof
//   eaves     height of the eaves line above the level's floor (mm), for the heights in the report
//   rafter    { width, depth, clear }   hipRafter, valleyRafter, ridgeBeam: { width, depth }
//   minJack   shortest jack rafter kept, along the slope (mm, default 300)
//   design    the preliminary design and roof loads (src/polydesign.js): snow { zone, altitude } or sk, g, ...
//
// Not yet: openings (chimneys, roof windows),
// dormers, BTLx, outlines that are not orthogonal, pitches that differ between faces.

import { resolvePlan } from "@chanmeng666/archlang";
import { roofSkeleton } from "./skeleton.js";
import { designPolygonRoof } from "./polydesign.js";

const DEF = {
  rafter: { width: 100, depth: 200, clear: 680 },
  hipRafter: { width: 120, depth: 240 },
  valleyRafter: { width: 120, depth: 240 },
  ridgeBeam: { width: 160, depth: 240 },
};
const r0 = (v) => Math.round(v);
const r1 = (v) => Math.round(v * 10) / 10;

/** Where the line p + t*n (t real) crosses the polygon's boundary: the parameters t, sorted. */
function crossings(poly, p, n) {
  const ts = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    // solve p + t n = a + u (b - a), 0 <= u <= 1
    const dx = b.x - a.x, dy = b.y - a.y, den = n.x * -dy - n.y * -dx;
    if (Math.abs(den) < 1e-12) continue;
    const rx = a.x - p.x, ry = a.y - p.y;
    const t = (rx * -dy - ry * -dx) / den, u = (n.x * ry - n.y * rx) / den;
    if (u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
  }
  return ts.sort((a, b) => a - b);
}

/** The skeleton line a plan point lies on (within 1 mm), or null. */
function lineAt(lines, p) {
  for (const l of lines) {
    const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, L2 = dx * dx + dy * dy;
    const u = ((p.x - l.a.x) * dx + (p.y - l.a.y) * dy) / L2;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    if (Math.hypot(l.a.x + u * dx - p.x, l.a.y + u * dy - p.y) < 1) return l;
  }
  return null;
}

/**
 * Lay out the roof and its frame.
 *
 * @param {string} source the .arch source
 * @param {object} config the frame config; its `polygonRoof` block (see the head of this file)
 * @param {{world?: object}} [opts]
 */
export function planPolygonRoof(source, config, opts = {}) {
  const c = config.polygonRoof;
  const rafter = { ...DEF.rafter, ...c.rafter }, hipR = { ...DEF.hipRafter, ...c.hipRafter };
  const valR = { ...DEF.valleyRafter, ...c.valleyRafter }, ridgeB = { ...DEF.ridgeBeam, ...c.ridgeBeam };
  if (!(c.pitch > 0 && c.pitch < 75)) throw new Error("polygonRoof.pitch must be the roof pitch in degrees (0 < pitch < 75).");
  const notes = [];

  let ring = c.outline?.map(([x, y]) => ({ x, y }));
  let levelNo = c.level;
  if (!ring) {
    const { levels, diagnostics } = resolvePlan(source, { world: opts.world });
    const errors = diagnostics.filter((d) => d.severity === "error");
    if (errors.length) throw new Error("The plan does not compile: " + errors.map((e) => e.message).join("; "));
    const level = c.level === undefined ? levels.at(-1) : levels.find((l) => l.level === c.level);
    if (!level) throw new Error(`The plan has no level ${c.level}.`);
    levelNo = level.level;
    const roofs = level.ir.elements.filter((e) => e.kind === "roof");
    const roof = roofs[c.roof ?? 0];
    if (!roof) throw new Error(`Level ${level.level} has no roof${c.roof ? ` ${c.roof}` : ""}; give polygonRoof.outline or write \`roof polygon …\` in the plan.`);
    ring = roof.ring.map((p) => ({ x: p.x, y: p.y }));
  }
  if (!Array.isArray(c.edges) || c.edges.length !== ring.length) {
    throw new Error(`polygonRoof.edges must name every outline edge (${ring.length}): "eave" or "gable", edge i from point i to point i+1.`);
  }
  const sk = roofSkeleton(ring, c.edges);
  const tan = Math.tan((c.pitch * Math.PI) / 180), cos = Math.cos((c.pitch * Math.PI) / 180);
  const eaves = c.eaves ?? 0;
  const z = (run) => eaves + run * tan;

  const members = [];
  // ridge beams, hips and valleys
  for (const [i, l] of sk.lines.entries()) {
    const plan = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y), rise = Math.abs(l.b.run - l.a.run) * tan;
    const sec = l.kind === "ridge" ? ridgeB : l.kind === "hip" ? hipR : valR;
    members.push({
      kind: l.kind === "ridge" ? "ridge beam" : l.kind === "hip" ? "hip rafter" : "valley rafter",
      label: `${l.kind === "ridge" ? "F" : l.kind === "hip" ? "G" : "K"}${i + 1}`,
      a: { x: r1(l.a.x), y: r1(l.a.y), z: r0(z(l.a.run)) }, b: { x: r1(l.b.x), y: r1(l.b.y), z: r0(z(l.b.run)) },
      planLength: r0(plan), length: r0(Math.hypot(plan, rise)), width: sec.width, depth: sec.depth,
    });
  }
  // rafters on every eave face, at the clear spacing along its eave
  const step = rafter.width + rafter.clear;
  let skipped = 0;
  for (const f of sk.faces) {
    const e = sk.edges[f.edge];
    const sOf = (p) => (p.x - e.a.x) * e.dir.x + (p.y - e.a.y) * e.dir.y;
    const ss = f.poly.map(sOf), s0 = Math.min(...ss), s1 = Math.max(...ss);
    const span = s1 - s0 - rafter.width;
    if (span < 0) continue;
    const n = Math.floor(span / step) + 1;
    const first = s0 + rafter.width / 2 + (span - (n - 1) * step) / 2;
    for (let k = 0; k < n; k++) {
      const s = first + k * step;
      const p = { x: e.a.x + e.dir.x * s, y: e.a.y + e.dir.y * s };
      const ts = crossings(f.poly, p, e.n);
      if (ts.length < 2) continue;
      const t0 = Math.max(0, ts[0]), t1 = ts.at(-1);
      // a jack shorter than minJack (default 300 mm along the slope) is left out: the hip or valley
      // rafter carries the boarding there
      if ((t1 - t0) / cos < (c.minJack ?? 300)) { skipped++; continue; }
      const a = { x: p.x + e.n.x * t0, y: p.y + e.n.y * t0 }, b = { x: p.x + e.n.x * t1, y: p.y + e.n.y * t1 };
      const bottom = t0 < 1 ? "eave" : lineAt(sk.lines, a)?.kind ?? "?";
      const top = lineAt(sk.lines, b)?.kind ?? "gable";
      const kind = bottom === "valley" ? (top === "hip" ? "cripple jack" : "valley jack") : top === "hip" ? "hip jack" : "rafter";
      members.push({
        kind, face: f.edge, top, bottom,
        a: { x: r1(a.x), y: r1(a.y), z: r0(z(t0)) }, b: { x: r1(b.x), y: r1(b.y), z: r0(z(t1)) },
        planLength: r0(t1 - t0), length: r0((t1 - t0) / cos), width: rafter.width, depth: rafter.depth,
      });
    }
  }
  notes.push({ code: "I_POLYGON_ROOF", message: `${sk.faces.length} roof faces, ${sk.lines.filter((l) => l.kind === "ridge").length} ridge(s), ${sk.lines.filter((l) => l.kind === "hip").length} hip(s), ${sk.lines.filter((l) => l.kind === "valley").length} valley(s), ${sk.gables.length} gable(s); pitch ${c.pitch} deg.` });
  if (skipped) notes.push({ code: "I_SHORT_JACKS", message: `${skipped} jack(s) shorter than ${c.minJack ?? 300} mm along the slope left out (polygonRoof.minJack).` });
  if (!c.eaves) notes.push({ code: "W_NO_EAVES_HEIGHT", message: "polygonRoof.eaves not given: heights are above the eaves line." });

  const frame = {
    type: "polygon", level: levelNo, pitch: c.pitch, eaves,
    outline: ring.map((p) => ({ x: p.x, y: p.y })),
    edges: sk.edges.map((e) => ({ from: e.a, to: e.b, kind: e.kind })),
    faces: sk.faces.map((f) => ({ eave: f.edge, poly: f.poly.map((p) => ({ x: p.x, y: p.y, z: r0(z(p.run)) })) })),
    gables: sk.gables.map((g) => ({ edge: g.edge, poly: g.poly.map((p) => ({ x: p.x, y: p.y, z: r0(z(p.run)) })) })),
    lines: sk.lines.map((l) => ({ kind: l.kind, a: { x: l.a.x, y: l.a.y, z: r0(z(l.a.run)) }, b: { x: l.b.x, y: l.b.y, z: r0(z(l.b.run)) } })),
    members, notes,
  };
  if (c.design) {
    const plan = source ? resolvePlan(source, { world: opts.world }) : null;
    const d = designPolygonRoof(frame, c.design, c, plan && !plan.diagnostics.some((x) => x.severity === "error") ? plan : null);
    frame.design = d;
    notes.push({ code: "I_DESIGN", message: `preliminary design: sk ${d.sk.toFixed(2)} kN/m2${c.design.snow ? ` (zone ${c.design.snow.zone ?? "3"}, ${c.design.snow.altitude} m)` : ""}, snow on the roof ${d.s.toFixed(2)} kN/m2 (mu1 ${d.mu1.toFixed(2)}), g ${d.g.toFixed(2)} kN/m2 of roof; roof ${d.areaSurface} m2, G ${d.totals.G} kN, S ${d.totals.S} kN; rafters ${d.rafters.section.b}/${d.rafters.section.h} ${d.rafters.material} (${d.rafters.eta.toFixed(2)}), ${[...d.hipsValleys, ...d.ridgeBeams].map((x) => `${x.label} ${x.section.b}/${x.section.h} (${x.eta.toFixed(2)})`).join(", ")}. Not a structural proof.` });
    for (const q of d.supports.filter((q) => q.warning)) notes.push({ code: "W_SUPPORT_NO_WALL", message: `${q.under} at (${q.at.x}, ${q.at.y}), ${q.Ed} kN: ${q.below.map((b) => `L${b.level} ${b.wall ?? "none"}`).join(", ")}: ${q.warning}.` });
    for (const q of d.supports.filter((q) => q.etaBearing > 1)) notes.push({ code: "W_MASONRY_BEARING", message: `${q.under} at (${q.at.x}, ${q.at.y}): bearing ${q.bearing} N/mm2 over fd ${d.masonry.fd}: a bearing plate or padstone.` });
    if (d.fails.length) notes.push({ code: "W_DESIGN_FAILS", message: `no standard section passes for ${d.fails.join(", ")}: a post under the ridge beam (polygonRoof.design.posts) or a bigger section.` });
  } else {
    notes.push({ code: "W_NO_DESIGN", message: "No preliminary design: give polygonRoof.design (snow { zone, altitude } or sk, g); the sections are as given in the config." });
  }
  return frame;
}

/** The cut list: members grouped by kind, section and length (to 10 mm). */
export function polygonCutList(frame) {
  const rows = new Map();
  for (const m of frame.members) {
    const len = Math.ceil(m.length / 10) * 10;
    const key = `${m.kind}|${m.width}x${m.depth}|${len}`;
    const r = rows.get(key) ?? { kind: m.kind, section: `${m.width}/${m.depth}`, length: len, count: 0 };
    r.count++;
    rows.set(key, r);
  }
  const order = ["ridge beam", "hip rafter", "valley rafter", "rafter", "hip jack", "valley jack", "cripple jack"];
  return [...rows.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.length - a.length);
}

export function polygonCutListCsv(frame) {
  const rows = polygonCutList(frame);
  return "kind,section,length_mm,count,total_m\n" + rows.map((r) => `${r.kind},${r.section},${r.length},${r.count},${((r.length * r.count) / 1000).toFixed(2)}`).join("\n") + "\n";
}

/** Framing plan of the polygon roof (plan view, y down). */
export function polygonRoofSvg(frame, o = {}) {
  const scale = o.scale ?? 50, k = 1 / scale; // mm on paper per mm in plan
  const pts = frame.outline;
  const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
  const pad = 25, legend = frame.design ? 56 : 46;
  const W = (maxX - minX) * k + 2 * pad, H = (maxY - minY) * k + 2 * pad + legend;
  const X = (x) => ((x - minX) * k + pad).toFixed(2), Y = (y) => ((y - minY) * k + pad).toFixed(2);
  const poly = (ps) => ps.map((p) => `${X(p.x)},${Y(p.y)}`).join(" ");
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(1)}mm" height="${H.toFixed(1)}mm" viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" font-family="sans-serif">`);
  out.push(`<rect width="100%" height="100%" fill="white"/>`);
  const shades = ["#f3efe6", "#e9e3d6", "#efe9dc", "#e4ddcc"];
  frame.faces.forEach((f, i) => out.push(`<polygon points="${poly(f.poly)}" fill="${shades[i % shades.length]}" stroke="none"/>`));
  for (const m of frame.members.filter((m) => !["ridge beam", "hip rafter", "valley rafter"].includes(m.kind))) {
    out.push(`<line x1="${X(m.a.x)}" y1="${Y(m.a.y)}" x2="${X(m.b.x)}" y2="${Y(m.b.y)}" stroke="#8a6a3a" stroke-width="${(m.width * k).toFixed(2)}" stroke-opacity="0.55"/>`);
  }
  const style = {
    ridge: 'stroke="#222" stroke-width="0.7"',
    hip: 'stroke="#b03a2e" stroke-width="0.6" stroke-dasharray="3 1.2"',
    valley: 'stroke="#1f5fa8" stroke-width="0.6" stroke-dasharray="3 1 0.6 1"',
  };
  for (const m of frame.members.filter((m) => ["ridge beam", "hip rafter", "valley rafter"].includes(m.kind))) {
    const kind = m.kind.split(" ")[0];
    out.push(`<line x1="${X(m.a.x)}" y1="${Y(m.a.y)}" x2="${X(m.b.x)}" y2="${Y(m.b.y)}" ${style[kind]}/>`);
    const mx = (m.a.x + m.b.x) / 2, my = (m.a.y + m.b.y) / 2;
    out.push(`<text x="${X(mx)}" y="${Y(my)}" font-size="2.6" fill="#222" dx="1" dy="-1">${m.label} ${(m.length / 1000).toFixed(2).replace(".", ",")}</text>`);
  }
  out.push(`<polygon points="${poly(pts)}" fill="none" stroke="#000" stroke-width="0.5"/>`);
  for (const e of frame.edges.filter((e) => e.kind === "gable")) {
    out.push(`<line x1="${X(e.from.x)}" y1="${Y(e.from.y)}" x2="${X(e.to.x)}" y2="${Y(e.to.y)}" stroke="#000" stroke-width="1.4"/>`);
  }
  // heights at the ridge ends
  const seen = new Set();
  for (const l of frame.lines.filter((l) => l.kind === "ridge")) {
    for (const p of [l.a, l.b]) {
      const key = `${Math.round(p.x)},${Math.round(p.y)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(`<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="0.7" fill="#222"/><text x="${X(p.x)}" y="${Y(p.y)}" font-size="2.4" dx="1" dy="3">${frame.eaves ? "+" : "Δ"}${(p.z / 1000).toFixed(2).replace(".", ",")}</text>`);
    }
  }
  const ly = (maxY - minY) * k + 2 * pad + 6;
  const legendItems = [["ridge", "First"], ["hip", "Grat"], ["valley", "Kehle"]];
  legendItems.forEach(([kind, txt], i) => {
    const x = pad + i * 38;
    out.push(`<line x1="${x}" y1="${ly}" x2="${x + 12}" y2="${ly}" ${style[kind]}/><text x="${x + 14}" y="${ly + 1}" font-size="3">${txt}</text>`);
  });
  out.push(`<line x1="${pad + 114}" y1="${ly}" x2="${pad + 126}" y2="${ly}" stroke="#000" stroke-width="1.4"/><text x="${pad + 128}" y="${ly + 1}" font-size="3">Giebel</text>`);
  const counts = {};
  for (const m of frame.members) counts[m.kind] = (counts[m.kind] ?? 0) + 1;
  out.push(`<text x="${pad}" y="${ly + 10}" font-size="3">Dachneigung ${String(frame.pitch).replace(".", ",")}°, ${frame.eaves ? `Traufe +${(frame.eaves / 1000).toFixed(2).replace(".", ",")} über FFB` : "Höhen über Traufe (Δ)"}; M 1:${scale}</text>`);
  out.push(`<text x="${pad}" y="${ly + 16}" font-size="2.6">${Object.entries(counts).map(([k2, v]) => `${v} ${k2}`).join(", ")}</text>`);
  const d = frame.design;
  if (d) {
    const f2 = (v) => v.toFixed(2).replace(".", ",");
    out.push(`<text x="${pad}" y="${ly + 22}" font-size="2.6">Lasten: Schnee sk ${f2(d.sk)} kN/m², auf dem Dach s ${f2(d.s)} (μ1 ${f2(d.mu1)}), Eigengewicht g ${f2(d.g)} kN/m² Dachfläche; Dachfläche ${f2(d.areaSurface)} m², G ${d.totals.G} kN, S ${d.totals.S} kN</text>`);
    out.push(`<text x="${pad}" y="${ly + 27}" font-size="2.6">Sparren ${d.rafters.section.b}/${d.rafters.section.h} ${d.rafters.material} (η ${f2(d.rafters.eta)}); ${[...d.hipsValleys, ...d.ridgeBeams].map((x) => `${x.label} ${x.section.b}/${x.section.h} (η ${f2(x.eta)})`).join(", ")}</text>`);
  }
  out.push(`<text x="${pad}" y="${ly + (d ? 33 : 22)}" font-size="2.4" fill="#a00">Vorbemessung${d ? "" : ": keine Bemessung"}, keine Öffnungen (Kamine, Dachfenster), keine Gauben, kein Wind. Kein Standsicherheitsnachweis: von einem Tragwerksplaner zu prüfen.</text>`);
  out.push("</svg>");
  return out.join("\n");
}
