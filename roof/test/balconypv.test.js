import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutBalconyPv, planFrame, pvSvg, pvCsv } from "../src/index.js";

const storey = (n, extra = "") => `level ${n} "L${n}" {
    wall exterior thickness 300 { (0,0) (12000,0) (12000,9000) (0,9000) close }
    room id=r${n} at (0,0) size 12000x9000 label "Room" uses living
    ${extra}
  }`;
const balconies = (n) => `outdoor id=b${n} balcony at (6000,9150) size 2510x1200 label "${n}b" rail left, right, bottom
    outdoor id=a${n} balcony at (1000,9150) size 2510x1200 label "${n}a" rail left, right, bottom
    outdoor id=l${n} balcony at (9000,9150) size 2510x1200 label "${n} open" rail none`;
const src = `plan "T" {
  units mm
  ${storey(0, balconies(0))}
  ${storey(1, balconies(1))}
  ${storey(2, "roof polygon (-400,-400) (12400,-400) (12400,9400) (-400,9400)")}
}`;
const run = (balconyPv, o = {}) => planFrame(src, { ridge: { axis: "x", at: 4500 }, pitch: 30, balconyPv, ...o });

test("one landscape module on every railed balcony of every storey, centred at the railing", () => {
  const f = run({ side: "S" });
  assert.deepEqual(f.balconyPv.map((x) => [x.level, x.count, x.balconies, x.tilt]), [[0, 2, 2, 90], [1, 2, 2, 90]]);
  const [a, b] = f.balconyPv[0].modules;
  assert.deepEqual([a.label, b.label], ["0a", "0b"]);
  assert.deepEqual([a.x0, a.x1, a.y0, a.y1], [1394, 3116, 10350, 10350]);
  assert.ok(f.notes.some((n) => n.code === "N_PV_BALCONY" && n.message.includes("4 modules")));
});

test("two landscape modules do not fit side by side on 2510: one, and a warning; two upright do", () => {
  const f = run({ side: "S", count: 2 });
  assert.equal(f.balconyPv[0].count, 2);
  assert.match(f.notes.find((n) => n.code === "W_PV_BALCONY_SHORT").message, /0a \(L0\): 1 of 2, 2510 wide, 3564 needed/);
  const p = run({ side: "S", count: 2, orientation: "portrait" });
  assert.equal(p.balconyPv[0].count, 4);
  assert.ok(!p.notes.some((n) => n.code === "W_PV_BALCONY_SHORT"));
});

test("the side, the storeys and bad values", () => {
  assert.equal(run({ side: "W" }).balconyPv[0].modules.length, 0);
  assert.ok(run({ side: "N" }).notes.some((n) => n.code === "W_PV_BALCONY_NONE"));
  assert.deepEqual(run({ side: "S", levels: [1] }).balconyPv.map((x) => x.level), [1]);
  assert.throws(() => layoutBalconyPv([], { side: "up" }), /balconyPv.side/);
  assert.throws(() => layoutBalconyPv([], { side: "S", count: 0 }), /count/);
});

test("plan and list: with and without a field on the roof", () => {
  for (const pv of [[], [{ side: "S" }]]) {
    const f = run({ side: "S" }, { pv }), roof = f.pv.reduce((s, x) => s + x.count, 0), svg = pvSvg(f);
    assert.ok(svg.includes(`${roof + 4} modules, ${((roof + 4) * 0.43).toFixed(2)} kWp`));
    assert.equal([...svg.matchAll(/<line class="rail"/g)].length, 2, "the storeys share a line in plan");
    assert.ok(!/NaN|undefined|Infinity/.test(svg));
    assert.equal(pvCsv(f).trim().split("\n").length, 1 + roof + 4);
  }
  assert.equal(run(undefined).balconyPv, undefined);
});
