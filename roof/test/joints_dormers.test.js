import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { planFrame, nodeWorld } from "../src/index.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const planPath = here("../../example/haus.arch");
const source = readFileSync(planPath, "utf8");
const config = () => JSON.parse(readFileSync(here("../examples/haus.roof.json"), "utf8"));

test("joints: a new ridge beam longer than its stock length is jointed over supports, fewest pieces", () => {
  const c = config();
  c.joints = { maxLength: 9000 };
  const f = planFrame(source, c, { world: nodeWorld(planPath) });
  const ridges = f.members.filter((m) => m.type === "ridge");
  assert.ok(ridges.length >= 2);
  assert.ok(ridges.every((m) => m.length <= 9000));
  const sup = f.design.ridge.supports.map((s) => s.v);
  for (const m of ridges.slice(0, -1)) assert.ok(sup.includes(m.v1), `joint at ${m.v1} over a support`);
  assert.equal(ridges[0].v1, ridges[1].v0);
  assert.ok(f.design.ridge.supports.some((s) => s.what.endsWith("(joint)")));
  assert.ok(f.notes.some((n) => n.code === "N_JOINT"));
});

test("joints: none below the stock length, none when switched off, none in an existing roof", () => {
  const n = (c) => planFrame(source, c, { world: nodeWorld(planPath) }).members.filter((m) => m.type === "ridge").length;
  assert.equal(n(config()), 1);                                     // 15.7 m glulam: under 18 m
  assert.equal(n({ ...config(), joints: false }), 1);
  assert.equal(n({ ...config(), joints: { maxLength: 9000 }, roofStatus: "existing" }), 1);
});

// an attic: storage under the low roof along the north eaves, living space behind the knee line,
// and one bay of the living room reaching out to the eaves wall between x 3000 and 5000
const attic = `plan "knee" {
  units mm
  level 0 "Attic" height 2500 {
    room id=st1 at (0, 0) size 3000 x 1500 label "store" uses storage
    room id=st2 at (5000, 0) size 7000 x 1500 label "store" uses storage
    room id=liv polygon (0, 1500) (12000, 1500) (12000, 6500) (0, 6500) label "living" uses living
    room id=dor at (3000, 0) size 2000 x 1500 label "dormer bay" uses living
    walls from rooms exterior 300 partition 100 {
    }
    roof polygon (-500, -500) (12500, -500) (12500, 7000) (-500, 7000)
  }
}
`;
const atticCfg = { ridge: { axis: "x", at: 3250 }, pitch: 35 };

test("dormers from the plan: a habitable room past the knee line, out to the eaves wall", () => {
  const f = planFrame(attic, { ...atticCfg, dormers: { auto: true, type: "shed", top: 800 } });
  const ds = f.openings.filter((o) => o.kind === "dormer");
  assert.equal(ds.length, 1);
  assert.equal(ds[0].side, "N");
  assert.deepEqual([ds[0].v0, ds[0].v1], [2950, 5050]);          // outer faces of the 100 walls beside it
  assert.equal(ds[0].dormerType, "shed");
  assert.ok(f.notes.some((n) => n.code === "N_DORMERS_FROM_PLAN"));
});

test("dormers from the plan: without a dormer config only suggested, not framed", () => {
  const f = planFrame(attic, atticCfg);
  assert.equal(f.openings.filter((o) => o.kind === "dormer").length, 0);
  assert.ok(f.notes.some((n) => n.code === "N_DORMER_CANDIDATES" && n.message.includes("2950-5050")));
});

test("dormers from the plan: a list in the config is taken as it is", () => {
  const f = planFrame(attic, { ...atticCfg, dormers: [{ label: "x", side: "N", from: 8000, to: 9500 }] });
  assert.deepEqual(f.openings.filter((o) => o.kind === "dormer").map((o) => o.label), ["dormer x"]);
  assert.ok(!f.notes.some((n) => n.code === "N_DORMER_CANDIDATES"));
});
