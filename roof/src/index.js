// archlang-roof: a timber roof frame for an ArchLang plan.
//
// ArchLang draws a roof as its eaves outline only (`roof polygon …` / `roof overhang …`), with no
// pitch, ridge or structure. This package reads that outline and the plan's chimneys from the
// resolved plan (the public `resolvePlan`), takes the rest (ridge, pitch, sections, spacing,
// roof windows) from a small config, and lays out the ridge beam, the rafters and the headers.
//
// Not part of ArchLang and not reviewed by its maintainers. Not a structural design and not a
// structural check: sections and spacing are what you give it, nothing is sized or verified.

import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { resolvePlan } from "@chanmeng666/archlang";
import { layoutFrame, ringBox, isRectangle, sideNames, cutList } from "./layout.js";
import { layoutPv } from "./pv.js";

export { layoutFrame, cutList, ringBox } from "./layout.js";
export { frameSvg } from "./svg.js";
export { layoutPv } from "./pv.js";

/** A World for `resolvePlan` that reads imported `.arch` modules next to the plan file. */
export function nodeWorld(planPath) {
  const dir = dirname(planPath);
  return {
    read(p) {
      if (!p.endsWith(".arch")) return null;
      try { return readFileSync(normalize(join(dir, p)), "utf8"); } catch { return null; }
    },
  };
}

const DEFAULTS = {
  pitch: undefined,
  ridgeBeam: { width: 160, depth: 240 },
  rafter: { width: 100, depth: 200, clear: 680 },
  chimneyClearance: 60,
  roofWindows: [],
};

/**
 * Resolve the plan and lay out its roof frame.
 *
 * @param {string} source   the .arch source
 * @param {object} config   see README (level, ridge {axis, at}, pitch, ridgeBeam, rafter, align,
 *                          chimneyClearance, roofWindows, roof)
 * @param {{world?: object}} [opts]
 */
