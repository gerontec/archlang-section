#!/usr/bin/env node
// archlang-roof <plan.arch> --config <frame.json> [-o <out prefix>] [--png]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { planFrame, planFrameAgainst, demolishCsv, nodeWorld, frameSvg, postsSvg, cutListCsv, pvCsv, pvSvg, facadeSvg, designReport, frameBtlx } from "./index.js";

if (process.argv[2] === "compare") {
  // the carpenter's BTLx against ours (src/btlxcompare.js); exit code 1 when they differ, as diff does
  const { readBtlx, btlxText, compareBtlx, compareText, compareCsv } = await import("./btlxcompare.js");
  const usage = "usage: archlang-roof compare <ours.btlx> <theirs.btlx> [-o changes.csv] [--tol 2]\n\nLists the timbers that are new, gone or changed (section, length, place, grade, processings).\n--tol: mm of place and length that count as the same. Exit code 0: the same, 1: differences.";
  let args;
  try { args = parseArgs({ args: process.argv.slice(3), allowPositionals: true, options: { out: { type: "string", short: "o" }, tol: { type: "string" }, help: { type: "boolean", short: "h" } } }); } catch (e) { console.error(`${e.message}\n${usage}`); process.exit(2); }
  const { values: v, positionals: files } = args, tol = v.tol === undefined ? 2 : Number(v.tol);
  if (v.help || files.length !== 2 || !(tol >= 0)) { console.log(usage); process.exit(v.help ? 0 : 2); }
  const [ours, theirs] = files.map((f) => { try { return readBtlx(btlxText(readFileSync(f))); } catch (e) { console.error(`${f}: ${e.message}`); process.exit(2); } });
  const r = compareBtlx(ours, theirs, { tol });
  for (const l of compareText(r)) console.log(l);
  if (v.out) { mkdirSync(dirname(resolve(v.out)), { recursive: true }); writeFileSync(v.out, compareCsv(r)); console.log(`wrote ${v.out}`); }
  process.exit(r.changed.length || r.gone.length || r.added.length ? 1 : 0);
}
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: "string", short: "c" },
    out: { type: "string", short: "o" },
    scale: { type: "string" },
    png: { type: "boolean" },
    btlx: { type: "boolean" },
    mesh: { type: "boolean" },
    simple: { type: "boolean" },
    dormer: { type: "string" },
    "dormer-type": { type: "string" },
    "no-design": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
});
if (values.help || positionals.length !== 1 || !values.config) {
  console.log(`usage: archlang-roof <plan.arch> --config <frame.json> [-o out/prefix] [--scale 50] [--png]
                     [--dormer <side>] [--no-design] [--btlx] [--mesh] [--simple]
       archlang-roof compare <ours.btlx> <theirs.btlx> [-o changes.csv] [--tol 2]

Writes <prefix>.frame.svg (framing plan), <prefix>.frame.json (members, openings, notes) and
<prefix>.cutlist.csv, and <prefix>.pv.csv and <prefix>.pv.svg (PV layout plan) when the config has
PV fields; with design.posts also <prefix>.posts.svg (posts and head braces from the side). With a "design" block in
the config it also picks the sections (preliminary design after EN 1995-1-1 with the German
National Annex) and writes <prefix>.design.md for the structural engineer.

  --dormer <side>  add a dormer in the middle of that slope (W/E or N/S), about a third of
                   the house's longer side, rounded to whole rafter bays
  --dormer-type <shed|gable>  shed dormer (default) or gable dormer
  --no-design      ignore the config's design block (sections as given)
  --btlx           also write <prefix>.btlx (BTLx 2.1.0 for joinery software and machines):
                   every member placed, rafter end cuts and birdsmouths over the wall plates
                   and purlins; config btlx.ridgeTop = height of the rafters' top at the ridge
                   line (mm), btlx.ridgeJoint "butt" (default) or "birdsmouth", btlx.birdsmouth
                   { depth, plate } or false, btlx.status "new" | "existing" | "modified"
                   or a map by kind (ridge, purlin, rafter, rafter-cut, header, trimmer,
                   default). Rudimentary: check it in a viewer
  --mesh           polygon roof: also write <prefix>.roof.obj, the roof as one closed solid for a
                   3D view (metres, y up), and the same mesh as "mesh" in <prefix>.frame.json (mm)
  --simple         polygon roof: frame it as before glulam, even if the config says design.frame "ridge": slender
                   solid purlins on posts, collar ties and struts, no ridge beam. This is also
                   the default (design.frame left out or "auto")

A polygon roof with a design block is always reckoned both ways, purlins on posts and glulam ridge
beams; <prefix>.delta.csv holds the difference of their load points (kN).

A preliminary design, not a structural proof; not an electrical or fire-safety design.`);
  process.exit(values.help ? 0 : 2);
}
const plan = resolve(positionals[0]);
const config = JSON.parse(readFileSync(values.config, "utf8"));
if (values.simple) {
  if (!config.polygonRoof?.design) { console.error("--simple needs a config with polygonRoof and its design block."); process.exit(2); }
  config.polygonRoof.design.frame = "simple";
}
if (config.polygonRoof) {
  // polygon mode: an orthogonal outline with gables, hips and valleys (src/hipped.js)
  const { planPolygonRoof, polygonRoofSvg, polygonCutListCsv } = await import("./hipped.js");
  const f = planPolygonRoof(readFileSync(plan, "utf8"), config, { world: nodeWorld(plan) });
  const prefix = values.out ?? basename(plan, extname(plan));
  mkdirSync(dirname(resolve(prefix)), { recursive: true });
  if (values.mesh) {
    const { roofMesh, roofObj } = await import("./mesh.js");
    f.mesh = roofMesh(f, { thickness: config.polygonRoof.thickness });
    writeFileSync(prefix + ".roof.obj", roofObj(f.mesh));
  }
  const svg = polygonRoofSvg(f, { scale: values.scale ? Number(values.scale) : 50 });
  writeFileSync(prefix + ".frame.svg", svg);
  writeFileSync(prefix + ".frame.json", JSON.stringify(f, null, 2) + "\n");
  writeFileSync(prefix + ".cutlist.csv", polygonCutListCsv(f));
  if (values.png) {
    const { renderPngFromSvg } = await import("@chanmeng666/archlang");
    writeFileSync(prefix + ".frame.png", await renderPngFromSvg(svg));
  }
  if (f.design?.delta) writeFileSync(prefix + ".delta.csv", (await import("./delta.js")).deltaCsv(f.design.delta));
  for (const n of f.notes) console.log(`${n.code}: ${n.message}`);
  console.log(`wrote ${prefix}.frame.svg, .frame.json, .cutlist.csv${f.design?.delta ? ", .delta.csv" : ""}${values.mesh ? ", .roof.obj" : ""}${values.png ? ", .frame.png" : ""}`);
  process.exit(0);
}
if (config.leanTo) {
  // lean-to mode: a shed roof against the house, wrapped round its corners (see src/leanto.js)
  const { planLeanTo, leanToSvg, leanToReport, leanToBtlx, leanToCutListCsv } = await import("./leanto.js");
  if (values["no-design"]) delete config.design;
  const f = planLeanTo(readFileSync(plan, "utf8"), config, { world: nodeWorld(plan) });
  const prefix = values.out ?? basename(plan, extname(plan));
  mkdirSync(dirname(resolve(prefix)), { recursive: true });
  const svg = leanToSvg(f, { scale: values.scale ? Number(values.scale) : 50 });
  writeFileSync(prefix + ".frame.svg", svg);
  writeFileSync(prefix + ".cutlist.csv", leanToCutListCsv(f));
  if (f.design) writeFileSync(prefix + ".design.md", leanToReport(f, { plan: basename(plan) }));
  if (values.btlx) {
    const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const { xml, hardware } = leanToBtlx(f, { project: config.btlx?.project ?? basename(prefix), fileName: basename(prefix) + ".btlx", sourceFile: basename(plan), version });
    writeFileSync(prefix + ".btlx", xml);
    writeFileSync(prefix + ".hardware.csv", "item,count\n" + hardware.map((h) => `"${h.item.replace(/"/g, '""')}",${h.count}`).join("\n") + "\n");
  }
  const { members, ...rest } = f;
  writeFileSync(prefix + ".frame.json", JSON.stringify({ ...rest, members: members.map(({ part, ...m }) => ({ ...m, origin: part.origin, X: part.X, Y: part.Y, edges: part.edges })) }, null, 2) + "\n");
  if (values.png) {
    const { renderPngFromSvg } = await import("@chanmeng666/archlang");
    writeFileSync(prefix + ".frame.png", await renderPngFromSvg(svg));
  }
  for (const n of f.notes) console.log(`${n.code}: ${n.message}`);
  console.log(`wrote ${prefix}.frame.svg, .frame.json, .cutlist.csv${f.design ? ", .design.md" : ""}${values.btlx ? ", .btlx, .hardware.csv" : ""}${values.png ? ", .frame.png" : ""}`);
  process.exit(0);
}
if (values.dormer) config.dormer = { ...config.dormer, side: values.dormer.toUpperCase() };
if (values["dormer-type"]) config.dormer = { ...config.dormer, type: values["dormer-type"] };
if (values["no-design"]) delete config.design;
let frame;
if (config.against) {
  // Bestand and delta: the existing roof from the as-built plan and its config (paths relative to the config)
  const base = dirname(resolve(values.config));
  const oldPlan = resolve(base, config.against.plan);
  const oldCfg = typeof config.against.config === "string" ? JSON.parse(readFileSync(resolve(base, config.against.config), "utf8")) : config.against.config;
  frame = planFrameAgainst(readFileSync(plan, "utf8"), config, readFileSync(oldPlan, "utf8"), oldCfg, { world: nodeWorld(plan), oldWorld: nodeWorld(oldPlan) });
} else frame = planFrame(readFileSync(plan, "utf8"), config, { world: nodeWorld(plan) });
const prefix = values.out ?? basename(plan, extname(plan));
mkdirSync(dirname(resolve(prefix)), { recursive: true });
const svg = frameSvg(frame, { scale: values.scale ? Number(values.scale) : 50 });
writeFileSync(prefix + ".frame.svg", svg);
const { walls, ...data } = frame;
writeFileSync(prefix + ".frame.json", JSON.stringify(data, null, 2) + "\n");
writeFileSync(prefix + ".cutlist.csv", cutListCsv(frame.cutList));
if (frame.against) writeFileSync(prefix + ".demolish.csv", demolishCsv(frame.against.demolish));
const posts = postsSvg(frame);
if (posts) writeFileSync(prefix + ".posts.svg", posts);
const pvPlan = frame.pv.length || frame.balconyPv?.length || frame.facadePv?.some((f) => f.count) ? pvSvg(frame) : null;
const facades = (frame.facadePv ?? []).filter((f) => f.count).map((f) => [`.facade-${f.side}`, facadeSvg(f)]);
for (const [name, s] of facades) writeFileSync(prefix + name + ".svg", s);
if (pvPlan) {
  writeFileSync(prefix + ".pv.csv", pvCsv(frame));
  writeFileSync(prefix + ".pv.svg", pvPlan);
}
if (frame.design) writeFileSync(prefix + ".design.md", designReport(frame, { plan: basename(plan) }));
if (values.btlx) {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  // the rafters' top at the ridge: given, or from the roof skin's height minus the build-up
  const bt = config.btlx ?? {};
  const vert = frame.buildUp ? Object.values(frame.buildUp.vertical)[0] : 0;
  const ridgeTop = bt.ridgeTop ?? (bt.roofTop !== undefined ? bt.roofTop - vert : undefined);
  const { xml, hardware, timbers } = frameBtlx(frame, { ridgeTop, project: config.btlx?.project ?? basename(plan, extname(plan)), fileName: basename(prefix) + ".btlx", sourceFile: basename(plan), version,
    ridgeJoint: bt.ridgeJoint, birdsmouth: bt.birdsmouth, status: bt.status, exportExisting: bt.exportExisting, trimmers: bt.trimmers, supports: bt.supports });
  writeFileSync(prefix + ".timbers.json", JSON.stringify(timbers) + "\n");
  writeFileSync(prefix + ".btlx", xml);
  // new posts (Stiele) the tool put under an existing beam it keeps: cut to length on site
  for (const q of frame.reusePosts ?? []) hardware.push({ item: `post (Stiel) 120/120 under the existing ${q.existing} (purlin ${q.side}) at v ${q.v}, on the floor below, with post base and head (length on site, per engineer)`, count: 1 });
  // posts, head braces and wall plates are not in the BTLx: listed here
  if (!bt.supports) for (const r of frame.cutList.filter((q) => q.type === "plate")) hardware.push({ item: `wall plate ${r.section}, ${r.length} long, not in the BTLx (joints and anchors per engineer)`, count: r.count });
  for (const r of frame.cutList.filter((q) => (!bt.supports && q.type === "post") || q.type === "brace")) hardware.push({ item: `${r.type === "post" ? "post" : "head brace"} ${r.section}, ${r.length} long, not in the BTLx (joints per engineer)`, count: r.count });
  writeFileSync(prefix + ".hardware.csv", "item,count\n" + hardware.map((h) => `"${h.item.replace(/"/g, '""')}",${h.count}`).join("\n") + "\n");
}
if (values.png) {
  const { renderPngFromSvg } = await import("@chanmeng666/archlang");
  writeFileSync(prefix + ".frame.png", await renderPngFromSvg(svg));
  if (posts) writeFileSync(prefix + ".posts.png", await renderPngFromSvg(posts));
  if (pvPlan) writeFileSync(prefix + ".pv.png", await renderPngFromSvg(pvPlan));
  for (const [name, s] of facades) writeFileSync(prefix + name + ".png", await renderPngFromSvg(s));
}
for (const n of frame.notes) console.log(`${n.code}: ${n.message}`);
console.log(`wrote ${prefix}.frame.svg, .frame.json, .cutlist.csv${posts ? ", .posts.svg" : ""}${pvPlan ? ", .pv.csv, .pv.svg" : ""}${facades.map(([n]) => `, ${n}.svg`).join("")}${frame.design ? ", .design.md" : ""}${values.btlx ? ", .btlx, .hardware.csv" : ""}${values.png ? (pvPlan ? ", .frame.png, .pv.png" : ", .frame.png") : ""}`);
