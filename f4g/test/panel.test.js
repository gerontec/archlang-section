import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planPanel, panelF4g, parseF4g, panelSvg } from "../src/index.js";
import { flatten, inside, pointAt, segLength, toChain } from "../src/panel.js";

const example = () => JSON.parse(readFileSync(new URL("../examples/hip-eyebrow.json", import.meta.url), "utf8"));
const plate = (o = {}) => ({ name: "t", length: 1000, width: 600, thickness: 18, ...o });
const code = (c) => (e) => e.code === c;

/** Run a program as the machine would: the cutter's centres of every compensated path, read back from the file. */
function centres(path, r) {
  const segs = path.moves.filter((m) => m.comp === 41).slice(1); // the first G41 move builds the offset up
  const pts = flatten(segs, 0.01), out = [];
  for (const s of segs) for (let i = 0, n = Math.max(4, Math.ceil(segLength(s) / 4)); i < n; i++) {
    const p = pointAt(s, (i + 0.5) / n), c = { x: p.x - p.dy * r, y: p.y + p.dx * r };
    if (toChain(pts, c) >= r - 0.05) out.push(c); // in a corner the control cuts these off
  }
  return out;
}
function check(config) {
  const panel = planPanel(config), prog = parseF4g(panelF4g(panel, config.f4g)), r = panel.tools.contour.diameter / 2;
  assert.deepEqual(prog.unknown, []);
  const inPart = (q) => inside(panel.outline.ring, q) && !panel.cutouts.some((c) => inside(c.ring, q));
  const rings = [panel.outline, ...panel.cutouts], all = [];
  for (const p of prog.paths.filter((q) => q.moves.some((m) => m.comp === 41))) for (const c of centres(p, r)) {
    all.push(c);
    assert.ok(!inPart(c), `cutter centre in the part at ${c.x}, ${c.y}`);
    for (const g of rings) assert.ok(toChain(g.ring, c) >= r - 0.06, `cuts into the part at ${c.x}, ${c.y}`);
  }
  // every edge that is not the board's own is reached
  const own = (q) => q.x < 0.01 || q.y < 0.01 || q.x > panel.length - 0.01 || q.y > panel.width - 0.01;
  for (const g of rings) for (const s of g.segs) for (let i = 1; i < 10; i++) {
    const q = pointAt(s, i / 10);
    if (own(q) || g.corners.some((k) => Math.hypot(k.x - q.x, k.y - q.y) < k.left + 1)) continue;
    assert.ok(all.some((c) => Math.hypot(c.x - q.x, c.y - q.y) < r + 0.7), `not cut at ${q.x}, ${q.y} (${g.label})`);
  }
  return { panel, prog };
}

test("example: the F4G program, read back, cuts the panel and nothing of it", () => {
  const { panel, prog } = check(example());
  assert.equal(prog.header.l, 2500); assert.equal(prog.header.h, 1250); assert.equal(prog.header.t, 22);
  assert.equal(prog.holes.length, panel.holes.length);
  assert.ok(prog.holes.every((h) => h.face === "TOP" && h.z < 0));
  assert.equal(prog.paths.length, 2 * (panel.cutouts.length + panel.outline.runs.length) + 2);
  assert.equal(Math.min(...prog.paths.map((p) => p.z)), -22.5);
});