export function planFrame(source, config, opts = {}) {
  const cfg = { ...DEFAULTS, ...config, rafter: { ...DEFAULTS.rafter, ...config.rafter }, ridgeBeam: { ...DEFAULTS.ridgeBeam, ...config.ridgeBeam } };
  if (!cfg.ridge || !["x", "y"].includes(cfg.ridge.axis) || typeof cfg.ridge.at !== "number") {
    throw new Error('config.ridge must be { "axis": "x" | "y", "at": <mm> }: ArchLang\'s roof has no ridge.');
  }
  const okPitch = (p) => p > 0 && p < 75;
  if (!(typeof cfg.pitch === "number" ? okPitch(cfg.pitch) : cfg.pitch && Object.values(cfg.pitch).length === 2 && Object.values(cfg.pitch).every(okPitch))) {
    throw new Error('config.pitch must be the roof pitch in degrees, or one per side ({ "W": 26, "E": 32 }): ArchLang\'s roof has no pitch.');
  }

  const { levels, diagnostics } = resolvePlan(source, { world: opts.world });
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length) throw new Error("The plan does not compile: " + errors.map((e) => e.message).join("; "));
  const level = cfg.level === undefined ? levels.at(-1) : levels.find((l) => l.level === cfg.level);
  if (!level) throw new Error(`The plan has no level ${cfg.level}.`);
  const ir = level.ir;

  const axis = cfg.ridge.axis;
  const roofs = ir.elements.filter((e) => e.kind === "roof");
  const roof = typeof cfg.roof === "number" ? roofs[cfg.roof]
    : roofs.find((r) => { const b = ringBox(r.ring, axis); return b.u0 < cfg.ridge.at && cfg.ridge.at < b.u1; });
  if (!roof) throw new Error(`Level ${level.level} has no roof across the ridge line ${cfg.ridge.at}.`);
  const box = ringBox(roof.ring, axis);
  const notes = [];
  if (!isRectangle(roof.ring)) {
    notes.push({ code: "W_ROOF_NOT_RECTANGLE", message: "The roof outline is not a rectangle; the frame uses its bounding box (a plain gable roof only)." });
  }

  const [sideLo, sideHi] = sideNames(axis);
  const side = (u) => (u < cfg.ridge.at ? sideLo : sideHi);
  const loc = (x, y) => (axis === "y" ? { u: x, v: y } : { u: y, v: x });
  const openings = [];

  // chimneys: the plan's `wall … chimney` rings on this level, faces outside plus the clearance
  // only chimneys under THIS roof (a level can carry several buildings' roofs)
  for (const w of ir.walls.filter((w) => w.category === "chimney")) {
    const pts = w.points.map((p) => loc(p.x, p.y));
    if (!pts.every((p) => p.u > box.u0 && p.u < box.u1 && p.v > box.v0 && p.v < box.v1)) continue;
    const t = (w.thickness ?? 0) / 2 + cfg.chimneyClearance;
    const o = {
      label: `chimney ${w.id}`, kind: "chimney",
      u0: Math.min(...pts.map((p) => p.u)) - t, u1: Math.max(...pts.map((p) => p.u)) + t,
      v0: Math.min(...pts.map((p) => p.v)) - t, v1: Math.max(...pts.map((p) => p.v)) + t,
    };
    o.side = side((o.u0 + o.u1) / 2);
    openings.push(o);
  }
  // roof windows (until ArchLang has its own `roof_window`): centre `at` along the ridge, `across`
  // the plan position of its centre, `length` measured along the slope
  for (const [i, rw] of cfg.roofWindows.entries()) {
    const sd = rw.side ?? side(rw.across);
    const cos = Math.cos(((typeof cfg.pitch === "number" ? cfg.pitch : cfg.pitch[sd]) * Math.PI) / 180);
    const run = (rw.length * cos) / 2;
    openings.push({
      label: `roof window ${rw.label ?? i + 1}`, kind: "window", side: sd,
      u0: rw.across - run, u1: rw.across + run, v0: rw.at - rw.width / 2, v1: rw.at + rw.width / 2,
    });
  }

  const frame = layoutFrame({
    box, axis, ridge: cfg.ridge.at, pitch: cfg.pitch,
    ridgeBeam: cfg.ridgeBeam, rafter: cfg.rafter, align: cfg.align, openings,
  });
  frame.notes.unshift(...notes);
  frame.level = level.level;
  frame.levelName = level.name;
  frame.ring = roof.ring;
  frame.walls = ir.walls.map((w) => ({ points: w.points, closed: w.closed, thickness: w.thickness, category: w.category }));
  frame.cutList = cutList(frame.members);
  // PV fields, one per entry of config.pv (a slope each)
  frame.pv = (cfg.pv ?? []).map((p) => layoutPv(frame, p, cfg.ridgeBeam.width));
  for (const f of frame.pv) frame.notes.push(...f.notes);
  return frame;
}

/** The PV modules as CSV: side, row, column, plan rectangle (x, y), slope distances, mm. */
export function pvCsv(frame) {
  const P = (u, v) => (frame.axis === "y" ? [u, v] : [v, u]);
  const rows = ["side,row,col,x0,y0,x1,y1,slope_from,slope_to,wp"];
  for (const f of frame.pv ?? []) {
    for (const mo of f.modules) {
      const [xa, ya] = P(mo.u0, mo.v0), [xb, yb] = P(mo.u1, mo.v1);
      rows.push([f.side, mo.row, mo.col, xa, ya, xb, yb, mo.s0, mo.s1].map((x) => (typeof x === "number" ? Math.round(x) : x)).join(",") + "," + f.module.wp);
    }
  }
  return rows.join("\n") + "\n";
}

/** The cut list as CSV (type, section, length mm, count). */
export function cutListCsv(rows) {
  return "type,section_mm,length_mm,count\n" + rows.map((r) => `${r.type},${r.section.replace(/ /g, "")},${r.length},${r.count}`).join("\n") + "\n";
}
