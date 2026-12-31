// Our BTLx against the one the carpenter sends back: which timbers are new, which are gone, which changed.
//
// Other programs renumber the parts, turn them end for end, choose another reference side or move the whole project. So a
// timber is known by where it lies: its axis in space. Only where that fails do number and name help.
// Compared: section, length, place, slope, grade, and per kind of processing its count and greatest depth. Not compared:
// every other parameter of a processing, and whether the change carries the load.

const sub = (a, b) => a.map((x, i) => x - b[i]);
const add = (a, b, k = 1) => a.map((x, i) => x + k * b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(...a);
const unit = (a) => a.map((x) => x / norm(a));
const mm = (x) => String(Math.round(x * 10) / 10 + 0);
const signed = (x) => (x > 0 ? "+" : "") + mm(x);

/** A small XML reader: elements as { name, attrs, children, text }, namespaces dropped. No DOCTYPE, so no entities of a file's own. */
export function readXml(source) {
  const plain = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, e) => (e[0] === "#" ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[e.toLowerCase()]));
  const local = (n) => n.slice(n.indexOf(":") + 1);
  const root = { name: "", attrs: {}, children: [], text: "" }, stack = [root];
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(!DOCTYPE)|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gy;
  let at = 0;
  for (let m; at < source.length && (m = token.exec(source)); at = token.lastIndex) {
    const top = stack.at(-1);
    if (m[2]) throw new Error("the file has a DOCTYPE; that is no BTLx.");
    if (m[1] !== undefined) top.text += m[1];
    else if (m[7] !== undefined) top.text += plain(m[7]);
    else if (m[3]) { if (stack.length < 2 || local(m[3]) !== top.name) throw new Error(`the file is damaged: </${m[3]}> closes nothing.`); stack.pop(); }
    else if (m[4]) {
      const e = { name: local(m[4]), attrs: {}, children: [], text: "" };
      for (const [, k, a, b] of m[5].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) e.attrs[local(k)] = plain(a ?? b);
      top.children.push(e);
      if (!m[6]) stack.push(e);
    }
  }
  if (at < source.length || stack.length > 1) throw new Error("the file is damaged or cut off.");
  return root;
}

const child = (e, name) => e?.children.find((c) => c.name === name);
const all = (e, name) => [...(e?.children ?? [])].flatMap((c) => (c.name === name ? [c] : all(c, name)));