test("the program's lines", () => {
  const f = panelF4g(planPanel(plate({ cutouts: [{ label: "Küche <1>", circle: [500, 300, 100] }], holes: [{ x: 50, y: 60, d: 5 }, { x: 80, y: 60, d: 35, depth: 14 }] })));
  assert.match(f, /^\[header\]\r\nl=1000\r\nh=600\r\nt=18\r\nisinch=0\r\narea=A1\r\n/);
  assert.match(f, /\r\nG81X50Y60Z-18\.5D5\r\n/);
  assert.match(f, /\r\nG81X80Y60Z-14D35\r\n/);
  assert.match(f, /# KUECHE _1_\r\n/);
  assert.match(f, /G3X450Y300I500;1J300;1\r\n/); // absolute centre
  assert.ok(/^[\x00-\x7f]*$/.test(f) && !/NaN|undefined|e-/.test(f));
});

test("edges of the raw board are not cut again, unless asked", () => {
  assert.equal(planPanel(plate()).outline.runs.length, 0);
  assert.equal(planPanel(plate({ keepEdges: false })).outline.runs.length, 1);
  const { panel } = check(plate({ outline: [[60, 0], [1000, 0], [1000, 530], [60, 530]] }));
  assert.equal(panel.outline.runs.length, 1);
  check(plate({ keepEdges: false, outline: [[60, 20], [980, 20], [980, 530], [60, 530]] }));
});

test("passes: none deeper than the tool's step", () => {
  const p = planPanel(plate({ thickness: 40, tools: { contour: { diameter: 16, step: 14 } } }));
  assert.deepEqual(p.passes, [13.5, 27, 40.5]);
});

test("the direction the contour is given in does not matter", () => {
  const o = [[100, 100], { x: 900, y: 100, r: 30 }, [900, 500], [400, 500], [400, 300], [100, 300]];
  const a = check(plate({ outline: o })).panel, b = check(plate({ outline: [...o].reverse() })).panel;
  assert.ok(Math.abs(a.area - b.area) < 1e-9);
  assert.equal(a.outline.corners.length, 1);
});

test("what cannot be made is refused", () => {
  const cut = (outline) => plate({ cutouts: [{ outline }] });
  assert.throws(() => planPanel(cut([[100, 100], [400, 100], [400, 110], [100, 110]])), code("E_PANEL_TOOL"));
  assert.throws(() => planPanel(cut([[100, 100], { x: 400, y: 100, r: 5 }, [400, 300], [100, 300]])), code("E_PANEL_TOOL"));
  assert.throws(() => planPanel(cut([[100, 100], [400, 300], [400, 100], [100, 300]])), code("E_PANEL_PATH"));
  assert.throws(() => planPanel(cut([[-10, 100], [400, 100], [400, 300], [-10, 300]])), code("E_PANEL_OUTSIDE"));
  assert.throws(() => planPanel(plate({ cutouts: [{ circle: [300, 300, 200] }, { circle: [400, 300, 200] }] })), code("E_PANEL_OVERLAP"));
  assert.throws(() => planPanel(plate({ cutouts: [{ circle: [300, 300, 200] }], holes: [{ x: 300, y: 300, d: 5 }] })), code("E_PANEL_OUTSIDE"));
  assert.throws(() => planPanel(plate({ holes: [{ x: 300, y: 300, d: 5, depth: 19 }] })), code("E_PANEL_DEPTH"));
  assert.throws(() => planPanel(plate({ grooves: [{ depth: 18, path: [[10, 10], [90, 10]] }] })), code("E_PANEL_DEPTH"));
  assert.throws(() => planPanel(plate({ outline: [[0, 0], [1000, 0], { x: 0, y: 600, arc: { c: [10, 10] } }] })), code("E_PANEL_ARC"));
});

test("a thin web is named", () => {
  assert.ok(planPanel(plate({ cutouts: [{ circle: [60, 300, 100] }] })).notes.some((n) => n.code === "W_PANEL_WEB"));
});

test("reader: other words of the format, unknown lines named", () => {
  const p = parseF4g("\uFEFF[header]\r\nl=244\r\noutfit='Default'\r\n[/header]\r\n\r\nTOP\r\n  G111X0;244Y669.5Z-8D40\r\n  G41G100X-9Y70.6Z-2.05\r\n    G1X26.2Y70.6\r\n    G3X26.2Y89.4I26.2;1J80;1\r\nG500 T\"A\"\r\n");
  assert.equal(p.header.outfit, "Default");
  assert.deepEqual(p.saws, [{ face: "TOP", x0: 0, x1: 244, y0: 669.5, y1: 669.5, z: -8 }]);
  assert.deepEqual(p.paths[0].moves[1].c, { x: 26.2, y: 80 });
  assert.equal(p.unknown.length, 1);
});

test("drawing: every hole and cutout, no broken numbers", () => {
  const panel = planPanel(example()), svg = panelSvg(panel);
  assert.equal([...svg.matchAll(/class="(hole|blind)"/g)].length, panel.holes.length);
  assert.ok(svg.includes("Kidney opening") && !/NaN|undefined|Infinity/.test(svg));
});
