# Roof frame: preliminary design

> **A preliminary design (Vorbemessung) for the talk with the structural engineer, not a structural proof.** Made by archlang-roof, an independent community package (not part of ArchLang, not reviewed by its maintainers). Not included: wind, drifted and exceptional snow, axial forces in the rafters, connections and fixings, bearing pressure, stability of the ridge beam (taken as braced by the rafters), the posts' buckling, fire. Every value marked ASSUMED is a guess to be replaced.

Plan: `haus.arch`, level 2 (Dachgeschoss).

## Basis

- Codes: EN 1990, EN 1991-1-3 and EN 1995-1-1, each with the German National Annex (DIN EN …/NA).
- Snow: zone 3, altitude 681 m → s_k = 3.71 kN/m² on the ground; snow load duration short-term (altitude ≤ 1000 m), ψ2 = 0.
- Permanent load g = 1.02 kN/m² of roof surface (covering, battens, insulation, lining, rafters); PV + 0.15 kN/m² on W.
- Service class 1; γ_M = 1.3; γ_G = 1.35, γ_Q = 1.5. Rafters C24, ridge beam GL24h; rafter centres 780 mm.
- Deflection limits (DIN EN 1995-1-1/NA): w_inst,Q ≤ l/300, w_fin − w_G,inst ≤ l/200, w_net,fin ≤ l/300; a cantilever with l = 2 × its length.

## Loads per slope

| Slope | Pitch | μ1 | Snow s (plan) | g (roof surface) | Eaves support | Plan run to ridge |
|---|---|---|---|---|---|---|
| W | 26° | 0.80 | 2.96 kN/m² | 1.17 kN/m² | 1.34 m from the eaves edge | 5.79 m |
| E | 26° | 0.80 | 2.96 kN/m² | 1.02 kN/m² | 1.34 m from the eaves edge | 5.79 m |

## Sections

| Member | Section | Bending | Shear | Deflection | Utilisation |
|---|---|---|---|---|---|
| rafter, slope W | 100/220 C24 | 74 % | 52 % | 81 % | **81 %** |
| rafter, slope E | 100/220 C24 | 71 % | 50 % | 81 % | **81 %** |
| trimming rafter at 5275 (W), carries chimney dgkamin | 150/220 C24 | 60 % | 38 % | 69 % | **69 %** |
| trimming rafter at 6835 (W), carries chimney dgkamin | 150/220 C24 | 60 % | 38 % | 69 % | **69 %** |
| trimming rafter at 595 (E), carries dormer | 300/220 C24 | 66 % | 43 % | 94 % | **94 %** |
| trimming rafter at 6835 (E), carries dormer | 300/220 C24 | 66 % | 43 % | 94 % | **94 %** |
| header, chimney dgkamin, span 1460 mm | 100/220 C24 | 9 % | 9 % | 2 % | **9 %** |
| header, chimney dgkamin, span 1460 mm | 100/220 C24 | 5 % | 5 % | 1 % | **5 %** |
| header, dormer (upper), span 6140 mm | 120/440 GL24h | 94 % | 39 % | 51 % | **94 %** |
| ridge beam, supports at 0, 5835, 8845, 13000 | 140/400 GL24h | 90 % | 97 % | 44 % | **97 %** |

- header, dormer (upper): 120/440 GL24h, deeper than the rafters, so it hangs below them (or the rafters get deeper there).
- The trimming rafter at 5275 needs 150 mm width at 220 deep (e.g. doubled).
- The trimming rafter at 6835 needs 150 mm width at 220 deep (e.g. doubled).
- The trimming rafter at 595 needs 300 mm width at 220 deep (e.g. doubled).
- The trimming rafter at 6835 needs 300 mm width at 220 deep (e.g. doubled).

### Rafters in detail

**Slope W, 100/220 C24**

