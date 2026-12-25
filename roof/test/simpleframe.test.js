import { test } from "node:test";
import assert from "node:assert/strict";
import { wallEdges } from "../src/walls.js";
import { deltaCsv } from "../src/delta.js";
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
  assert.equal(d.purlins.length, 2);
  assert.equal(kinds(f, "purlin").length, 4); // 11 m each: two pieces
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
  assert.match(polygonRoofSvg(f), />P1\.1</);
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

test("simple frame: every rafter pair has a collar tie, and the pull balances the ridge", () => {
  const f = run(src()), d = f.design;
  assert.equal(d.ties.count, kinds(f, "rafter").length / 2);
  for (const t of kinds(f, "collar tie")) { assert.equal(t.a.z, t.b.z); assert.ok(Math.abs(t.a.x - t.b.x) < 0.2); }
  assert.ok(d.ties.Ed > 0 && d.ties.eta < 1);
  assert.ok(d.rafters.section.h <= 160, JSON.stringify(d.rafters));
});

test("simple frame: a purlin longer than the timber is spliced on a support, each piece on two or more", () => {
  const d = run(src()).design;
  for (const p of d.purlins) {
    assert.equal(p.splices.length, 1);
    assert.ok(p.supports.some((q) => q.at === p.splices[0]));
    assert.ok(Math.max(p.splices[0], 11 - p.splices[0]) <= 8);
  }
  assert.ok(run(src(), { stockLength: 12000 }).design.purlins.every((p) => !p.splices.length));
});

test("simple frame: headers and trimmers are doubled and stay clear of the chimney; floor beams run with the rafters", () => {
  const op = { x0: 4600, y0: 700, x1: 5500, y1: 1300 };
  const f = run(src(), {}, { openings: [{ label: "Kamin", kind: "chimney", at: [op.x0, op.y0], size: [900, 600] }] });
  assert.ok(f.design.headers.length >= 1 && f.design.headers.every((h) => h.section.b >= 200));
  assert.ok(f.design.trimmers.length === 2 && f.design.trimmers.every((t) => t.section.b >= 200));
  for (const m of f.members.filter((q) => q.kind === "header" || q.trimmer)) {
    const along = m.a.y === m.b.y, w = m.width / 2; // plan box of the timber
    const box = along ? [Math.min(m.a.x, m.b.x), m.a.y - w, Math.max(m.a.x, m.b.x), m.a.y + w] : [m.a.x - w, Math.min(m.a.y, m.b.y), m.a.x + w, Math.max(m.a.y, m.b.y)];
    assert.ok(box[2] <= op.x0 + 1 || box[0] >= op.x1 - 1 || box[3] <= op.y0 + 1 || box[1] >= op.y1 - 1, `${m.kind} ${box}`);
  }
  for (const p of f.design.posts.filter((q) => q.floorBeam)) assert.equal(p.floorBeam.span, 8000); // across, as the rafters
});

test('simple frame: the default, also as "auto" and with edges "auto"; ridge beams only when asked for', () => {
  const kind = (design, more) => { const f = planPolygonRoof(src(), { polygonRoof: { ...RECT, ...more, design: { sk: 2.0, ...design } } }); return [f.design.frame, kinds(f, "ridge beam").length > 0]; };
  assert.deepEqual(kind({}), ["simple", false]);
  assert.deepEqual(kind({ frame: "auto" }), ["simple", false]);
  assert.deepEqual(kind({}, { edges: "auto" }), ["simple", false]);
  assert.equal(kind({ frame: "ridge" })[1], true);
});

