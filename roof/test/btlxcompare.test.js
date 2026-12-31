import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readBtlx, readXml, btlxText, compareBtlx, compareText, compareCsv } from "../src/btlxcompare.js";

const file = fileURLToPath(new URL("../examples/haus.btlx", import.meta.url)), source = readFileSync(file, "utf8");
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b, k) => a.map((x, i) => x + k * b[i]);

/** Parts as another program would write them: [{ no, name, L, h, b, O (reference corner), X, Y, procs }]. */
const parts = () => [...source.matchAll(/<Part [\s\S]*?<\/Part>/g)].map(([p]) => {
  const at = (k) => /** @type {any} */ (new RegExp(` ${k}="([^"]*)"`).exec(p))[1], v = (k) => ["X", "Y", "Z"].map((c) => Number(new RegExp(`<${k}[^>]* ${c}="([^"]*)"`).exec(p)[1]));
  return { no: at("SingleMemberNumber"), name: at("Designation"), grade: at("TimberGrade"), L: +at("Length"), h: +at("Height"), b: +at("Width"), O: v("ReferencePoint"), X: v("XVector"), Y: v("YVector"), procs: /<Processings>([\s\S]*)<\/Processings>/.exec(p)?.[1] ?? "" };
});
const write = (list) => `<?xml version="1.0"?><b:BTLx xmlns:b="https://www.design2machine.com" Version="2.0.0"><b:Project Name="A &amp; B"><b:Parts>${list.map((p) => {
  const v = (k, q) => `<b:${k} X='${q[0]}' Y='${q[1]}' Z='${q[2]}'/>`;
  return `<b:Part SingleMemberNumber="${p.no}" Designation="${p.name}" TimberGrade="${p.grade}" Count="1" Length="${p.L}" Height="${p.h}" Width="${p.b}">${p.O ? `<b:Transformations><b:Transformation><b:Position>${v("ReferencePoint", p.O)}${v("XVector", p.X)}${v("YVector", p.Y)}</b:Position></b:Transformation></b:Transformations>` : ""}<b:Processings>${p.procs.replace(/<(\/?)(\w)/g, "<$1b:$2")}</b:Processings></b:Part>`;
}).join("")}</b:Parts></b:Project></b:BTLx>`;
const compare = (list, o) => compareBtlx(readBtlx(source), readBtlx(write(list)), o);
const summary = (r) => [r.same, r.changed.length, r.gone.length, r.added.length];
/** The same timber from its other end, and a quarter turn about its axis. */
const turned = (p) => ({ ...p, O: add(add(p.O, p.X, p.L), cross(p.X, p.Y), p.b), X: p.X.map((x) => -x) });
const rolled = (p) => ({ ...p, h: p.b, b: p.h, O: add(p.O, p.Y, p.h), Y: cross(p.X, p.Y) });

test("a file is the same as itself, and as itself written by another program", () => {
  const n = parts().length;
  assert.ok(n > 20);
  assert.deepEqual(summary(compareBtlx(readBtlx(source), readBtlx(source))), [n, 0, 0, 0]);
  const other = parts().map((p, i) => ({ ...rolled(turned(p)), no: String(500 - i), name: "Holz" })).reverse();
  assert.deepEqual(summary(compare(other)), [n, 0, 0, 0]);
});

test("square end cuts written out, and processings switched off, are no change", () => {
  const cut = (o, x) => `<JackRafterCut Name="Abschnitt" ReferencePlaneID="2" ProcessID="9" Process="yes"><Orientation>${o}</Orientation><StartX>${x}</StartX><Angle>90</Angle><Inclination>90</Inclination></JackRafterCut>`;
  const list = parts().map((p) => ({ ...p, procs: `${p.procs}${cut("start", 0)}${cut("end", p.L)}<Drilling Process="no"><Depth>9</Depth></Drilling>` }));
  assert.deepEqual(summary(compare(list)), [list.length, 0, 0, 0]);
});

test("a project moved as a whole is recognised, and what changed inside it too", () => {
  const list = parts().map((p) => ({ ...p, O: add(p.O, [12000, -5000, 300], 1) })), k = list.findIndex((p) => p.name === "rafter");
  list.splice(k, 1);
  const r = compare(list);
  assert.deepEqual(r.shift.map(Math.round), [12000, -5000, 300]);
  assert.deepEqual(summary(r), [list.length, 0, 1, 0]);
});

