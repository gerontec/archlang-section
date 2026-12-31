// What a plan's own roof statement says about a polygon roof: pitch, eaves and gables, height of the eaves line.
// Read off the roof's planes (`ridge x|y pitch …`, `edges eave|verge … pitch …`), so that the config need not repeat them.

const same = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 1;

/** Degrees of the plane through a surface's corners. */
function pitchOf(s) {
  const [a, b] = s.ring;
  for (let i = 2; i < s.ring.length; i++) {
    const c = s.ring[i], u = { x: b.x - a.x, y: b.y - a.y, z: s.z[1] - s.z[0] }, v = { x: c.x - a.x, y: c.y - a.y, z: s.z[i] - s.z[0] };
    const D = u.x * v.y - u.y * v.x;
    if (Math.abs(D) < 1) continue;
    return Math.round((Math.atan(Math.hypot((u.z * v.y - v.z * u.y) / D, (u.x * v.z - v.x * u.z) / D)) * 180000) / Math.PI) / 1000;
  }
  return null;
}

/**
 * @param {object} roof a resolved plan's roof element
 * @returns null (an outline only), { cannot } (why its planes are no roof of this tool), or { edges, pitch, eaves, eavesFrom, onOutline }:
 * edges and pitch as in the config, eaves the outline's height above the floor in mm (eavesFrom "storey": the plan writes none),
 * onOutline whether the plan gives that height at the outline itself, whatever the pitch
 */
export function roofFromPlan(roof) {
  const planes = (roof.surfaces ?? []).filter((s) => s.kind === "roof");
  if (!planes.length) return roof.eaves > 0 ? { eaves: Math.round(roof.eaves), eavesFrom: "plan", onOutline: true } : null;
  if (roof.edges?.includes("wall")) return { cannot: "an edge against a wall" };
  if (planes.length < 2) return { cannot: "a single slope" };
  const at = (s, p) => s.ring.findIndex((q) => same(p, q));
  const found = roof.ring.map((p, i, ring) => {
    if (roof.edges && roof.edges[i] !== "eave") return null;
    const q = ring[(i + 1) % ring.length];
    for (const s of planes) {                       // an eave: an edge of one plane, level, at its foot
      const j = at(s, p), k = at(s, q);
      if (j >= 0 && k >= 0 && Math.abs(s.z[j] - s.z[k]) < 1 && s.z[j] - Math.min(...s.z) < 1) return { z: s.z[j], pitch: pitchOf(s) };
    }
    return roof.edges ? { cannot: true } : null;
  });
  const eaves = found.filter(Boolean);
  if (!eaves.length || eaves.some((e) => e.cannot || e.pitch === null)) return { cannot: "eaves that do not match its outline" };
  if (Math.max(...eaves.map((e) => e.z)) - Math.min(...eaves.map((e) => e.z)) > 1) return { cannot: "eaves at different heights" };
  const pitches = [...new Set(eaves.map((e) => e.pitch))], source = planes[0].source;
  return {
    edges: found.map((e) => (e ? "eave" : "gable")), pitch: pitches.length === 1 ? pitches[0] : found.map((e) => e?.pitch ?? null),
    eaves: Math.round(eaves[0].z), eavesFrom: source === "storey" ? "storey" : "plan", onOutline: source === "edge",
  };
}

/**
 * What ArchLang refuses to build (a valley: E_ROOF_EDGES), written beside its plain `roof polygon …` (an outline only:
 * there `eaves` alone would mean a flat roof):
 *   # @roof edges=eave,verge,eave,eave,verge,eave pitch=45 eaves=100
 * a word per outline edge as in ArchLang's own `edges`; pitch in degrees, one or one per edge (a verge's is ignored);
 * eaves = the outline's height above the floor in mm.
 */
