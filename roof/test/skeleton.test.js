import { test } from "node:test";
import assert from "node:assert/strict";
import { roofSkeleton } from "../src/skeleton.js";
import { planPolygonRoof, polygonCutList, polygonRoofSvg } from "../src/hipped.js";
import { roofMesh } from "../src/mesh.js";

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
    design: { frame: "ridge", sk: 2.0, g: 1.0, posts: [[2500, 5000], [5000, 2500]] },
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

test("design with the plan: the ridge beam rests on the gable walls it crosses, the masonry below is checked", () => {
  const src = `plan "G" {
  units mm
  level 0 "EG" height 2700 {
    wall id=aw exterior thickness 400 material brick { (0,0) (10000,0) (10000,6000) (0,6000) close }
    room id=r at (0,0) size 10000x6000 label "Raum" uses living
  }
  level 1 "DG" height 2500 {
    wall id=aw exterior thickness 400 material brick { (0,0) (10000,0) (10000,6000) (0,6000) close }
    room id=d at (0,0) size 10000x6000 label "Dach" uses storage
  }
}`;
  const f = planPolygonRoof(src, { polygonRoof: {
    level: 1, outline: [[-500, -500], [10500, -500], [10500, 6500], [-500, 6500]],
    edges: ["eave", "gable", "eave", "gable"], pitch: 45, eaves: 800, design: { frame: "ridge", sk: 2.0 },
  } });
  const d = f.design;
  // the ridge, 11 m from gable edge to gable edge, rests on the two gable walls 0.5 m in: one span of 10 m
  assert.deepEqual(d.ridgeBeams[0].spans, [0.5, 10.5]);
  assert.deepEqual(d.supports.map((q) => [q.on, q.at.x, q.below.map((b) => b.wall)]), [
    ["wall", 0, ["aw 400 exterior", "aw 400 exterior"]],
    ["wall", 10000, ["aw 400 exterior", "aw 400 exterior"]],
  ]);
  assert.ok(d.supports.every((q) => q.bearing > 0 && !q.warning));
  assert.ok(d.wallPlate.Ed > 0);
});

test("polygon roof: an opening cuts the rafters, headers carry them onto the trimmers; the largest point loads are listed", () => {
  const f = planPolygonRoof(null, { polygonRoof: {
    level: 1, outline: [[0, 0], [10000, 0], [10000, 6000], [0, 6000]],
    edges: ["eave", "gable", "eave", "gable"], pitch: 45, eaves: 800,
    openings: [{ label: "Kamin", kind: "chimney", at: [4600, 1200], size: [900, 600] }],
    design: { frame: "ridge", sk: 2.0 },
  } });
  const hd = f.members.filter((m) => m.kind === "header");
  assert.equal(hd.length, 2);
  assert.ok(f.members.some((m) => m.kind === "rafter, cut" && m.top === "header"));
  assert.ok(f.members.some((m) => m.kind === "rafter, cut" && m.bottom === "header"));
  assert.equal(f.members.filter((m) => m.trimmer).length, 2);
  const d = f.design;
  assert.equal(d.headers.length, 2);
  assert.equal(d.trimmers.length, 2);
  assert.deepEqual(d.fails, []);
  assert.equal(d.maxPoints.length, 2); // a plain ridge on two ends
  assert.ok(d.maxPoints[0].Ed >= d.maxPoints[1].Ed);
});

test('polygon roof edges "auto": the simplest roof form', () => {
  const rect = planPolygonRoof(null, { polygonRoof: { outline: [[0, 0], [12000, 0], [12000, 8000], [0, 8000]], edges: "auto", pitch: 45, eaves: 800 } });
  // a gable roof, its gables on the short sides
  assert.deepEqual(rect.edges.map((e) => e.kind), ["eave", "gable", "eave", "gable"]);
  assert.ok(rect.notes.some((n) => n.code === "I_EDGES_AUTO"));
  const l = planPolygonRoof(null, { polygonRoof: {
    outline: [[-500, 4550], [14650, 4550], [14650, 11575], [9000, 11575], [9000, 17150], [-500, 17150]], pitch: 45, eaves: 800 } });
  // the L: a cross gable, gables at the two wings' ends (no edges given = "auto")
  assert.deepEqual(l.edges.map((e) => e.kind), ["eave", "gable", "eave", "eave", "gable", "eave"]);
});

const KOE = { outline: [[-500, 4550], [14650, 4550], [14650, 11575], [9000, 11575], [9000, 17150], [-500, 17150]], edges: ["eave", "gable", "eave", "eave", "gable", "eave"], eaves: 800 };
const LEVEL = { rise: 4750, run: 3512.5 }; // the main block's slope that brings its ridge to the wing's

