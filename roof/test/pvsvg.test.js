import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { layoutFrame, layoutPv, planFrame, nodeWorld, frameSvg, pvSvg } from "../src/index.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const planPath = here("../../example/haus.arch");
const haus = () => planFrame(readFileSync(planPath, "utf8"), JSON.parse(readFileSync(here("../examples/haus.roof.json"), "utf8")), { world: nodeWorld(planPath) });
const count = (s, re) => [...s.matchAll(re)].length;

// a long roof, its ridge along x, with a fire wall and two fields on one slope
const long = (extra = {}) => {
  const f = layoutFrame({
    box: { u0: 0, u1: 12000, v0: 0, v1: 40000 }, axis: "x", ridge: 6000, pitch: 30,
    ridgeBeam: { width: 160, depth: 240 }, rafter: { width: 100, depth: 200, clear: 680 },
    fireWalls: [{ v: 20000, thickness: 500, what: "party wall <A&B>" }], ...extra,
  });
  f.pv = [{ side: "N", along: { from: 0, to: 19000 } }, { side: "N", along: { from: 21000, to: 40000 } }, { side: "S" }].map((p) => layoutPv(f, p, 160));
  return f;
};

test("PV plan: every module once, numbered row.column, with the totals", () => {
  const f = haus(), svg = pvSvg(f), n = f.pv[0].modules.length;
  assert.equal(count(svg, /class="module"/g), n);
  for (const m of f.pv[0].modules) assert.ok(svg.includes(`>${m.row}.${m.col}<`));
  assert.ok(svg.includes(`${n} modules, ${f.pv[0].kwp.toFixed(2)} kWp`));
  assert.equal(count(svg, /class="open [a-z]+"/g), f.openings.length);
  assert.ok(!/NaN|undefined|Infinity/.test(svg));
});

test("PV plan: fields A, B, C, the fire wall named and escaped, the chain closes along the roof", () => {
  const f = long(), svg = pvSvg(f);
  for (const id of ["A", "B", "C"]) assert.ok(svg.includes(`>${id}: `));
  assert.equal(count(svg, /class="firewall"/g), 1);
  assert.ok(svg.includes("party wall &lt;A&amp;B&gt;") && !svg.includes("<A&B>"));
  const v = (k, p) => Math.round(Math[k](...f.pv[p].modules.map((m) => m[k === "min" ? "v0" : "v1"])));
  const ticks = [0, v("min", 0), v("max", 0), 19750, 20250, v("min", 1), v("max", 1), 40000];
  ticks.slice(1).forEach((t, i) => assert.ok(svg.includes(`>${t - ticks[i]}<`), `span ${ticks[i]}-${t}`));
});

test("PV plan: the scale is the finest that fits A3, or the given one", () => {
  const f = long();
  const mm = (svg) => svg.match(/width="([\d.]+)mm" height="([\d.]+)mm"/).slice(1).map(Number);
  assert.ok(pvSvg(f).includes("1:150,"));
  assert.ok(mm(pvSvg(f))[0] <= 420);
  assert.ok(pvSvg(f, { scale: 100 }).includes("1:100,"));
  f.pv = [];
  assert.throws(() => pvSvg(f), /no PV fields/);
});

test("framing plan: modules under the rafters; openings named, or numbered with a list where names collide", () => {
  const f = haus(), svg = frameSvg(f);
  // all modules come before the first rafter; the one after it is the legend's swatch
  const [under, over] = [svg.slice(0, svg.indexOf('<rect class="rafter"')), svg.slice(svg.indexOf('<rect class="rafter"'))];
  assert.equal(count(under, /<rect class="pv"/g), f.pv[0].modules.length);
  assert.equal(count(over, /<rect class="pv"/g), 1);
  assert.ok(svg.includes(">chimney dgkamin<") && !svg.includes(">Openings<"));
  const w = f.openings.find((o) => o.kind === "window");
  f.openings.push({ ...w, label: "roof window right beside it", v0: w.v0 + 100, v1: w.v1 + 100 });
  const crowded = frameSvg(f);
  assert.ok(crowded.includes(">Openings<") && crowded.includes(`>${f.openings.length}  roof window right beside it: `));
});
