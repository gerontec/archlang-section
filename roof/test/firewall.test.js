import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { layoutFrame, planFrame, nodeWorld, frameBtlx, frameSvg } from "../src/index.js";

const base = {
  box: { u0: 0, u1: 8000, v0: 0, v1: 20000 }, axis: "y", ridge: 4000, pitch: 30,
  ridgeBeam: { width: 160, depth: 240 }, rafter: { width: 100, depth: 200, clear: 680 },
};

test("fire wall: the ridge beam ends at its faces, no rafter crosses it, a rafter flush against each face", () => {
  const f = layoutFrame({ ...base, align: 5000, fireWalls: [{ v: 10000, thickness: 500, what: "party wall" }] });
  const ridges = f.members.filter((m) => m.type === "ridge");
  assert.deepEqual(ridges.map((m) => [m.v0, m.v1]), [[0, 9750], [10250, 20000]]);
  const rafters = f.members.filter((m) => m.type === "rafter");
  assert.ok(rafters.every((m) => m.v1 <= 9750 + 1e-6 || m.v0 >= 10250 - 1e-6));
  assert.ok(f.lines.includes(9700) && f.lines.includes(10300));
  // no bay narrower than 40 mm clear
  for (let i = 1; i < f.lines.length; i++) assert.ok(f.lines[i] - f.lines[i - 1] - 100 >= 40);
  assert.ok(f.notes.some((n) => n.code === "N_FIREWALL" && n.message.startsWith("party wall")));
  assert.equal(f.fireWalls.length, 1);
});

test("fire wall: a number is its centre line, 300 thick; outside the roof or overlapping is refused", () => {
  const f = layoutFrame({ ...base, fireWalls: [10000] });
  assert.deepEqual([f.fireWalls[0].f0, f.fireWalls[0].f1], [9850, 10150]);
  assert.throws(() => layoutFrame({ ...base, fireWalls: [25000] }), /outside the roof/);
  assert.throws(() => layoutFrame({ ...base, fireWalls: [10000, 10200] }), /overlap/);
});

test("fire wall: an opening over it is flagged", () => {
  const f = layoutFrame({ ...base, fireWalls: [10000], openings: [{ label: "w", kind: "window", side: "W", u0: 1500, u1: 2500, v0: 9800, v1: 10480 }] });
  assert.ok(f.notes.some((n) => n.code === "W_FIREWALL_OPENING"));
});

test("without fire walls the frame carries no fireWalls key", () => {
  assert.equal("fireWalls" in layoutFrame(base), false);
});

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const planPath = here("../../example/haus.arch");
const source = readFileSync(planPath, "utf8");
const config = () => JSON.parse(readFileSync(here("../examples/haus.roof.json"), "utf8"));

test("fire wall in a designed plan: each ridge piece on its own supports and the wall's face", () => {
  const c = config();
  c.fireWalls = [{ v: 7300, thickness: 240, what: "fire wall" }];
  const f = planFrame(source, c, { world: nodeWorld(planPath) });
  const ridges = f.members.filter((m) => m.type === "ridge");
  assert.equal(ridges.length, 2);
  assert.equal(ridges[0].v1, 7180);
  assert.equal(ridges[1].v0, 7420);
  const vs = f.design.ridge.supports.map((s) => s.v);
  assert.ok(vs.includes(7180) && vs.includes(7420));
  assert.ok(f.design.ridge.supports.find((s) => s.v === 7180).what.includes("fire wall"));
  assert.equal(f.design.ridge.pieces.length, 2);
  // the loads still balance: what the ridge carries comes down at its supports
  const sum = f.design.ridge.supports.reduce((s, r) => s + r.G, 0);
  const len = (f.box.v1 - f.box.v0 - 240) / 1000;
  const pts = f.design.ridge.points.G.reduce((s, p) => s + p.P, 0);
  assert.ok(Math.abs(sum - (f.design.ridge.q.G * len + pts)) < 0.05 * sum);
  assert.equal(f.cutList.filter((r) => r.type === "ridge").reduce((s, r) => s + r.count, 0), 2);
  // BTLx and the framing plan carry the pieces and the wall
  const { xml } = frameBtlx(f, {});
  assert.ok(xml.includes("<Part "));
  assert.ok(frameSvg(f).includes('class="firewall"'));
});

test("fire walls with the support search are refused", () => {
  const c = config();
  c.fireWalls = [7300];
  c.design = { ...c.design, search: {} };
  assert.throws(() => planFrame(source, c, { world: nodeWorld(planPath) }), /fireWalls with design.search/);
});

test("dormers: a list, each placed by its cheeks' outer faces, trimmed and designed", () => {
  const c = config();
  delete c.dormer;
  c.dormers = [
    { label: "a", side: "E", from: 1000, to: 3000, type: "shed", top: 1200 },
    { label: "b", side: "E", from: 8000, to: 10000, type: "gable" },
  ];
  const f = planFrame(source, c, { world: nodeWorld(planPath) });
  const ds = f.openings.filter((o) => o.kind === "dormer");
  assert.deepEqual(ds.map((o) => [o.label, o.v0, o.v1, o.dormerType]), [["dormer a", 1000, 3000, "shed"], ["dormer b", 8000, 10000, "gable"]]);
  assert.ok(ds.every((o) => o.cuts.length > 0 && o.headers.length === 2));
  assert.equal(f.design.dormers.length, 2);
  assert.ok(f.notes.some((n) => n.code === "N_DORMER" && n.message.startsWith("dormer b") && n.message.includes("(ASSUMED)")));
});

test("dormers: overlapping ones, or from without to, are flagged", () => {
  const c = config();
  delete c.dormer;
  c.dormers = [{ label: "a", side: "E", from: 1000, to: 3000 }, { label: "b", side: "E", from: 2500, to: 4000 }];
  delete c.design;
  const f = planFrame(source, c, { world: nodeWorld(planPath) });
  assert.ok(f.notes.some((n) => n.code === "W_DORMER_OVERLAP"));
  c.dormers = [{ side: "E", from: 1000 }];
  assert.throws(() => planFrame(source, c, { world: nodeWorld(planPath) }), /give both from and to/);
});

test("a purlin through a dormer is flagged", () => {
  const c = config();
  delete c.design;
  c.dormers = [{ label: "a", side: "E", from: 1000, to: 3000 }];
  const f0 = planFrame(source, c, { world: nodeWorld(planPath) });
  const d = f0.openings.find((o) => o.label === "dormer a");
  c.purlins = [{ side: "E", at: Math.round((d.u0 + d.u1) / 2), supports: [0, 13000] }];
  const f = planFrame(source, c, { world: nodeWorld(planPath) });
  assert.ok(f.notes.some((n) => n.code === "W_PURLIN_OPENING" && n.message.includes("dormer a")));
});