/** The text of a BTLx file, in the encoding it states. */
export function btlxText(bytes) {
  const b = Buffer.from(bytes), wide = b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : b[0] === 0xfe && b[1] === 0xff ? "utf-16be" : null;
  const said = /^[^>]*encoding\s*=\s*["']([\w-]+)["']/.exec(b.subarray(0, 200).toString("latin1"))?.[1];
  return new TextDecoder(wide ?? said ?? "utf-8").decode(b);
}

/** The timbers of a BTLx: one per place, { number, name, grade, b, h, L, procs, axis: { O (middle of the section at X = 0), X, Y } or null }. */
export function readBtlx(source) {
  if (!/<(\w+:)?BTLx[\s>/]/.test(source)) throw new Error(/^\s*(VERSION|\[GENERAL)/m.test(source) ? "this is the older BTL text format; please export BTLx." : "this is no BTLx file.");
  const out = [];
  for (const p of all(child(readXml(source), "BTLx"), "Part")) {
    const num = (k) => Number(p.attrs[k]), procs = {};
    const [L, h, b] = ["Length", "Height", "Width"].map(num);
    if (![L, h, b].every((x) => x > 0)) throw new Error(`part ${p.attrs.SingleMemberNumber ?? "?"}: Length, Height or Width is missing.`);
    for (const q of child(p, "Processings")?.children ?? []) {
      const value = (k) => Number(child(q, k)?.text ?? NaN);
      // some programs write every square end as a cut, others leave it to the length: it says nothing new. Process="no": switched off
      if (q.attrs.Process === "no" || (q.name === "JackRafterCut" && Math.abs(value("Angle") - 90) < 0.05 && Math.abs(value("Inclination") - 90) < 0.05)) continue;
      const s = (procs[q.name] ??= { count: 0, depth: 0 }), d = value("Depth");
      s.count++; if (d > s.depth) s.depth = d;
    }
    const one = { number: p.attrs.SingleMemberNumber ?? "", name: p.attrs.Designation ?? "", grade: p.attrs.TimberGrade ?? "", b, h, L, procs };
    const xyz = (e) => ["X", "Y", "Z"].map((k) => Number(e?.attrs[k]));
    const places = all(child(p, "Transformations"), "Position").map((q) => [xyz(child(q, "ReferencePoint")), xyz(child(q, "XVector")), xyz(child(q, "YVector"))])
      .filter((q) => q.flat().every(Number.isFinite) && norm(q[1]) > 0 && norm(q[2]) > 0)
      .map(([o, x, y]) => { const X = unit(x), Y = unit(y); return { O: add(add(o, Y, h / 2), cross(X, Y), b / 2), X, Y }; });
    const n = Math.max(places.length, Number(p.attrs.Count) || 1);
    for (let i = 0; i < n; i++) out.push({ ...one, axis: places[i] ?? null });
  }
  return out;
}

const middle = (t) => add(t.axis.O, t.axis.X, t.L / 2);
const parallel = (a, b, limit) => Math.abs(dot(a.axis.X, b.axis.X)) > Math.cos((limit * Math.PI) / 180);
/** Size of `t` along the direction Y of another timber, and across it. */
const sectionAlong = (t, Y) => (Math.abs(dot(t.axis.Y, Y)) > 0.7 ? { b: t.b, h: t.h } : { b: t.h, h: t.b });

/** How far their whole file is moved: the shift that lays most timbers of the same size on each other. */
function projectShift(ours, theirs) {
  const votes = new Map();
  for (const a of ours) for (const b of theirs) {
    if (!parallel(a, b, 1) || Math.abs(a.L - b.L) > 1) continue;
    const s = sectionAlong(b, a.axis.Y);
    if (Math.abs(s.b - a.b) > 1 || Math.abs(s.h - a.h) > 1) continue;
    const d = sub(middle(b), middle(a)), k = d.map((x) => Math.round(x / 10)).join();
    const v = votes.get(k) ?? votes.set(k, { a: new Set(), b: new Set(), sum: [0, 0, 0], n: 0 }).get(k);
    v.a.add(a); v.b.add(b); v.sum = add(v.sum, d); v.n++;
  }
  const count = (v) => (v ? Math.min(v.a.size, v.b.size) : 0);
  const best = [...votes.values()].sort((p, q) => count(q) - count(p))[0], stay = Math.max(0, ...[...votes].filter(([k]) => k.split(",").every((x) => Math.abs(x) <= 1)).map(([, v]) => count(v)));
  return best && count(best) > stay && count(best) >= Math.max(3, Math.min(ours.length, theirs.length) / 2) ? best.sum.map((x) => x / best.n) : [0, 0, 0];
}

/** What changed from timber a to timber b, as a list of sentences; empty: the same. */
function changes(a, b, tol) {
  const out = [], sec = b.axis && a.axis ? sectionAlong(b, a.axis.Y) : { b: b.b, h: b.h };
  const db = sec.b - a.b, dh = sec.h - a.h;
  if (Math.abs(db) > 0.5 || Math.abs(dh) > 0.5) out.push(`section ${mm(a.b)} x ${mm(a.h)} -> ${mm(sec.b)} x ${mm(sec.h)}`);
  let ends = "";
  if (a.axis && b.axis) {
    const { O, X, Y } = a.axis, Z = cross(X, Y), flip = dot(X, b.axis.X) < 0, far = add(b.axis.O, b.axis.X, b.L);
    const [p, q] = flip ? [far, b.axis.O] : [b.axis.O, far], d0 = sub(p, O), d1 = sub(q, add(O, X, a.L)), d = add(d0, d1).map((x) => x / 2);
    // a bigger section that keeps one face (or its middle) in place has not moved
    const off = [[Y, dh], [Z, db]].map(([v, grown]) => { const x = dot(d, v); return Math.abs(x) <= Math.abs(grown) / 2 + tol ? [0, 0, 0] : v.map((c) => c * x); });
    const slide = Math.abs(b.L - a.L) <= tol && Math.abs(dot(d, X)) > tol ? X.map((c) => c * dot(d, X)) : [0, 0, 0];
    const move = add(add(off[0], off[1]), slide);
    if (norm(move) > tol) out.push(`moved x ${signed(move[0])}, y ${signed(-move[1])}, height ${signed(move[2])}`);
    const angle = (Math.acos(Math.min(1, Math.abs(dot(X, b.axis.X)))) * 180) / Math.PI;
    if (angle > 0.1) out.push(`turned by ${angle.toFixed(1)} degrees`);
    const names = Math.abs(X[2]) > 0.05 ? ["lower", "upper"] : Math.abs(X[0]) > Math.abs(X[1]) ? ["left", "right"] : ["bottom", "top"], up = Math.abs(X[2]) > 0.05 ? X[2] > 0 : Math.abs(X[0]) > Math.abs(X[1]) ? X[0] > 0 : X[1] > 0;
    const grown = [-dot(d0, X), dot(d1, X)];
    ends = grown.map((g, i) => [g, `${names[up ? i : 1 - i]} end ${signed(g)}`]).filter(([g]) => Math.abs(g) > tol).map(([, s]) => s).join(", ");
  }
  if (Math.abs(b.L - a.L) > tol) out.push(`length ${mm(a.L)} -> ${mm(b.L)}${ends ? ` (${ends})` : ""}`);
  if (a.grade && b.grade && a.grade.replace(/\s/g, "").toLowerCase() !== b.grade.replace(/\s/g, "").toLowerCase()) out.push(`grade ${a.grade} -> ${b.grade}`);
  for (const k of new Set([...Object.keys(a.procs), ...Object.keys(b.procs)])) {
    const p = a.procs[k] ?? { count: 0, depth: 0 }, q = b.procs[k] ?? { count: 0, depth: 0 };
    if (p.count !== q.count) out.push(`${k} ${p.count} -> ${q.count}`);
    if (p.count && q.count && Math.abs(p.depth - q.depth) > 0.5) out.push(`${k} depth ${mm(p.depth)} -> ${mm(q.depth)}`);
  }
  return out;
}

/**
 * @param {object[]} ours, theirs  readBtlx()
 * @param {object} o  { tol: mm for place and length (2) }
 * @returns {{ shift, same: number, changed: {ours, theirs, changes}[], gone: object[], added: object[], unplaced: number }}
 */
export function compareBtlx(ours, theirs, o = {}) {
  const tol = o.tol ?? 2, placed = (l) => l.filter((t) => t.axis);
  const shift = projectShift(placed(ours), placed(theirs));
  if (norm(shift) > 0) theirs = theirs.map((t) => (t.axis ? { ...t, axis: { ...t.axis, O: sub(t.axis.O, shift) } } : t));
  const left = new Set(ours), free = new Set(theirs), pairs = [];
  const pass = (cost) => {
    const list = [];
    for (const a of left) for (const b of free) { const c = cost(a, b); if (c !== null) list.push([c, a, b]); }
    for (const [, a, b] of list.sort((p, q) => p[0] - q[0])) if (left.has(a) && free.has(b)) { left.delete(a); free.delete(b); pairs.push([a, b]); }
  };
  /** Distance of the axes, and how far the ends are apart; null where the timbers do not lie side by side. */
  const apart = (a, b, limit) => {
    if (!a.axis || !b.axis || !parallel(a, b, 5)) return null;
    const d = sub(middle(b), a.axis.O), x = dot(d, a.axis.X), across = norm(add(d, a.axis.X, -x));
    const overlap = Math.min(a.L, x + b.L / 2) - Math.max(0, x - b.L / 2);
    return across > limit || overlap < Math.min(a.L, b.L) / 2 ? null : across + Math.abs(x - a.L / 2) / 10;
  };
  const known = (a, b) => a.number !== "" && a.number === b.number && a.name.toLowerCase() === b.name.toLowerCase();
  pass((a, b) => apart(a, b, 60));                                                                   // where it was
  pass((a, b) => (a.axis && b.axis && known(a, b) && parallel(a, b, 15) && norm(sub(middle(a), middle(b))) < 2000 ? norm(sub(middle(a), middle(b))) : null));
  pass((a, b) => apart(a, b, 400));                                                                  // nearby
  const loose = (a, b) => !a.axis || !b.axis;
  pass((a, b) => (loose(a, b) && known(a, b) ? Math.abs(a.L - b.L) : null));                         // without a place: number, then size
  pass((a, b) => (loose(a, b) && Math.abs(a.L - b.L) <= 1 && Math.min(Math.hypot(a.b - b.b, a.h - b.h), Math.hypot(a.b - b.h, a.h - b.b)) <= 1 ? 0 : null));
  const changed = pairs.map(([a, b]) => ({ ours: a, theirs: b, changes: changes(a, b, tol) })), order = new Map(ours.map((t, i) => [t, i]));
  return { shift, same: changed.filter((c) => !c.changes.length).length, changed: changed.filter((c) => c.changes.length).sort((p, q) => order.get(p.ours) - order.get(q.ours)),
    gone: [...left], added: [...free], unplaced: theirs.filter((t) => !t.axis).length };
}

const title = (t) => `${t.name || "timber"} ${mm(t.b)} x ${mm(t.h)}, ${mm(t.L)} long`;

/** The comparison as lines of text; timbers with the same change stand together. */
export function compareText(r) {
  const out = [], groups = new Map(), numbers = (l) => { const n = l.filter(Boolean); return n.length ? ` (no. ${n.join(", ")})` : ""; };
  const put = (key, n) => (groups.get(key) ?? groups.set(key, []).get(key)).push(n);
  for (const c of r.changed) put(`changed  ${c.ours.name || "timber"}: ${c.changes.join("; ")}`, c.ours.number);
  for (const t of r.gone) put(`gone     ${title(t)}`, t.number);
  for (const t of r.added) put(`new      ${title(t)}`, t.number);
  for (const [k, n] of groups) out.push(`${k.slice(0, 9)}${n.length} x ${k.slice(9)}${numbers(n)}`);
  if (norm(r.shift) > 0) out.unshift(`their whole file is moved by x ${signed(r.shift[0])}, y ${signed(-r.shift[1])}, height ${signed(r.shift[2])}; taken out below`);
  if (r.unplaced) out.push(`${r.unplaced} of their timbers have no place in space: compared by number and size only`);
  if (!r.same && !r.changed.length && r.gone.length && r.added.length) out.push("nothing lies where it was: is their file turned, or another project?");
  out.push(`${r.same} the same, ${r.changed.length} changed, ${r.gone.length} gone, ${r.added.length} new`);
  return out;
}

export function compareCsv(r) {
  const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const row = (state, a, b, what) => [state, a?.number ?? "", b?.number ?? "", (a ?? b).name, a ? `${mm(a.b)}x${mm(a.h)}` : "", a ? mm(a.L) : "", b ? `${mm(b.b)}x${mm(b.h)}` : "", b ? mm(b.L) : "", what].map(q).join(",");
  return ["state,our_no,their_no,name,our_section_mm,our_length_mm,their_section_mm,their_length_mm,change",
    ...r.changed.map((c) => row("changed", c.ours, c.theirs, c.changes.join("; "))), ...r.gone.map((t) => row("gone", t, null, "")), ...r.added.map((t) => row("new", null, t, ""))].join("\n") + "\n";
}
