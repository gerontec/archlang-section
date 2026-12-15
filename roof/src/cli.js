#!/usr/bin/env node
// archlang-roof <plan.arch> --config <frame.json> [-o <out prefix>] [--png]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { planFrame, nodeWorld, frameSvg, cutListCsv, pvCsv } from "./index.js";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: "string", short: "c" },
    out: { type: "string", short: "o" },
    scale: { type: "string" },
    png: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
});
if (values.help || positionals.length !== 1 || !values.config) {
  console.log(`usage: archlang-roof <plan.arch> --config <frame.json> [-o out/prefix] [--scale 50] [--png]

Writes <prefix>.frame.svg (framing plan), <prefix>.frame.json (members, openings, notes) and
<prefix>.cutlist.csv, and <prefix>.pv.csv when the config has PV fields. Not a structural,
electrical or fire-safety design or check.`);
  process.exit(values.help ? 0 : 2);
}
const plan = resolve(positionals[0]);
const config = JSON.parse(readFileSync(values.config, "utf8"));
const frame = planFrame(readFileSync(plan, "utf8"), config, { world: nodeWorld(plan) });
const prefix = values.out ?? basename(plan, extname(plan));
mkdirSync(dirname(resolve(prefix)), { recursive: true });
const svg = frameSvg(frame, { scale: values.scale ? Number(values.scale) : 50 });
writeFileSync(prefix + ".frame.svg", svg);
const { walls, ...data } = frame;
writeFileSync(prefix + ".frame.json", JSON.stringify(data, null, 2) + "\n");
writeFileSync(prefix + ".cutlist.csv", cutListCsv(frame.cutList));
if (frame.pv.length) writeFileSync(prefix + ".pv.csv", pvCsv(frame));
if (values.png) {
  const { renderPngFromSvg } = await import("@chanmeng666/archlang");
  writeFileSync(prefix + ".frame.png", await renderPngFromSvg(svg));
}
for (const n of frame.notes) console.log(`${n.code}: ${n.message}`);
console.log(`wrote ${prefix}.frame.svg, .frame.json, .cutlist.csv${frame.pv.length ? ", .pv.csv" : ""}${values.png ? ", .frame.png" : ""}`);
