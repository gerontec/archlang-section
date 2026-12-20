import { test } from "node:test";
import assert from "node:assert/strict";
import { planFrame, facadeSvg, pvSvg, pvCsv } from "../src/index.js";

const wall = "wall exterior thickness 300 { (150,150) (19850,150) (19850,9850) (150,9850) close }";
const src = (o = {}) => `plan "T" {
  units mm
  # @roof eaves=6000 ridge=8900 overhang=400 t=300
  # @ground -600
  ${o.ground ?? ""}
  level -1 "Cellar" height 2400 {
    ${wall}
    room id=c at (150,150) size 19700x9700 label "Cellar" uses storage
  }
  level 0 "Ground floor" height 2800 {
    ${wall}
    room id=g at (150,150) size 19700x9700 label "Room" uses living
    window at (19850, 5000) width 1500 wall exterior sill 900 head 2300
    door at (19850, 8000) width 1000 wall exterior
    ${o.more ?? ""}
  }
  level 1 "Attic" height 2500 {
    ${wall}
    room id=a at (150,150) size 19700x9700 label "Attic" uses living
    roof polygon (-400,-400) (20400,-400) (20400,10400) (-400,10400)
  }
}`;
const run = (facadePv, o) => planFrame(src(o), { ridge: { axis: "x", at: 5000 }, pitch: 30, facadePv });
const check = (f) => {
  const length = f.vertical ? 10000 : 20000;
  const hit = (a, b, g) => a.h0 < b.h1 + g - 0.01 && a.h1 > b.h0 - g + 0.01 && a.z0 < b.z1 + g - 0.01 && a.z1 > b.z0 - g + 0.01;
  f.modules.forEach((m, i) => {
    for (const n of f.modules.slice(i + 1)) assert.ok(!hit(m, n, f.gap), `modules ${m.row}.${m.col} and ${n.row}.${n.col}`);
    for (const o of f.storeys.flatMap((s) => s.openings)) assert.ok(!hit(m, o, f.margins.opening), `module ${m.row}.${m.col} over ${o.id}`);
    assert.ok(m.z0 >= f.ground + f.margins.ground - 0.01 && m.h0 >= f.margins.edge - 0.01 && m.h1 <= length - f.margins.edge + 0.01);
    // under the roof: its underside is 300 square to the slope below the top, the margin 200 more
    for (const h of f.gable ? [m.h0, m.h1] : [f.face]) assert.ok(m.z1 <= 8900 - Math.abs(h - 5000) * Math.tan(Math.PI / 6) - 500 / Math.cos(Math.PI / 6) + 0.01, "under the roof");
  });
};

test("a gable facade: dimensions from the plan, modules clear of openings, edges, ground, roof and each other", () => {
  const f = run({ side: "E" }).facadePv[0];
  assert.equal(f.face, 20000);
  assert.deepEqual(f.storeys.map((s) => [s.level, s.z0]), [[-1, -2400], [0, 0], [1, 2800]]);
  assert.deepEqual(f.storeys[1].openings.map((o) => [o.kind, o.h0, o.h1, o.z0]), [["window", 4250, 5750, 900], ["door", 7500, 8500, 0]]);
  assert.equal(f.ground, -600);
  assert.ok(f.count > 10);
  check(f);
});

test("the search: both orientations take at least as many as either alone, smaller margins no fewer", () => {
  const n = (o) => { const f = run({ side: "E", ...o }).facadePv[0]; check(f); return f.count; };
  const both = n({});
  assert.ok(both >= n({ orientation: "landscape" }) && both >= n({ orientation: "portrait" }));
  assert.ok(n({ margins: { opening: 50 } }) >= both);
});

test("the blank gable opposite takes more; an eaves facade is a rectangle; a balcony keeps its wall free", () => {
  const e = run({ side: "E" }).facadePv[0], w = run({ side: "W" }).facadePv[0], s = run({ side: "S" }).facadePv[0];
  check(w); check(s);
  assert.ok(w.count > e.count);
  assert.equal(s.gable, false);
  assert.ok(Math.abs(s.roofLine[0][1] - s.roofLine[1][1]) < 1e-6);
  const b = run({ side: "S" }, { more: 'outdoor id=b balcony at (6000,10000) size 4000x1200 label "Balcony" rail left, right, bottom' }).facadePv[0];
  check(b);
  assert.ok(b.count < s.count);
});

test("the ground of one side, a config override, and missing heights", () => {
  assert.equal(run({ side: "E" }, { ground: "# @ground -200 side=E" }).facadePv[0].ground, -200);
  assert.equal(run({ side: "W" }, { ground: "# @ground -200 side=E" }).facadePv[0].ground, -600);
  assert.equal(run({ side: "E", ground: 0 }).facadePv[0].ground, 0);
  const bare = src().replace(/^\s*# @.*$/gm, "");
  assert.throws(() => planFrame(bare, { ridge: { axis: "x", at: 5000 }, pitch: 30, facadePv: { side: "E" } }), /facadePv.ridgeTop/);
  assert.throws(() => run({ side: "up" }), /facadePv.side/);
});

test("elevation, plan and list show every module", () => {
  const fr = run([{ side: "E" }, { side: "W" }]), [e, w] = fr.facadePv;
  for (const f of [e, w]) {
    const svg = facadeSvg(f);
    assert.equal([...svg.matchAll(/class="module"/g)].length, f.count);
    assert.ok(!/NaN|undefined|Infinity/.test(svg));
  }
  assert.ok(pvSvg(fr).includes(`${e.count + w.count} modules`));
  assert.equal(pvCsv(fr).trim().split("\n").length, 1 + e.count + w.count);
});