- ULS 1.35 G (kmod 0.6): M_d = 2.81 kNm, σ_m,d = 3.48 ≤ f_m,d = 11.08 N/mm²; V_d = 2.99 kN, τ_d = 0.41 ≤ f_v,d = 1.85 N/mm²
- ULS 1.35 G + 1.5 S (kmod 0.9): M_d = 9.93 kNm, σ_m,d = 12.31 ≤ f_m,d = 16.62 N/mm²; V_d = 10.56 kN, τ_d = 1.44 ≤ f_v,d = 2.77 N/mm²
- SLS cantilever 0.00–1.34 m (l = 2982 mm, 2 × cantilever): w_inst,Q = 8.1 ≤ 9.9; w_fin − w_G,inst = 10.2 ≤ 14.9; w_net,fin = 5.7 ≤ 9.9 mm
- SLS span 1.34–5.79 m (l = 4957 mm): w_inst,Q = 11.8 ≤ 16.5; w_fin − w_G,inst = 14.9 ≤ 24.8; w_net,fin = 8.3 ≤ 16.5 mm

**Slope E, 100/220 C24**

- ULS 1.35 G (kmod 0.6): M_d = 2.45 kNm, σ_m,d = 3.04 ≤ f_m,d = 11.08 N/mm²; V_d = 2.60 kN, τ_d = 0.36 ≤ f_v,d = 1.85 N/mm²
- ULS 1.35 G + 1.5 S (kmod 0.9): M_d = 9.57 kNm, σ_m,d = 11.86 ≤ f_m,d = 16.62 N/mm²; V_d = 10.18 kN, τ_d = 1.39 ≤ f_v,d = 2.77 N/mm²
- SLS cantilever 0.00–1.34 m (l = 2982 mm, 2 × cantilever): w_inst,Q = 8.1 ≤ 9.9; w_fin − w_G,inst = 9.9 ≤ 14.9; w_net,fin = 4.9 ≤ 9.9 mm
- SLS span 1.34–5.79 m (l = 4957 mm): w_inst,Q = 11.8 ≤ 16.5; w_fin − w_G,inst = 14.5 ≤ 24.8; w_net,fin = 7.2 ≤ 16.5 mm

### Ridge beam in detail

Line load from the rafters of both slopes: g = 5.16 kN/m (own weight 0.24 included), s = 12.01 kN/m. Point loads where rafters at openings differ from a regular one (cut rafters less, trimming rafters more): 6055: g -1.65 / s -3.76 kN; 1375: g -1.36 / s -3.55 kN; 2155: g -1.36 / s -3.55 kN; 2935: g -1.36 / s -3.55 kN; 3715: g -1.36 / s -3.55 kN; 4495: g -1.36 / s -3.55 kN; 5275: g -1.36 / s -3.55 kN; 6055: g -1.36 / s -3.55 kN; 5275: g 0.35 / s 0.79 kN; 6835: g 0.35 / s 0.79 kN; 595: g 3.70 / s 9.98 kN; 6835: g 3.70 / s 9.98 kN.

- ULS 1.35 G (kmod 0.6): M_d = 16.60 kNm, σ_m,d = 4.45 ≤ f_m,d = 11.54 N/mm²; V_d = 17.86 kN, τ_d = 0.67 ≤ f_v,d = 1.62 N/mm²
- ULS 1.35 G + 1.5 S (kmod 0.9): M_d = 58.11 kNm, σ_m,d = 15.57 ≤ f_m,d = 17.30 N/mm²; V_d = 62.56 kN, τ_d = 2.35 ≤ f_v,d = 2.42 N/mm²
- SLS span 0.00–5.83 m (l = 5835 mm): w_inst,Q = 8.5 ≤ 19.4; w_fin − w_G,inst = 10.8 ≤ 29.2; w_net,fin = 6.1 ≤ 19.4 mm
- SLS span 5.83–8.85 m (l = 3010 mm): w_inst,Q = 0.7 ≤ 10.0; w_fin − w_G,inst = 1.0 ≤ 15.1; w_net,fin = 0.6 ≤ 10.0 mm
- SLS span 8.85–13.00 m (l = 4155 mm): w_inst,Q = 2.4 ≤ 13.8; w_fin − w_G,inst = 3.0 ≤ 20.8; w_net,fin = 1.7 ≤ 13.8 mm
- SLS cantilever 13.00–14.34 m (l = 2680 mm, 2 × cantilever): w_inst,Q = 1.3 ≤ 8.9; w_fin − w_G,inst = 1.6 ≤ 13.4; w_net,fin = 0.9 ≤ 8.9 mm

