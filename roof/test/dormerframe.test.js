import { test } from "node:test";
import assert from "node:assert/strict";
import { planFrame, partBody, bodyVolume } from "../src/index.js";
import { frameBtlx } from "../src/btlx.js";
import { planeCut, cutPlane } from "../src/timber.js";

const plan = `plan "Barn" {
  units mm
  level 0 "Loft" height 1200 {
    wall id=w exterior thickness 200 { (100,100) (9900,100) (9900,6900) (100,6900) close }
    room id=r at (200,200) size 9600x6600 label "Loft" uses storage
    column id=p at (4920,3420) size 160x160
    roof polygon (-1500,-1000) (11500,-1000) (11500,8000) (-1500,8000) edges eave verge eave verge pitch 28 eaves 816
  }
}`;
const cfg = (dormer = {}, boards = {}) => ({ rafter: { width: 100, clear: 800 }, align: 5450,
  dormers: [{ label: "S", side: "S", at: 5000, length: 1700, type: "gable", pitch: 28, top: 200, overhang: 300, front: 300, frame: true, ...dormer }],
  eavesBoarding: { thickness: 21, cover: 149, profile: "NF", notch: true, verge: true, ...boards }, btlx: { birdsmouth: { depth: 40, plate: 180 } },
  design: { snow: { sk: 3.91 }, g: 1, serviceClass: 2, wallPlates: { spacing: 2500, width: 180 }, posts: { plate: 1200 } } });
const o = { ridgeTop: 3214.2, ridgeJoint: "birdsmouth", birdsmouth: { depth: 40, plate: 180 }, trimmers: "double", supports: true };

test("a skew cut reads as in design2machine's example cut.btlx", () => {
  const q = { kind: "JackRafterCut", orient: "end", x: 740.709, angle: 55, incl: 45 };
  const xs = partBody({ L: 740.709, b: 180, h: 80, procs: [q] }).flat().filter((p) => p[0] > 1).map((p) => p[0]);
  for (const x of [614.671, 517.009, 643.047, 740.709]) assert.ok(xs.some((v) => Math.abs(v - x) < 0.01), `${x}`);
  const c = cutPlane(q), r = planeCut(c.p, c.n, "again");
  assert.deepEqual([r.orient, Math.round(r.angle * 1e6) / 1e6, Math.round(r.incl * 1e6) / 1e6], ["end", 55, 45]);
});

for (const side of ["S", "N"]) test(`framed gable dormer on ${side}: every purlin bears at both ends`, () => {
  const f = planFrame(plan, cfg({ side })), d = f.design.dormers[0], { timbers } = frameBtlx(f, o);
  assert.ok(d.framed && d.checks.every((c) => c.ok));
  const zs = (t) => t.vertices.map((v) => v[2]), of = (n) => timbers.filter((t) => t.designation === n), near = (a, b) => assert.ok(Math.abs(a - b) < 0.1, `${a} ${b}`);
  const [ridge] = of("dormer ridge purlin"), posts = of("dormer post"), [rail] = of("dormer head rail");
  near(Math.min(...zs(ridge)), Math.max(...posts.flatMap(zs)));                                          // on its post
  near(Math.min(...of("dormer side purlin").flatMap(zs)), Math.max(...zs(rail)));                         // on the head rail
  near(Math.min(...posts.flatMap(zs)), Math.max(...of("wall plate").filter((t) => t.side === side).flatMap(zs)));   // posts on the plate
  // the back end lies in the plane of the main rafters' top, over the upper header
  const seat = Math.max(...ridge.vertices.filter((v) => v[2] < Math.min(...zs(ridge)) + 0.1).map((v) => -Math.abs(-v[1] - 3500))), tan = Math.tan((28 * Math.PI) / 180);
  near(o.ridgeTop + seat * tan, Math.min(...zs(ridge)));
  assert.equal(of("valley board").length, 2); assert.equal(of("dormer jack rafter").length, 2);
  // mirrored halves are alike, bodies closed and right way round
  const v = of("dormer jack rafter").map((t) => t.volume); assert.ok(v[0] > 0 && Math.abs(v[0] - v[1]) < 10);
  assert.equal(of("trimming rafter").length, 4);
  // the lower header holds the eaves piece down
  assert.ok(d.holdDown[0].design < 0);
});

test("rafters let in for the boards, verge rafters wider where that is needed", () => {
  const f = planFrame(plan, cfg()), { xml, parts } = frameBtlx(f, o), n = f.boarding.notch;
  assert.deepEqual(n.verge, [-1300, -400, 10400, 11300]); assert.ok(n.eta <= 1);
  assert.deepEqual(Object.values(n.widths), [120, 120]);
  assert.equal((xml.match(/<Lap Name="notch for the verge boards"/g) ?? []).length, 8);
  const r = parts.find((p) => p.m.type === "rafter" && p.procs.some((q) => q.kind === "Lap" && q.length < p.L - 1)), lap = r.procs.find((q) => q.kind === "Lap");
  const without = bodyVolume(partBody({ ...r, procs: r.procs.filter((q) => q !== lap) }));
  assert.ok(without - r.volume > 21 * 100 * 1100 && without - r.volume < 21 * 100 * lap.length);
  assert.ok(f.boarding.verges.length === 4 && f.boarding.dormers.length === 1);
});

test("a gable dormer written in the plan gives the same frame as one in the config", () => {
  const line = "# @dormer down 4150 5850 ridge 3780 pitch 28 overhang 300 front 300 status new", { dormers, ...rest } = cfg();
  const src = plan.replace("    roof polygon", `    ${line}\n    roof polygon`), f = planFrame(src, { ...rest, dormerFrame: true }), g = planFrame(plan, cfg({ status: "new" }));
  assert.ok(f.notes.some((n) => n.code === "I_DORMER_PLAN"));
  assert.deepEqual(f.dormerFrames, g.dormerFrames); assert.deepEqual(f.cutList, g.cutList);
  assert.throws(() => planFrame(src, cfg()), /the plan has them/);
  assert.ok(planFrame(src.replace("4150 5850", "4250 5950"), { ...rest, dormerFrame: true }).notes.some((n) => n.code === "W_DORMER_PLAN"));
  assert.throws(() => planFrame(src.replace("down", "left"), rest), /gable, not an eave/);
});

test("a framed dormer needs height for its window and a place by at", () => {
  assert.throws(() => planFrame(plan, cfg({ top: 1700 })), /no height left|no room/);
  assert.throws(() => planFrame(plan, cfg({ at: undefined, length: undefined, from: 4150, to: 5850 })), /placed by at/);
  assert.throws(() => planFrame(plan, cfg({ frame: { purlin: [1, 2] } })), /not known/);
});