export function roofDirective(source, points) {
  const m = source?.match(/^[ \t]*#[ \t]*@roof\b(.*\bedges=.*)$/m);
  if (!m) return null;
  const word = (k) => m[1].match(new RegExp(`\\b${k}=(\\S+)`))?.[1].split(","), bad = (why) => new Error(`# @roof${m[1]}: ${why}`);
  const edges = word("edges").map((w) => ({ eave: "eave", verge: "gable", gable: "gable" })[w]), pitch = word("pitch")?.map(Number), eaves = word("eaves")?.map(Number)[0];
  if (edges.includes(undefined)) throw bad("edges are eave or verge.");
  if (edges.length !== points) throw bad(`${edges.length} edges, but the roof's outline has ${points}.`);
  if (pitch && ((pitch.length !== 1 && pitch.length !== points) || pitch.some((q, i) => !(q > 0 && q < 75) && (pitch.length === 1 || edges[i] === "eave")))) throw bad("pitch: degrees, one or one per edge.");
  if (eaves !== undefined && !Number.isFinite(eaves)) throw bad("eaves: mm above the floor.");
  return { edges, ...(eaves !== undefined ? { eaves, eavesFrom: "plan", onOutline: true } : {}), ...(pitch ? { pitch: pitch.length === 1 ? pitch[0] : pitch.map((q, i) => (edges[i] === "eave" ? q : null)) } : {}) };
}

/** The config's polygonRoof block, completed from the plan's roof: what the config gives comes first. Returns { c, notes }. */
export function completeFromPlan(c, roof, source) {
  const own2d = roofFromPlan(roof), notes = [];
  const p = own2d?.edges || own2d?.cannot ? own2d : roofDirective(source, roof.ring.length) ? { ...own2d, ...roofDirective(source, roof.ring.length) } : own2d;
  if (!p) return { c, notes };
  if (p.cannot) {
    notes.push({ code: "W_ROOF_PLAN", message: `the plan's roof ${roof.id} has ${p.cannot}: only its outline is read, give pitch and eaves in the config.` });
    return { c, notes };
  }
  const out = { ...c }, took = [], text = (v) => (Array.isArray(v) ? v.map((q) => q ?? "-").join(" / ") : v);
  const own = c.pitch === undefined, fits = own || JSON.stringify(c.pitch) === JSON.stringify(p.pitch);
  if (p.pitch !== undefined) {
    if (own) { out.pitch = p.pitch; took.push(`pitch ${text(p.pitch)} deg`); }
    else if (typeof c.pitch === "number" && typeof p.pitch === "number" && Math.abs(c.pitch - p.pitch) > 0.1) {
      notes.push({ code: "W_ROOF_PLAN", message: `polygonRoof.pitch ${c.pitch} deg comes first, but the plan's roof ${roof.id} has ${p.pitch} deg.` });
    }
  }
  if (p.edges && (c.edges === undefined || (c.edges === "auto" && own && Array.isArray(p.pitch)))) { out.edges = p.edges; took.push(`edges ${p.edges.join(", ")}`); }
  // under another pitch only a height given at the outline itself still holds; the storey's height only with the plan's own planes
  if (p.eaves !== undefined && c.eaves === undefined && c.ridgeHeight === undefined && (fits || (p.onOutline && p.eavesFrom === "plan"))) {
    out.eaves = p.eaves;
    took.push(`eaves line +${(p.eaves / 1000).toFixed(2)} m${p.eavesFrom === "storey" ? " (the storey's height, the plan's roof gives none)" : ""}`);
  } else if (c.eaves !== undefined && c.ridgeHeight === undefined && fits && p.eavesFrom === "plan" && Math.abs(c.eaves - p.eaves) > 50) {
    notes.push({ code: "W_ROOF_PLAN", message: `polygonRoof.eaves ${c.eaves} mm comes first, but the plan's roof ${roof.id} has its eaves line at ${p.eaves} mm.` });
  }
  if (took.length) notes.push({ code: "I_ROOF_PLAN", message: `from the plan's roof ${roof.id}: ${took.join("; ")}.` });
  return { c: out, notes };
}
