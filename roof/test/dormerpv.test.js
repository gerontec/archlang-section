import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { layoutDormerPv, dormerRoof, planFrame, nodeWorld, pvSvg, pvCsv } from "../src/index.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const planPath = here("../../example/haus.arch"), plan = readFileSync(planPath, "utf8");
const config = () => JSON.parse(readFileSync(here("../examples/haus.roof.json"), "utf8"));
const run = (c) => planFrame(plan, c, { world: nodeWorld(planPath) });

const frame = { axis: "x", pitch: 30 };
const pv = { margins: { ridge: 15, eaves: 0 } };
const gable = (o = {}) => ({ label: "dormer 1", kind: "dormer", side: "S", dormerType: "gable", dormerPitch: 15, u0: 8120, u1: 11085, v0: 3750, v1: 6350, overhang: 380, front: 11785, pv, ...o });

// every corner inside the dormer roof: beside the ridge by no more than its half, past the valley, behind the front
const inside = (f, op, fr = frame) => {
  const R = dormerRoof(fr, op), apex = R.U(0);
  for (const m of f.modules) for (const v of [m.v0, m.v1]) for (const u of [m.u0, m.u1]) {
    const a = Math.abs(u - apex), d = Math.abs(v - R.vm);
    assert.ok(d <= R.half + 1e-6 && a >= R.valley(d) - 1e-6 && a <= R.depth + 1e-6, `module ${m.row}.${m.col}`);
  }
};

test("a gable dormer 2600 wide with 380 overhang takes four modules, two a face, on its own roof", () => {
  const f = layoutDormerPv(frame, gable());
  assert.equal(f.count, 4);
  assert.deepEqual(f.perRow, [2, 2]);
  assert.equal(f.orientation, "portrait");
  assert.equal(f.kwp, 1.72);
  inside(f, gable());
  for (const m of f.modules) assert.equal(m.face, m.v1 <= 5050 ? "W" : "E");
  // the module's plan width is foreshortened by the dormer's pitch
  for (const m of f.modules) assert.ok(Math.abs(m.v1 - m.v0 - 1722 * Math.cos(Math.PI / 12)) < 1e-6);
});

test("the mirrored dormer on the other slope is the mirror image", () => {
  const f = layoutDormerPv(frame, gable()), op = gable({ side: "N", u0: -11085, u1: -8120, front: -11785 });
  const g = layoutDormerPv(frame, op);
  inside(g, op);
  assert.deepEqual(g.modules.map((m) => [m.v0, -m.u1, -m.u0].map(Math.round)), f.modules.map((m) => [m.v0, m.u0, m.u1].map(Math.round)));
});

test("a dormer roof too small for the module says so; landscape takes only one a face past the valleys", () => {
  assert.equal(layoutDormerPv(frame, gable({ overhang: 300, pv: { ...pv, orientation: "portrait" } })).notes[0].code, "W_PV_DORMER_EMPTY");
  assert.equal(layoutDormerPv(frame, gable({ overhang: 300 })).orientation, "landscape");
  const l = layoutDormerPv(frame, gable({ pv: { ...pv, orientation: "landscape" } }));
  assert.equal(l.count, 2);
});

test("a shed dormer takes one face down the slope", () => {
  const op = gable({ dormerType: "shed", pv: true });
  const f = layoutDormerPv(frame, op);
  assert.deepEqual(f.faces, ["S"]);
  assert.ok(f.count > 0);
  inside(f, op);
});

test("in the plan: the main field keeps off the dormer roof, the dormer carries the PV, plan and list show it", () => {
  const c = config();
  c.pv = [{ side: "E", margins: { opening: 0 } }];
  c.dormer = { side: "E", type: "gable", length: 3000, top: 300 };
  const bare = run(c);
  c.dormer = { ...c.dormer, overhang: 400, pv: {} };
  const f = run(c), op = f.openings.find((o) => o.kind === "dormer"), [main, on] = f.pv;
  assert.equal(f.pv.length, 2);
  assert.ok(on.dormer === op.label && on.count > 0);
  inside(on, op, f);
  for (const m of main.modules) assert.ok(m.v1 <= op.v0 - 400 + 1e-6 || m.v0 >= op.v1 + 400 - 1e-6 || m.u1 <= op.u0 + 1e-6 || m.u0 >= op.u1 - 1e-6);
  assert.ok(f.design.dormers[0].P.G > bare.design.dormers[0].P.G);
  assert.equal(f.design.dormers[0].P.S, bare.design.dormers[0].P.S);
  assert.ok(f.notes.some((n) => n.code === "N_PV_DORMER") && !f.notes.some((n) => n.code === "W_DORMER_PV"));
  assert.ok(bare.notes.some((n) => n.code === "W_DORMER_PV") && bare.openings.every((o) => o.overhang === undefined));
  const svg = pvSvg(f);
  assert.equal([...svg.matchAll(/class="module"/g)].length, main.count + on.count);
  assert.ok(!/NaN|undefined/.test(svg));
  assert.equal(pvCsv(f).trim().split("\n").length, 1 + main.count + on.count);
});

test("dormers read off the plan: `width` as built keeps their centres and widens the opening", () => {
  const src = `plan "T" {
    units mm
    level 0 "GF" {
      wall exterior thickness 300 { (0,0) (20000,0) (20000,10000) (0,10000) close }
      room id=g at (0,0) size 20000x10000 label "Ground"
    }
    level 1 "Attic" {
    wall exterior thickness 300 { (0,0) (20000,0) (20000,10000) (0,10000) close }
    wall partition thickness 100 { (0,8000) (8000,8000) (8000,10000) }
    wall partition thickness 100 { (20000,8000) (11000,8000) (11000,10000) }
    room id=r polygon (0,0) (20000,0) (20000,8000) (11000,8000) (11000,10000) (8000,10000) (8000,8000) (0,8000) label "Living" uses living
    room id=s1 at (0,8000) size 8000x2000 label "Store" uses storage
    room id=s2 at (11000,8000) size 9000x2000 label "Store 2" uses storage
    roof overhang 400
    }
  }`;
  const at = (o) => planFrame(src, { ridge: { axis: "x", at: 5000 }, pitch: 30, dormers: { auto: true, type: "gable", pitch: 15, top: 1500, ...o } });
  const a = at({}).openings.find((x) => x.kind === "dormer"), f = at({ width: 3600, overhang: 0, pv }), b = f.openings.find((x) => x.kind === "dormer");
  assert.ok(a.v1 - a.v0 < 3600);
  assert.equal(b.v1 - b.v0, 3600);
  assert.equal(a.v0 + a.v1, b.v0 + b.v1);
  assert.ok(f.notes.some((n) => n.code === "N_DORMER_WIDTH"));
  assert.ok(f.pv[0].count >= 4);
  inside(f.pv[0], b, f);
});