/** Every edge of a closed solid is used once in each direction; returns its volume (m3). */
function closedVolume(m) {
  const e = new Map();
  let v = 0;
  for (const t of m.triangles) {
    for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) e.set(`${a},${b}`, (e.get(`${a},${b}`) ?? 0) + 1);
    const [a, b, c] = t.map((i) => { const [x, y, z] = m.positions[i]; return [x / 1000, z / 1000, y / 1000]; });
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  for (const [k, n] of e) { assert.equal(n, 1, k); assert.equal(e.get(k.split(",").reverse().join(",")), 1, `open edge ${k}`); }
  return v;
}

test("a pitch per eave: both ridges at one height meet in a point, no hip between them", () => {
  const f = planPolygonRoof("", { polygonRoof: { ...KOE, pitch: [LEVEL, null, LEVEL, 45, null, 45] } });
  const l = f.lines.map((q) => `${q.kind} ${[q.a, q.b].map((p) => `${Math.round(p.x)},${Math.round(p.y)},${p.z}`).sort().join(" ")}`).sort();
  assert.deepEqual(l, [
    "hip -500,4550,800 4250,8063,5550", "ridge 14650,8063,5550 4250,8063,5550",
    "ridge 4250,17150,5550 4250,8063,5550", "valley 4250,8063,5550 9000,11575,800",
  ]);
  assert.deepEqual(f.pitch, [53.52, null, 53.52, 45, null, 45]);
  // each rafter has its own face's slope
  for (const m of f.members.filter((q) => q.face !== undefined && q.kind !== "header")) assert.ok(Math.abs(m.length - m.planLength / Math.cos((m.pitch * Math.PI) / 180)) < 1.5);
});

test("a pitch per eave: the same pitch everywhere gives the roof of one pitch", () => {
  for (const p of [30, 45]) {
    const one = planPolygonRoof("", { polygonRoof: { ...KOE, pitch: p } }), per = planPolygonRoof("", { polygonRoof: { ...KOE, pitch: KOE.edges.map((k) => (k === "eave" ? p : null)) } });
    assert.deepEqual(per.lines, one.lines);
    assert.equal(per.members.length, one.members.length);
  }
});

const SHAPES = [
  [[0, 0], [10000, 0], [10000, 6000], [0, 6000]],
  [[0, 0], [10000, 0], [10000, 5000], [5000, 5000], [5000, 10000], [0, 10000]],
  [[0, 0], [12000, 0], [12000, 5000], [8000, 5000], [8000, 9000], [4000, 9000], [4000, 5000], [0, 5000]],
  [[0, 0], [15000, 0], [15000, 10000], [10000, 10000], [10000, 4000], [5000, 4000], [5000, 9000], [0, 9000]],
];

test("one pitch for the eaves along x, another along y: the one-pitch roof of the outline stretched in y", () => {
  // stretching the plan in y by k flattens only the faces that fall along y: tan p_y = tan p_x / k
  for (const s of SHAPES) for (const k of [0.6, 0.8, 1.3, 1.7]) {
    const kinds = s.map(() => "eave"), base = roofSkeleton(ring(s), kinds);
    const st = roofSkeleton(ring(s.map(([x, y]) => [x, y * k])), kinds, s.map(([, y], i) => (y === s[(i + 1) % s.length][1] ? k : 1)));
    const flat = (ls, f) => ls.map((l) => [l.kind, ...[l.a, l.b].map((p) => [Math.round(p.x), Math.round(p.y * f), Math.round(p.run)].join()).sort()].join(" ")).sort();
    assert.deepEqual(flat(st.lines, 1), flat(base.lines, k), `${JSON.stringify(s)} x ${k}`);
  }
});

