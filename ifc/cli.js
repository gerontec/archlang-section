#!/usr/bin/env node
// archlang-ifc <command> ...: runs the Python tool of that name (IfcOpenShell has no JavaScript twin that writes and cuts solids).
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const TOOLS = { export: "arch2ifc.py", import: "ifc2arch.py", services: "services2ifc.py", check: "check_services.py", ask: "ask.py" };
const args = process.argv.slice(2);
const at = args.indexOf("--lang");
const word = at >= 0 ? args[at + 1] : (args.find((a) => a.startsWith("--lang=")) ?? "").slice(7);
const env = process.env.ARCHLANG_LANG || process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || "";
const de = (word || env).toLowerCase().startsWith("de");
const t = (en, ge) => (de ? ge : en);

const usage = t(
  `archlang-ifc: IFC4 export and import for ArchLang plans

  archlang-ifc export plan.arch -o plan.ifc
  archlang-ifc import plumber.ifc --services plumber.jsonl
  archlang-ifc import architect.ifc -o draft.arch
  archlang-ifc check plan.arch plumber.jsonl --min-fall 2
  archlang-ifc ask plan.arch plumber.jsonl -o requests.bcf
  archlang-ifc check plan.arch plumber.jsonl --answers answered.bcf
  archlang-ifc services plan.arch plumber.jsonl -o draft.ifc
  archlang-ifc mep plan.arch -o draft.jsonl            (needs archlang-mep)

  archlang-ifc <command> --help      --lang en|de
`,
  `archlang-ifc: IFC4-Export und -Import für ArchLang-Pläne

  archlang-ifc export haus.arch -o haus.ifc
  archlang-ifc import sanitaer.ifc --services sanitaer.jsonl
  archlang-ifc import architekt.ifc -o entwurf.arch
  archlang-ifc check haus.arch sanitaer.jsonl --min-fall 2
  archlang-ifc ask haus.arch sanitaer.jsonl -o anfragen.bcf
  archlang-ifc check haus.arch sanitaer.jsonl --answers beantwortet.bcf
  archlang-ifc services haus.arch sanitaer.jsonl -o entwurf.ifc
  archlang-ifc mep haus.arch -o entwurf.jsonl          (braucht archlang-mep)

  archlang-ifc <Befehl> --help       --lang en|de
`,
);

const command = args[0];
if (!command || command === "-h" || command === "--help" || command.startsWith("--lang")) {
  process.stdout.write(usage);
  process.exit(0);
}
if (command === "mep") {
  const run = spawnSync(process.execPath, [join(here, "mep2services.mjs"), ...args.slice(1)], { stdio: "inherit" });
  process.exit(run.status ?? 1);
}
if (!Object.hasOwn(TOOLS, command)) {
  process.stderr.write(t(`archlang-ifc: unknown command "${command}"\n\n`, `archlang-ifc: unbekannter Befehl „${command}“\n\n`) + usage);
  process.exit(3);
}

const candidates = process.env.ARCHLANG_PYTHON ? [process.env.ARCHLANG_PYTHON] : ["python3", "python"];
const python = candidates.find((p) => spawnSync(p, ["-c", "import ifcopenshell, shapely, numpy"], { stdio: "ignore" }).status === 0);
if (!python) {
  process.stderr.write(
    t(
      `archlang-ifc: no Python with ifcopenshell, shapely and numpy found (tried ${candidates.join(", ")}).\n  pip install -r "${join(here, "requirements.txt")}"\n  or name one: ARCHLANG_PYTHON=/path/to/venv/bin/python\n`,
      `archlang-ifc: kein Python mit ifcopenshell, shapely und numpy gefunden (versucht: ${candidates.join(", ")}).\n  pip install -r "${join(here, "requirements.txt")}"\n  oder eines angeben: ARCHLANG_PYTHON=/pfad/zum/venv/bin/python\n`,
    ),
  );
  process.exit(1);
}
const run = spawnSync(python, [join(here, TOOLS[command]), ...args.slice(1)], { stdio: "inherit" });
process.exit(run.status ?? 1);
