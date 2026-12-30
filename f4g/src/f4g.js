// F4G: the program format of Felder's F4Integrate (Format4 CNC machining centres). Felder publishes no
// specification that we know of; README.md says which part of the format is known from what. Written from
// the format as seen in published sample files, not from anyone's code. Not affiliated with Felder.

const n3 = (v) => { const s = (Math.round(v * 1000) / 1000).toString(); return s === "-0" ? "0" : s; };
const ascii = (s) => String(s).replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue").replace(/ß/g, "ss").replace(/[^A-Za-z0-9 .,=_-]/g, "_");

/**
 * A planned panel (planPanel) as an F4G program: from above only (TOP), holes first, then grooves, cutouts
 * and the outline last, so that the board holds as long as possible.
 * @param {object} panel planPanel() result
 * @param {{area?: string, outfit?: string, comment?: string}} [o] working area and tool outfit as set up in F4Integrate
 */
export function panelF4g(panel, o = {}) {
  const { length, width, thickness: t, through, tools } = panel, out = [];
  const quoted = (s) => `'${ascii(s)}'`;
  out.push("[header]", `l=${n3(length)}`, `h=${n3(width)}`, `t=${n3(t)}`, "isinch=0", `area=${ascii(o.area ?? "A1")}`,
    ...["offsetx", "offsety", "offsetz", "rawxm", "rawym", "rawzm", "rawxp", "rawyp", "rawzp"].map((k) => `${k}=0`),
    `outfit=${quoted(o.outfit ?? "Default")}`, `comment=${quoted(o.comment ?? panel.name)}`, "[/header]", "", "TOP");
  const say = (s) => out.push(`# ${ascii(s).toUpperCase()}`);
  const xy = (p) => `X${n3(p.x)}Y${n3(p.y)}`;
  const move = (s, f = "") => `G${s.c ? (s.ccw ? 3 : 2) : 1}${xy(s.b)}${s.c ? `I${n3(s.c.x)};1J${n3(s.c.y)};1` : ""}${f}`; // ;1 = absolute centre
  const start = (tool, p, z) => `G90G40G100${tool.number !== undefined ? `T${tool.number}` : ""}${xy(p)}Z${n3(z)}${tool.speed ? `S${tool.speed}` : ""}`;
  const feed = (tool) => (tool.feed ? `F${tool.feed}` : "");

  let last;
  for (const h of panel.holes) {
    if (h.label !== last) say((last = h.label));
    out.push(`G81${xy(h)}Z${n3(-(h.depth + (h.through ? through : 0)))}D${n3(h.d)}`);
  }
  for (const g of panel.grooves) {
    say(g.label);
    for (const z of g.passes) out.push(start(tools.groove, g.segs[0].a, -z), ...g.segs.map((s, i) => move(s, i ? "" : feed(tools.groove))));
  }
  for (const c of [...panel.cutouts, panel.outline]) {
    say(c.label);
    for (const q of c.runs) for (const z of panel.passes) {
      out.push(start(tools.contour, q.from, -z), `G41G1${xy(q.segs[0].a)}${feed(tools.contour)}`, ...q.segs.map((s) => move(s)), `G40G1${xy(q.to)}`);
    }
  }
  return out.join("\r\n") + "\r\n";
}

/**
 * Read an F4G program back: header, holes, saw cuts and paths. For checking and drawing; it knows the words
 * panelF4g writes and those in PolyBoard's sample files, and names every line it does not know.
 */
export function parseF4g(text) {
  const header = {}, holes = [], saws = [], paths = [], unknown = [];
  let inHeader = false, face = null, at = null, cur = null;
  text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    if (line === "[header]") { inHeader = true; return; }
    if (line === "[/header]") { inHeader = false; return; }
    if (inHeader) { const k = line.indexOf("="); header[line.slice(0, k)] = /^'.*'$/.test(line.slice(k + 1)) ? line.slice(k + 2, -1) : /^-?[\d.]+$/.test(line.slice(k + 1)) ? Number(line.slice(k + 1)) : line.slice(k + 1); return; }
    if (/^[A-Z]{3,}$/.test(line)) { face = line; return; }
    const words = [...line.matchAll(/([A-Z])(-?[\d.]+)(?:;(-?[\d.]+))?/g)];
    if (words.map((w) => w[0]).join("") !== line.replace(/\s/g, "")) { unknown.push({ line: i + 1, text: line }); return; }
    const G = words.filter((w) => w[1] === "G").map((w) => Number(w[2])), w = Object.fromEntries(words.filter((q) => q[1] !== "G").map((q) => [q[1], { v: Number(q[2]), s: q[3] === undefined ? undefined : Number(q[3]) }]));
    const p = { x: w.X?.v ?? at?.x, y: w.Y?.v ?? at?.y };
    if (G.includes(81)) holes.push({ face, ...p, z: w.Z.v, d: w.D?.v });
    else if (G.includes(111)) saws.push({ face, x0: w.X.v, x1: w.X.s ?? w.X.v, y0: w.Y.v, y1: w.Y.s ?? w.Y.v, z: w.Z.v });
    else if (G.includes(100)) { cur = { face, tool: w.T?.v, z: w.Z.v, from: p, comp: G.includes(41) ? 41 : G.includes(42) ? 42 : 40, moves: [] }; paths.push(cur); at = p; }
    else if (cur && G.some((g) => g >= 1 && g <= 3)) {
      const g = G.find((q) => q >= 1 && q <= 3), comp = G.find((q) => q >= 40 && q <= 42);
      const c = g > 1 ? { x: w.I.s === 1 ? w.I.v : at.x + w.I.v, y: w.J.s === 1 ? w.J.v : at.y + w.J.v } : undefined;
      cur.moves.push({ a: at, b: p, comp: comp ?? cur.moves.at(-1)?.comp ?? cur.comp, ...(c ? { c, ccw: g === 3 } : {}) });
      at = p;
    } else unknown.push({ line: i + 1, text: line });
  });
  return { header, holes, saws, paths, unknown };
}