test("both ways are always reckoned: the load points of purlins on posts against glulam ridge beams", () => {
  const f = run(src()), t = f.design.delta, near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ${b}`);
  const modern = run(src(), { frame: "ridge" }).design;
  assert.deepEqual(modern.delta, t); // the same, whichever way is the one drawn
  assert.equal(t.count.modern, modern.supports.length);
  near(t.max.modern, modern.maxPoints[0].Ed, 0.05);
  near(t.max.old, f.design.maxPoints[0].Ed, 0.05);
  assert.ok(t.max.delta < 0); // more points, smaller ones
  assert.ok(t.frames.old.posts > 0 && t.frames.modern.beams.length > 0);
  for (const g of [...t.groups, ...t.points, t.sum]) near(g.delta, g.old - g.modern, 0.011);
  // points and groups hold the same load; both frames carry the whole roof
  for (const k of ["old", "modern"]) {
    near(t.points.reduce((s, p) => s + p[k], 0), t.groups.filter((g) => g.where !== "eaves").reduce((s, g) => s + g[k], 0), 0.3);
    assert.ok(t.sum[k] >= f.design.totals.Ed - 1 && t.sum[k] < f.design.totals.Ed * 1.08, `${k} ${t.sum[k]} ${f.design.totals.Ed}`);
  }
  assert.equal(t.groups.filter((g) => g.where.startsWith("gable")).length, 2);
  assert.match(deltaCsv(t), /^kind,where/);
  // without a plan the end supports of the purlins still count for the gables
  const bare = planPolygonRoof("", { polygonRoof: { ...RECT, outline: [[0, 0], [12000, 0], [12000, 8000], [0, 8000]], design: { sk: 2 } } }).design.delta;
  assert.ok(bare.groups.filter((g) => g.where.startsWith("gable")).every((g) => g.old > 0 && g.modern > g.old), JSON.stringify(bare.groups));
});

test("framing plan: the bearing walls below are dashed, the purlins' bearings marked", () => {
  const f = run(src()), svg = polygonRoofSvg(f);
  assert.ok(f.walls.length >= 4 && f.walls.every((w) => w.t >= 200 || w.exterior));
  assert.match(svg, /class="walls-below"[^>]*stroke-dasharray/);
  assert.equal((svg.match(/class="bearing"/g) ?? []).length, f.design.supports.filter((q) => q.on === "wall").length);
  assert.match(svg, /Bearing walls below/);
  // one outline for the ring: no seams at the corners
  const box = [[0, 0, 4000, 0], [4000, 0, 4000, 3000], [4000, 3000, 0, 3000], [0, 3000, 0, 0]].map(([x, y, u, v]) => ({ t: 300, a: { x: x + 150 * Math.sign(x - u), y: y + 150 * Math.sign(y - v) }, b: { x: u + 150 * Math.sign(u - x), y: v + 150 * Math.sign(v - y) } }));
  assert.equal(wallEdges(box, [{ x: -500, y: -500 }, { x: 4500, y: -500 }, { x: 4500, y: 3500 }, { x: -500, y: 3500 }]).length, 8);
  // without a plan nothing is drawn
  const bare = polygonRoofSvg(planPolygonRoof("", { polygonRoof: { ...RECT, outline: [[0, 0], [12000, 0], [12000, 8000], [0, 8000]], design: { sk: 2 } } }));
  assert.ok(!bare.includes("walls-below") && !bare.includes("Bearing walls"));
});

test("a measured ridge height sets the eaves, or checks them; ridges of wings of different width keep their own height", () => {
  const L = { level: 0, pitch: 45, edges: ["eave", "gable", "eave", "eave", "gable", "eave"], outline: [[-600, 4450], [15000, 4450], [15000, 11675], [9100, 11675], [9100, 17250], [-600, 17250]] };
  const go = (o) => planPolygonRoof("", { polygonRoof: { ...L, ...o, design: { sk: 3.91, overhang: 600 } } });
  const note = (f, code) => f.notes.find((n) => n.code === code)?.message;
  const f = go({ ridgeHeight: 4950 });
  assert.equal(f.eaves, 100);
  assert.deepEqual([...new Set(f.lines.filter((l) => l.kind === "ridge").map((l) => l.a.z))].sort(), [3712, 4950].map((z) => z).sort());
  assert.match(note(f, "I_HEIGHTS"), /eaves line \+0\.10 m \(from ridgeHeight\).*3\.71.*4\.95/);
  assert.equal(note(f, "W_RIDGE_HEIGHT") ?? note(f, "W_NO_EAVES_HEIGHT"), undefined);
  assert.deepEqual(f.design.fails, []);
  assert.match(polygonRoofSvg(f), />\+4\.95</);
  // the planner's ridge comes first, whatever the eaves say
  const both = go({ eaves: 800, ridgeHeight: 4950 });
  assert.equal(both.eaves, 100);
  assert.deepEqual(both.members, f.members);
  assert.match(note(both, "W_RIDGE_HEIGHT"), /\+4\.95 m comes first.*\+0\.10 m, not at \+0\.80 m.*\+5\.65 m/);
  assert.equal(note(go({ eaves: 100, ridgeHeight: 4950 }), "W_RIDGE_HEIGHT"), undefined);
  assert.match(note(go({}), "W_NO_EAVES_HEIGHT"), /ridgeHeight/);
  assert.equal(go({ ridgeHeight: 4950, ridges: "level" }).lines.filter((l) => l.kind === "ridge").every((l) => l.a.z === 4950), true);
  assert.throws(() => go({ ridgeHeight: "5 m" }), /ridgeHeight/);
});

test("the attic rooms set the pitch: one can just stand at their edges", () => {
  // 8 m wide house, a bedroom between knee walls 1.5 m in from the walls' axes, storage beside it
  const plan = `plan "t" { units mm
    level 0 "Attic" height 2500 {
      wall id=aw exterior thickness 300 { (0, 0) (10000, 0) (10000, 8000) (0, 8000) close }
      wall id=k1 partition thickness 100 { (150, 1500) (9850, 1500) }
      wall id=k2 partition thickness 100 { (150, 6500) (9850, 6500) }
      room id=r polygon (0, 1500) (10000, 1500) (10000, 6500) (0, 6500) label "Bedroom" uses bedroom
      room id=s polygon (0, 0) (10000, 0) (10000, 1500) (0, 1500) label "Store" uses storage
    }
  }`;
  const go = (o) => planPolygonRoof(plan, { polygonRoof: { level: 0, outline: [[-500, -500], [10500, -500], [10500, 8500], [-500, 8500]], edges: ["eave", "gable", "eave", "gable"], ...o, design: { sk: 2 } } });
  const msg = (f, code) => f.notes.find((n) => n.code === code)?.message;
  const f = go({ pitch: "rooms", eaves: 200 });
  assert.equal(f.headroom.length, 1); // not the store
  assert.ok(Math.abs(f.headroom[0].clear - 1950) <= 40, JSON.stringify(f.headroom));
  assert.match(msg(f, "I_PITCH_ROOMS"), /Bedroom.*ASSUMED/);
  // by hand: 1500 + 50 + 1 + 500 mm of run, less the rafter on the slant
  const t = Math.tan((f.pitch * Math.PI) / 180), h = f.design.rafters.section.h;
  assert.ok(Math.abs(200 + 2051 * t - h * Math.hypot(1, t) - f.headroom[0].clear) <= 1);
  assert.ok(go({ pitch: "rooms", eaves: 200, headroom: 2200 }).pitch > f.pitch); // taller people, steeper roof
  // from the ridge it gives the same roof back
  const top = Math.max(...f.lines.map((l) => l.a.z));
  assert.equal(go({ pitch: "rooms", ridgeHeight: top }).pitch, f.pitch);
  const forced = go({ pitch: "rooms", ridgeHeight: top, eaves: 900 });
  assert.equal(Math.max(...forced.lines.map((l) => l.a.z)), top); // the ridge holds against the eaves and the rooms
  // a given pitch is only checked
  assert.match(msg(go({ pitch: 30, eaves: 200, headroom: 1950 }), "W_HEADROOM"), /Bedroom/);
  assert.equal(msg(go({ pitch: f.pitch, eaves: 200, headroom: 1950 }), "W_HEADROOM"), undefined);
  assert.throws(() => go({ pitch: "rooms" }), /ridgeHeight.*eaves/);
  assert.throws(() => go({ pitch: "rooms", eaves: 200, ridges: "level" }), /level/);
  assert.throws(() => go({ pitch: "rooms", eaves: 200, headroom: 9000 }), /no pitch from 20 to 70/);
});

test("outline, overhang and pitch are read off the plan", () => {
  // an L of 400 mm walls, two bedrooms' worth of attic; outer faces at -200
  const plan = (roof = "", wall = "close") => `plan "t" { units mm
    level 0 "Attic" height 2500 {
      wall id=aw exterior thickness 400 { (0, 0) (12000, 0) (12000, 6000) (7000, 6000) (7000, 11000) (0, 11000) ${wall} }
      room id=r polygon (1500, 1500) (5500, 1500) (5500, 9500) (1500, 9500) label "Bedroom" uses bedroom
      ${roof}
    }
  }`;
  const go = (src, o, d = {}) => planPolygonRoof(src, { polygonRoof: { ...o, design: { sk: 2, ...d } } });
  const msg = (f, code) => f.notes.find((n) => n.code === code)?.message;
  const grown = (d) => [[-d, -d], [12000 + d, -d], [12000 + d, 6000 + d], [7000 + d, 6000 + d], [7000 + d, 11000 + d], [-d, 11000 + d]];
  // nothing but the ridge: walls, 500 of overhang, pitch from the room
  const f = go(plan(), { ridgeHeight: 5000 });
  assert.deepEqual(f.outline.map((p) => [p.x, p.y]), grown(700));
  assert.match(msg(f, "I_OUTLINE_WALLS"), /wall aw.*500 mm.*ASSUMED/);
  assert.match(msg(f, "I_PITCH_ROOMS"), /Bedroom/);
  assert.deepEqual(go(plan(), { ridgeHeight: 5000 }, { overhang: 800 }).outline.map((p) => [p.x, p.y]), grown(1000));
  // a drawn outline 650 outside the walls: measured, and the same roof as with 650 given
  const drawn = { outline: grown(850), level: 0, ridgeHeight: 5000, pitch: 45 };
  const seen = go(plan(), drawn), given = go(plan(), drawn, { overhang: 650 });
  assert.match(msg(seen, "I_OVERHANG"), /650 mm, measured/);
  assert.deepEqual(seen.design, given.design);
  assert.equal(msg(given, "W_OVERHANG"), undefined);
  assert.match(msg(go(plan(), drawn, { overhang: 300 }), "W_OVERHANG"), /300 mm.*650 mm/);
  // the roof the plan draws comes before its walls
  const poly = go(plan(`roof polygon ${grown(500).map((p) => `(${p})`).join(" ")}`), { ridgeHeight: 5000 });
  assert.deepEqual(poly.outline.map((p) => [p.x, p.y]), grown(500));
  assert.match(msg(poly, "I_OVERHANG"), /300 mm/);
  assert.throws(() => go(plan("", ""), { ridgeHeight: 5000 }), /no closed exterior wall/);
  assert.throws(() => go(plan(), {}), /ridgeHeight or eaves/);
  assert.throws(() => go(plan("nonsense here"), { ...drawn, pitch: "rooms" }), /does not compile/);
});

test("simple frame: wrong settings are refused", () => {
  assert.throws(() => run(src(), { frame: "alt" }), /"simple".*"ridge"/);
  assert.throws(() => run(src(), { postSpacing: 100 }), /postSpacing/);
  assert.throws(() => run(src(), { stockLength: 100 }), /stockLength/);
  assert.throws(() => run(src(), { purlinAt: 2 }), /purlinAt/);
});
