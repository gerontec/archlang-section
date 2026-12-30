// Washer tower for a kitchen corner: carcass panels, F4G programs, check of the assembly.
// node examples/washer-tower/washer-tower.mjs [output folder]
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderPngFromSvg } from "@chanmeng666/archlang";
import { planPanel, panelF4g, panelSvg, parseF4g } from "../../src/index.js";
const out = resolve(process.argv[2] ?? dirname(fileURLToPath(import.meta.url)) + "/out");
mkdirSync(out, { recursive: true });

// Room: x from the east wall to the west, d from the north wall to the south (front), z from the finished floor.
// From the kitchen planning:
const T = 16, D0 = 20, D1 = 705, XE = 43, XI0 = 59, XI1 = 659, XW = 675, Z0 = 56, Z1 = 2212;
const Z = { door1: 199, door2: 1060, flap: 1921, drawer: 105, podTop: 252 }, BODY = [120, 670]; // carcass depth; the doors' back is at 670
// Assumed: fronts 19 mm with 3 mm joints, boxes 598 instead of 600, hinge cups 35/13 centred 22.5 from the edge,
// mounting plates 37 mm behind the doors' back, hole pairs 32 mm apart, hinges 100 mm from the doors' ends
const TF = 19, GAP = 3, X0 = XI0 + 1, X1 = XI1 - 1, CUP = 22.5, PLATE = 37, HINGE = 100, M = 10; // M: allowance round the raw board

const parts = [];
/** len x wid: finished size; box: place [x0, x1, d0, d1, z0, z1]; holes from the finished panel's lower left */
const part = (id, name, t, len, wid, box, holes = [], face = "") => parts.push({ id, name, t, len, wid, box, holes, face });
const row = (x, ys, label) => ys.map((y) => ({ x, y, d: 5, label }));
const doors = [["Lower door", Z.door1, Z.door2], ["Upper door", Z.door2, Z.flap]];
const hinges = doors.flatMap(([, a, b]) => [a + HINGE, b - HINGE]);

part("P01", "Floor panel", T, 632, 685, [XE, XW, D0, D1, 0, T]);
// east side: inner face up, x = height from the lower end, y from the front edge to the back
const yPlate = D1 - (BODY[1] - PLATE);
part("P02", "Side east (hinges)", T, Z1 - Z0, D1 - D0, [XE, XI0, D0, D1, Z0, Z1],
  hinges.flatMap((z) => [-16, 16].map((o) => ({ x: z - Z0 + o, y: yPlate, d: 5, depth: 12, label: "Mounting plates" }))), "inner face; x from the lower end, y from the front edge");
part("P03", "Side west", T, Z1 - Z0, D1 - D0, [XI1, XW, D0, D1, Z0, Z1]);
part("P04", "Top panel", T, 632, 685, [XE, XW, D0, D1, Z1, Z1 + T],
  [...row(T / 2, [60, 250, 435, 625], "Screws into the sides"), ...row(632 - T / 2, [60, 250, 435, 625], "Screws into the sides")], "upper face");
