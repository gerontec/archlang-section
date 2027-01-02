// The plumbing archlang-mep designs, as a pipe list with heights, one JSON object per line:
//   node mep2services.mjs plan.arch -o plumbing.jsonl [--rules nz] [--level 0] [--ground -150]
// archlang-mep draws in plan. Falls, drain depths and outlet heights come from its design and rule set; what it does not say
// (layers in the ceiling, depth of the water main, ground level) is assumed here, and each piece with such a height says so.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { adaptPlan } from "@chanmeng666/archlang-3d";

const env = process.env.ARCHLANG_LANG || process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || "";
const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string", short: "o" }, rules: { type: "string" }, level: { type: "string" }, ground: { type: "string", default: "-150" }, lang: { type: "string", default: env }, help: { type: "boolean", short: "h" } },
});
const de = o.lang.toLowerCase().startsWith("de");
const t = (en, ge) => (de ? ge : en);
const fail = (s) => {
  process.stderr.write("mep2services: " + s + "\n");
  process.exit(1);
};
if (o.help || positionals.length !== 1) {
  process.stdout.write(
    t(
      "archlang-ifc mep plan.arch -o plumbing.jsonl [--rules nz] [--level 0] [--ground -150]\n\n  --rules   rule set of archlang-mep (default: its own)\n  --level   storey the design belongs to, if the plan has several\n  --ground  ground level beside the house, mm from the floor\n",
      "archlang-ifc mep haus.arch -o sanitaer.jsonl [--rules nz] [--level 0] [--ground -150]\n\n  --rules   Regelsatz von archlang-mep (sonst dessen Vorgabe)\n  --level   Geschoss der Planung, wenn der Plan mehrere hat\n  --ground  Gelände neben dem Haus, mm ab Fußboden\n",
    ),
  );
  process.exit(o.help ? 0 : 1);
}

async function mep() {
  try {
    return await import("archlang-mep");
  } catch (e) {
    if (e.code !== "ERR_MODULE_NOT_FOUND") throw e;
  }
  try {
    return await import(pathToFileURL(createRequire(join(process.cwd(), "x.js")).resolve("archlang-mep")));
  } catch {
    return fail(t("archlang-mep is not installed: npm install archlang-mep", "archlang-mep ist nicht installiert: npm install archlang-mep"));
  }
}

const GROUND = Number(o.ground);
if (!Number.isFinite(GROUND)) fail(t("--ground needs a number in mm", "--ground braucht eine Zahl in mm"));
const source = readFileSync(resolve(positionals[0]), "utf8");
const plan = adaptPlan(source);
if (!plan.ok) fail(`${plan.refusal.code}: ${plan.refusal.message}`);
const levels = plan.scene.levels.map((l) => l.level);
if (levels.length > 1 && o.level === undefined) fail(t(`the plan has storeys ${levels.join(", ")}; name one with --level`, `der Plan hat die Geschosse ${levels.join(", ")}; eines mit --level nennen`));
const level = Number(o.level ?? levels[0]);
if (!levels.includes(level)) fail(t(`the plan has no storey ${o.level}; it has ${levels.join(", ")}`, `der Plan hat kein Geschoss ${o.level}; vorhanden: ${levels.join(", ")}`));
const { planServices } = await mep();
const { design, pack } = planServices(source, o.rules ? { rules: o.rules } : {});

const SETOUT = pack.setout ?? { ceiling: 2400, plumbing: { supply: {}, waste: {} } };
const UNDER_FLOOR = -300; // where archlang-mep's `drop` ends: outlet height + 300
const MAIN = GROUND - 450;
const inFloor = pack.plumbing.waterRoute === "floor";
const LAYER = inFloor ? { cold: -100, hot: -150, tempered: -200 } : { cold: SETOUT.ceiling + 50, hot: SETOUT.ceiling + 100, tempered: SETOUT.ceiling + 150 };
const WATER = { cold: [t("Cold water", "Kaltwasser"), "DOMESTICCOLDWATER"], hot: [t("Hot water", "Warmwasser"), "DOMESTICHOTWATER"], tempered: [t("Tempered water", "Mischwasser"), "DOMESTICHOTWATER"] };
const FOUL = [t("Foul water", "Schmutzwasser"), "SEWAGE"];

