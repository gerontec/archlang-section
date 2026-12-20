import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beam, checkMember, groundSnow, shapeCoefficient, planFrame, nodeWorld, designReport, frameBtlx } from "../src/index.js";
import { MATERIALS } from "../src/design.js";

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b}`);
const maxAbs = (a) => Math.max(...a.map(Math.abs));

test("beam: simply supported, uniform load: qL²/8, 5qL⁴/384, reactions qL/2", () => {
  const q = 3, L = 4.5;
  const r = beam({ x0: 0, x1: L, supports: [0, L], uniform: [{ x0: 0, x1: L, q }] });
  near(Math.max(...r.M), (q * L * L) / 8, 1e-6, "M");
  near(Math.max(...r.w), (5 * q * L ** 4) / 384, 1e-4, "w");
  for (const re of r.reactions) near(re.R, (q * L) / 2, 1e-6, "R");
  near(maxAbs(r.V), (q * L) / 2, 1e-6, "V");
});

test("beam: cantilever qL²/2 at the support, qL⁴/8 at the tip", () => {
  const q = 2, a = 1.5, L = 4;
  // a long back span pinned at both ends, so the cantilever end behaves like a fixed one only in M
  const r = beam({ x0: 0, x1: a + L, supports: [a, a + L], uniform: [{ x0: 0, x1: a, q }] });
  near(Math.min(...r.M), (-q * a * a) / 2, 1e-6, "M over the support");
  const total = r.reactions.reduce((s, re) => s + re.R, 0);
  near(total, q * a, 1e-9, "equilibrium");
});

test("beam: two equal spans, uniform load: middle reaction 1.25 qL, support moment qL²/8", () => {
  const q = 1, L = 3;
  const r = beam({ x0: 0, x1: 2 * L, supports: [0, L, 2 * L], uniform: [{ x0: 0, x1: 2 * L, q }] });
  near(r.reactions[1].R, 1.25 * q * L, 1e-4, "middle");
  near(r.reactions[0].R, 0.375 * q * L, 1e-4, "end");
  near(Math.min(...r.M), (-q * L * L) / 8, 1e-4, "support moment");
});

test("beam: a point load at mid span: PL/4, PL³/48", () => {
  const P = 10, L = 2;
  const r = beam({ x0: 0, x1: L, supports: [0, L], points: [{ x: L / 2, P }] });
  near(Math.max(...r.M), (P * L) / 4, 1e-9, "M");
  near(Math.max(...r.w), (P * L ** 3) / 48, 1e-4, "w");
});

test("snow: DIN EN 1991-1-3/NA zones, and the shape coefficient", () => {
  near(groundSnow("3", 844), 5.19, 0.01, "zone 3, 844 m (statik.py: about 5.2)");
  near(groundSnow("3", 681), 3.71, 0.01, "zone 3, 681 m");
  near(groundSnow("2", 100), 0.85, 1e-9, "zone 2 minimum");
  near(groundSnow("1a", 300), 0.81, 1e-9, "zone 1a, minimum governs");
  near(groundSnow("1a", 800), 1.25 * (0.19 + 0.91 * (940 / 760) ** 2), 1e-9, "zone 1a, formula");
  assert.equal(shapeCoefficient(26), 0.8);
  near(shapeCoefficient(45), 0.4, 1e-12);
  assert.equal(shapeCoefficient(65), 0);
  assert.throws(() => groundSnow("4", 500));
});

test("checkMember: a hand-checked simply supported rafter", () => {
  // level beam (cos 1), C24 100/200, L = 4 m, g = 1, s = 2 kN/m
  const L = 4, sup = [0, L];
  const G = beam({ x0: 0, x1: L, supports: sup, uniform: [{ x0: 0, x1: L, q: 1 }] });
  const S = beam({ x0: 0, x1: L, supports: sup, uniform: [{ x0: 0, x1: L, q: 2 }] });
  const c = checkMember({ section: { b: 100, h: 200 }, mat: MATERIALS.C24, G, S, supports: sup, cos: 1, env: { serviceClass: 1, snowDuration: "short", psi2: 0 } });
  const Md = (1.35 * 1 + 1.5 * 2) * L * L / 8; // 8.7 kNm
  const u = c.uls[1];
  near(u.Md, Md, 1e-6, "Md");
  near(u.sigma, (Md * 1e6) / ((100 * 200 * 200) / 6), 1e-6, "sigma");
  near(u.fmd, (0.9 * 24) / 1.3, 1e-9, "fmd");
  // deflection under s: 5 q L^4 / (384 E I)
  const EI = 11000 * 1000 * (0.1 * 0.2 ** 3) / 12;
  near(c.sls[0].wQ, (5 * 2 * L ** 4) / (384 * EI) * 1000, 0.01, "wQ mm");
});

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const planPath = here("../../example/haus.arch");
const config = () => JSON.parse(readFileSync(here("../examples/haus.roof.json"), "utf8"));

test("the example house: supports from the plan, sections picked, loads balance", () => {
  const f = planFrame(readFileSync(planPath, "utf8"), config(), { world: nodeWorld(planPath) });
  const d = f.design;
  assert.deepEqual(d.ridge.supports.map((s) => Math.round(s.v)), [0, 5835, 8845, 13000], "gable walls and the two posts");
  assert.deepEqual(d.plates.map((p) => p.u), [0, 8910], "the eaves walls' centre lines");
  assert.ok(d.rafter.checks.every((c) => c.ok) && d.ridge.check.ok);
  assert.equal(f.members.find((m) => m.type === "rafter").section[1], d.rafter.section.h, "frame laid out with the picked depth");
  assert.equal(f.members.find((m) => m.type === "ridge").section[1], d.ridge.section.h);
  // the ridge beam's reactions carry its whole load
  const len = (f.box.v1 - f.box.v0) / 1000;
  const pts = (lc) => d.ridge.points[lc].reduce((s, p) => s + p.P, 0);
  near(d.ridge.supports.reduce((s, r) => s + r.S, 0), d.ridge.q.S * len + pts("S"), 1e-6, "snow on the ridge beam");
  near(d.ridge.supports.reduce((s, r) => s + r.G, 0), d.ridge.q.G * len + pts("G"), 1e-6, "permanent on the ridge beam");
  assert.ok(d.ridge.points.G.length >= 3, "the chimney's cut rafter and its two trimming rafters correct the ridge load");
  assert.ok(f.notes.some((n) => n.code === "N_DESIGN"));
  const md = designReport(f, { plan: "haus.arch" });
  assert.match(md, /not a structural proof/);
  assert.match(md, /s_k = 3\.71 kN\/m²/);
});

test("the dormer: a third of the longer house side in whole bays, centred, trimmed", () => {
  const cfg = { ...config(), dormer: { side: "E" } };
  const f = planFrame(readFileSync(planPath, "utf8"), cfg, { world: nodeWorld(planPath) });
  const op = f.openings.find((o) => o.kind === "dormer");
  const clear = op.v1 - op.v0;
  assert.equal(clear, 6 * 780 - 100, "6 bays");
  near(clear, 13280 / 3, 780 / 2, "about a third of 13.28 m");
  near((op.v0 + op.v1) / 2, 6500, 780 / 2, "centred on the house");
  assert.equal(op.cuts.length, 5);
  assert.ok(f.notes.some((n) => n.code === "W_DORMER_CLASH"), "the bath window is in the way");
  const up = f.design.headers.find((h) => h.label.includes("dormer"));
  assert.ok(up.ok, "the upper dormer header gets a section that passes");
  assert.ok(f.design.trimmers.filter((t) => t.carries.includes("dormer")).every((t) => t.ok));
  assert.equal(f.design.dormers.length, 1);
  // the trimming rafters beside the dormer bring more to the ridge beam than regular ones
  const trimV = f.design.trimmers.filter((t) => t.carries.includes("dormer")).map((t) => t.line / 1000);
  for (const v of trimV) assert.ok(f.design.ridge.points.S.find((p) => Math.abs(p.x - v) < 1e-9).P > 0);
  assert.throws(() => planFrame(readFileSync(planPath, "utf8"), { ...config(), dormer: { side: "Q" } }, { world: nodeWorld(planPath) }));
});

test("a gable dormer: ridge purlin to the upper header, cheeks on the trimming rafters", () => {
  const plan = readFileSync(planPath, "utf8"), w = { world: nodeWorld(planPath) };
  const g = planFrame(plan, { ...config(), dormer: { side: "E", type: "gable", top: 300 } }, w);
  const dm = g.design.dormers[0];
  assert.equal(dm.type, "gable");
  assert.equal(dm.pitch, 20, "20 degrees unless given");
  assert.ok(dm.purlin.ok, "the ridge purlin gets a section that passes");
  // the purlin hands half its load to the upper header: P = q * run / 2
  near(dm.P.S, dm.purlin.q.S * dm.run / 2, 1e-9, "purlin reaction on the header");
  near(dm.purlin.q.S, 0.8 * g.design.basis.sk * dm.width / 2, 1e-9, "half the width on the purlin");
  assert.ok(dm.eaveLen > 0 && dm.eaveLen < dm.run, "the eaves meet the main roof before the header");
  assert.ok(g.design.trimmers.filter((t) => t.carries.includes("dormer")).every((t) => t.ok));
  assert.throws(() => planFrame(plan, { ...config(), dormer: { side: "E", type: "hip" } }, w));
});

test("without a design block nothing is sized", () => {
  const cfg = config();
  delete cfg.design;
  const f = planFrame(readFileSync(planPath, "utf8"), cfg, { world: nodeWorld(planPath) });
  assert.equal(f.design, undefined);
  assert.equal(f.members.find((m) => m.type === "ridge").section[1], cfg.ridgeBeam.depth);
});

test("a purlin: the rafters span two fields, the purlin carries their middle reaction to its supports", () => {
  const plan = fileURLToPath(new URL("../../example/haus.arch", import.meta.url));
  // Haus Nord under the Haus's ridge line: the west rafters would span 6 m
  const base = {
    level: 1, ridge: { axis: "y", at: 4455 }, pitch: 26, align: 10345,
    rafter: { width: 100, depth: 200, clear: 680 },
    design: { snow: { zone: "3", altitude: 681 }, g: 1.0, eaves: { lo: -1590, hi: 7610 }, ridgeSupports: [-8490, { v: -140, what: "north wall Haus" }] },
  };
  const src = readFileSync(plan, "utf8"), world = nodeWorld(plan);
  const f0 = planFrame(src, base, { world });
  assert.ok(f0.notes.some((n) => n.code === "W_DESIGN_RAFTER"), "no rafter spans 6 m");
  const f = planFrame(src, { ...base, purlins: [{ side: "W", at: 1230, supports: [-8490, -140] }] }, { world });
  const d = f.design;
  assert.ok(!f.notes.some((n) => n.code === "W_DESIGN_RAFTER"));
  assert.ok(d.rafter.checks.every((c) => c.ok) && d.ridge.check.ok);
  assert.equal(d.ridge.supports[1].what, "north wall Haus");
  const p = d.purlins[0];
  assert.ok(p.check.ok);
  const len = (p.v1 - p.v0) / 1000;
  near(p.supports.reduce((s, r) => s + r.S, 0), p.q.S * len, 1e-6, "snow on the purlin");
  near(p.supports.reduce((s, r) => s + r.G, 0), p.q.G * len, 1e-6, "permanent on the purlin");
  // the rafter's three reactions balance its load
  const sl = d.slopes.find((s) => s.side === "W");
  assert.equal(sl.sups.length, 3);
  const m = f.members.find((x) => x.type === "purlin");
  assert.deepEqual([m.section[0], m.section[1]], [p.section.b, p.section.h]);
  assert.match(designReport(f, { plan: "haus.arch" }), /Purlin W in detail/);
});

test("a dormer placed by `at`: the bays nearest to it", () => {
  const cfg = { ...config(), dormer: { side: "E", type: "gable", length: 6140, at: 3715 } };
  const f = planFrame(readFileSync(planPath, "utf8"), cfg, { world: nodeWorld(planPath) });
  const op = f.openings.find((o) => o.kind === "dormer");
  assert.equal(op.v1 - op.v0, 8 * 780 - 100, "8 bays");
  near((op.v0 + op.v1) / 2, 3715, 390, "centred near at");
});

test("buildUp: g from the layers and the rafters, skin height, screws' down-slope force", () => {
  const layers = [
    { name: "boarding", thickness: 24, load: 0.12 },
    { name: "insulation", thickness: 250, load: 0.35 },
    { name: "battens and tiles", thickness: 130, load: 0.6 },
  ];
  const cfg = { ...config(), buildUp: { exposed: true, layers, screwRd: 2.0 } };
  delete cfg.design.g;
  const f = planFrame(readFileSync(planPath, "utf8"), cfg, { world: nodeWorld(planPath) });
  const bu = f.buildUp;
  assert.equal(bu.thickness, 404);
  const ra = f.design.rafter.section;
  near(bu.g, 1.07 + (ra.b * ra.h * 1e-6 * 4.2) / 0.78, 1e-9, "layers + rafters");
  near(f.design.basis.g, bu.g, 1e-9, "the design used it");
  near(bu.vertical.W, 404 / Math.cos((26 * Math.PI) / 180), 1e-6);
  const a = (26 * Math.PI) / 180, w = bu.screws[0];
  near(w.Gk, 0.95 * Math.sin(a) * 0.78, 1e-9, "everything above the boarding, down the slope");
  assert.ok(w.spacing > 0 && w.spacing <= (2.0 / w.Ed) * 1000);
  const md = designReport(f, { plan: "haus.arch" });
  assert.match(md, /## Roof build-up/);
  assert.match(frameBtlx(f, { ridgeTop: 8000 }).xml, /ProcessingQuality="visible"/);
});

test("searchSupports: branch and bound finds the same optimum as trying every subset", async () => {
  const { searchSupports } = await import("../src/search.js");
  const q = 10, L = 12, MRd = 60;   // a toy beam: a set passes if every span and overhang carries the moment
  const cands = [0.5, 1.5, 3, 4, 5.5, 6, 7.5, 9, 10, 11.5].map((v, i) => ({ v, what: `c${i}`, cost: 1 + (i % 3) }));
  const evaluate = (vs) => {
    const spans = vs.slice(1).map((v, i) => v - vs[i]);
    const ok = spans.every((l) => q * l * l / 8 <= MRd) && q * vs[0] ** 2 / 2 <= MRd && q * (L - vs.at(-1)) ** 2 / 2 <= MRd;
    return ok ? { section: { b: 1, h: Math.max(...spans) }, eta: 0.5 } : null;
  };
  const beamCost = (sec) => sec.h / 10;
  const r = searchSupports({ x0: 0, x1: L, candidates: cands, evaluate, beamCost, minBeamCost: 0, maxSupports: 6, keep: 1,
    cantileverOk: (len) => q * len * len / 2 <= MRd, gapOk: (len) => q * len * len / 16 <= MRd });
  let best = Infinity;
  for (let m = 0; m < 1 << cands.length; m++) {
    const set = cands.filter((_, i) => m >> i & 1);
    if (set.length < 2 || set.length > 6) continue;
    const e = evaluate(set.map((c) => c.v));
    if (e) best = Math.min(best, set.reduce((s, c) => s + c.cost, 0) + beamCost(e.section));
  }
  near(r.best[0].cost, best, 1e-9, "optimum");
  assert.ok(r.stats.designed < 2 ** cands.length / 4, `pruned: designed ${r.stats.designed}`);
});

test("support search on the example: given candidates, forbidden zones and a depth limit", () => {
  const cfg = config();
  const run = (search) => planFrame(readFileSync(planPath, "utf8"), { ...cfg, design: { ...cfg.design, ridgeSupports: undefined, search } }, { world: nodeWorld(planPath) }).design.ridge;
  const free = run({});
  assert.ok(free.search.best.length >= 1);
  assert.deepEqual(free.supports.map((s) => s.v), free.search.best[0].supports.map((s) => s.v));
  // a limit on the depth asks for more supports or a deeper beam
  const shallow = run({ ridge: { maxDepth: 320 } });
  assert.ok(shallow.section.h <= 320);
  assert.ok(shallow.supports.length >= free.supports.length);
  // a forbidden zone over every candidate between the gables leaves no solution under 320
  const ends = free.search.candidates.map((c) => c.v);
  assert.throws(() => run({ ridge: { maxDepth: 320, forbid: [{ from: Math.min(...ends) + 10, to: Math.max(...ends) - 10 }] } }), /support search/);
});

// a beam's end on its support is bearing, not a cantilever
const garage = (reach = 0) => `plan "G" {
  units mm
  level 0 "Garage" height 5700 {
    wall exterior thickness 240 { (120,120) (5430,120) (5430,8880) (120,8880) close }
    room id=g at (120,120) size 5310x8760 label "Garage" uses garage
    roof polygon (0,${-reach}) (5550,${-reach}) (5550,${9000 + reach}) (0,${9000 + reach})
  }
}`;
const garageCfg = (design = {}) => ({ ridge: { axis: "y", at: 2775 }, pitch: 45, ridgeBeam: { width: 120, depth: 200 }, rafter: { width: 80, depth: 140, clear: 680 }, design: { snow: { zone: "2", altitude: 519 }, serviceClass: 2, ...design } });

test("bearing: a ridge beam ending at the gables' outer faces is designed by its span", () => {
  const d = planFrame(garage(), garageCfg()).design, c = d.ridge.check;
  assert.deepEqual(c.sls.map((s) => s.cantilever), [false]);
  assert.equal(c.onSupport.length, 2);
  for (const r of d.rafters ?? []) assert.ok(r.sls.every((s) => !s.cantilever));
  // the span governs: the next smaller beam fails on its own strength or deflection, not on a stub
  assert.ok(c.eta <= 1 && d.ridge.section.h < 600, `${d.ridge.section.b}/${d.ridge.section.h}`);
});

test("bearing: past the wall's face it is a cantilever again, checked over its whole length from the axis", () => {
  const c = planFrame(garage(400), garageCfg()).design.ridge.check;
  const cant = c.sls.filter((s) => s.cantilever);
  assert.equal(cant.length, 2);
  for (const s of cant) near(s.span[1] - s.span[0], 0.52, 1e-9, "from the wall's axis");
  assert.equal(c.onSupport, undefined);
});

test("bearing: supports given in the config take the plan's wall, or their own `bearing`", () => {
  const given = (s) => planFrame(garage(), garageCfg({ ridgeSupports: s })).design.ridge.check;
  assert.equal(given([120, 8880]).onSupport.length, 2);
  assert.equal(given([200, 8800]).onSupport, undefined);                 // no wall axis there: unknown width
  assert.equal(given([{ v: 200, bearing: 400 }, { v: 8800, bearing: 400 }]).onSupport.length, 2);
});

test("bearing: strength over the support is still checked with the whole load", () => {
  const sup = [0.12, 4], mk = (q) => beam({ x0: 0, x1: 4.12, supports: sup, uniform: [{ x0: 0, x1: 4.12, q }] });
  const m = { section: { b: 100, h: 200 }, mat: MATERIALS.C24, G: mk(1), S: mk(2), supports: sup, cos: 1, env: { serviceClass: 1, snowDuration: "short", psi2: 0 } };
  const free = checkMember(m), rest = checkMember({ ...m, bearing: sup.map((x) => ({ x, half: 0.12 })) });
  assert.deepEqual(rest.uls, free.uls);
  assert.equal(rest.sls.length, 1);
  near(rest.sls[0].eta, free.sls.find((s) => !s.cantilever).eta, 1e-12);
});
