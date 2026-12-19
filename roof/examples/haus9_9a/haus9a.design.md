# Roof frame: preliminary design

> **A preliminary design (Vorbemessung) for the talk with the structural engineer, not a structural proof.** Made by archlang-roof, an independent community package (not part of ArchLang, not reviewed by its maintainers). Not included: wind, drifted and exceptional snow, axial forces in the rafters, connections and fixings, bearing pressure, stability of the ridge beam (taken as braced by the rafters), the posts' buckling, fire. Every value marked ASSUMED is a guess to be replaced.

Plan: `haus.arch`, level 1 (Obergeschoss).

## Basis

- Codes: EN 1990, EN 1991-1-3 and EN 1995-1-1, each with the German National Annex (DIN EN …/NA).
- Snow: zone 3, altitude 681 m → s_k = 3.71 kN/m² on the ground; snow load duration short-term (altitude ≤ 1000 m), ψ2 = 0.
- Permanent load g = 0.99 kN/m² of roof surface (covering, battens, insulation, lining, rafters).
- Service class 1; γ_M = 1.3; γ_G = 1.35, γ_Q = 1.5. Rafters C24, ridge beam GL24h; rafter centres 780 mm.
- Deflection limits (DIN EN 1995-1-1/NA): w_inst,Q ≤ l/300, w_fin − w_G,inst ≤ l/200, w_net,fin ≤ l/300; a cantilever with l = 2 × its length.

## Loads per slope

| Slope | Pitch | μ1 | Snow s (plan) | g (roof surface) | Eaves support | Plan run to ridge |
|---|---|---|---|---|---|---|
| W | 26° | 0.80 | 2.96 kN/m² | 0.99 kN/m² | 1.35 m from the eaves edge | 7.39 m |
| E | 26° | 0.80 | 2.96 kN/m² | 0.99 kN/m² | 1.35 m from the eaves edge | 4.50 m |

## Sections

| Member | Section | Bending | Shear | Deflection | Utilisation |
|---|---|---|---|---|---|
| rafter, slope W | 100/160 C24 | 62 % | 54 % | 69 % | **69 %** |
| rafter, slope E | 100/160 C24 | 59 % | 53 % | 48 % | **59 %** |
| ridge beam, supports at -8800, 0 | 160/600 GL24h | 94 % | 64 % | 93 % | **94 %** |
| purlin W (purlin at 1230), supports at -8490, 0 | 180/600 GL24h | 97 % | 71 % | 90 % | **97 %** |


### Rafters in detail

**Slope W, 100/160 C24**

- ULS 1.35 G (kmod 0.6): M_d = 1.09 kNm, σ_m,d = 2.56 ≤ f_m,d = 11.08 N/mm²; V_d = 1.98 kN, τ_d = 0.37 ≤ f_v,d = 1.85 N/mm²
- ULS 1.35 G + 1.5 S (kmod 0.9): M_d = 4.37 kNm, σ_m,d = 10.24 ≤ f_m,d = 16.62 N/mm²; V_d = 7.92 kN, τ_d = 1.48 ≤ f_v,d = 2.77 N/mm²
- SLS cantilever 0.00–1.35 m (l = 3004 mm, 2 × cantilever): w_inst,Q = 6.9 ≤ 10.0; w_fin − w_G,inst = 8.5 ≤ 15.0; w_net,fin = 4.1 ≤ 10.0 mm
- SLS span 1.35–4.17 m (l = 3138 mm): w_inst,Q = 0.8 ≤ 10.5; w_fin − w_G,inst = 1.0 ≤ 15.7; w_net,fin = 0.5 ≤ 10.5 mm
- SLS span 4.17–7.39 m (l = 3588 mm): w_inst,Q = 6.1 ≤ 12.0; w_fin − w_G,inst = 7.5 ≤ 17.9; w_net,fin = 3.6 ≤ 12.0 mm

**Slope E, 100/160 C24**