// plinth box: the sides stand on the floor panel, the top lies on them
const dep = BODY[1] - BODY[0], w = X1 - X0, inner = w - 2 * T, podS = Z.podTop - T - T;
for (const [id, n, a] of [["P05", "Plinth side east", X0], ["P06", "Plinth side west", X1 - T]]) {
  part(id, n, T, dep, podS, [a, a + T, ...BODY, T, T + podS], [80, 275, 470].map((x) => ({ x, y: Z.drawer - T + T / 2, d: 5, label: "Screws into the bottom" })).concat([{ x: T / 2, y: 40, d: 5, label: "Screws into the back" }, { x: T / 2, y: 180, d: 5, label: "Screws into the back" }].map((h) => (id === "P06" ? h : { ...h, x: dep - h.x }))), "outer face");
}
part("P07", "Plinth top", T, w, dep, [X0, X1, ...BODY, Z.podTop - T, Z.podTop], [...row(T / 2, [60, 275, 490], "Screws into the sides"), ...row(w - T / 2, [60, 275, 490], "Screws into the sides")], "upper face");
part("P08", "Plinth bottom", T, inner, dep - T, [X0 + T, X1 - T, BODY[0] + T, BODY[1], Z.drawer, Z.drawer + T]);
part("P09", "Plinth back", T, inner, podS, [X0 + T, X1 - T, BODY[0], BODY[0] + T, T, T + podS]);
// top cabinet
const hA = Z1 - Z.flap - 1;
for (const [id, n, a] of [["P10", "Cabinet side east", X0], ["P11", "Cabinet side west", X1 - T]]) {
  const rear = (x) => (id === "P11" ? x : dep - x);
  part(id, n, T, dep, hA, [a, a + T, ...BODY, Z.flap, Z.flap + hA], [T / 2, hA - T / 2].flatMap((y) => [80, 275, 470].map((x) => ({ x: rear(x), y, d: 5, label: "Screws into bottom and top" }))).concat([90, 200].map((y) => ({ x: rear(T / 2), y, d: 5, label: "Screws into the back" }))), "outer face");
}
part("P12", "Cabinet bottom", T, inner, dep, [X0 + T, X1 - T, ...BODY, Z.flap, Z.flap + T]);
part("P13", "Cabinet top", T, inner, dep, [X0 + T, X1 - T, ...BODY, Z.flap + hA - T, Z.flap + hA]);
part("P14", "Cabinet back", T, inner, hA - 2 * T, [X0 + T, X1 - T, BODY[0], BODY[0] + T, Z.flap + T, Z.flap + hA - T]);
// fronts: back up, x = height from the lower end, y to the east (hinge side)
const fw = XI1 - XI0 - GAP, F = [BODY[1], BODY[1] + TF], fx = [XI0 + GAP / 2, XI1 - GAP / 2];
doors.forEach(([n, a, b], i) => part(`P${15 + i}`, n, TF, b - a - GAP, fw, [...fx, ...F, a + GAP / 2, b - GAP / 2],
  [a + HINGE, b - HINGE].map((z) => ({ x: z - a - GAP / 2, y: fw - CUP, d: 35, depth: 13, label: "Hinge cups" })), "back; x from the lower end, hinge side up"));
part("P17", "Cabinet flap", TF, fw, Z1 - Z.flap - GAP, [...fx, ...F, Z.flap + GAP / 2, Z1 - GAP / 2], [], "back");
part("P18", "Drawer front", TF, fw, Z.door1 - Z.drawer - GAP, [...fx, ...F, Z.drawer + GAP / 2, Z.door1 - GAP / 2], [], "back");

// --- checks
const bad = [], ov = (a, b, k) => Math.min(a[k + 1], b[k + 1]) - Math.max(a[k], b[k]);
for (const [i, p] of parts.entries()) {
  const s = [p.box[1] - p.box[0], p.box[3] - p.box[2], p.box[5] - p.box[4]].sort((a, b) => a - b), q = [p.t, p.len, p.wid].sort((a, b) => a - b);
  if (s.some((v, k) => Math.abs(v - q[k]) > 0.01)) bad.push(`${p.id}: size ${q} does not match its place ${s}`);
  for (const o of parts.slice(0, i)) if ([0, 2, 4].every((k) => ov(p.box, o.box, k) > 0.01)) bad.push(`${p.id} ${p.name} runs into ${o.id} ${o.name}`);
}
// hinge cups and mounting plates at the same height, read back from the finished programs
const made = parts.map((p) => {
  const L = p.len + 2 * M, W = p.wid + 2 * M;
  const panel = planPanel({ name: `${p.id} ${p.name}${p.face ? ", " + p.face : ""}`, material: `chipboard ${p.t} mm`, density: 680, length: L, width: W, thickness: p.t, keepEdges: false, web: 0,
    outline: [[M, M], [M + p.len, M], [M + p.len, M + p.wid], [M, M + p.wid]], holes: p.holes.map((h) => ({ ...h, x: h.x + M, y: h.y + M })),
    tools: { contour: { number: 1, diameter: 16, step: 10, speed: 18000, feed: 6000 } } });
  const f4g = panelF4g(panel), back = parseF4g(f4g);
  if (back.unknown.length || back.holes.length !== p.holes.length) bad.push(`${p.id}: program incomplete`);
  return { p, panel, f4g, back };
});
const find = (id) => made.find((m) => m.p.id === id);
const plateZ = find("P02").back.holes.map((h) => h.x - M + Z0), cupZ = ["P15", "P16"].flatMap((id) => find(id).back.holes.map((h) => h.x - M + find(id).p.box[4]));
const mid = plateZ.filter((_, i) => i % 2 === 0).map((z, i) => (z + plateZ[2 * i + 1]) / 2);
if (mid.length !== 4 || mid.some((z, i) => Math.abs(z - cupZ[i]) > 0.01)) bad.push(`hinges: plates ${mid}, cups ${cupZ}`);
// every hole in the room: the machined face must be the right way round (u x v = outward normal), a screw must
// meet the middle of the part behind, a mounting plate and a cup must sit where the hinge is
const face = (p) => { const [x0, x1, d0, d1, z0, z1] = p.box; return {
  P02: [[x1, d1, z0], [0, 0, 1], [0, -1, 0]], P04: [[x0, d0, z1], [1, 0, 0], [0, 1, 0]], P07: [[x0, d0, z1], [1, 0, 0], [0, 1, 0]],
  P05: [[x0, d1, z0], [0, -1, 0], [0, 0, 1]], P10: [[x0, d1, z0], [0, -1, 0], [0, 0, 1]], P06: [[x1, d0, z0], [0, 1, 0], [0, 0, 1]], P11: [[x1, d0, z0], [0, 1, 0], [0, 0, 1]],
  P15: [[x1, d0, z0], [0, 0, 1], [-1, 0, 0]], P16: [[x1, d0, z0], [0, 0, 1], [-1, 0, 0]] }[p.id]; };
