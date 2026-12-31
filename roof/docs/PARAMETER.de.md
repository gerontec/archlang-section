# archlang-roof: alle Ein- und Ausgaben

Ein Nachschlagewerk für alles, was das Tool liest und schreibt. Die [README](../README.de.md) erklärt, wie
die Teile arbeiten; diese Seite listet die Namen. Englisch: [PARAMETERS.md](PARAMETERS.md).

Die Eingaben kommen aus drei Quellen:

1. **der Kommandozeile** (oder der JavaScript-API);
2. **dem Plan** (`.arch`, gelesen über ArchLangs `resolvePlan`);
3. **der Konfiguration** (`--config x.roof.json`): einer von drei Dachtypen, gewählt über den obersten Schlüssel.

| Konfiguration | Dachtyp | Abschnitt |
| --- | --- | --- |
| kein Schlüssel `polygonRoof` / `leanTo` | Satteldach, mit Pfetten, Gauben, PV | [Satteldach](#satteldach) |
| `"polygonRoof": { … }` | Walmdach, Zwerchgiebel, Kehlen über einem rechtwinkligen Umriss | [Polygondach](#polygondach) |
| `"leanTo": { … }` | Pultdach über Eck (Veranda) | [Pultdach](#pultdach) |

Längen in **mm**, Lasten in **kN** und **kN/m²**, Spannungen in **N/mm²**, Winkel in **Grad**. Koordinaten
sind x und y des Plans (y nach unten).

## Kommandozeile

```sh
npx archlang-roof <plan.arch> --config <x.roof.json> [-o out/prefix] [--scale 50] [--png]
                  [--dormer <seite>] [--dormer-type shed|gable] [--no-design] [--btlx]
```

| Argument | Bedeutung | Standard |
| --- | --- | --- |
| `<plan.arch>` | Der ArchLang-Plan | Pflicht |
| `--config` | Die Dachkonfiguration (JSON) | Pflicht |
| `-o` | Präfix aller geschriebenen Dateien | Name des Plans, im aktuellen Ordner |
| `--scale` | Maßstab des Sparrenplans, 1:n | 50 |
| `--png` | Zu jedem SVG auch ein PNG | aus |
| `--dormer <seite>` | Satteldach: eine Gaube in der Mitte dieser Dachseite (W/E oder N/S) | keine |
| `--dormer-type` | `shed` (Schleppgaube) oder `gable` (Giebelgaube) | `shed` |
| `--no-design` | Den `design`-Block ignorieren, Querschnitte wie angegeben | aus |
| `--mesh` | Polygondach: das Dach auch als geschlossenen Körper schreiben | aus |
| `--btlx` | Auch die BTLx-Datei schreiben (Satteldach und Pultdach) | aus |

## Was der Plan liefert

| Planelement | Wofür |
| --- | --- |
| `roof polygon …` / `roof overhang …` auf `level` | der Traufumriss (wenn die Konfiguration kein `outline` hat) |
| `wall … exterior` | Trauf- und Giebelmauern: dort liegen Sparren und Pfetten auf |
| `wall … chimney` | Kamine: Öffnungen im Dach |
| `column` | Satteldach: Stützen unter der Firstpfette; Polygondach mit `chimneysFromColumns`: Kamine |
| die Wände aller Geschosse unter einem Auflager | Polygondach: Lastabtragung nach unten, Mauerwerksnachweis |
| `outdoor … balcony` mit `rail` | `balconyPv` |
| `roof … status existing` | ein bestehendes Dach (BTLx nur mit neuen Teilen) |
| `# @roof edges=… pitch=… eaves=…` | `polygonRoof`: eave oder verge je Kante des `roof polygon` im Plan, Neigung und Höhe des Umrisses, wo ArchLang sie ablehnt (Kehle) |
| `# @roof ridge=… t=…`, `# @ground …` | `facadePv`: Dach- und Geländehöhe an der Fassade |

## Satteldach

### Geometrie und Holz

| Schlüssel | Bedeutung | Standard |
| --- | --- | --- |
| `level` | Das Geschoss, dessen Dach und Kamine gelten | oberstes |
| `roof` | Index des Dachs auf dem Geschoss, wenn es mehrere gibt | 0 |
| `ridge.axis`, `ridge.at` | First entlang `x` oder `y`, bei dieser Koordinate der anderen Achse | aus dem Dach des Plans, sonst Pflicht |
| `pitch` | Grad; eine Zahl oder je Seite `{ "W": 26, "E": 32 }` | aus dem Dach des Plans, sonst Pflicht |
| `ridgeBeam.width`, `.depth` | Querschnitt der Firstpfette | angegeben oder bemessen |
| `rafter.width`, `.depth`, `.clear` | Sparrenquerschnitt und lichter Abstand | `clear` 680 |
| `align` | Entlang des Firsts: die Mitte eines Sparrenfelds | keine |
| `chimneyClearance` | Abstand Kamin–Holz | 60 |
| `roofWindows[]` | `label`, `side`, `at`, `across`, `width`, `length`, `status`; dazu die `roof_window` des Plans | keine |
| `dormer`, `dormers` | `side`, `type`, `at`/`length` oder `from`/`to`, `pitch`, `top`, `width`, `overhang`, `front`, `status`, `pv`; `dormers: "auto"` liest sie aus dem Plan | keine |
| `purlins[]` | Mittelpfetten: `side`, `at`, `supports`, `from`, `to`, `label`, `width`, `depth`, `search` | keine |
| `fireWalls[]` | Brandwände: `v`, `thickness`, `what`, oder nur die Achse | keine |
| `joints` | Stöße: `{ "maxLength": … }` oder `false` | 18000 BSH, 13000 KVH |
| `# @dormer` im Plan, `dormerFrame` | Satteldachgaube in der .arch-Datei: `# @dormer <up/down/left/right> <von> <bis> ridge <n> pitch <Grad> [overhang] [front] [status] [label]`; `dormerFrame` = `frame` dafür | keine |
| `dormers[].frame` | Satteldachgaube mit `at`/`length`: `true` oder Maße `[Breite, Höhe]` für `rafter`, `ridge`, `side`, `post`, `rail`, `sill`, `valley`, dazu `spacing`, `notch`, `lower` (Öffnung bis Achse Fußpfette), `material`. Alle Hölzer mit Schnitten; ein kleines `top` gibt Höhe für das Fenster | keine |
| `eavesBoarding` | Traufschalung bis zur Außenkante der Wand: `thickness`, `cover` (Deckbreite), `profile`, `material`; `notch: true` klinkt die Sparren aus, die Schalung liegt bündig, `verge: true` schalt auch den Giebelüberstand | keine |
| `buildUp` | Dachaufbau: `exposed`, `layers[{ name, thickness, load }]`, `screwRd` | keiner |
| `roofStatus` | `new` oder `existing` | aus dem Plan, sonst `new` |
| `against` | `{ plan, config }`: das stehende Dach zum Vergleich | keins |

### Bemessung (`design`)

| Schlüssel | Bedeutung | Standard |
| --- | --- | --- |
| `snow.zone`, `snow.altitude` | Schneelastzone (1, 1a, 2, 2a, 3) und Höhe ü. NN in m | Pflicht, oder `snow.sk` |
| `snow.sk` | Schneelast am Boden direkt, kN/m² | aus Zone und Höhe |
| `g` | Eigengewicht je m² Dachfläche | 1,0 |
| `pvLoad` | Zusatzlast auf Dachseiten mit PV | 0,15 |
| `serviceClass` | Nutzungsklasse 1, 2 oder 3 | 1 |
| `rafterMaterial`, `ridgeMaterial` | `C24`, `GL24c`, `GL28c` oder `GL24h`; `ridgeMaterial` auch als Liste: das erste, das Firstpfette und Pfetten trägt | C24, GL24h |
| `solidMaxDepth` | Größte Höhe von Vollholz bei einer Materialliste, mm | 280 (ANGENOMMEN) |
| `wallPlates` | Fußpfetten als Träger bemessen: `spacing` (Stiele in der Traufwand), `width` (Mindestbreite), `material`; mit Kragarm über die Giebel | keine; 2500, 120, C24 |
| `eaves.lo`, `eaves.hi`, `ridgeSupports` | Auflager statt der aus dem Plan gelesenen | aus dem Plan |
| `select` | `false`: angegebene Querschnitte nur nachweisen | wählen |
| `search` | Auflagersuche: `maxSupports`, `keep`, `beamPerM3`, `costs { exterior, partition, column }`, je Träger `maxDepth`, `candidates`, `forbid` | aus |
| `posts` | Säulen unter Firstpfette und Mittelpfetten, auf Knicken bemessen: `plate` (Pflicht), `width`, `gables`, `braces`, siehe unten | keine |

### Säulen und Kopfbänder (`design.posts`)

Für Scheune oder Halle: ein flaches Pfettendach auf Säulen mit Kopfbändern. Beispiel: `examples/barn`.

| Schlüssel | Bedeutung | Standard |
| --- | --- | --- |
| `plate` | Höhe der Oberkante Fußpfette über dem Säulenfuß, mm. Aus ihr und der Neigung folgen die Säulenhöhen | Pflicht |
| `width` | Quadratische Säulen mit diesem Querschnitt; sonst der kleinste, der reicht, 120 bis 300 | wählen |
| `gables` | `true`: Säulen auch in den Giebelwänden. Sonst liegt eine Pfette auf jeder Außenwand auf, die sie kreuzt, ohne Säule | `false` |
| `braces` | `true` oder `{ reach, drop, width, joint, slip }`: Kopfbänder an jeder Säule nach beiden Seiten, keine in den Überstand | keine |
| `braces.reach`, `.drop` | Von der Säulenachse entlang der Pfette und von der Pfettenunterkante nach unten, mm; 30 bis 60° | 1000, wie `reach` |
| `braces.width` | Quadratische Kopfbänder mit diesem Querschnitt; sonst der kleinste, der reicht, 100 bis 200 | wählen |
| `braces.joint` | Nachgiebigkeit eines Kopfbandanschlusses, kN/mm | 30 (ANGENOMMEN) |
| `braces.slip` | Schlupf eines Kopfbandanschlusses, bevor er drückt, mm, als eigener Rechenfall (danach 100 kN/mm); 0: keiner. Aus Versuchen am abgestirnten Zapfen ([H. Koch, Kassel 2011](https://d-nb.info/1018055118/34)) | 2,5 |

`against` ist mit Säulen gesperrt, `design.search` mit Kopfbändern. Nicht gerechnet: Wind (`W_WIND_UPLIFT` unter 25°), Holznägel, das
Vorholz am Versatz, ein liegender Stuhl (schräge Säulen, die die Tenne frei halten).

### BTLx (`btlx`, mit `--btlx`)

`ridgeTop` oder `roofTop`, `ridgeJoint` (`butt` / `birdsmouth`), `trimmers: "double"` (zwei Sparren nebeneinander), `supports: true` (auch Fußpfetten und Firststützen), `birdsmouth { depth, plate }` oder `false`,
`status`, `exportExisting`.

### PV

| Schlüssel | Bedeutung |
| --- | --- |
| `pv[]` | je Dachseite: `side`, `module { length, width, wp }`, `orientation`, `columns`, `rows`, `along { from, to }`, `margins { eaves, ridge, verge, opening, chimney, fireWall }`, `firstRow { below, gap }`, `lanes[{ from, towards }]`, `slide`, `lift`, `fireWalls` |
| `dormer.pv`, `dormers.pv` | Module auf dem Gaubendach; `margins { ridge, eaves, valley, front }` |
| `balconyPv` | `side`, `module`, `orientation`, `count`, `tilt`, `margin`, `gap`, `levels` |
| `facadePv` | `side`, `module`, `orientation`, `margins { edge, roof, opening, ground }`; oder eine Liste |

## Polygondach

`"polygonRoof": { … }`: eine Neigung, oder je Traufe eine, über einem rechtwinkligen Umriss; Firste, Grate und Kehlen aus dem
geraden Skelett.

### Geometrie und Holz

| Schlüssel | Bedeutung | Standard |
| --- | --- | --- |
| `level` | Das Geschoss, auf dem das Dach steht (seine Wände tragen es) | oberstes |
| `roof` | Index des `roof polygon` auf dem Geschoss, wenn kein `outline` | 0 |
| `outline` | Traufumriss `[[x, y], …]`, rechtwinklig | das `roof polygon` des Plans; ohne ein solches die geschlossene Außenwand des Geschosses, Außenkante um `design.overhang` nach außen versetzt (`I_OUTLINE_WALLS`) |
| `edges` | Je Umrisskante `eave` (Traufe) oder `gable` (Giebel), Kante i von Punkt i nach i+1; oder `"auto"`: die einfachste Dachform, siehe unten | das Dach des Plans, wenn es seine Neigung angibt, sonst `"auto"` |
| `pitch` | Dachneigung in Grad, alle Traufen gleich; oder eine Liste, je Umrisskante ein Wert (dann auch `edges` als Liste): Grad, eine genaue Steigung `{ rise, run }`, `null` beim Giebel | das Dach des Plans, wenn es seine Neigung angibt (`I_ROOF_PLAN`), sonst `"rooms"` (siehe `headroom`), das braucht `ridgeHeight` oder `eaves` |
| `ridges` | `"level"`: alle Firste so hoch wie der höchste. Das Tool macht die Traufflächen jedes niedrigeren Firsts steiler, die Traufhöhe bleibt (`I_RIDGES_LEVEL` nennt die Neigungen). Mit `edges: "auto"` werden die Dachformen so verglichen | keiner |
| `thickness` | Lotrechte Dicke des 3D-Körpers (`--mesh`), mm | 200 |
| `eaves` | Höhe der Trauflinie (Oberkante Sparren am Umriss, also an der Spitze des Überstands) über dem Fußboden des Geschosses | aus `ridgeHeight`, sonst aus dem Dach des Plans, sonst 0 mit `W_NO_EAVES_HEIGHT` |
| `ridgeHeight` | Höchster First über dem Fußboden des Geschosses, wie ihn der Planer vorgibt, Oberkante Sparren, mm. **Er hat Vorrang:** Die Traufhöhe folgt aus ihm und der Neigung; ein `eaves`, das um mehr als 50 mm abweicht, wird überstimmt (`W_RIDGE_HEIGHT`). Auch `"pitch": "rooms"` hält den First. Ohne `ridges: "level"` bleibt der First eines schmaleren Flügels tiefer | keiner |
| `headroom` | Lichte Höhe am Rand der Dachzimmer, Fußboden bis Unterkante Sparren, mm. **`"pitch": "rooms"`** leitet daraus die Neigung ab: auf ein halbes Grad so, dass man am niedrigsten Zimmerrand gerade noch stehen kann, ausgehend von `ridgeHeight` oder `eaves` (eines davon ist nötig). Bei einer Neigung in Grad wird nur geprüft (`W_HEADROOM`). Zimmer sind die `room`s des Geschosses, deren `uses` nicht nur Lager, Flur und Ähnliches sind | 1950 bei `"rooms"` (ANGENOMMEN), sonst keine Prüfung |
| `rafter.width`, `.depth`, `.clear` | Sparrenquerschnitt und lichter Abstand | 100, 200, 680 |
| `ridgeBeam`, `hipRafter`, `valleyRafter` | Querschnitte `{ width, depth }` von Firstpfette, Grat- und Kehlsparren (Startwerte bei Bemessung) | 160/240, 120/240, 120/240 |
| `minJack` | Schifter, die entlang der Neigung kürzer sind, entfallen | 300 |
| `openings[]` | Rechtecke durch das Dach: `label`, `kind` (`chimney` / `window`), `at [x, y]` (Ecke), `size [b, h]` | keine |
| `chimneyClearance` | Abstand Kamin–Holz | 50 |
| `chimneysFromColumns` | `true`: die `column`s auf `level` sind Kamine (für Pläne, die Kaminköpfe als Stützen zeichnen) | `false` |
| `design` | Die Vorbemessung, siehe unten | keine (`W_NO_DESIGN`) |

Die `wall … chimney`-Ringe des Plans auf `level` werden ohne weitere Angabe zu Öffnungen.

**`"edges": "auto"`** (auch wenn `edges` fehlt): Das Tool probiert jede Belegung der Kanten mit Traufe und
Giebel, die das Skelett annimmt (keine zwei Giebel nebeneinander, jeder Giebel zwischen zwei rechtwinklig
zulaufenden Traufen), und nimmt die einfachste. Bewertung:

- je Grat und Kehle 10 Punkte (schwerer Sparren, Schiftungen, Verblechung);
- je First 3, je Dachfläche 1;
- dazu 0,2 je m² Giebelwand, die aufzumauern ist (Breite² / 4 · tan Neigung);
- bei Gleichstand die Lösung mit weniger Giebeln.

Ein Rechteck bekommt so ein Satteldach mit den Giebeln an den Schmalseiten, ein L oder T einen Zwerchgiebel
mit den Giebeln an den Flügelenden. Die Notiz `I_EDGES_AUTO` nennt die gewählte Form.

### Bemessung (`polygonRoof.design`)

| Schlüssel | Bedeutung | Standard |
| --- | --- | --- |
| `snow.zone`, `snow.altitude` | Schneelastzone und Höhe ü. NN in m: s_k nach DIN EN 1991-1-3/NA | Pflicht, oder `sk` |
| `sk` | Schneelast am Boden, kN/m² | aus Zone und Höhe |
| `frame` | `"auto"` und `"simple"`: alte Bauweise, schlanke Mittelpfetten auf Stützen wie vor dem Leimholz, siehe unten; `"ridge"`: Firstpfetten (Leimholz) von Giebel zu Giebel, nur auf ausdrücklichen Wunsch. CLI: `--simple` überstimmt `"ridge"` | `"auto"` |
| `postSpacing` | Nur `"simple"`: größte Stützweite der Pfetten, mm | 3000 |
| `stockLength` | Nur `"simple"`: längstes verfügbares Pfettenholz, mm; längere Pfetten werden über einer Stütze gestoßen | 8000 (ANGENOMMEN) |
| `purlinAt` | Nur `"simple"`: Lage der Mittelpfette zwischen Traufe (0) und First (1) | neben einer Durchfahrt unter dem First, sonst Trennwände des Dachgeschosses, sonst 0,6 |
| `purlinSize`, `postSize` | Nur `"simple"`: Pfetten `[Breite, Höhe]` und Seite der quadratischen Stützen, mm, nachgewiesen statt gewählt | wählen |
| `g` | Eigengewicht je m² Dachfläche (Deckung, Lattung, Dämmung, Sparren) | 1,0 |
| `overhang` | Fußpfette innerhalb der Trauflinie, im Grundriss entlang des Sparrens. Passt der Wert nicht zu den Wänden, kommt `W_OVERHANG` | gemessen vom Umriss bis zur Außenkante der Wände (`I_OVERHANG`), sonst 500 |
| `material` | Sparren, Wechsel, Wechselsparren | `C24` |
| `beams` | Firstpfetten, Grat- und Kehlsparren | `GL24h` |
| `serviceClass` | Nutzungsklasse 1, 2 oder 3 | 1 |
| `search` | `false`: angegebene Querschnitte nur nachweisen | wählen |
| `posts` | `[[x, y], …]` zusätzliche Stützen unter den Firstpfetten | keine |
| `freeEnds` | `[[x, y], …]` Firstpfettenenden ohne Auflager | keine |
| `maxPoints` | Wie viele der größten Punktlasten gemeldet werden | 4 |
| `masonry.fk` | Charakteristische Druckfestigkeit des Mauerwerks, N/mm² | 2,5 (alter Vollziegel, Kalkmörtel, ANGENOMMEN) |
| `masonry.gammaM` | Teilsicherheitsbeiwert des Mauerwerks | 2,5 |

Schnee auf dem Dach s = μ1 · s_k (μ1 aus der Neigung), ohne Verwehung. Grenzzustand 1,35 G + 1,5 S, Schnee
kurz. Auflager, sofern `posts` / `freeEnds` nichts anderes sagen: Eine Firstpfette liegt auf jeder
Außenmauer von `level`, die sie kreuzt (den Giebeln), und kragt darüber hinaus aus; ein Ende im Dachinneren
bekommt eine Stütze.

**`"frame": "simple"`**, auch `"auto"` oder ohne Angabe (Pfettendach mit stehendem Stuhl): keine Firstpfette. Die Sparren liegen auf Fußpfette und einer
Mittelpfette je Dachfläche und lehnen am First aneinander. Pfetten, Grat- und Kehlsparren sind Vollholz (`material`),
die Stützen werden auf Knicken nachgewiesen. Aus dem Plan kommen: die Pfettenlinie (Trennwand des Dachgeschosses
parallel zur Traufe), die Giebelmauern als Auflager, tragende Mauern darunter ab 200 mm (dort steht zuerst eine Stütze) sowie
Treppen, Türen und Öffnungen (dort steht keine). Jede Stütze meldet, worauf sie steht: `wall`, `floor` (Deckenbalken, mit den
Mauern beidseits), `ground` (unterstes Geschoss) oder `outside` (unter dem Dachüberstand). **Nicht nachgewiesen:** Deckenbalken unter
den Stützen, Nagelung der Zangen und Streben.

Regeln aus dem Zimmererhandbuch (TM 5-460, 1960, Abs. 45, 50, 53, 14):

- Jedes Sparrenpaar hält eine Zange auf Höhe der Mittelpfetten; die Sparren stehen sich am First gegenüber. Das Paar spreizt nicht,
  der Sparren wirkt als Balken auf Fußpfette, Mittelpfette und First; die Zange wird auf Zug nachgewiesen (`ties`).
- Sparren ohne Gegenüber (an Kehle, Grat, Kamin) rechnet das Tool oberhalb der Pfette als Kragarm und wählt sie stärker (`I_RAFTER_UNTIED`).
- Wechsel und Wechselsparren sind immer mindestens doppelt.
- Deckenbalken laufen mit den Sparren von tragender Mauer zu tragender Mauer; wo zwei Flügel sich kreuzen, den kürzeren Weg.
  Leichte Trennwände darunter werden genannt, nicht als Auflager gerechnet.
- Pfetten über `stockLength` werden über einer Stütze oder Mauer gestoßen, ohne Biegung im Stoß (`I_PURLIN_SPLICE`).

## Pultdach

`"leanTo": { … }`

| Schlüssel | Bedeutung |
| --- | --- |
| `level` | Das Geschoss mit dem `roof polygon` |
| `wall` | Die Wandlinie, an der es hängt, `[[x, y], …]` |
| `high`, `low` | Höhe der hohen Kante (an der Wand) und der Traufe |
| `posts` | `"auto"` oder die `column`s des Plans |
| `postSpacing`, `postSize` | Größte Spannweite zwischen automatischen Stützen; Stützenquerschnitt `[b, h]` |
| `rafter { width, centres }`, `hip { width }`, `eaveBeam { width }`, `ledger { width, depth }` | Querschnitte |
| `design` | Wie beim Satteldach, dazu `snow.drift { h, b1, upperPitch }` (Verwehung am Haus) |

## Ausgaben

### Dateien

| Datei | Wann | Inhalt |
| --- | --- | --- |
| `<prefix>.frame.svg` (`.png`) | immer | Sparrenplan: Dachlinien, alle Hölzer, Öffnungen, Legende, Lasten und Querschnitte |
| `<prefix>.frame.json` | immer | Alles Berechnete, siehe unten |
| `<prefix>.cutlist.csv` | immer | Holzliste: Art, Querschnitt, Länge, Stückzahl (Polygondach auch laufende Meter) |
| `<prefix>.delta.csv` | Polygondach mit `design` | Lastpunkte alte Bauweise gegen Leimholz-Firstpfetten: jeder Punkt und die Summen je Giebel, innen, Überstand, Traufen (E_d in kN) |
| `<prefix>.design.md` | Sattel- / Pultdach mit `design` | Bemessungsbericht für den Tragwerksplaner |
| `<prefix>.roof.obj` | `--mesh` | Das Polygondach als geschlossener Körper, Meter, y nach oben; derselbe in `mesh { positions, triangles }` (mm, z nach oben) von `frame.json` |
| `<prefix>.btlx` | `--btlx` | BTLx 2.1.0 für Abbundsoftware |
| `<prefix>.hardware.csv` | `--btlx` | Balkenschuhe, Sparrenpfettenanker, Auflager je Posten |
| `<prefix>.demolish.csv` | `against` | Was vom stehenden Dach abgebaut wird |
| `<prefix>.pv.svg` (`.png`), `<prefix>.pv.csv` | PV-Schlüssel | PV-Plan; je Modul eine Zeile: Seite, Reihe, Spalte, Rechteck, Abstände entlang der Neigung, Wp |
| `<prefix>.facade-<seite>.svg` | `facadePv` | Fassadenansicht mit den Modulen |

Jeder Lauf gibt die Notizen auf der Konsole aus; ein Code mit `E_` bricht ab.

### `frame.json` des Polygondachs

| Feld | Inhalt |
| --- | --- |
| `type` | `"polygon"` |
| `level`, `pitch`, `eaves` | Wie konfiguriert (`eaves` auch, wenn es aus `ridgeHeight` folgt; `datum` `floor` oder `eaves` sagt, ab wo Höhen zählen, `levelName` das Geschoss); `pitch` bei verschiedenen Neigungen als Liste je Kante (`null` am Giebel) |
| `outline` | `[{ x, y }]` |
| `edges` | `[{ from, to, kind }]`, `kind` `eave` / `gable` (bei `"auto"` die gewählten) |
| `walls` | Die tragenden Mauern unter dem Dach, aus dem Plan: `level`, `id`, `t` (mm), `exterior`, Achse `a`, `b`. Im Dachplan gestrichelt, die Auflager der Pfetten markiert |
| `faces` | `[{ eave, poly }]`: jede Dachfläche, `eave` der Index ihrer Kante |
| `gables` | `[{ edge, poly }]`: die Giebeldreiecke |
| `lines` | `[{ a, b, kind }]`: Firste, Grate, Kehlen |
| `openings` | `[{ label, kind, x0, y0, x1, y1 }]`, Abstand eingerechnet |
| `members` | Alle Hölzer, siehe unten |
| `notes` | `[{ code, message }]` |
| `design` | Mit `design`: siehe unten |

**Hölzer (`members`).** `kind` ist `ridge beam` (Firstpfette), `hip rafter` (Gratsparren), `valley rafter`
(Kehlsparren), `rafter` (Sparren), `hip jack` (Gratschifter), `valley jack` (Kehlschifter), `cripple jack`
(Doppelschifter), jeweils auch `…, cut` wenn eine Öffnung ihn kappt, oder `header` (Wechsel).

| Feld | Inhalt |
| --- | --- |
| `a`, `b` | Endpunkte `{ x, y, z }`; `z` über der Trauflinie |
| `planLength`, `length` | Länge im Grundriss und entlang des Holzes |
| `width`, `depth` | Querschnitt (wie bemessen) |
| `label` | Firstpfetten `F…`, Grate `G…`, Kehlen `K…`, Wechsel `W…` |
| `face` | Index der Dachfläche (Sparren, Schifter, Wechsel) |
| `top`, `bottom` | Worauf der Sparren endet: `eave`, `ridge`, `hip`, `valley`, `gable`, `header` |
| `headerLow`, `headerHigh` | Die Öffnung, an deren Wechsel ein gekapptes Stück endet |
| `trimmer` | `true`: durchgehender Sparren neben einer Öffnung, der ihre Wechsel trägt |
| `opening`, `edge`, `trimmers` | Wechsel: seine Öffnung, untere (`low`) oder obere (`high`) Kante, Lage der Wechselsparren |
| `eta` | Ausnutzung (bemessene Hölzer) |

**`design`.**

| Feld | Inhalt |
| --- | --- |
| `sk`, `s`, `mu1`, `g` | Schnee am Boden, Schnee auf dem Dach, Formbeiwert, Eigengewicht |
| `pitch`, `spacing` | Neigung; Sparrenabstand (Achsen) in mm |
| `areaPlan`, `areaSurface`, `gablePlan` | Dachfläche im Grundriss und geneigt, Giebelfläche, m² |
| `totals { G, S, Ed }` | Lasten des ganzen Dachs, kN; `Ed` = 1,35 G + 1,5 S |
| `perArea { g, s, ed }` | Dasselbe je m² Grundriss (bei verschiedenen Neigungen `mu1`, `s`, `perArea` der Fläche mit dem meisten Schnee) |
| `byPitch[]` | Nur bei verschiedenen Neigungen: `mu1`, `s`, `g`, `ed` je `pitch` |
| `rafters { section, material, eta, count }` | Der Sparrenquerschnitt für alle Sparren und Schifter |
| `hipsValleys[]` | `label`, `kind`, `section`, `material`, `eta`, `plan` (Grundrisslänge, m) |
| `ridgeBeams[]` | `label`, `section`, `material`, `eta`, `spans` (Lage der Auflager entlang, m) |
| `headers[]` | Wechsel: `label`, `opening`, `section`, `material`, `eta`, `span` |
| `trimmers[]` | Wechselsparren: `at`, `times` (1 einfach, 2 doppelt, 3 dreifach), `section`, `eta` |
| `wallPlate { G, S, Ed }` | Streckenlast auf den Traufmauern, kN/m (größter Sparrenfuß) |
| `masonry { fk, fd }` | Angesetzte Mauerwerksfestigkeit, N/mm² |
| `supports[]` | Jedes Firstpfettenauflager, Felder unten |
| `feet[]` | Die Füße der Grat- und Kehlsparren auf den Traufmauern, gleiche Felder |
| `maxPoints[]` | Die `maxPoints` größten aus `supports` und `feet`, größter zuerst, mit Höhe `z`; Hölzer, die an einer Stelle enden, sind ein Punkt mit ihrer Summe (`F2 + F4`). Im Dachplan in kN beschriftet |
| `delta` | Das Tool konstruiert immer beide Arten, gleich welche gezeichnet wird. Je `old` (Pfetten auf Stützen), `modern` (Leimholz-Firstpfetten) und `delta` = alt minus modern, E_d in kN: `max` größter Punkt, `count` Anzahl, `groups[]` Summen nach Ort (`gable <Kante>`, `inside`, `overhang`, `eaves` = Traufwände samt Grat- und Kehlfüßen), `sum`, `points[]` je Stelle (näher als 300 mm gilt als eine). `frames.old` / `frames.modern`: Querschnitte beider Arten |
| `fails` | Hölzer, die auch mit dem größten Querschnitt nicht reichen |
| `unplaced` | Sparrenauflagerkräfte ohne gefundenen Abnehmer (soll 0 sein) |

Ein Lastpunkt (`supports`, `feet`, `maxPoints`):

| Feld | Inhalt |
| --- | --- |
| `at { x, y }` | Lage im Grundriss |
| `under` | Das Holz, das die Last abgibt (`F3`, `G1`, …) |
| `on` | `wall` (Giebelmauer), `post` (braucht eine Stütze), `eave` (Grat- oder Kehlfuß) |
| `G`, `S`, `Ed` | Charakteristisches Eigengewicht, Schnee, Bemessungslast, kN |
| `below` | `[{ level, wall }]` vom Dachgeschoss abwärts: die Wand unter dem Punkt je Geschoss (`id Dicke exterior`) oder `null` |
| `bearing`, `etaBearing` | Pressung unter dem Holz auf der obersten Wand, N/mm², und ihr Verhältnis zu f_d |
| `warning` | Gesetzt, wenn ein Geschoss keine Wand darunter hat: die Last braucht eine Abfangung |

### Notizen des Polygondachs

| Code | Bedeutung |
| --- | --- |
| `I_EDGES_AUTO` | `edges "auto"`: die gewählte Dachform und warum |
| `I_ROOF_PLAN` | Neigung, Kanten und Traufhöhe aus dem Dach des Plans übernommen |
| `W_ROOF_PLAN` | Neigung oder Traufhöhe der Konfiguration weichen vom Dach des Plans ab (die Konfiguration gilt), oder dessen Flächen sind nicht lesbar |
| `I_PASSAGE` | Durchfahrt zwischen zwei Toren (ab 2,40 m), die sich in gegenüberliegenden Außenwänden gegenüberstehen: Breite, lichte Höhe unter den Pfetten, keine Säule darin |
| `W_PASSAGE` | Die Durchfahrt ist niedriger als ihre Tore, hat daneben keinen Platz, oder `purlinAt` legt eine Pfette darüber |
| `I_POST_ON_GROUND` | Säulen im untersten Geschoss: je ein Fundament nötig, nicht bemessen |
| `I_POLYGON_ROOF` | Flächen, Firste, Grate, Kehlen, Giebel, Neigung |
| `I_SHORT_JACKS` | Schifter kürzer als `minJack` entfallen |
| `I_OPENINGS` | Die gefundenen Öffnungen |
| `N_CHIMNEY_TRIMMED`, `N_OPENING_TRIMMED` | Eine Öffnung kappt Sparren; Wechsel auf die Wechselsparren |
| `W_NO_RAFTER_BESIDE` | Kein durchgehender Sparren auf einer Seite der Öffnung: kein Wechsel |
| `W_HEADER_OFF_TRIMMER` | Ein Wechsel läge hinter dem Ende eines Wechselsparrens (kurzer Schifter): nicht gesetzt |
| `W_NO_EAVES_HEIGHT` | Weder `eaves` noch `ridgeHeight` angegeben: Höhen zählen ab der Trauflinie |
| `W_RIDGE_HEIGHT` | `eaves` passt nicht zu `ridgeHeight`: Der First hat Vorrang, die Trauflinie wird verschoben |
| `I_HEIGHTS` | Trauflinie und jeder First über dem Fußboden |
| `I_OUTLINE_WALLS` | Kein Dach gezeichnet: Der Umriss kommt aus den Außenwänden |
| `I_OVERHANG`, `W_OVERHANG` | Der an der Traufe gemessene Überstand; der angegebene passt nicht zu den Wänden |
| `I_PITCH_ROOMS` | Die aus den Dachzimmern abgeleitete Neigung und das maßgebende Zimmer |
| `I_HEADROOM`, `W_HEADROOM` | Lichte Höhe am niedrigsten Rand jedes Dachzimmers; weniger als `headroom` |
| `I_DESIGN` | Lasten und gewählte Querschnitte |
| `I_MAX_POINTS` | Die größten Punktlasten |
| `I_LOAD_DELTA` | Lastpunkte alte Bauweise / Leimholz und ihr Unterschied |
| `I_NO_DELTA` | Die andere Bauweise ließ sich nicht rechnen, darum kein Unterschied |
| `W_SUPPORT_NO_WALL` | Ein Auflager ohne Wand darunter in einem Geschoss |
| `W_MASONRY_BEARING` | Pressung über f_d: Auflagerbank nötig |
| `W_DESIGN_FAILS` | Ein Holz reicht auch mit dem größten Querschnitt nicht |
| `W_NO_DESIGN` | Kein `design`-Block: Querschnitte wie angegeben |

### `frame.json` des Satteldachs

`axis`, `ridge`, `pitch`, `box { u0, u1, v0, v1 }`, `centres`, `lines` (Sparrenachsen), `members` (`type`,
`label`, `side`, `section`, `u0`, `u1`, `v0`, `v1`, `length`; u quer, v entlang des Firsts), `openings`
(`label`, `kind`, `side`, `status`, `u0`…`v1`, `cuts`, `between`, `fits`, `headers`), `notes`, `design`
(`basis`, `slopes`, `rafter`, `trimmers`, `headers`, `dormers`, `ridge`, `purlins`, `plates`, `notes`),
`roofStatus`, `level`, `levelName`, `ring`, `cutList`, `pv`. Die Abschnitte der README erklären sie.

`design.posts` (mit `design.posts`): `plate`, `joint`, `slip`, `lines[]`, je Pfette ein Eintrag: `beam`, `section`, `height`, `clear` (lichte
Höhe unter den Bändern), `eta`, `ok`, `items[]` (`v`, `G`, `S`, `design`, `H`, `M`, `lifted`, `check`) und `braces` (`section`, `length`,
`notch`, `eta`, `ok`, `items[]` mit `v`, `to`, `G`, `S`, `design`, `slack`). Lasten am Säulenfuß, kN. Hölzer `post` und `brace`.

### JavaScript-API

```js
import { planFrame, planPolygonRoof, planLeanTo, nodeWorld } from "archlang-roof";
const frame = planFrame(source, config, { world: nodeWorld("plan.arch") }); // das frame.json-Objekt
const poly = planPolygonRoof(source, { polygonRoof: { … } }, { world: nodeWorld("plan.arch") });
```

`planFrame` ist das Satteldach, `planPolygonRoof(source, config)` das Polygondach (`source` darf `null` sein,
wenn die Konfiguration `outline` hat), `planLeanTo` das Pultdach; die Kommandozeile wählt über den Schlüssel
der Konfiguration.
