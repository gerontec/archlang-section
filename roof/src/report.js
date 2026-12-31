// The preliminary design as a Markdown report for the structural engineer: basis, loads, the
// sections picked with their utilisations, and the support reactions (load path).

const f = (x, d = 2) => (x === null || x === undefined ? "–" : Number(x).toFixed(d));
const pct = (eta) => `${Math.round(eta * 100)} %`;

function memberTable(rows) {
  const out = ["| Member | Section | Bending | Shear | Deflection | Utilisation |", "|---|---|---|---|---|---|"];
  for (const r of rows) {
    const m = Math.max(...r.uls.map((u) => u.eta_m)), v = Math.max(...r.uls.map((u) => u.eta_v)), w = Math.max(0, ...r.sls.map((s) => s.eta));
    out.push(`| ${r.name} | ${r.section.b}/${r.section.h} ${r.material} | ${pct(m)} | ${pct(v)} | ${pct(w)} | **${pct(r.eta)}**${r.ok ? "" : " ✗"} |`);
  }
  return out.join("\n");
}

function detail(r) {
  const out = [];
  for (const u of r.uls) {
    out.push(`- ULS ${u.combo} (kmod ${u.kmod}): M_d = ${f(u.Md)} kNm, σ_m,d = ${f(u.sigma)} ≤ f_m,d = ${f(u.fmd)} N/mm²; V_d = ${f(u.Vd)} kN, τ_d = ${f(u.tau)} ≤ f_v,d = ${f(u.fvd)} N/mm²`);
  }
  for (const s of r.sls) {
    out.push(`- SLS ${s.cantilever ? "cantilever" : "span"} ${f(s.span[0])}–${f(s.span[1])} m (l = ${s.l} mm${s.cantilever ? ", 2 × cantilever" : ""}): w_inst,Q = ${f(s.wInstQ, 1)} ≤ ${f(s.l / 300, 1)}; w_fin − w_G,inst = ${f(s.wFinMinusG, 1)} ≤ ${f(s.l / 200, 1)}; w_net,fin = ${f(s.wNetFin, 1)} ≤ ${f(s.l / 300, 1)} mm`);
  }
  for (const [a, b] of r.onSupport ?? []) out.push(`- The end ${f(a)}–${f(b)} m lies on its support (within the wall or post): bearing, not a cantilever, so no deflection check there`);
  return out.join("\n");
}

/**
 * @param {object} frame  planFrame() result with frame.design
 * @param {{title?: string, plan?: string}} [o]
 */