const rows = [];
const count = {};
const name = (kind) => `${kind}.${(count[kind] = (count[kind] ?? 0) + 1)}`;
const r1 = (v) => Math.round(v * 10) / 10;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const piece = (id, [system, system_type], a, az, b, bz, size, assumed) => {
  if (Math.hypot(dist(a, b), az - bz) < 1) return;
  rows.push({ id, type: "pipe", level, system, system_type, from: [r1(a.x), r1(a.y), r1(az)], to: [r1(b.x), r1(b.y), r1(bz)], diameter: size, dn: size, status: "draft", note: [t("diameter = nominal size", "Durchmesser = Nennweite"), assumed].filter(Boolean).join("; ") });
};
const box = (kind, type, ifc_class, predefined, system, p, half, lo, hi, note) =>
  rows.push({ id: name(kind), type, ifc_class, predefined, level, system: system[0], system_type: system[1], min: [r1(p.x - half), r1(p.y - half), r1(lo)], max: [r1(p.x + half), r1(p.y + half), r1(hi)], status: "draft", note });
/** A run as pieces, each end at the height `z` gives for the way covered. */
const along = (kind, system, pts, z, size, assumed) => {
  const id = name(kind);
  let way = 0;
  pts.slice(1).forEach((b, i) => {
    const a = pts[i];
    const from = z(way);
    way += dist(a, b);
    piece(pts.length > 2 ? `${id}.${i + 1}` : id, system, a, from, b, z(way), size, assumed);
  });
  return { id, end: z(way) };
};

const runs = design.runs.filter((r) => r.trade === "plumbing");
const sized = runs.filter((r) => ["waste", "soil", "drain"].includes(r.kind) && !(r.size > 0 && r.fall > 0));
if (sized.length) process.stderr.write(t(`note: ${sized.length} drains without size or fall are left out; rule set "${o.rules ?? "default"}" does not size them\n`, `Hinweis: ${sized.length} Abwasserleitungen ohne Nennweite oder Gefälle fehlen; der Regelsatz „${o.rules ?? "Vorgabe"}“ bemisst sie nicht\n`));

// --- drains: depths are to the invert, below the ground ------------------------------------------------------------------
const drains = runs.filter((r) => r.kind === "drain" && r.size > 0 && r.fall > 0);
const legs = design.drainage?.legs ?? [];
const laid = []; // { pts, z(way), size }
const ground = t(`ground assumed at ${GROUND} mm`, `Gelände angenommen bei ${GROUND} mm`);
if (drains.length && drains.length === legs.length + 1) {
  const joined = Math.max(design.drainage.boundaryDepth - dist(drains.at(-1).pts[0], drains.at(-1).pts.at(-1)) / drains.at(-1).fall, 0);
  drains.forEach((r, i) => {
    const depth = i < legs.length ? legs[i].headDepth : joined;
    const z = (way) => GROUND - depth - way / r.fall + r.size / 2;
    const { id, end } = along("drain", FOUL, r.pts, z, r.size, ground);
    laid.push({ pts: r.pts, z, size: r.size });
    const sewer = GROUND - joined + drains.at(-1).size / 2;
    if (i < legs.length && end - sewer > r.size / 2) piece(`${id}.drop`, FOUL, r.pts.at(-1), end, r.pts.at(-1), sewer, r.size, ground);
  });
} else if (drains.length) fail(t("the drains of this archlang-mep version are not understood", "die Grundleitungen dieser archlang-mep-Fassung sind nicht lesbar"));
/** Axis height and size of the drain under a point, or null. */
const drainAt = (p) => {
  for (const d of laid) {
    let way = 0;
    for (let i = 1; i < d.pts.length; i++) {
      const [a, b] = [d.pts[i - 1], d.pts[i]];
      const l = dist(a, b);
      const f = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l)));
      if (dist(p, { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }) < 2) return { z: d.z(way + l * f), size: d.size };
      way += l;
    }
  }
  return null;
};

