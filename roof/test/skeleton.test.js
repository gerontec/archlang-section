import { test } from "node:test";
import assert from "node:assert/strict";
import { roofSkeleton } from "../src/skeleton.js";
import { planPolygonRoof, polygonCutList } from "../src/hipped.js";

const ring = (pts) => pts.map(([x, y]) => ({ x, y }));
const lines = (r) => r.lines.map((l) => `${l.kind} ${l.a.x},${l.a.y},${l.a.run} ${l.b.x},${l.b.y},${l.b.run}`).sort();

test("hip roof on a 10 x 6 m rectangle: a 4 m ridge at half the depth, four hips", () => {
  const r = roofSkeleton(ring([[0, 0], [10000, 0], [10000, 6000], [0, 6000]]), ["eave", "eave", "eave", "eave"]);
  assert.deepEqual(lines(r), [
    "hip 0,0,0 3000,3000,3000", "hip 7000,3000,3000 10000,0,0",
    "hip 3000,3000,3000 0,6000,0", "hip 7000,3000,3000 10000,6000,0", "ridge 3000,3000,3000 7000,3000,3000",
  ].sort());
  assert.equal(r.faces.length, 4);
});

test("gable roof: the ridge from gable to gable, a triangle under each gable", () => {
  const r = roofSkeleton(ring([[0, 0], [10000, 0], [10000, 6000], [0, 6000]]), ["eave", "gable", "eave", "gable"]);
  assert.deepEqual(lines(r), ["ridge 0,3000,3000 10000,3000,3000"]);
  assert.deepEqual(r.gables.map((g) => g.poly.map((p) => p.run)), [[0, 3000, 0], [0, 3000, 0]]);
});

test("L with hips all round: one valley from the inner corner, two ridges", () => {
  const r = roofSkeleton(ring([[0, 0], [10000, 0], [10000, 5000], [5000, 5000], [5000, 10000], [0, 10000]]), Array(6).fill("eave"));
  const v = r.lines.filter((l) => l.kind === "valley");
  assert.equal(v.length, 1);
  assert.deepEqual([v[0].a, v[0].b].map((p) => [p.x, p.y, p.run]).sort(), [[2500, 2500, 2500], [5000, 5000, 0]]);
  assert.equal(r.lines.filter((l) => l.kind === "ridge").length, 2);
  assert.equal(r.lines.filter((l) => l.kind === "hip").length, 5);
});

test("Koetschach 135: the survey's roof lines (ridge ends 4,0 m off the east wall, valley to the inner corner)", () => {
  const r = roofSkeleton(ring([[-500, 4550], [14650, 4550], [14650, 11575], [9000, 11575], [9000, 17150], [-500, 17150]]),
    ["eave", "gable", "eave", "eave", "gable", "eave"]);
  assert.deepEqual(lines(r), [
    "hip -500,4550,0 4250,9300,4750", "hip 4250,9300,4750 5487.5,8062.5,3512.5",
    "ridge 4250,9300,4750 4250,17150,4750", "ridge 5487.5,8062.5,3512.5 14650,8062.5,3512.5",
    "valley 5487.5,8062.5,3512.5 9000,11575,0",
  ]);
});

test("not orthogonal: refused", () => {
  assert.throws(() => roofSkeleton(ring([[0, 0], [10000, 0], [8000, 6000], [0, 6000]]), Array(4).fill("eave")), /not along x or y/);
});

test("frame: rafters, jacks and the hip, valley and ridge members, lengths along the slope", () => {
  const f = planPolygonRoof("", { polygonRoof: {
    outline: [[0, 0], [10000, 0], [10000, 5000], [5000, 5000], [5000, 10000], [0, 10000]],
    edges: Array(6).fill("eave"), pitch: 45, eaves: 800,
  } });
  const k = (kind) => f.members.filter((m) => m.kind === kind);
  assert.equal(k("ridge beam").length, 2);
  assert.equal(k("valley rafter").length, 1);
  // the valley: 3536 mm in plan, 2500 mm rise
  assert.equal(k("valley rafter")[0].length, Math.round(Math.hypot(2500 * Math.SQRT2, 2500)));
  // every rafter's length is its run over cos 45
  for (const m of f.members.filter((m) => m.width === 100)) assert.ok(Math.abs(m.length - m.planLength * Math.SQRT2) < 1.5);
  assert.ok(k("valley jack").length > 0 && k("hip jack").length > 0);
  assert.ok(f.members.every((m) => m.length >= 300));
  assert.ok(polygonCutList(f).length > 0);
});

test("design: roof loads from the snow and the dead load, every reaction placed, sections that pass", () => {
  const f = planPolygonRoof("", { polygonRoof: {
    outline: [[0, 0], [10000, 0], [10000, 5000], [5000, 5000], [5000, 10000], [0, 10000]],
    edges: Array(6).fill("eave"), pitch: 45, eaves: 800,
    design: { sk: 2.0, g: 1.0, posts: [[2500, 5000], [5000, 2500]] },
  } });
  const d = f.design;
  // 75 m2 in plan; snow mu1 0.4 at 45 deg: S = 0.4 * 2.0 * 75 = 60 kN; G = 1.0 * 75 / cos 45 = 106 kN
  assert.equal(d.areaPlan, 75);
  assert.equal(d.totals.S, 60);
  assert.equal(d.totals.G, Math.round(75 * Math.SQRT2));
  assert.equal(d.unplaced, 0);
  assert.deepEqual(d.fails, []);
  assert.ok(d.rafters.eta <= 1 && [...d.hipsValleys, ...d.ridgeBeams].every((x) => x.eta <= 1));
  // the sections chosen are the members' in the cut list
  assert.ok(f.members.filter((m) => m.kind === "rafter").every((m) => m.depth === d.rafters.section.h));
  assert.ok(f.notes.some((n) => n.code === "I_DESIGN") && !f.notes.some((n) => n.code === "W_NO_DESIGN"));
});
