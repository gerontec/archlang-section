import { test } from "node:test";
import assert from "node:assert/strict";
import { planPolygonRoof, polygonCutList, polygonRoofSvg } from "../src/hipped.js";

const RECT = { level: 1, outline: [[-500, -500], [10500, -500], [10500, 8500], [-500, 8500]], edges: ["eave", "gable", "eave", "gable"], pitch: 45, eaves: 800 };
const src = (attic = "", below = "") => `plan "t" {
  units mm
  level 0 "EG" height 2800 {
    wall id=aw exterior thickness 400 material brick { (0,0) (10000,0) (10000,8000) (0,8000) close }
    room id=r at (0,0) size 10000x8000 label "Raum" uses living
    ${below}
  }
  level 1 "DG" height 2500 {
    wall id=aw exterior thickness 400 material brick { (0,0) (10000,0) (10000,8000) (0,8000) close }
    room id=d at (0,0) size 10000x8000 label "Dach" uses storage
    ${attic}
  }
}`;
const run = (s, design = {}, more = {}) => planPolygonRoof(s, { polygonRoof: { ...RECT, ...more, design: { sk: 2.0, frame: "simple", ...design } } });
const kinds = (f, k) => f.members.filter((m) => m.kind === k);

test("simple frame: no ridge beam, a purlin in each face on the gables and posts, in solid timber", () => {
  const f = run(src()), d = f.design;
  assert.equal(kinds(f, "ridge beam").length, 0);
  assert.equal(kinds(f, "purlin").length, 2);
  assert.ok(kinds(f, "post").length >= 6 && kinds(f, "collar tie").length > 0 && kinds(f, "strut").length > 0);
  for (const p of d.purlins) {
    assert.equal(p.material, "C24");
    assert.ok(p.maxSpan <= 3 && p.eta <= 1 && p.section.h <= 260);
    assert.equal(p.supports.filter((q) => q.on === "wall").length, 2);
  }
  assert.deepEqual(d.fails, []);
  // the glulam frame puts far more on its largest point
  const old = run(src(), { frame: "ridge" }).design;
  assert.equal(old.ridgeBeams.length, 1);
  assert.ok(d.maxPoints[0].Ed < 0.6 * old.maxPoints[0].Ed);
  assert.ok(polygonCutList(f).some((r) => r.kind === "purlin"));
  assert.match(polygonRoofSvg(f), />P1</);
});

test("simple frame: the loads put on equal the loads carried", () => {
  const f = run(src()), d = f.design, e = 0.78;
  const plan = kinds(f, "rafter").reduce((s, m) => s + m.planLength / 1000, 0) * e;
  assert.ok(Math.abs(d.carried.S - plan * 0.4 * 2.0) < 0.1, `S ${d.carried.S}`);
  const own = kinds(f, "purlin").reduce((s, m) => s + (m.planLength * m.width * m.depth) / 1e9, 0) * 4.2;
  assert.ok(Math.abs(d.carried.G - (plan / Math.cos(Math.PI / 4) + own)) < 0.2, `G ${d.carried.G}`);
});

test("simple frame: purlins in the attic partitions, a post on the bearing wall below, none in the stair or a door", () => {
  const f = run(src(`wall id=k partition thickness 150 { (200, 2200) (9800, 2200) }
    room id=x polygon (200,2200) (9800,2200) (9800,7800) (200,7800) label "Zi" uses bedroom
    door at (3600, 2200) width 900 wall k swing into x`,
  `wall id=mw partition thickness 300 material brick { (6000, 200) (6000, 7800) }`)), d = f.design;
  const p = d.purlins.find((q) => q.from === "plan partition");
  assert.equal(p.run, 2700); // 2200 + 500 overhang
  assert.ok(d.posts.some((q) => q.at.x === 6000 && q.stands === "wall"));
  assert.ok(d.posts.every((q) => !(q.at.y === 2200 && q.at.x > 3150 && q.at.x < 4050)));
});

test("simple frame: hips and valleys rest on posts, no post pulls up", () => {
  const f = planPolygonRoof(null, { polygonRoof: { outline: [[-500, 4550], [14650, 4550], [14650, 11575], [9000, 11575], [9000, 17150], [-500, 17150]],
    edges: ["eave", "gable", "eave", "eave", "gable", "eave"], pitch: 45, eaves: 800, ridges: "level", design: { sk: 3.91, frame: "simple" } } });
  const d = f.design;
  assert.equal(d.hipsValleys.length, 2);
  assert.ok(d.supports.every((q) => q.Ed > 0));
  // the valley, reckoned as reaching out free past its post, lifts its foot a little: said, not hidden
  assert.ok(d.feet.every((q) => q.Ed > -5));
  assert.equal(f.notes.some((n) => n.code === "I_FOOT_LIFTS"), d.feet.some((q) => q.Ed < 0));
  assert.equal(d.unplaced, 0);
  assert.deepEqual(d.fails, []);
});

test("simple frame: wrong settings are refused", () => {
  assert.throws(() => run(src(), { frame: "alt" }), /"ridge".*"simple"/);
  assert.throws(() => run(src(), { postSpacing: 100 }), /postSpacing/);
  assert.throws(() => run(src(), { purlinAt: 2 }), /purlinAt/);
});
