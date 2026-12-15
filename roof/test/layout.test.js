import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { layoutFrame, cutList, planFrame, nodeWorld, frameSvg } from "../src/index.js";

const base = {
  box: { u0: 0, u1: 8000, v0: 0, v1: 6000 }, axis: "y", ridge: 4000, pitch: 30,
  ridgeBeam: { width: 160, depth: 240 }, rafter: { width: 100, depth: 200, clear: 680 },
};

test("rafters sit on the grid, one bay centred on align", () => {
  const f = layoutFrame({ ...base, align: 3000 });
  assert.ok(f.lines.includes(3000 + 390) && f.lines.includes(3000 - 390));
  for (let i = 1; i < f.lines.length; i++) assert.equal(Math.round(f.lines[i] - f.lines[i - 1]), 780);
  assert.ok(f.lines[0] - 50 >= 0 && f.lines.at(-1) + 50 <= 6000);
});

test("a window as wide as the clear spacing in one bay cuts no rafter", () => {
  const f = layoutFrame({ ...base, align: 3000, openings: [{ label: "w", kind: "window", side: "W", u0: 1500, u1: 2500, v0: 2660, v1: 3340 }] });
  const op = f.openings[0];
  assert.equal(op.cuts.length, 0);
  assert.equal(f.members.filter((m) => m.type === "header").length, 2);
  assert.equal(f.members.find((m) => m.type === "header").length, 680);
  assert.equal(f.members.filter((m) => m.type === "rafter-cut").length, 0);
});

test("a wider opening cuts the rafter and is trimmed to the whole rafters beside it", () => {
  const f = layoutFrame({ ...base, align: 3000, openings: [{ label: "c", kind: "chimney", side: "E", u0: 5000, u1: 5600, v0: 3200, v1: 3700 }] });
  const op = f.openings[0];
  assert.deepEqual(op.cuts, [3390]);
  const hs = f.members.filter((m) => m.type === "header");
  assert.equal(hs.length, 2);
  assert.equal(hs[0].length, 1460); // 2 bays + 1 rafter between the carrying rafters' faces
  const pieces = f.members.filter((m) => m.type === "rafter-cut");
  assert.equal(pieces.length, 2);
  assert.ok(pieces.every((p) => p.u1 <= 4900 || p.u0 >= 5700));
  assert.ok(f.notes.some((n) => n.code === "N_CHIMNEY_TRIMMED"));
});

test("cut list groups by type, section and length", () => {
  const f = layoutFrame({ ...base, align: 3000 });
  const rows = cutList(f.members);
  assert.equal(rows[0].type, "ridge");
  assert.equal(rows.find((r) => r.type === "rafter").count, 2 * f.lines.length);
});

test("example house: 20 rafters a slope, chimney trimmed, all roof windows in one bay", () => {
  const plan = fileURLToPath(new URL("../../example/haus.arch", import.meta.url));
  const cfg = JSON.parse(readFileSync(new URL("../examples/haus.roof.json", import.meta.url), "utf8"));
  const f = planFrame(readFileSync(plan, "utf8"), cfg, { world: nodeWorld(plan) });
  assert.equal(f.lines.length, 20);
  const ch = f.openings.find((o) => o.kind === "chimney");
  assert.equal(ch.cuts.length, 1);
  assert.ok(f.openings.filter((o) => o.kind === "window").every((o) => o.fits));
  assert.match(frameSvg(f), /^<svg/);
});

test("asymmetric gable: off-centre ridge and a pitch per side", () => {
  const f = layoutFrame({ ...base, ridge: 2000, pitch: { W: 45, E: 30 }, align: 3000 });
  const w = f.members.find((m) => m.type === "rafter" && m.side === "W");
  const e = f.members.find((m) => m.type === "rafter" && m.side === "E");
  assert.equal(w.length, Math.round((2000 - 80) / Math.cos(Math.PI / 4)));
  assert.equal(e.length, Math.round((8000 - 2080) / Math.cos(Math.PI / 6)));
  assert.ok(f.notes.some((n) => n.code === "N_ASYMMETRIC"));
});

test("Haus Nord: asymmetric ridge, the other house's chimney is not under this roof", () => {
  const plan = fileURLToPath(new URL("../../example/haus.arch", import.meta.url));
  const cfg = JSON.parse(readFileSync(new URL("../examples/haus_nord.roof.json", import.meta.url), "utf8"));
  const f = planFrame(readFileSync(plan, "utf8"), cfg, { world: nodeWorld(plan) });
  assert.equal(f.openings.length, 0);
  assert.equal(f.lines.length, 12);
});

test("PV: rows from below a window to the ridge, window kept free, lane north of it", async () => {
  const { layoutPv } = await import("../src/pv.js");
  const f = layoutFrame({ ...base, box: { u0: 0, u1: 12000, v0: 0, v1: 6000 }, ridge: 6000, pitch: 30, align: 3000,
    openings: [{ label: "roof window w", kind: "window", side: "W", u0: 1800, u1: 2800, v0: 2660, v1: 3340 }] });
  const pv = layoutPv(f, {
    side: "W", module: { length: 1700, width: 1000, wp: 400 }, columns: 5,
    margins: { verge: 200, opening: 300, ridge: 300 },
    firstRow: { below: "w", gap: 200 }, lanes: [{ from: "w", towards: "N" }], slide: false,
  }, 160);
  const s = (u) => u / Math.cos(Math.PI / 6);
  const top1 = pv.modules.filter((m) => m.row === 1)[0].s1;
  assert.ok(Math.abs(top1 - (s(1800) - 200)) < 1e-6);            // row 1 ends 200 below the window
  for (const m of pv.modules) {                                    // nothing within 300 of the window
    const clear = m.v1 <= 2660 - 300 + 1e-6 || m.v0 >= 3340 + 300 - 1e-6 || m.s1 <= s(1800) - 200 + 1e-6 || m.s0 >= s(2800) + 300 - 1e-6;
    assert.ok(clear);
  }
  const r2 = pv.modules.filter((m) => m.row === 2);
  assert.ok(r2.length > 0 && r2.every((m) => m.v0 >= 3340));       // lane: nothing north (smaller v) of it in its rows
  assert.equal(pv.count, pv.modules.length);
});

test("example house PV: 7 / 3 / 7 round the west roof window", () => {
  const plan = fileURLToPath(new URL("../../example/haus.arch", import.meta.url));
  const cfg = JSON.parse(readFileSync(new URL("../examples/haus.roof.json", import.meta.url), "utf8"));
  const f = planFrame(readFileSync(plan, "utf8"), cfg, { world: nodeWorld(plan) });
  assert.deepEqual(f.pv[0].perRow, [7, 3, 7]);
});
