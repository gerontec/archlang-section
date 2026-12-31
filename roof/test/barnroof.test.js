import { test } from "node:test";
import assert from "node:assert/strict";
import { planFrame, frameSvg, designReport } from "../src/index.js";

// a barn 7 x 10 m, 28 deg, overhang 1,50 at the verges and 1,00 at the eaves
const plan = (extra = "") => `plan "Barn" {
  units mm
  level 0 "Loft" height 1200 {
    wall id=w exterior thickness 200 { (100,100) (9900,100) (9900,6900) (100,6900) close }
    room id=r at (200,200) size 9600x6600 label "Loft" uses storage
    column id=p at (4920,3420) size 160x160
    roof polygon (-1500,-1000) (11500,-1000) (11500,8000) (-1500,8000) edges eave verge eave verge pitch 28 eaves 816
    ${extra}
  }
}`;
const cfg = (design = {}, o = {}) => ({ rafter: { width: 100, clear: 800 }, align: 5450, ...o,
  design: { snow: { sk: 3.91 }, g: 1, serviceClass: 2, ridgeMaterial: ["C24", "GL24c", "GL28c"], ...design } });
const code = (f, c) => f.notes.filter((n) => n.code === c);

test("ridge, pitch and roof window come from the plan", () => {
  const f = planFrame(plan("roof_window id=a at (3650,1900) width 780 length 1180 status new\n    roof_window id=b at (7250,1900) width 780 length 1180 status demolish"), cfg());
  assert.equal(f.axis, "x"); assert.equal(f.ridge, 3500); assert.equal(f.pitch, 28);
  assert.deepEqual(f.openings.map((o) => [o.label, o.side, o.status, o.fits]), [["roof window a", "N", "new", true]]);
  // the config comes first, also for a window at the same place
  const g = planFrame(plan("roof_window id=a at (3650,1900) width 780 length 1180"), cfg({}, { pitch: 30, roofWindows: [{ label: "mine", at: 3650, across: 1900, width: 660, length: 980 }] }));
  assert.equal(g.pitch, 30); assert.deepEqual(g.openings.map((o) => o.label), ["roof window mine"]);
});

test("a list of ridge materials: solid timber while it carries, glulam only then", () => {
  const f = planFrame(plan(), cfg());
  assert.equal(f.design.ridge.check.material, "C24"); assert.ok(f.design.ridge.section.h <= 280);
  // without the middle post the ridge beam spans 9,80 m
  const g = planFrame(plan(), cfg({ ridgeSupports: [100, 9900] }));
  assert.match(g.design.ridge.check.material, /^GL2[48]c$/); assert.ok(g.design.ridge.check.ok);
  assert.match(code(g, "N_RIDGE_MATERIAL")[0].message, /C24.*does not pass/);
  assert.throws(() => planFrame(plan(), cfg({ ridgeMaterial: ["C99"] })), /ridgeMaterial/);
});

test("wall plates carry the verge overhang as a cantilever", () => {
  const f = planFrame(plan(), cfg({ wallPlates: { spacing: 2500, width: 140 } })), p = f.design.plates[0];
  assert.deepEqual(p.supports.map((s) => s.v), [100, 2550, 5000, 7450, 9900]);
  const q = 1.35 * (p.G + p.section.b * p.section.h * 1e-6 * 4.2) + 1.5 * p.S;
  assert.ok(Math.abs(p.check.uls[1].Md - (q * 1.6 ** 2) / 2) < 0.01);
  assert.ok(p.check.ok && p.section.b >= 140);
  assert.equal(f.members.filter((m) => m.type === "plate").length, 2);
  assert.equal(planFrame(plan(), cfg()).members.filter((m) => m.type === "plate").length, 0);
});

test("eaves boarding: rows from the cover width, along the slope to the wall's face", () => {
  const f = planFrame(plan(), cfg({}, { eavesBoarding: { thickness: 21, cover: 149, profile: "NF" } })), b = f.boarding;
  assert.deepEqual(b.sides.map((s) => [s.side, s.overhang, s.rows, s.length]), [["N", 1000, 8, 13000], ["S", 1000, 8, 13000]]);
  assert.equal(b.metres, 208); assert.ok(b.check.ok);
  assert.equal(f.cutList.filter((r) => r.type === "eaves boards").reduce((t, r) => t + r.count, 0), 16);
  assert.match(frameSvg(f), /eaves boards 21 mm/); assert.match(designReport(f), /## Eaves boarding/);
});

test("rafters notched over the ridge beam: its post is shorter than with rafters hung beside it", () => {
  const des = (btlx) => planFrame(plan(), cfg({ posts: { plate: 1200 } }, { btlx })).design, h = (btlx) => des(btlx).posts.lines[0].height;
  const seat = h({ ridgeJoint: "birdsmouth", birdsmouth: { plate: 160 } });
  const { b, h: d } = des({ ridgeJoint: "birdsmouth", birdsmouth: { plate: 160 } }).ridge.section;   // the section picked, not the one asked for
  assert.ok(Math.abs(seat - (1200 + (3400 + 80 - b / 2) * Math.tan((28 * Math.PI) / 180) - d)) < 1);
  assert.ok(h(undefined) - seat > 100);
});