for (const { p, back } of made) for (const h of back.holes) {
  const [o, u, v] = face(p), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const at = (deep) => o.map((q, k) => q + u[k] * (h.x - M) + v[k] * (h.y - M) - n[k] * deep), q = at(p.t + 20), e = at(0);
  if (h.d === 5 && p.id !== "P02") {
    const hit = parts.find((t) => t !== p && [0, 1, 2].every((k) => q[k] > t.box[2 * k] && q[k] < t.box[2 * k + 1]));
    const thin = hit && [0, 1, 2].find((k) => Math.abs(hit.box[2 * k + 1] - hit.box[2 * k] - hit.t) < 0.01);
    if (!hit || Math.abs(q[thin] - (hit.box[2 * thin] + hit.box[2 * thin + 1]) / 2) > 0.01) bad.push(`${p.id}: screw at ${q} does not meet the middle of a part`);
  } else if (p.id === "P02" ? e[0] !== XI0 || Math.abs(e[1] - (BODY[1] - PLATE)) > 0.01 : Math.abs(e[0] - (XI0 + GAP / 2 + CUP)) > 0.01 || e[1] !== BODY[1]) bad.push(`${p.id}: hinge hole at ${e}`);
}
if (bad.length) { console.error(bad.join("\n")); process.exit(1); }

for (const { p, panel, f4g } of made) {
  const f = `${out}/${p.id}_${p.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/_$/, "")}`;
  writeFileSync(f + ".f4g", f4g); writeFileSync(f + ".svg", panelSvg(panel));
}
writeFileSync(out + "/parts.csv", "part;name;length;width;thickness;holes;machined face\n" + parts.map((p) => [p.id, p.name, p.len, p.wid, p.t, p.holes.length, p.face].join(";")).join("\n") + "\n");

