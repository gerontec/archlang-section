import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { planLeanTo, leanToBtlx, nodeWorld } from "../src/index.js";

const planPath = fileURLToPath(new URL("../examples/haus9_9a/haus.arch", import.meta.url));
const src = readFileSync(planPath, "utf8");
const cfg = () => ({
  leanTo: { level: 0, wall: [[-140, 12740], [-140, 13140], [5040, 13140]], high: 3000, low: 2500, posts: "auto", postSpacing: 3000 },
  design: { snow: { zone: "3", altitude: 681 }, g: 0.6, serviceClass: 2 },
});

test("lean-to: three faces, two hips from the outline's corners to the wall corner", () => {
  const f = planLeanTo(src, cfg(), { world: nodeWorld(planPath) });
  assert.deepEqual(f.faces.map((q) => q.name), ["S", "SW", "W"]);
  for (const q of f.faces) assert.ok(Math.abs(q.depth - 4000) <= 1);
  assert.equal(f.hips.length, 2);
  for (const h of f.hips) assert.ok(Math.hypot(h.top[0] + 140, h.top[1] - 13140) < 5, "hip ends at the wall corner (the plan rounds the feet to whole mm)");
  assert.ok(Math.abs(f.pitch - 7.125) < 0.01);
  // rafters end at the wall, jacks at a hip; every one of them sits on the eave beam
  const r = f.members.filter((m) => m.type === "rafter"), j = f.members.filter((m) => m.type === "jack");
  assert.ok(r.length > 0 && j.length > 0);
  for (const m of [...r, ...j]) assert.ok(m.procs.some((q) => q.kind === "BirdsMouth"));
  for (const m of j) assert.ok(m.procs.some((q) => q.kind === "JackRafterCut" && Math.abs(q.angle - 90) > 5), `${m.label}: compound cut`);
});

test("lean-to: posts placed by the tool at the hips' feet, the verges and between, no span over 3 m", () => {
  const f = planLeanTo(src, cfg(), { world: nodeWorld(planPath) });
  const posts = f.members.filter((m) => m.type === "post");
  assert.ok(posts.length >= 6);
  for (const b of f.design.eaveBeams) for (let i = 1; i < b.supports.length; i++) assert.ok(b.supports[i] - b.supports[i - 1] <= 3.0001);
  // the hips' feet: a post at each eave beam mitre
  for (const h of f.hips) assert.ok(posts.some((p) => Math.hypot(p.plan[0][0] - h.foot[0], p.plan[0][1] - h.foot[1]) < 120));
  // posts on the garden wall start at its top
  assert.ok(posts.some((p) => p.base.z === 550));
  assert.ok(f.design.posts.every((p) => p.eta <= 1));
});

test("lean-to: BTLx with every member, valid shape, hardware", () => {
  const f = planLeanTo(src, cfg(), { world: nodeWorld(planPath) });
  const { xml, hardware } = leanToBtlx(f, { date: new Date("2026-12-19T12:00:00Z") });
  assert.equal((xml.match(/<Part /g) ?? []).length, f.members.length);
  assert.match(xml, /Designation="jack rafter"/);
  assert.ok(hardware.some((h) => /post base/.test(h.item)));
});

test("lean-to: a plain shed roof, one face against one wall, no hips", () => {
  const shed = `plan "shed" {
  units mm
  level 0 "EG" height 2800 {
    wall a thickness 300 { (0,0) (6000,0) }
    roof polygon (0,0) (6000,0) (6000,3000) (0,3000)
  }
}
`;
  const f = planLeanTo(shed, { leanTo: { level: 0, wall: [[0, 0], [6000, 0]], high: 2900, low: 2400, posts: "auto", postSpacing: 3000 } }, { world: nodeWorld(planPath) });
  assert.equal(f.faces.length, 1);
  assert.equal(f.hips.length, 0);
  assert.equal(f.members.filter((m) => m.type === "jack").length, 0);
  assert.ok(f.members.filter((m) => m.type === "rafter").length >= 8);
  assert.ok(f.posts.length >= 3, "posts at both verges and between, no span over 3 m");
});