export function designReport(frame, o = {}) {
  const d = frame.design;
  if (!d) return "";
  const b = d.basis;
  const L = [];
  L.push(`# ${o.title ?? "Roof frame: preliminary design"}`);
  L.push("");
  L.push("> **A preliminary design (Vorbemessung) for the talk with the structural engineer, not a structural proof.** "
    + "Made by archlang-roof, an independent community package (not part of ArchLang, not reviewed by its maintainers). "
    + "Not included: wind, drifted and exceptional snow, axial forces in the rafters, connections and fixings, bearing pressure" + (d.posts ? " (but for the beams on their posts)" : "") + ", "
    + "stability of the ridge beam (taken as braced by the rafters), " + (d.posts ? "" : "the posts' buckling, ") + "fire. Every value marked ASSUMED is a guess to be replaced.");
  L.push("");
  if (o.plan) L.push(`Plan: \`${o.plan}\`, level ${frame.level}${frame.levelName ? ` (${frame.levelName})` : ""}.`);
  L.push("");
  L.push("## Basis");
  L.push("");
  L.push("- Codes: EN 1990, EN 1991-1-3 and EN 1995-1-1, each with the German National Annex (DIN EN …/NA).");
  L.push(`- Snow: ${b.zone ? `zone ${b.zone}, altitude ${b.altitude} m → ` : ""}s_k = ${f(b.sk)} kN/m² on the ground; snow load duration ${b.snowDuration === "short" ? "short-term (altitude ≤ 1000 m)" : "medium-term (altitude > 1000 m)"}, ψ2 = ${b.psi2}.`);
  L.push(`- Permanent load g = ${f(b.g)} kN/m² of roof surface (covering, battens, insulation, lining, rafters)${b.pvSides.length ? `; PV + ${f(b.pvLoad)} kN/m² on ${b.pvSides.join(", ")}` : ""}.`);
  L.push(`- Service class ${b.serviceClass}; γ_M = ${b.gammaM}; γ_G = 1.35, γ_Q = 1.5. Rafters ${b.materials.rafter.name}, ridge beam ${b.materials.ridge.name}; rafter centres ${b.centres} mm.`);
  L.push("- Deflection limits (DIN EN 1995-1-1/NA): w_inst,Q ≤ l/300, w_fin − w_G,inst ≤ l/200, w_net,fin ≤ l/300; a cantilever with l = 2 × its length.");
  L.push("");
  L.push("## Loads per slope");
  L.push("");
  L.push("| Slope | Pitch | μ1 | Snow s (plan) | g (roof surface) | Eaves support | Plan run to ridge |");
  L.push("|---|---|---|---|---|---|---|");
  for (const s of d.slopes) {
    L.push(`| ${s.side} | ${s.alpha}° | ${f(s.mu)} | ${f(s.s)} kN/m² | ${f(s.gArea)} kN/m² | ${f(s.xp)} m from the eaves edge | ${f(s.xr)} m |`);
  }
  L.push("");
  L.push("## Sections");
  L.push("");
  const rows = [
    ...d.rafter.checks.map((c) => ({ name: `rafter, slope ${c.side}`, ...c })),
    ...d.trimmers.map((t) => ({ name: `trimming rafter at ${Math.round(t.line)} (${t.side}), carries ${t.carries.join(", ")}`, ...t })),
    ...d.headers.map((h) => ({ name: `${h.label}, span ${h.span} mm`, ...h })),
    { name: `ridge beam, supports at ${d.ridge.supports.map((s) => Math.round(s.v)).join(", ")}`, ...d.ridge.check },

    ...d.plates.filter((p) => p.section).map((p) => ({ name: `wall plate ${p.side}, on posts at ${p.supports.map((s) => s.v).join(", ")}`, ...p.check })),
    ...(d.purlins ?? []).map((p) => ({ name: `${p.label} (purlin at ${Math.round(p.u)}), supports at ${p.supports.map((s) => Math.round(s.v)).join(", ")}`, ...p.check })),
  ];
  L.push(memberTable(rows));
  L.push("");
  for (const h of d.headers.filter((h) => h.deeper)) {
    L.push(`- ${h.label}: ${h.section.b}/${h.section.h} ${h.material}, deeper than the rafters, so it hangs below them (or the rafters get deeper there).`);
  }
  for (const t of d.trimmers.filter((t) => t.needsWidth > d.rafter.section.b)) {
    L.push(`- The trimming rafter at ${Math.round(t.line)} needs ${t.needsWidth} mm width at ${d.rafter.section.h} deep (e.g. doubled).`);
  }
  L.push("");
  const searched = [["ridge beam", d.ridge.search], ...(d.purlins ?? []).map((p) => [p.label, p.search])].filter(([, r]) => r);
  if (searched.length) {
    L.push("### Support search");
    L.push("");
    L.push("The supports below were found by a search over the candidates (walls across the beam's line, the plan's columns, "
      + "and those given in the config), cheapest beam plus supports first. Costs are a ranking weight from the config, not a price.");
    L.push("");
    for (const [name, r] of searched) {
      L.push(`**${name[0].toUpperCase() + name.slice(1)}**: ${r.candidates.length} candidates (${r.candidates.map((c) => `${c.what} ${c.v}`).join(", ")})${r.maxDepth ? `, at most ${r.maxDepth} deep` : ""}; `
        + `${r.stats.sets} sets visited, ${r.stats.designed} designed.`);
      L.push("");
      L.push("| Rank | Supports | Section | Utilisation | Cost (supports) |");
      L.push("| --- | --- | --- | --- | --- |");
      r.best.forEach((b, i) => L.push(`| ${i + 1} | ${b.supports.map((c) => `${c.what} ${c.v}`).join(", ")} | ${b.section.b}/${b.section.h} | ${pct(b.eta)} | ${Math.round(b.cost)} (${Math.round(b.supportCost)}) |`));
      L.push("");
    }
  }
  L.push("### Rafters in detail");
  L.push("");
  for (const c of d.rafter.checks) { L.push(`**Slope ${c.side}, ${c.section.b}/${c.section.h} ${c.material}**`); L.push(""); L.push(detail(c)); L.push(""); }
  L.push("### Ridge beam in detail");
  L.push("");
  L.push(`Line load from the rafters of both slopes: g = ${f(d.ridge.q.G)} kN/m (own weight ${f(d.ridge.selfWeight)} included), s = ${f(d.ridge.q.S)} kN/m.`
    + (d.ridge.points?.G.length ? ` Point loads where rafters at openings differ from a regular one (cut rafters less, trimming rafters more): ${d.ridge.points.G.map((p, i) => `${Math.round(p.x * 1000)}: g ${f(p.P)} / s ${f(d.ridge.points.S[i].P)} kN`).join("; ")}.` : ""));
  L.push("");
  L.push(detail(d.ridge.check));
  L.push("");
  for (const p of d.purlins ?? []) {
    L.push(`### ${p.label[0].toUpperCase() + p.label.slice(1)} in detail`);
    L.push("");
    L.push(`A purlin (Mittelpfette) under the rafters of slope ${p.side} at ${Math.round(p.u)}, from ${Math.round(p.v0)} to ${Math.round(p.v1)}, on ${p.supports.map((s) => `${s.what} ${Math.round(s.v)}`).join(", ")}. `
      + `Line load from a regular rafter's reaction: g = ${f(p.q.G)} kN/m (own weight included), s = ${f(p.q.S)} kN/m. **${p.section.b}/${p.section.h} ${p.material}**.`);
    L.push("");
    L.push(detail(p.check));
    L.push("");
  }
  if (d.posts?.lines.length) {
    const ps = d.posts;
    L.push("## Posts and head braces", "");
    L.push(`Posts and braces in C24, heights from the wall plate's top ${Math.round(ps.plate)} above the posts' foot. Every post is taken as pinned at its foot and held at its head, also along the ridge: the walls or a braced bay must do that. `
      + "Checked: buckling over the whole height with the bending from braces that do not balance, the section left between the notches, the beam's bearing on the post.");
    if (ps.joint) L.push("", `With head braces the beam, posts and braces are one plane frame. Braces and post heads only press, they never pull. Reckoned with rigid brace joints and with joints that give (${ps.joint} kN/mm each, ASSUMED)${ps.slip ? `, and with joints that slip ${ps.slip} mm each before they press, then 100 kN/mm (after tests by H. Koch, Universität Kassel 2011, on another brace joint, the abgestirnter Zapfen)` : ""}, each with the frame held along the ridge and free to slide, and the worst counts. `
      + "The braces are front-notched (Stirnversatz) into post and beam; the beam also carries their thrust, less the notch at their heads. The timber left ahead of a notch and the pegs are not checked.");
    L.push("", "| Under | Posts | Height | Clear below | Utilisation | Head braces | Reach / drop | Notch | Utilisation |", "|---|---|---|---|---|---|---|---|---|");
    for (const l of ps.lines) {
      const b = l.braces;
      L.push(`| ${l.beam} | ${l.items.length} × ${l.section.b}/${l.section.h} | ${l.height} mm | ${l.clear} mm | **${pct(l.eta)}**${l.ok ? "" : " ✗"} | ${b ? `${b.items.length} × ${b.section.b}/${b.section.h}, axis ${b.length} mm` : "none"} | ${b ? `${b.reach} / ${b.drop}` : "–"} | ${b ? `${b.notch} mm` : "–"} | ${b ? `**${pct(b.eta)}**${b.ok ? "" : " ✗"}` : "–"} |`);
    }
    L.push("", "| Post | G | S | Design 1.35 G + 1.5 S | Thrust at the foot | Bending | Brace forces (design) |", "|---|---|---|---|---|---|---|");
    for (const l of ps.lines) for (const q of l.items) {
      const bs = (l.braces?.items ?? []).filter((x) => x.v === q.v);
      L.push(`| ${l.beam}, ${Math.round(q.v)} | ${f(q.G)} kN | ${f(q.S)} kN | ${f(q.design)} kN | ${f(q.H)} kN | ${f(q.M)} kNm | ${bs.length ? bs.map((x) => (x.slack ? "slack" : `${f(x.design)} kN`)).join(", ") : "–"}${q.lifted ? " (the beam lifts off the post between them)" : ""} |`);
    }
    L.push("", "G and S at the posts' foot, own weight included.", "");
  }
  if (d.dormers.length) {
    L.push("## Dormer");
    L.push("");
    for (const dm of d.dormers.filter((x) => x.framed)) {
      L.push(`- ${dm.label} on ${dm.side}: gable dormer ${dm.pitch}°, ${dm.length} mm clear, framed. The ridge purlin runs ${dm.purlin.span} mm from the front frame to the upper header and ${Math.round(dm.over * 1000)} mm past the frame.`, "",
        "| Timber | Section | Utilisation |", "|---|---|---|", ...dm.checks.map((c) => `| ${c.name} | ${c.section.b}/${c.section.h} ${c.material} | ${pct(c.eta)} |`), "",
        `Loads (characteristic G / S): ridge purlin on the upper header ${f(dm.P.G)} / ${f(dm.P.S)} kN; side purlin on each trimming rafter ${f(dm.cheekPoint.G)} / ${f(dm.cheekPoint.S)} kN; each front post on the wall plate ${f(dm.posts[0].G)} / ${f(dm.posts[0].S)} kN. `
        + (dm.holdDown?.some((q) => q.design < 0) ? `The eaves pieces of the cut rafters lever over the wall plate: the lower header holds each down with ${f(Math.max(...dm.holdDown.map((q) => -q.design)))} kN (design); its hangers and theirs must take that upwards. ` : "")
        + "Valley boards, jack rafters, studs and all joints are not designed.");
    }
    for (const dm of d.dormers.filter((x) => x.type === "gable" && !x.framed)) {
      L.push(`- ${dm.label} on ${dm.side}: gable roof ${dm.pitch}° (ASSUMED unless given), ${dm.length} mm wide, plan run ${f(dm.run)} m; `
        + `its eaves run ${f(dm.eaveLen)} m back from the front before they meet the main roof (valleys behind). `
        + `The ridge purlin spans ${dm.purlin.span} mm from the front wall to the upper header and carries half the dormer roof's width `
        + `(g = ${f(dm.purlin.q.G)}, s = ${f(dm.purlin.q.S)} kN/m): **${dm.purlin.section.b}/${dm.purlin.section.h} ${dm.purlin.material}** (${pct(dm.purlin.eta)}). `
        + `It puts G = ${f(dm.P.G)} kN, S = ${f(dm.P.S)} kN on the middle of the upper header, and as much on the front wall. `
        + `The foot purlins on the cheeks load each trimming rafter with g = ${f(dm.cheek.G)}, s = ${f(dm.cheek.S)} kN/m over the eaves' length. `
        + "Dormer rafters, valley boards and jack rafters, cheeks and front wall are not designed here.");
    }
    for (const dm of d.dormers.filter((x) => x.type !== "gable")) {
      L.push(`- ${dm.label} on ${dm.side}: shed roof ${dm.pitch}° (ASSUMED unless given), plan run ${f(dm.run)} m, ${dm.length} mm long. `
        + `Its roof puts g = ${f(dm.G)} kN/m and s = ${f(dm.S)} kN/m on the upper header, and the same on its front wall over the eaves wall; `
        + `with the eaves pieces of the cut rafters the front wall brings g = ${f(dm.G + (dm.sillG ?? 0))} kN/m and s = ${f(dm.S + (dm.sillS ?? 0))} kN/m onto the eaves wall. `
        + "The dormer's own framing (front wall, cheeks, dormer rafters) is not designed here.");
    }
    L.push("");
  }
  const bo = frame.boarding;
  if (bo) {
    L.push("## Eaves boarding", "");
    L.push(`${bo.profile} boards ${bo.thickness} mm, cover ${bo.cover} mm, on top of the rafters from the eaves edge to the wall's outer face, along the whole eaves with the verge overhangs.`, "");
    L.push("| Side | Overhang (plan) | Along the slope | Rows | Length | Boards | Covered |", "|---|---|---|---|---|---|---|");
    for (const s of bo.sides) L.push(`| ${s.side} | ${Math.round(s.overhang)} mm | ${Math.round(s.slope)} mm | ${s.rows} | ${f(s.length / 1000)} m | ${f(s.metres, 1)} m | ${f(s.area, 1)} m² |`);
    L.push("", `Together ${f(bo.metres, 1)} m of boards, ${f(bo.area, 1)} m² covered, without waste; the last row is ripped or runs in over the wall.${bo.check ? ` As a beam over the rafters (${bo.span} mm, three spans, the whole roof load on it): utilisation ${pct(bo.check.eta)}; no single load of a person checked.` : ""}`, "");
  }
  const bu = frame.buildUp;
  if (bu) {
    L.push("## Roof build-up");
    L.push("");
    L.push("| Layer (from the rafters up) | Thickness | Load |");
    L.push("|---|---|---|");
    for (const l of bu.layers) L.push(`| ${l.name}${l.assumed ? " (ASSUMED)" : ""} | ${l.thickness} mm | ${f(l.load)} kN/m² |`);
    L.push(`| **total above the rafters** | **${bu.thickness} mm** | **${f(bu.gLayers)} kN/m²** |`);
    L.push("");
    L.push(`g = ${f(bu.gLayers)} + rafters ${f(bu.gRafters)} = **${f(bu.g)} kN/m²** of roof surface. The roof skin lies ${Object.entries(bu.vertical).map(([k, v]) => `${Math.round(v)} mm (${k})`).join(", ")} plumb above the rafters' top.`);
    if (bu.exposed) L.push("", "Exposed rafters (Sichtdachstuhl): rafters, ridge beam, purlins and headers in visible quality (planed, chamfered), the boarding on the rafters is the ceiling; joints and fixings stay visible or are hidden.");
    L.push("", "Down-slope force the screws through the insulation hand to each rafter (characteristic per m of rafter; loads above the first layer, snow s·cos α·sin α):", "");
    L.push("| Slope | G | S | Design 1.35 G + 1.5 S |" + (bu.screwRd ? " Spacing at R_d " + f(bu.screwRd) + " kN |" : ""));
    L.push("|---|---|---|---|" + (bu.screwRd ? "---|" : ""));
    for (const q of bu.screws) L.push(`| ${q.side} | ${f(q.Gk)} kN/m | ${f(q.Sk)} kN/m | ${f(q.Ed)} kN/m |` + (bu.screwRd ? ` ${q.spacing} mm |` : ""));
    L.push("", "The screws, their angle and spacing come from the manufacturer's approval (ETA / abZ); wind suction and the eaves' stop are not included.", "");
  }
  L.push("## Support reactions (characteristic, for the load path)");
  L.push("");
  L.push("| Support | Where | G | S | Design 1.35 G + 1.5 S |");
  L.push("|---|---|---|---|---|");
  for (const p of d.plates) L.push(`| eaves wall ${p.side} (wall plate) | line ${Math.round(p.u)} | ${f(p.G)} kN/m | ${f(p.S)} kN/m | ${f(p.design)} kN/m |`);
  for (const s of d.ridge.supports) L.push(`| ridge beam on ${s.what} | ${Math.round(s.v)} | ${f(s.G)} kN | ${f(s.S)} kN | ${f(s.design)} kN |`);
  for (const p of d.purlins ?? []) for (const s of p.supports) L.push(`| ${p.label} on ${s.what} | ${Math.round(s.v)} | ${f(s.G)} kN | ${f(s.S)} kN | ${f(s.design)} kN |`);
  L.push("");
  L.push("Rafters at the ends and beside openings carry different widths; the line loads above are for a regular rafter. "
    + "The posts' reactions go down through the floors to the foundations: that path is the engineer's to check.");
  L.push("");
  return L.join("\n");
}
