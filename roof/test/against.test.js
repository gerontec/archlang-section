import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { planFrameAgainst, nodeWorld } from "../src/index.js";

const planPath = fileURLToPath(new URL("../examples/haus9_9a/haus.arch", import.meta.url));
const src = readFileSync(planPath, "utf8");
const cfg = JSON.parse(readFileSync(new URL("../examples/haus9_9a/haus9a.roof.json", import.meta.url), "utf8"));
// the roof that stands: the same outline, its ridge 3,23 m east of the west face, 1,47 m lower, 26 deg
const old = { level: 1, ridge: { axis: "y", at: 1490 }, pitch: 26, ridgeBeam: { width: 160, depth: 240 }, rafter: { width: 100, depth: 200, clear: 680 }, align: cfg.align, btlx: { roofTop: 7310 } };

test("against: the west slope stays, its rafters get extensions, the old ridge beam becomes the purlin on posts", () => {
  const { against, ...c } = cfg;
  const f = planFrameAgainst(src, c, src, old, { world: nodeWorld(planPath) });
  const W = f.members.filter((m) => m.type === "rafter" && m.side === "W");
  const E = f.members.filter((m) => m.type === "rafter" && m.side === "E");
  assert.ok(W.some((m) => m.status === "existing") && W.some((m) => m.extension));
  for (const m of W.filter((q) => q.extension)) assert.ok(Math.abs(m.u0 - (1490 - 80)) < 2, "extension starts at the old ridge beam's face");
  assert.ok(E.every((m) => m.status === "new"));
  const pw = f.members.find((m) => m.type === "purlin");
  assert.equal(pw.status, "existing");
  assert.ok(Math.abs((pw.u0 + pw.u1) / 2 - 1490) < 1);
  assert.ok(f.notes.some((n) => n.code === "N_REUSE_POSTS"));
  assert.ok(f.against.demolish.length > 0 && f.against.demolish.every((d) => d.side === "E"));
  assert.ok(f.cutList.every((r) => r.type !== "purlin"));
});

test("against: an existing beam the engineer verified carries a smaller load without posts", () => {
  const { against, ...c } = cfg;
  const f = planFrameAgainst(src, c, src, { ...old, verified: true, ridgeSupports: [-8490, 0] }, { world: nodeWorld(planPath) });
  const n = f.notes.find((q) => q.code === "N_REUSE_PROVEN");
  assert.ok(n, "proven by the existing roof");
  assert.ok(!f.reusePosts?.length);
});