## Dormer

- dormer on E: gable roof 20° (ASSUMED unless given), 6140 mm wide, plan run 3.48 m; its eaves run 1.18 m back from the front before they meet the main roof (valleys behind). The ridge purlin spans 3475 mm from the front wall to the upper header and carries half the dormer roof's width (g = 3.33, s = 9.10 kN/m): **240/220 C24** (85 %). It puts G = 5.78 kN, S = 15.81 kN on the middle of the upper header, and as much on the front wall. The foot purlins on the cheeks load each trimming rafter with g = 1.66, s = 4.55 kN/m over the eaves' length. Dormer rafters, valley boards and jack rafters, cheeks and front wall are not designed here.

## Roof build-up

| Layer (from the rafters up) | Thickness | Load |
|---|---|---|
| visible boarding (Sichtschalung) spruce, tongue and groove (ASSUMED) | 24 mm | 0.12 kN/m² |
| vapour control layer / airtightness | 1 mm | 0.01 kN/m² |
| over-rafter insulation 120 mm as built today, wood fibre boards 140 kg/m3 (type ASSUMED) (ASSUMED) | 120 mm | 0.17 kN/m² |
| underlay | 1 mm | 0.01 kN/m² |
| counter battens 40/60 | 40 mm | 0.02 kN/m² |
| battens 30/50 | 30 mm | 0.02 kN/m² |
| clay roof tiles, red (OGS §5 (1)), to the top of the tiles (ASSUMED) | 60 mm | 0.55 kN/m² |
| **total above the rafters** | **276 mm** | **0.90 kN/m²** |

g = 0.90 + rafters 0.12 = **1.02 kN/m²** of roof surface. The roof skin lies 307 mm (W), 307 mm (E) plumb above the rafters' top.

Exposed rafters (Sichtdachstuhl): rafters, ridge beam, purlins and headers in visible quality (planed, chamfered), the boarding on the rafters is the ceiling; joints and fixings stay visible or are hidden.

Down-slope force the screws through the insulation hand to each rafter (characteristic per m of rafter; loads above the first layer, snow s·cos α·sin α):

| Slope | G | S | Design 1.35 G + 1.5 S |
|---|---|---|---|
| W | 0.27 kN/m | 0.91 kN/m | 1.73 kN/m |
| E | 0.27 kN/m | 0.91 kN/m | 1.73 kN/m |

The screws, their angle and spacing come from the manufacturer's approval (ETA / abZ); wind suction and the eaves' stop are not included.

## Support reactions (characteristic, for the load path)

| Support | Where | G | S | Design 1.35 G + 1.5 S |
|---|---|---|---|---|
| eaves wall W (wall plate) | line 0 | 4.90 kN/m | 11.17 kN/m | 23.38 kN/m |
| eaves wall E (wall plate) | line 8910 | 4.27 kN/m | 11.17 kN/m | 22.53 kN/m |
| ridge beam on gable wall | 0 | 12.81 kN | 30.17 kN | 62.56 kN |
| ridge beam on post dgst1 | 5835 | 23.14 kN | 52.59 kN | 110.12 kN |
| ridge beam on post dgst2 | 8845 | 17.64 kN | 42.02 kN | 86.84 kN |
| ridge beam on gable wall | 13000 | 17.42 kN | 40.40 kN | 84.12 kN |

Rafters at the ends and beside openings carry different widths; the line loads above are for a regular rafter. The posts' reactions go down through the floors to the foundations: that path is the engineer's to check.
