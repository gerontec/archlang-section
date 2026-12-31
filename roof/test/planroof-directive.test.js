import test from "node:test";
import assert from "node:assert/strict";
import { planPolygonRoof } from "../src/hipped.js";

const ring = [[-600, -600], [9600, -600], [9600, 4600], [5600, 4600], [5600, 9600], [-600, 9600]];
const plan = (line, roof = "") => `plan "L" {
  units mm
  level 0 "Attic" height 2500 {
  wall id=w exterior thickness 300 { (150,150) (8850,150) (8850,3850) (4850,3850) (4850,8850) (150,8850) close }
  room id=r polygon (150,150) (8850,150) (8850,3850) (4850,3850) (4850,8850) (150,8850) label "R"
  door at (3000,150) width 900
  ${line}
  roof polygon ${ring.map((p) => `(${p})`).join(" ")} ${roof}
  }
}`;
const LINE = "# @roof edges=eave,verge,eave,eave,verge,eave pitch=45 eaves=100";

test("an L roof with a valley written in the plan is the same as one in the config", () => {
  const f = planPolygonRoof(plan(LINE), { polygonRoof: {} });
  const g = planPolygonRoof(plan(""), { polygonRoof: { outline: ring, edges: ["eave", "gable", "eave", "eave", "gable", "eave"], pitch: 45, eaves: 100 } });
  assert.ok(f.notes.some((n) => n.code === "I_ROOF_PLAN" && /eaves line \+0\.10/.test(n.message)));
  assert.equal(f.lines.filter((l) => l.kind === "valley").length, 1);
  assert.deepEqual(f.faces, g.faces); assert.deepEqual(f.members, g.members);
});

test("a roof directive that does not fit the outline is refused", () => {
  assert.throws(() => planPolygonRoof(plan("# @roof edges=eave,verge pitch=45"), { polygonRoof: {} }), /2 edges, but the roof's outline has 6/);
  assert.throws(() => planPolygonRoof(plan(LINE.replace("verge", "wall")), { polygonRoof: {} }), /eave or verge/);
  assert.throws(() => planPolygonRoof(plan(LINE.replace("=45", "=90")), { polygonRoof: {} }), /pitch: degrees/);
});
