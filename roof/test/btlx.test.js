import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { planFrame, nodeWorld, frameBtlx } from "../src/index.js";

const planPath = fileURLToPath(new URL("../../example/haus.arch", import.meta.url));
const config = () => JSON.parse(readFileSync(new URL("../examples/haus.roof.json", import.meta.url), "utf8"));
const at = (p, x, y) => [0, 1, 2].map((i) => p.origin[i] + x * p.X[i] + y * p.Y[i]);

test("BTLx: every member a part; rafter cuts plumb at eaves and ridge, tops in the roof plane", () => {
  const f = planFrame(readFileSync(planPath, "utf8"), config(), { world: nodeWorld(planPath) });
  const ridgeTop = 8775;
  const { xml, parts } = frameBtlx(f, { ridgeTop });
  assert.equal(parts.length, f.members.length);
  assert.match(xml, /<BTLx xmlns="https:\/\/www.design2machine.com" Version="2.1.0"/);
  const tan = Math.tan((26 * Math.PI) / 180);
  const zTop = (x) => ridgeTop - Math.abs(x - f.ridge) * tan;
  for (const p of parts.filter((q) => q.m.type === "rafter")) {
    const [s, e] = p.procs;
    // start: plumb, the cut through the underside at X = 0 and the top at X = h tan a
    const u0 = at(p, s.x, 0), t0 = at(p, s.x + p.h * tan, p.h);
    assert.ok(Math.abs(u0[0] - t0[0]) < 0.01 && Math.abs(u0[1] - t0[1]) < 0.01, "start cut plumb");
    const u1 = at(p, e.x, 0), t1 = at(p, p.L, p.h);
    assert.ok(Math.abs(u1[0] - t1[0]) < 0.01 && Math.abs(u1[1] - t1[1]) < 0.01, "end cut plumb");
    // the top edge lies in the roof plane, both ends
    for (const t of [t0, t1]) assert.ok(Math.abs(t[2] - zTop(t[0])) < 0.5, `top in the roof plane ${t[2]} vs ${zTop(t[0])}`);
    assert.ok(Math.abs(e.incl - s.incl - 52) < 0.01, "90+a and 90-a");
  }
});