const gullies = design.points.filter((p) => p.kind === "gully" || p.kind === "org");
for (const r of runs.filter((x) => (x.kind === "waste" || x.kind === "soil") && x.size > 0 && x.fall > 0)) {
  const pts = r.pts.map((p) => ({ ...p }));
  const gully = gullies.find((g) => dist(g.p, pts.at(-1)) < 2);
  if (gully) {
    // the pipe ends at the gully's side, not in its middle
    const [a, b] = pts.slice(-2);
    const l = dist(a, b);
    if (l > 200) pts.splice(-1, 1, { x: b.x + ((a.x - b.x) * 100) / l, y: b.y + ((a.y - b.y) * 100) / l });
  }
  const floor = t("runs 300 mm under the floor", "liegt 300 mm unter dem Fußboden");
  const { id, end } = along(r.kind, FOUL, pts, (way) => UNDER_FLOOR - way / r.fall, r.size, floor);
  const top = UNDER_FLOOR + (r.drop ?? 0);
  piece(`${id}.outlet`, FOUL, pts[0], top, pts[0], UNDER_FLOOR, r.size);
  const under = gully ? null : drainAt(pts.at(-1));
  if (under) piece(`${id}.drop`, FOUL, pts.at(-1), end, pts.at(-1), under.z, r.size, ground);
}

// --- water ---------------------------------------------------------------------------------------------------------------
const layers = t("height of the run assumed", "Höhe der Leitung angenommen");
for (const r of runs.filter((x) => WATER[x.kind])) {
  const z = LAYER[r.kind];
  const size = r.size ?? 15;
  if (r.main) {
    const { id } = along(r.kind, WATER.cold, r.pts, () => MAIN, size, t("depth assumed 450 mm", "Tiefe angenommen 450 mm"));
    piece(`${id}.riser`, WATER.cold, r.pts.at(-1), MAIN, r.pts.at(-1), z, size, layers);
  } else along(r.kind, WATER[r.kind], r.pts, () => z, size, layers);
}
for (const p of design.points.filter((x) => x.kind === "cold_pt" || x.kind === "hot_pt")) {
  const kind = p.kind === "cold_pt" ? "cold" : p.feed ?? "hot";
  const h = SETOUT.plumbing?.supply?.[p.fixture];
  if (typeof h === "number") piece(`${name(kind)}.${p.fixture}`, WATER[kind], p.p, LAYER[kind], p.p, h, p.size ?? 15, layers);
}

// --- things on the pipes ---------------------------------------------------------------------------------------------------
const left = {};
for (const p of design.points.filter((x) => x.trade === "plumbing" && !/_pt$/.test(x.kind))) {
  const d = drainAt(p.p);
  const place = t("size is a placeholder", "Größe ist Platzhalter");
  if ((p.kind === "gully" || p.kind === "org") && d) box(p.kind, "terminal", "IfcWasteTerminal", "GULLYTRAP", FOUL, p.p, 100, d.z - d.size / 2, GROUND, place);
  else if (p.kind === "io" && d) box(p.kind, "chamber", "IfcDistributionChamberElement", "INSPECTIONCHAMBER", FOUL, p.p, 75, d.z - d.size / 2, GROUND, place);
  else if (p.kind === "tv") box(p.kind, "controller", "IfcValve", "MIXING", WATER.tempered, p.p, 40, LAYER.hot - 40, LAYER.hot + 40, place);
  else if (p.kind === "mv" || p.kind === "toby") box(p.kind, "controller", "IfcValve", "ISOLATING", WATER.cold, p.p, 40, MAIN - 40, MAIN + 40, place);
  else left[p.kind] = (left[p.kind] ?? 0) + 1;
}
const missing = Object.entries(left).map(([k, n]) => `${k} (${n})`);
if (missing.length) process.stderr.write(t(`note: no height known, not in the list: ${missing.join(", ")}\n`, `Hinweis: Höhe unbekannt, nicht in der Liste: ${missing.join(", ")}\n`));

const text = rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
if (o.out) {
  writeFileSync(o.out, text);
  const n = rows.filter((r) => r.type === "pipe").length;
  process.stdout.write(t(`${o.out}: ${n} pipes, ${rows.length - n} other parts\n`, `${o.out}: ${n} Rohre, ${rows.length - n} andere Teile\n`));
} else process.stdout.write(text);
