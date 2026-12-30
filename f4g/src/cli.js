#!/usr/bin/env node
// archlang-panel <panel.json> [-o <out prefix>] [--png]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { planPanel } from "./panel.js";
import { panelF4g } from "./f4g.js";
import { panelSvg } from "./panelsvg.js";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string", short: "o" }, scale: { type: "string" }, png: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
if (values.help || positionals.length !== 1) {
  console.log(`usage: archlang-panel <panel.json> [-o out/prefix] [--scale 10] [--png]

Writes <prefix>.panel.svg (shop drawing) and <prefix>.f4g (program for Felder F4Integrate, experimental:
run it through the machine's simulation before cutting). The panel's format: README.md.`);
  process.exit(values.help ? 0 : 2);
}
try {
  const config = JSON.parse(readFileSync(positionals[0], "utf8")), panel = planPanel(config);
  const prefix = values.out ?? basename(positionals[0], extname(positionals[0]));
  mkdirSync(dirname(resolve(prefix)), { recursive: true });
  const svg = panelSvg(panel, { scale: values.scale ? Number(values.scale) : 10 });
  writeFileSync(prefix + ".panel.svg", svg);
  writeFileSync(prefix + ".f4g", panelF4g(panel, config.f4g));
  if (values.png) {
    const { renderPngFromSvg } = await import("@chanmeng666/archlang");
    writeFileSync(prefix + ".panel.png", await renderPngFromSvg(svg));
  }
  for (const n of panel.notes) console.log(`${n.code}: ${n.message}`);
  console.log(`wrote ${prefix}.panel.svg, .f4g${values.png ? ", .panel.png" : ""}`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
