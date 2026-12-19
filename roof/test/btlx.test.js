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

// a birdsmouth's plumb face stands over the support's downslope face, its seat level at the
// support's top and ending on the underside within the support
const notchCheck = (f, parts) => {
  const tan = Math.tan((26 * Math.PI) / 180), cos = Math.cos((26 * Math.PI) / 180);
  let n = 0;
  for (const p of parts.filter((q) => q.m.type === "rafter" || q.m.type === "rafter-cut")) {
    for (const q of p.procs.filter((r) => r.kind === "BirdsMouth")) {
      n += 1;
      const foot = at(p, q.x, 0);
      const vertex = [0, 1, 2].map((i) => foot[i] + q.t * [0, 0, 1][i]);
      // the vertex, plumb over the foot, lies inside the part at perpendicular depth q.depth
      assert.ok(Math.abs(q.depth - q.t * cos) < 1e-6);
      // the root (BTLx reference point) is the vertex: X = root, depth perpendicular = q.depth
      const root = at(p, q.root, q.depth);
      assert.ok(root.every((v, i) => Math.abs(v - vertex[i]) < 0.01), "root = vertex");
      assert.ok(Math.abs(q.incl1 - 26) < 1e-9 && Math.abs(q.incl2 - 116) < 1e-9);
      // seat: level from the vertex to the underside
      const along = q.t / tan; // plan distance from the plumb face to the seat's end
      const seat = at(p, q.x + along / cos, 0);
      assert.ok(Math.abs(seat[2] - vertex[2]) < 0.01, `seat level ${seat[2]} vs ${vertex[2]}`);
      assert.ok(q.depth <= p.h / 4 + 1e-6 && along <= q.support + 1e-6, "depth within h/4 and the seat within the support");
    }
  }
  return n;
};

test("BTLx: birdsmouths over the wall plates and purlins, ridge joint butt by default", () => {
  const f = planFrame(readFileSync(planPath, "utf8"), config(), { world: nodeWorld(planPath) });
  const { xml, parts } = frameBtlx(f, { ridgeTop: 8775 });
  const rafters = parts.filter((q) => q.m.type === "rafter");
  // every whole rafter is notched onto its wall plate
  for (const p of rafters) assert.ok(p.procs.some((q) => q.kind === "BirdsMouth" && /wall plate/.test(q.what)), `rafter ${p.n} on its plate`);
  assert.ok(notchCheck(f, parts) >= rafters.length);
  assert.match(xml, /<BirdsMouth Name="birdsmouth, wall plate W"/);
  // butt: the rafters end at the ridge beam's face, no notch on it
  assert.ok(!xml.includes("birdsmouth, ridge beam"));
  assert.equal(frameBtlx(f, { ridgeTop: 8775, birdsmouth: false }).xml.includes("<BirdsMouth"), false);
});

test("BTLx: ridge joint birdsmouth: rafters run to the ridge line, the beam's top at the seat", () => {
  const f = planFrame(readFileSync(planPath, "utf8"), config(), { world: nodeWorld(planPath) });
  const ridgeTop = 8775;
  const { parts } = frameBtlx(f, { ridgeTop, ridgeJoint: "birdsmouth" });
  const beam = parts.find((q) => q.m.type === "ridge");
  const beamTop = beam.origin[2] + beam.h;
  for (const p of parts.filter((q) => q.m.type === "rafter")) {
    const e = p.procs[1];
    const top = at(p, p.L, p.h);
    assert.ok(Math.abs(top[0] - f.ridge) < 0.5, `rafter ${p.n} ends at the ridge line (${top[0]})`);
    assert.ok(Math.abs(top[2] - ridgeTop) < 0.5);
    assert.match(e.what, /ridge cut/);
    const r = p.procs.find((q) => q.kind === "BirdsMouth" && q.what === "birdsmouth, ridge beam");
    assert.ok(r, `rafter ${p.n} notched onto the ridge beam`);
    const foot = at(p, r.x, 0);
    assert.ok(Math.abs(foot[2] + r.t - beamTop) < 0.5, "seat on the beam's top");
  }
  notchCheck(f, parts);
  assert.throws(() => frameBtlx(f, { ridgeJoint: "lap" }), /ridgeJoint/);
});

test("BTLx: status per member (new / existing / modified) as Package and UserAttribute", () => {
  const f = planFrame(readFileSync(planPath, "utf8"), config(), { world: nodeWorld(planPath) });
  const all = frameBtlx(f, { ridgeTop: 8775 });
  assert.ok(all.parts.every((p) => p.status === "new"));
  assert.equal((all.xml.match(/<UserAttribute Name="Status" Value="new"\/>/g) ?? []).length, all.parts.length);
  const { xml, parts } = frameBtlx(f, { ridgeTop: 8775, exportExisting: true, status: { default: "existing", "rafter-cut": "modified", header: "new" } });
  for (const p of parts) {
    const want = p.m.type === "rafter-cut" ? "modified" : p.m.type === "header" ? "new" : "existing";
    assert.equal(p.status, want, `${p.m.type} ${p.n}`);
  }
  assert.match(xml, /Designation="ridge beam"[^>]*Package="existing"/);
  assert.throws(() => frameBtlx(f, { status: "old" }), /btlx.status/);
});

test("BTLx: existing roof: only the new parts go out, with the hardware they need", () => {
  const cfg = config();
  cfg.roofStatus = "existing";
  const win = cfg.roofWindows[0];
  win.status = "new";
  const f = planFrame(readFileSync(planPath, "utf8"), cfg, { world: nodeWorld(planPath) });
  assert.equal(f.roofStatus, "existing");
  assert.equal(f.roofStatusFrom, "config");
  const newOp = f.openings.find((op) => op.label === `roof window ${win.label}`);
  assert.equal(newOp.status, "new");
  assert.ok(f.openings.filter((op) => op !== newOp).every((op) => op.status === "existing"));
  assert.ok(f.notes.some((n) => n.code === "W_OPENING_STATUS"));
  const { xml, parts, exported, hardware } = frameBtlx(f, { ridgeTop: 8775 });
  // exported: the new window's headers (and doublings, if its trimming rafters need more width), nothing else
  assert.ok(exported.length > 0 && exported.every((p) => p.status === "new"));
  for (const p of exported) assert.ok(p.doubling || (p.m.type === "header" && p.m.label === `header, ${newOp.label}`), `${p.m.type} ${p.m.label}`);
  assert.ok(!xml.includes('Designation="ridge beam"'));
  // the other openings' headers and the ridge beam and rafters stay existing, not exported
  assert.ok(parts.filter((p) => p.m.type === "rafter" && !p.doubling).every((p) => p.status === "existing"));
  // hardware: 2 hangers a new header
  const hdrs = exported.filter((p) => p.m.type === "header").length;
  const hh = hardware.filter((h) => /header to trimming rafter/.test(h.item)).reduce((a, h) => a + h.count, 0);
  assert.equal(hh, 2 * hdrs);
  assert.match(xml, /<UserAttribute Name="Roof" Value="existing"\/>/);
  assert.match(xml, /<UserAttribute Name="Hardware" Value="2 x joist hanger/);
});
