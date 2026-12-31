import { test } from "node:test";
import assert from "node:assert/strict";
import { planPolygonRoof } from "../src/hipped.js";

const barn = (roof, gates, below = "") => `plan "barn" {
  units mm
  level 0 "EG" height 3700 {
    wall id=aw exterior thickness 200 { (100,100) (15900,100) (15900,7900) (100,7900) close }
    room id=t at (200,200) size 15600x7600 label "Barn" uses storage
    ${gates}
    ${roof}
  }
}`;
const OUTLINE = "roof polygon (-800,-800) (16800,-800) (16800,8800) (-800,8800)";
const ROOF = `${OUTLINE} edges eave verge eave verge pitch 20 eaves 3400`;
const LONG = (y = 4000, w = 3500) => `door barn id=g1 at (100,${y}) width ${w} wall aw head 3500
    door barn id=g2 at (15900,${y}) width ${w} wall aw head 3500`;
const run = (src, design = {}, more = {}) => planPolygonRoof(src, { polygonRoof: { ...more, design: { sk: 3.9, postSpacing: 4000, ...design } } });
const codes = (f) => f.notes.map((n) => n.code);
const inWay = (f, y0, y1) => f.design.posts.filter((p) => p.at.y + p.section.b / 2 > y0 && p.at.y - p.section.b / 2 < y1);

test("the plan's roof gives pitch, gables and eaves; the config comes first and a difference is named", () => {
  const f = run(barn(ROOF, ""));
  assert.equal(f.pitch, 20);
  assert.equal(f.eaves, 3400);
  assert.deepEqual(f.edges.map((e) => e.kind), ["eave", "gable", "eave", "gable"]);
  assert.ok(codes(f).includes("I_ROOF_PLAN") && !codes(f).includes("I_EDGES_AUTO"));
  const g = run(barn(ROOF, ""), {}, { pitch: 25, eaves: 3000 });
  assert.equal(g.pitch, 25);
  assert.equal(g.eaves, 3000);
  assert.ok(codes(g).includes("W_ROOF_PLAN"));
});

test("a ridge roof with an overhang: eaves measured at the outline, not at the wall; different pitches per side", () => {
  const f = run(barn("roof overhang 800 ridge x pitch 20 eaves 3700", ""));
  assert.equal(f.pitch, 20);
  assert.equal(f.eaves, Math.round(3700 - 800 * Math.tan(Math.PI / 9)));
  const g = run(barn(`${OUTLINE} ridge x pitch 20 eaves 3400 up pitch 30`, ""));
  assert.deepEqual(g.pitch, [30, null, 20, null]);
});

test("a single slope is refused with a reason; an outline alone changes nothing", () => {
  assert.throws(() => run(barn(`${OUTLINE} rise up pitch 10`, "")), /pitch/);
  assert.ok(codes(run(barn(`${OUTLINE} rise up pitch 10`, ""), {}, { pitch: 20 })).includes("W_ROOF_PLAN"));
  assert.ok(!codes(run(barn(OUTLINE, ""), {}, { pitch: 20, eaves: 3400 })).some((c) => c.endsWith("ROOF_PLAN")));
});

test("a drive-through along the ridge: purlins and posts beside it, clear width and height kept", () => {
  const f = run(barn(ROOF, LONG())), d = f.design;
  assert.equal(d.posts.length, 6);
  assert.equal(inWay(f, 2250, 5750).length, 0);
  assert.deepEqual([...new Set(d.posts.map((p) => p.at.y))].sort(), [2150, 5850]);
  assert.ok(d.passages[0].width === 3500 && d.passages[0].clear > 3500 && !d.passages[0].blocked);
  assert.ok(d.posts.every((p) => p.stands === "ground") && d.ties.count > 0);
  for (const s of f.members.filter((m) => m.kind === "strut")) assert.ok([s.a.y, s.b.y].every((y) => y < 2250 || y > 5750));
});

test("a drive-through off the middle: both purlins as far off the ridge, so the collar ties stay", () => {
  const f = run(barn(ROOF, LONG(4300, 3000)));  // 2800 to 5800, the ridge at 4000
  assert.equal(inWay(f, 2800, 5800).length, 0);
  assert.ok(f.design.ties.count > 0);
});

test("a drive-through across the ridge: a post either side of it, none in it", () => {
  const f = run(barn(ROOF, `door barn id=g1 at (8000,100) width 3500 wall aw head 3400
    door barn id=g2 at (8000,7900) width 3500 wall aw head 3400`)), d = f.design;
  assert.equal(d.posts.filter((p) => p.at.x > 6250 - 60 && p.at.x < 9750 + 60).length, 0);
  assert.ok(d.posts.some((p) => p.at.x === 6150) && d.posts.some((p) => p.at.x === 9850));
});

test("a drive-through that cannot be kept is named: too low, or purlinAt over it; narrow doors are none", () => {
  assert.match(run(barn(ROOF.replace("3400", "2400"), LONG())).notes.find((n) => n.code === "W_PASSAGE").message, /less than the gates' 3500/);
  assert.match(run(barn(ROOF, LONG()), { purlinAt: 0.8 }).notes.find((n) => n.code === "W_PASSAGE").message, /purlinAt/);
  assert.equal(run(barn(ROOF, LONG(4000, 1200))).design.passages.length, 0);
});

test("given sections are checked, not picked, and still leave the drive-through clear", () => {
  const f = run(barn(ROOF, LONG()), { purlinSize: [300, 390], postSize: 240 }), d = f.design;
  assert.deepEqual(d.purlins.map((p) => p.section), [{ b: 300, h: 390 }, { b: 300, h: 390 }]);
  assert.ok(d.posts.every((p) => p.section.b === 240 && p.eta < 1));
  assert.equal(inWay(f, 2250, 5750).length, 0);
  assert.deepEqual([...new Set(d.posts.map((p) => p.at.y))].sort(), [2100, 5900]);
  assert.deepEqual(run(barn(ROOF, LONG()), { postSize: 80 }).design.fails.length, 6);
});