test("section, length, place, grade and processings of single timbers", () => {
  const list = parts(), n = list.length, rafters = list.filter((p) => p.name === "rafter"), beam = list.find((p) => p.name === "ridge beam");
  const [a, b, c, d] = rafters;
  a.h += 40;                                                                  // deeper, its underside where it was
  b.L += 150;
  c.O = add(c.O, cross(c.X, c.Y), 100);
  d.procs += "<Drilling Name=\"x\"><Depth>40</Depth></Drilling>";
  beam.grade = "GL30c"; beam.b += 40;                                         // wider to one side
  const r = compare(list), of = (p) => r.changed.find((q) => q.theirs.number === p.no).changes;
  assert.deepEqual(summary(r), [n - 5, 5, 0, 0]);
  assert.deepEqual(of(a), [`section ${a.b} x ${a.h - 40} -> ${a.b} x ${a.h}`]);
  assert.match(of(b).join(), /^length [\d.]+ -> [\d.]+ \((lower|upper) end \+150\)$/);
  assert.match(of(c).join(), /^moved x [-+\d.]+, y [-+\d.]+, height 0$/);
  assert.deepEqual(of(d), ["Drilling 0 -> 1"]);
  assert.deepEqual(of(beam), [`section ${beam.b - 40} x ${beam.h} -> ${beam.b} x ${beam.h}`, `grade GL24h -> GL30c`]);
  assert.match(compareText(r).at(-1), new RegExp(`^${n - 5} the same, 5 changed, 0 gone, 0 new$`));
  assert.equal(compareCsv(r).trim().split("\n").length, 6);
});

test("a timber far from its place is found by its number, an extra one is new", () => {
  const list = parts(), beam = list.find((p) => p.name === "ridge beam");
  list.push({ ...beam, no: "900", name: "purlin", O: add(beam.O, [0, 0, 1], -1500) });
  beam.O = add(beam.O, [0, 0, 1], 700);
  const r = compare(list);
  assert.deepEqual(summary(r), [parts().length - 1, 1, 0, 1]);
  assert.match(r.changed[0].changes[0], /^moved x 0, y 0, height \+700$/);
  assert.equal(r.added[0].number, "900");
});

test("parts without a place are compared by number and size", () => {
  const list = parts().map((p) => ({ ...p, O: null }));
  list[0].h += 20;
  const r = compare(list);
  assert.equal(r.unplaced, list.length);
  assert.deepEqual(summary(r), [list.length - 1, 1, 0, 0]);
});

test("the reader: encodings, entities, and files that are no BTLx", () => {
  assert.equal(readXml(`<a b='1 &lt; 2'><!-- <x> --><c><![CDATA[<&]]></c>&#228;</a>`).children[0].attrs.b, "1 < 2");
  assert.match(btlxText(Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><a n="Zürich"/>', "latin1")), /Zürich/);
  assert.match(btlxText(Buffer.from('\ufeff<a n="Zürich"/>', "utf16le")), /Zürich/);
  assert.throws(() => readBtlx(source.slice(0, 4000)), /damaged or cut off/);
  assert.throws(() => readBtlx("VERSION 10\n[GENERAL]\n"), /older BTL/);
  assert.throws(() => readBtlx('<!DOCTYPE x [<!ENTITY a "b">]><BTLx/>'), /DOCTYPE/);
});

test("the command: differences end with 1, no differences with 0, a wrong file with 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "btlx-")), run = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL("../src/cli.js", import.meta.url)), "compare", ...a], { encoding: "utf8" });
  const list = parts(); list.pop(); writeFileSync(join(dir, "t.btlx"), write(list)); writeFileSync(join(dir, "x.btlx"), "nothing");
  assert.equal(run(file, file).status, 0);
  const r = run(file, join(dir, "t.btlx"), "-o", join(dir, "out", "c.csv"));
  assert.equal(r.status, 1); assert.match(r.stdout, /^gone /m); assert.match(readFileSync(join(dir, "out", "c.csv"), "utf8"), /^gone,/m);
  assert.equal(run(file, join(dir, "x.btlx")).status, 2);
});
