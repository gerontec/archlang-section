// Everything the IFC writer needs from a plan, as one JSON object on stdout:
//   node arch_facts.mjs plan.arch
// scene  the Scene3D of archlang-3d (joined wall footprints, openings, storeys), micrometres, page axes
// nodes  its closed solids for what has no simple profile (slabs, stairs, roofs, doors, furniture ...)
// info   per storey what Scene3D leaves out: room labels, wall centrelines, load_bearing
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, resolvePlan } from "@chanmeng666/archlang";
import { adaptPlan, buildMesh } from "@chanmeng666/archlang-3d";
import { makeNodeWorld } from "@chanmeng666/archlang-3d/node";

const file = resolve(process.argv[2]);
const source = readFileSync(file, "utf8");
const world = makeNodeWorld(dirname(file), dirname(file));

const adapted = adaptPlan(source, { world });
if (!adapted.ok) {
  process.stderr.write(`${adapted.refusal.code}: ${adapted.refusal.message}\n`);
  process.exit(2);
}
const { scene } = adapted;
const mesh = buildMesh(scene);
const resolved = resolvePlan(source, { world });
const summary = describe(source, { world });

const irs = resolved.levels?.length ? resolved.levels : [{ level: scene.levels[0].level, ir: resolved.ir }];
const rooms = summary.levels?.length ? summary.levels : [{ level: scene.levels[0].level, rooms: summary.rooms }];

const info = irs.map(({ level, ir }) => ({
  level,
  rooms: (rooms.find((r) => r.level === level)?.rooms ?? []).map((r) => ({ id: r.id, label: r.label ?? null, uses: r.uses ?? [] })),
  walls: ir.walls.map((w) => ({
    id: w.id,
    points: w.points.map((p) => [p.x, p.y]),
    closed: !!w.closed,
    curved: (w.arcs ?? []).some(Boolean),
    load_bearing: !!w.loadBearing,
  })),
}));

process.stdout.write(JSON.stringify({ scene, info, warnings: (adapted.warnings ?? []).map((w) => `${w.code}: ${w.message}`), assumptions: mesh.assumptions, nodes: mesh.nodes.filter((n) => n.kind !== "wall") }));