test("any mix of pitches: a closed roof whose faces lie in their planes, or a refusal", () => {
  let ok = 0;
  for (const s of SHAPES) for (let k = 0; k < 5; k++) {
    const pitch = s.map((_, i) => 30 + ((i * 7 + k * 11) % 5) * 6);
    let f;
    try { f = planPolygonRoof("", { polygonRoof: { outline: s, edges: s.map(() => "eave"), pitch, eaves: 0 } }); } catch (e) { assert.match(e.message, /not supported/); continue; }
    ok++;
    for (const q of f.faces) {
      const a = s[q.eave], b = s[(q.eave + 1) % s.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (const p of q.poly) {
        const d = Math.abs((p.x - a[0]) * (b[1] - a[1]) - (p.y - a[1]) * (b[0] - a[0])) / L;
        assert.ok(Math.abs(p.z - d * Math.tan((pitch[q.eave] * Math.PI) / 180)) < 2, "the point lies in its face's plane");
      }
    }
    assert.ok(closedVolume(roofMesh(f)) > 0);
  }
  assert.equal(ok, 4 * 5);
});

test("mesh: the roof is one closed solid, its volume the plan area times the thickness", () => {
  for (const pitch of [45, [LEVEL, null, LEVEL, 45, null, 45]]) {
    const m = roofMesh(planPolygonRoof("", { polygonRoof: { ...KOE, pitch } }), { thickness: 200 });
    assert.ok(Math.abs(closedVolume(m) - 159.39 * 0.2) < 0.02, String(closedVolume(m)));
  }
});

test("design with a pitch per eave: snow and dead load per face", () => {
  const f = planPolygonRoof("", { polygonRoof: { ...KOE, pitch: [LEVEL, null, LEVEL, 45, null, 45], design: { frame: "ridge", sk: 3.91, g: 1 } } });
  const d = f.design;
  assert.deepEqual(d.byPitch.map((p) => [p.pitch, p.mu1]), [[45, 0.4], [53.52, 0.17]]);
  assert.ok(Math.abs(d.byPitch.reduce((s, p) => s + p.areaPlan, 0) - 159.39) < 0.02);
  assert.equal(d.totals.S, Math.round(d.byPitch.reduce((s, p) => s + p.areaPlan * 3.91 * (0.8 * (60 - p.pitch)) / 30, 0)));
  assert.equal(d.unplaced, 0);
});

test("a pitch list of the wrong length, or without the edges, is refused", () => {
  assert.throws(() => planPolygonRoof("", { polygonRoof: { ...KOE, pitch: [45, 45] } }), /one entry per outline edge/);
  assert.throws(() => planPolygonRoof("", { polygonRoof: { ...KOE, edges: "auto", pitch: Array(6).fill(45) } }), /edges as a list/);
  assert.throws(() => planPolygonRoof("", { polygonRoof: { ...KOE, pitch: Array(6).fill(null) } }), /is an eave and needs a pitch/);
});

test("T: the shoulders' faces meet over the wing without overlapping, and without a line between them", () => {
  const r = roofSkeleton(ring(SHAPES[2]), Array(8).fill("eave"));
  const area = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2e6;
  assert.ok(Math.abs(r.faces.reduce((s, f) => s + area(f.poly), 0) - 76) < 1e-3);
  assert.equal(r.lines.filter((l) => l.kind === "valley").length, 2);
  assert.ok(!r.lines.some((l) => Math.abs(l.a.x - l.b.x) < 1 && l.kind !== "ridge"));
});

test("the largest point loads: two ridges that end on one post are one point; labelled in kN on the plan", () => {
  const f = planPolygonRoof("", { polygonRoof: { ...KOE, pitch: [LEVEL, null, LEVEL, 45, null, 45], design: { frame: "ridge", sk: 3.91, g: 1 } } });
  const d = f.design, at = d.supports.filter((q) => q.at.x === 4250 && Math.abs(q.at.y - 8063) < 2);
  assert.equal(at.length, 2);
  assert.equal(d.maxPoints[0].under, "F2 + F4");
  assert.ok(Math.abs(d.maxPoints[0].Ed - at[0].Ed - at[1].Ed) < 0.02);
  assert.equal(d.maxPoints[0].z, 5550);
  const svg = polygonRoofSvg(f);
  for (const q of d.maxPoints) assert.ok(svg.includes(`>${q.under}: ${q.Ed.toFixed(1).replace(".", ",")} kN<`), q.under);
});

test('ridges "level": the tool finds the slope that brings the lower ridge up', () => {
  const by = planPolygonRoof("", { polygonRoof: { ...KOE, pitch: 45, ridges: "level" } });
  const hand = planPolygonRoof("", { polygonRoof: { ...KOE, pitch: [LEVEL, null, LEVEL, 45, null, 45] } });
  assert.deepEqual(by.lines, hand.lines);
  assert.deepEqual(by.pitch, hand.pitch);
  assert.match(by.notes.find((n) => n.code === "I_RIDGES_LEVEL").message, /all at 5550 mm; the pitch of edge 0: 45 -> 53.52, 2: 45 -> 53.52/);
  const one = planPolygonRoof("", { polygonRoof: { outline: [[0, 0], [10000, 0], [10000, 6000], [0, 6000]], edges: ["eave", "gable", "eave", "gable"], pitch: 30, eaves: 0, ridges: "level" } });
  assert.deepEqual(one.pitch, [30, null, 30, null]);
  // auto edges on a T: every ridge at one height
  const t = planPolygonRoof("", { polygonRoof: { outline: SHAPES[2], pitch: 35, eaves: 0, ridges: "level" } });
  const z = t.lines.filter((l) => l.kind === "ridge").flatMap((l) => [l.a.z, l.b.z]);
  assert.equal(z.length, 4, "the main ridge once, the wing's once");
  assert.ok(Math.max(...z) - Math.min(...z) <= 1, z.join());
  assert.throws(() => planPolygonRoof("", { polygonRoof: { ...KOE, pitch: 45, ridges: "high" } }), /only "level"/);
});

test('edges "auto" with ridges "level": the form is weighed with its ridges at one height', () => {
  const { edges, ...rest } = KOE;
  const f = planPolygonRoof("", { polygonRoof: { ...rest, pitch: 45, ridges: "level", edges: "auto" } });
  assert.deepEqual(f.edges.map((e) => e.kind), edges);
  assert.match(f.notes.find((n) => n.code === "I_EDGES_AUTO").message, /1 hip\(s\), 1 valley\(s\), 2 ridge\(s\)/);
});
