// posts and head braces under a gable roof's beams (design.posts), and joints in long barns
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beam } from "../src/design.js";
import { bracedFrame, bucklingFactor, notchCapacity, checkPost, planFrame, designReport, frameSvg, postsSvg, frameBtlx } from "../src/index.js";

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b}`);
const plan = (W, L, ov) => `plan "barn" { units mm level 0 "G" height 4500 {
  wall id=aw exterior thickness 200 { (0,0) (${L},0) (${L},${W}) (0,${W}) close }
  room id=r at (0,0) size ${L}x${W} label "Floor" uses storage
  roof polygon (-${ov},-${ov}) (${L + ov},-${ov}) (${L + ov},${W + ov}) (-${ov},${W + ov}) } }`;
const sup = (L, n) => Array.from({ length: n + 1 }, (_, i) => Math.round((L * i) / n));
const barn = ({ W = 12000, L = 16000, ov = 1200, n = 4, design = {}, ...more } = {}) => planFrame(plan(W, L, ov), {
  level: 0, ridge: { axis: "x", at: W / 2 }, pitch: 20, rafter: { width: 120, depth: 160, clear: 780 },
  design: { snow: { sk: 3.9 }, g: 1, ridgeMaterial: "C24", ridgeSupports: sup(L, n), ...design },
  purlins: [{ side: "N", at: W / 4, supports: sup(L, n) }, { side: "S", at: (3 * W) / 4, supports: sup(L, n) }], ...more });
const posts = { plate: 4500, braces: true };

const line = (more = {}) => ({ pieces: [{ a: -1, b: 13 }], EI: 5000, EA: 5e5, walls: [0, 12], posts: [4, 8].map((x) => ({ x, L: 4, sides: [] })), post: { EA: 1e8, EI: 1 },
  brace: { reach: 1, drop: 1, k: 1e5 }, cases: [{ q: 10, points: [{ x: 5.5, P: 7 }] }], factors: [1], ...more });

test("bracedFrame without braces on stiff posts is the continuous beam", () => {
  const f = bracedFrame(line()).cases[0], b = beam({ x0: -1, x1: 13, supports: [0, 4, 8, 12], uniform: [{ x0: -1, x1: 13, q: 10 }], points: [{ x: 5.5, P: 7 }] });
  near(Math.min(...f.M), Math.min(...b.M), 0.02, "support moment");
  near(Math.max(...f.M), Math.max(...b.M), 0.03, "span moment");
  near(Math.max(...f.w), Math.max(...b.w), 0.03, "deflection");
  near(Math.max(...f.V), Math.max(...b.V), 0.01, "shear");
  near(f.posts[0].foot, b.reactions[1].R, 0.01, "post");
  near(f.walls[1].R, b.reactions[3].R, 0.01, "wall");
});

test("bracedFrame with braces: in balance, the post carries its head and its braces, the moments fall", () => {
  const open = bracedFrame(line()).cases[0];
  const o = line({ post: { EA: 4e5, EI: 1500 } });
  for (const p of o.posts) p.sides = [-1, 1];
  const f = bracedFrame(o), c = f.cases[0];
  near(c.walls.reduce((s, w) => s + w.R, 0) + c.posts.reduce((s, p) => s + p.foot, 0), 147, 1e-6, "vertical");
  c.posts.forEach((p, i) => near(p.foot, p.head[0] + c.braces.filter((b) => b.post === i).reduce((s, b) => s + b.N, 0) / Math.SQRT2, 1e-4, "post"));
  assert.ok(Math.max(...c.M.map(Math.abs)) < 0.5 * Math.max(...open.M.map(Math.abs)));
  // the feet's thrusts are what unbalanced braces leave: H = M / height below the braces
  for (const p of c.posts) near(p.H * 3, p.M, 1e-6, "thrust");
});

test("bracedFrame: a brace that would pull is slack", () => {
  // load only on the overhang and first span: the beam rises beyond the post
  const o = line({ posts: [{ x: 4, L: 4, sides: [-1, 1] }], cases: [{ q: 0, points: [{ x: 2, P: 50 }] }], post: { EA: 4e5, EI: 15000 }, walls: [0, 12], held: true });
  const f = bracedFrame(o);
  assert.deepEqual(f.slack, [{ post: 0, side: 1 }]);
  assert.ok(f.cases[0].braces.every((b) => b.N >= 0));
  near(f.cases[0].walls.reduce((s, w) => s + w.R, 0) + f.cases[0].posts[0].foot, 50, 1e-6, "vertical");
  // free to slide, the two thrusts even out: no force along the ridge is left for the foot
  const g = bracedFrame({ ...o, held: false }).cases[0].braces;
  near(g[0].N, g[1].N, 0.5, "thrust");
});

test("bracedFrame: joints that slip press later and less", () => {
  const o = (slip, q = 10) => line({ held: true, post: { EA: 4e5, EI: 1500 }, posts: [4, 8].map((x) => ({ x, L: 4, sides: [-1, 1] })), brace: { reach: 1, drop: 1, k: 1e4, slip },
    cases: [{ q, points: [] }, { q: 2 * q, points: [] }], factors: [1.35, 1.5] });
  const sumN = (f) => f.cases.reduce((s, c) => s + c.braces.reduce((t, b) => t + b.N, 0), 0);
  const tight = bracedFrame(o(0)), tiny = bracedFrame(o(1e-9)), loose = bracedFrame(o(0.002)), open = bracedFrame(o(1));
  near(sumN(tight), sumN(tiny), 0.01, "no slip, the same");
  assert.ok(sumN(loose) < sumN(tight) && sumN(loose) > 0, `${sumN(loose)} < ${sumN(tight)}`);
  assert.equal(sumN(open), 0);
  // the slip does not grow with the load: under the design loads the braces take more than their share
  const dN = (f, k) => f.factored[k].braces[0].N;
  assert.ok(dN(loose, 1) > 1.35 * loose.cases[0].braces[0].N + 1.5 * loose.cases[1].braces[0].N);
  near(dN(tiny, 1), 1.35 * tight.cases[0].braces[0].N + 1.5 * tight.cases[1].braces[0].N, 0.01, "no slip, linear");
  for (const f of [loose, open]) for (const [i, c] of f.cases.entries()) near(c.walls.reduce((s, w) => s + w.R, 0) + c.posts.reduce((s, p) => s + p.foot, 0), 140 * (i + 1), 1e-5, "vertical");
  assert.equal(barn({ design: { posts } }).design.posts.slip, 2.5);
  const off = barn({ design: { posts: { plate: 4500, braces: { slip: 0 } } } }), on = barn({ design: { posts } });
  const area = (f) => f.design.purlins[0].section.b * f.design.purlins[0].section.h;
  assert.ok(area(on) >= area(off));
});

test("post and notch: by hand", () => {
  // 200/200, 5 m: i = 57.7, lambda 86.6, lambda_rel 1.469, k 1.695, kc 0.394
  near(bucklingFactor(5000, 200), 0.394, 0.002, "kc");
  const c = checkPost({ s: 200, L: 5, gammaM: 1.3, beamWidth: 200, loads: [{ N: 100, M: 0, heads: [100], kmod: 0.9 }] });
  near(c.buckling, 2.5 / (0.394 * 0.9 * 21 / 1.3), 0.003, "buckling");
  near(c.bearing, 100e3 / (200 * 260) / (1.5 * 0.9 * 2.5 / 1.3), 1e-9, "bearing");
  // 45° between the timbers: 22.5° to the grain
  const s = Math.sin(Math.PI / 8), k = Math.cos(Math.PI / 8);
  const fa = 21 / Math.hypot((21 / 5) * s * s, (21 / 8) * s * k, k * k);
  near(notchCapacity(200, 40, 45), (fa * 200 * 40) / (k * k) / 1000, 1e-9, "notch");
});

test("a 20° barn: posts are sized, braces make the beams smaller, everything passes", () => {
  const bare = barn(), on = barn({ design: { posts: { plate: 4500 } } }), f = barn({ design: { posts } });
  assert.equal(bare.design.posts, undefined);
  assert.deepEqual(on.design.purlins[0].section, bare.design.purlins[0].section);
  const area = (g) => g.design.purlins[0].section.b * g.design.purlins[0].section.h;
  const wide = [barn({ n: 3, design: { posts } }), barn({ n: 3 })].map(area); // posts every 5.3 m
  assert.ok(wide[0] < wide[1], `${wide[0]} < ${wide[1]}`);
  assert.equal(f.design.posts.lines.length, 3);
  for (const l of f.design.posts.lines) {
    assert.ok(l.ok && l.braces.ok, l.beam);
    assert.deepEqual(l.items.map((q) => q.v), [4000, 8000, 12000], "the gables are walls, no posts there");
    assert.equal(l.braces.items.length, 6);
    assert.ok(l.section.b >= l.braces.section.b);
  }
  // the purlin's top lies as far above the plate as the roof rises
  const p = f.design.purlins[0];
  near(f.design.posts.lines[1].height, 4500 + 3000 * Math.tan(Math.PI / 9) - p.section.h, 1, "height");
  near(p.supports.reduce((s, r) => s + r.S, 0), p.q.S * 18.4, 1e-3, "snow");
  near(p.supports.reduce((s, r) => s + r.G, 0), p.q.G * 18.4, 1e-3, "permanent");
  assert.ok(f.notes.some((n) => n.code === "W_WIND_UPLIFT"));
  assert.deepEqual(f.notes.filter((n) => n.code.startsWith("W_DESIGN")), []);
});

test("posts and braces reach the cut list, the drawings, the report and leave the BTLx alone", () => {
  const f = barn({ design: { posts } });
  const count = (t) => f.cutList.filter((r) => r.type === t).reduce((s, r) => s + r.count, 0);
  assert.equal(count("post"), 9);
  assert.equal(count("brace"), 18);
  assert.match(frameSvg(f), /class="post"/);
  assert.match(postsSvg(f), /head braces/);
  assert.match(designReport(f), /## Posts and head braces/);
  assert.doesNotMatch(designReport(f), /NaN|undefined/);
  assert.equal(postsSvg(barn()), null);
  assert.equal(frameBtlx(f).parts.length, frameBtlx({ ...f, members: f.members.filter((m) => !["post", "brace"].includes(m.type)) }).parts.length);
});

test("posts: gables, given sections, and what is refused", () => {
  const g = barn({ design: { posts: { ...posts, gables: true } } });
  assert.deepEqual(g.design.posts.lines[1].items.map((q) => q.v), [0, 4000, 8000, 12000, 16000]);
  assert.equal(g.design.posts.lines[1].braces.items.length, 8, "none into the overhangs");
  const s = barn({ design: { select: false, posts: { plate: 4500, width: 220, braces: { width: 140, reach: 900 } } }, ridgeBeam: { width: 200, depth: 280 } });
  assert.equal(s.design.posts.lines[0].section.b, 220);
  assert.equal(s.design.posts.lines[0].braces.section.b, 140);
  assert.deepEqual(s.design.ridge.section, { b: 200, h: 280 });
  assert.throws(() => barn({ design: { posts: { braces: true } } }), /plate/);
  assert.throws(() => barn({ design: { posts: { plate: 4500, braces: { reach: 1900 } } } }), /meet the next support/);
  assert.throws(() => barn({ design: { posts: { plate: 4500, braces: { reach: 1500, drop: 500 } } } }), /30 to 60/);
  assert.throws(() => barn({ design: { posts, search: {} } }), /search/);
  const w = barn({ n: 1, design: { posts: { plate: 4500 }, ridgeMaterial: "GL24h" }, L: 6000 });
  assert.ok(w.notes.some((n) => n.code === "W_POSTS_NONE"));
});

test("a joint is not put where it leaves a piece on one support", () => {
  // 18.4 m of glulam, stock 18 m: over the gable wall the last 1.2 m would have stood on it alone
  const f = barn({ n: 3, design: { ridgeMaterial: "GL24h" } });
  assert.deepEqual(f.design.ridge.pieces.map((p) => p.v1 - p.v0), [11867, 6533]);
});

test("the barn example", () => {
  const dir = new URL("../examples/barn/", import.meta.url);
  const f = planFrame(readFileSync(new URL("barn.arch", dir), "utf8"), JSON.parse(readFileSync(new URL("barn.roof.json", dir), "utf8")));
  assert.ok(f.design.posts.lines.every((l) => l.ok && l.braces.ok));
  assert.ok(f.design.ridge.check.ok && f.design.purlins.every((p) => p.check.ok));
});