- ULS 1.35 G (kmod 0.6): M_d = 1.05 kNm, σ_m,d = 2.47 ≤ f_m,d = 11.08 N/mm²; V_d = 1.94 kN, τ_d = 0.36 ≤ f_v,d = 1.85 N/mm²
- ULS 1.35 G + 1.5 S (kmod 0.9): M_d = 4.21 kNm, σ_m,d = 9.88 ≤ f_m,d = 16.62 N/mm²; V_d = 7.76 kN, τ_d = 1.45 ≤ f_v,d = 2.77 N/mm²
- SLS cantilever 0.00–1.35 m (l = 3004 mm, 2 × cantilever): w_inst,Q = 0.7 ≤ 10.0; w_fin − w_G,inst = 0.8 ≤ 15.0; w_net,fin = 0.4 ≤ 10.0 mm
- SLS span 1.35–4.50 m (l = 3510 mm): w_inst,Q = 5.6 ≤ 11.7; w_fin − w_G,inst = 6.8 ≤ 17.6; w_net,fin = 3.3 ≤ 11.7 mm

### Ridge beam in detail

Line load from the rafters of both slopes: g = 3.26 kN/m (own weight 0.40 included), s = 7.73 kN/m.

- ULS 1.35 G (kmod 0.6): M_d = 41.48 kNm, σ_m,d = 4.32 ≤ f_m,d = 11.08 N/mm²; V_d = 19.66 kN, τ_d = 0.43 ≤ f_v,d = 1.62 N/mm²
- ULS 1.35 G + 1.5 S (kmod 0.9): M_d = 150.64 kNm, σ_m,d = 15.69 ≤ f_m,d = 16.62 N/mm²; V_d = 71.41 kN, τ_d = 1.56 ≤ f_v,d = 2.42 N/mm²
- SLS cantilever -9.84–-8.80 m (l = 2080 mm, 2 × cantilever): w_inst,Q = 6.5 ≤ 6.9; w_fin − w_G,inst = 8.1 ≤ 10.4; w_net,fin = 4.4 ≤ 6.9 mm
- SLS span -8.80–0.00 m (l = 8800 mm): w_inst,Q = 17.6 ≤ 29.3; w_fin − w_G,inst = 22.1 ≤ 44.0; w_net,fin = 11.9 ≤ 29.3 mm

### Purlin W in detail

A purlin (Mittelpfette) under the rafters of slope W at 1230, from -9840 to 0, on north gable wall 9a (like the old ridge purlin) -8490, north wall Haus 0. Line load from a regular rafter's reaction: g = 4.10 kN/m (own weight included), s = 9.86 kN/m. **180/600 GL24h**.

- ULS 1.35 G (kmod 0.6): M_d = 47.43 kNm, σ_m,d = 4.39 ≤ f_m,d = 11.08 N/mm²; V_d = 24.12 kN, τ_d = 0.47 ≤ f_v,d = 1.62 N/mm²
- ULS 1.35 G + 1.5 S (kmod 0.9): M_d = 174.09 kNm, σ_m,d = 16.12 ≤ f_m,d = 16.62 N/mm²; V_d = 88.52 kN, τ_d = 1.72 ≤ f_v,d = 2.42 N/mm²
- SLS cantilever -9.84–-8.49 m (l = 2700 mm, 2 × cantilever): w_inst,Q = 8.1 ≤ 9.0; w_fin − w_G,inst = 10.1 ≤ 13.5; w_net,fin = 5.4 ≤ 9.0 mm
- SLS span -8.49–0.00 m (l = 8490 mm): w_inst,Q = 16.8 ≤ 28.3; w_fin − w_G,inst = 21.0 ≤ 42.5; w_net,fin = 11.2 ≤ 28.3 mm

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

g = 0.90 + rafters 0.09 = **0.99 kN/m²** of roof surface. The roof skin lies 307 mm (W), 307 mm (E) plumb above the rafters' top.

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
| eaves wall W (wall plate) | line -1590 | 3.02 kN/m | 8.15 kN/m | 16.29 kN/m |
| eaves wall E (wall plate) | line 7610 | 3.53 kN/m | 9.54 kN/m | 19.07 kN/m |
| ridge beam on steel column SHS 140x6 S235 outside the north wall 9a, own frost-proof pad footing | -8800 | 17.96 kN | 42.54 kN | 88.06 kN |
| ridge beam on north wall Haus | 0 | 14.17 kN | 33.55 kN | 69.45 kN |
| purlin W on north gable wall 9a (like the old ridge purlin) | -8490 | 23.40 kN | 56.25 kN | 115.97 kN |
| purlin W on north wall Haus | 0 | 16.98 kN | 40.82 kN | 84.15 kN |

Rafters at the ends and beside openings carry different widths; the line loads above are for a regular rafter. The posts' reactions go down through the floors to the foundations: that path is the engineer's to check.