// --- assembly: front view (looking north, east on the right), section (north on the left), 1:15
const k = 15, H = 2490 / k, oy = 24, esc = (s) => s.replace(/&/g, "&amp;"), S = [];
const tx = (x, y, s, a = "") => S.push(`<text x="${x}" y="${y}" ${a}>${esc(String(s))}</text>`);
const zy = (z) => oy + H - z / k;
const V = [{ o: 22, len: 760, f: (b) => [760 - b[1], 760 - b[0]], t: "Front view, fronts dashed" }, { o: 98, len: 760, f: (b) => [b[2], b[3]], t: "Section, looking east" }];
const machines = [["Washing machine", [XI0, XI1, 20, 626, 262, 1104]], ["Second machine", [XI0, XI1, 120, 626, 1122, 1921]]];
V.forEach((v, vi) => {
  const X = (q) => v.o + q / k, rect = (b, c, a = "") => { const [p, q] = v.f(b); S.push(`<rect x="${X(p)}" y="${zy(b[5])}" width="${(q - p) / k}" height="${(b[5] - b[4]) / k}" class="${c}" ${a}/>`); };
  tx(v.o, oy - 4, v.t, 'class="h"');
  S.push(`<path class="wall" d="M${vi ? X(0) : X(760)} ${zy(2490)}V${zy(0)}M${X(0)} ${zy(0)}H${X(760)}M${X(0)} ${zy(2490)}H${X(760)}"/>`);
  for (const [n, b] of machines) { rect(b, "m"); const [p, q] = v.f(b); tx(X((p + q) / 2), zy((b[4] + b[5]) / 2), n, 'class="s" text-anchor="middle"'); }
  for (const p of parts) { const front = +p.id.slice(1) >= 15; if (vi || !front) rect(p.box, front ? "f" : "b"); else rect(p.box, "fo"); }
  if (!vi) for (const z of cupZ) S.push(`<circle class="c" cx="${X(760 - XI0 - GAP / 2 - CUP)}" cy="${zy(z)}" r="${17.5 / k}"/>`);
});
const dz = [0, Z0, Z.drawer, Z.door1, Z.door2, Z.flap, Z1, Z1 + T, 2490];
for (const z of dz) { S.push(`<path class="d" d="M12 ${zy(z)}H20"/>`); tx(11, zy(z) + (z === Z1 ? 1.6 : z === Z1 + T ? -0.4 : 0.8), z, 'class="s" text-anchor="end"'); }
let y = oy + H + 7;
tx(22, y, `${XI1 - XI0} inside, ${XW - XE} outside, ${XE} from the east wall`, 'class="s"'); tx(98, y, `${D1 - D0} deep, ${D0} from the wall, doors' back at ${BODY[1]}`, 'class="s"');
tx(170, oy - 4, "Parts (finished sizes, mm)", 'class="h"');
parts.forEach((p, i) => { const q = oy + 3 + i * 6.2; tx(170, q, p.id, 'class="t"'); tx(180, q, `${p.name}`, 'class="t"'); tx(238, q, `${p.len} x ${p.wid} x ${p.t}`, 'class="t"'); tx(272, q, p.holes.length ? `${p.holes.length} holes` : "", 'class="t"'); });
["Assumed: fronts 19 mm, joints 3 mm, boxes 598 wide,", "hinge cups 35/13 mm, mounting plates 37 mm behind the door.", "Not drilled: handles, flap fitting, hoses, cables.", "Not included: the drawer box behind its front.", "Plinth: load capacity not verified.", "Enter the machines' sizes and the site survey before cutting."].forEach((s, i) => tx(170, oy + 122 + i * 5, s, 'class="s"'));
tx(22, 10, "Washer tower: carcass from panels", 'class="T"');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="297mm" height="210mm" viewBox="0 0 297 210" font-family="DejaVu Sans, Arial, sans-serif"><style>.wall{fill:none;stroke:#000;stroke-width:.6}.b{fill:#c9a574;stroke:#222;stroke-width:.15}.f{fill:#e6d5c0;stroke:#222;stroke-width:.15}.fo{fill:none;stroke:#a33;stroke-width:.25;stroke-dasharray:1.5 1}.m{fill:#eef2f5;stroke:#789;stroke-width:.2}.c{fill:none;stroke:#a33;stroke-width:.25}.d{stroke:#333;stroke-width:.15}.s{font-size:2.6px}.t{font-size:2.9px}.h{font-size:3.4px;font-weight:bold}.T{font-size:5px;font-weight:bold}</style><rect width="297" height="210" fill="#fff"/>${S.join("\n")}</svg>`;
writeFileSync(out + "/washer-tower.svg", svg);
writeFileSync(out + "/washer-tower.png", await renderPngFromSvg(svg));
writeFileSync(out + "/P02_Side_east_hinges.png", await renderPngFromSvg(panelSvg(find("P02").panel)));
console.log(`${parts.length} parts, ${parts.reduce((s, p) => s + p.holes.length, 0)} holes, checks passed`);
