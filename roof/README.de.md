# archlang-roof

[English](https://github.com/gerontec/archlang-section/blob/main/roof/README.md) · **Deutsch**

Das Dach eines [ArchLang](https://github.com/ChanMeng666/archlang)-Plans: ein Holzdachstuhl und die
Belegung mit PV-Modulen.

Ein Holzdachstuhl für [ArchLang](https://github.com/ChanMeng666/archlang)-Pläne: die Firstpfette,
die Sparren in festem lichtem Abstand und die Wechsel um alles, was das Dach durchdringt, am
Kamin also der *Kaminwechsel*. Das Paket zeichnet einen Sparrenplan und schreibt eine Holzliste.
Mit der Schneelastzone und der Höhenlage des Bauorts macht es außerdem eine **Vorbemessung**: Es
wählt die Querschnitte von Sparren, Firstpfette und Wechseln und schreibt einen Bericht mit
Lasten, Ausnutzungen und Auflagerkräften für den Tragwerksplaner. Wahlweise setzt es eine
Gaube in eine Dachfläche, in zwei Varianten: als Schleppgaube oder als Giebelgaube, mittig oder an
einer gewählten Stelle entlang des Firsts.

> **Eine Vorbemessung, kein Standsicherheitsnachweis; keine Elektro- oder Brandschutzplanung.** Die
> Bemessung umfasst nur Schnee und ständige Lasten (kein Wind, keine Schneeverwehungen) und lässt
> Verbindungen, Auflagerpressung, Normalkräfte, Stabilität und Brand weg; die PV-Belegung kennt
> keine Befestigung, keine Strings und keine Erträge. Den Dachstuhl prüft und unterschreibt ein
> Tragwerksplaner, die PV-Anlage ein Solarinstallateur.
>
> **Das Paket prüft nicht, ob Vorschriften oder Normen eingehalten sind.** Die Vorbemessung nutzt
> Formeln und Werte aus EN 1995-1-1 und dem deutschen Nationalen Anhang, um Querschnitte
> vorzuschlagen; eine Ausnutzung unter 100 % im Bericht heißt nicht, dass das Dach die Norm erfüllt.
>
> archlang-roof ist ein unabhängiges Community-Paket. Es gehört nicht zu ArchLang und wird von
> dessen Maintainern nicht geprüft.

![Sparrenplan des Beispielhauses](https://raw.githubusercontent.com/gerontec/archlang-section/main/roof/docs/framing-plan.png)

Alle Ein- und Ausgabeparameter: [docs/PARAMETER.de.md](docs/PARAMETER.de.md). Was neu ist:
[Release Notes](https://github.com/gerontec/archlang-section/blob/main/roof/CHANGELOG.md) (englisch).

> **Neu in 0.16.0:** Ein Polygondach mit `design`-Block wird standardmäßig in alter Bauweise gebaut,
> mit schlanken Pfetten auf Stützen und Zangen statt Firstpfetten aus Leimholz. Das Tool rechnet immer beide und schreibt
> das Delta ihrer Lastpunkte. `"design": { "frame": "ridge" }` behält die Firstpfetten.

## Dachtypen

Das Tool beherrscht **vier Dachtypen** und **zwei Gaubenarten**:

| Dachtyp | Was das Tool anlegt | Modus |
| --- | --- | --- |
| **Satteldach** (Pfettendach), symmetrisch oder mit versetztem First und eigener Neigung je Seite | Firstpfette, Mittelpfetten, Sparren, Wechsel um Kamine und Dachfenster, PV-Belegung | `planFrame` |
| **Pultdach** an einer Wand | Sparren, Wandpfette, Traufpfette, Stützen | `leanTo` |
| **Pultdach über Eck**, mehrere Flächen um Gebäudeecken (z. B. eine Veranda an zwei Wänden) | dazu Grate auf den Winkelhalbierenden, Schifter mit Doppelschnitt, Traufpfetten auf Gehrung | `leanTo` |
| **Polygondach**: eine Neigung, oder eine je Traufe, über einem rechtwinkligen Umriss (L-, T-, U-Haus), jede Kante Traufe oder Giebel: Walmdach, Kreuzgiebel, Kehlen | Firste, Grate und Kehlen, wo die Flächen sich treffen, Pfetten auf Stützen mit Zangen (Standard mit Bemessung) oder Firstpfetten aus Leimholz, das Delta ihrer Lastpunkte, Grat- und Kehlsparren, Sparren mit Grat- und Kehlschiftern; Öffnungen mit Wechseln; Vorbemessung, Dachlasten, Auflager und Mauerwerk aus dem Plan, größte Punktlasten; Dachplan und Holzliste (noch ohne BTLx und Gauben) | `polygonRoof` |

| Gaube (im Satteldach) | |
| --- | --- |
| **Schleppgaube** | `--dormer <Seite>` |
| **Giebelgaube** | `--dormer <Seite> --dormer-type gable` |

Für alle Dachtypen gelten: Vorbemessung nach EN 1995, Holzliste und BTLx. Beim Satteldach kommen der Abgleich
mit dem Bestand (`against`) und die Suche nach Auflagern dazu. Beim Pultdach setzt das Tool die Stützen auf
Wunsch selbst. **Noch nicht** unterstützt sind Mansard- und Flachdach, Dächer über nicht rechtwinkligen
Umrissen; beim Polygondach außerdem BTLx und Gauben.

## Was es macht

ArchLang zeichnet ein Dach nur als Traufumriss (`roof polygon …` oder `roof overhang …`), ohne
Neigung, First oder Tragwerk. Dieses Paket liest den Umriss und die Kamine des Plans
(`wall … chimney`) aus dem aufgelösten Plan, dem öffentlichen `resolvePlan`. Den Rest gibt eine
kleine Konfiguration: Firstlinie, Neigung, Querschnitte, Abstand und Dachfenster. Daraus legt es an:

- die **Firstpfette** entlang des Firsts, von Ortgang zu Ortgang;
- die **Sparren** auf beiden Dachflächen, von der Firstpfette bis zur Traufkante, in **lichtem
  Abstand** (z. B. 680 zwischen den Sparren, 780 Achsmaß). Das Raster wird so gelegt, dass ein
  Sparrenfeld mittig auf `align` liegt, meist der Mittellinie eines Dachfensters;
- die **Wechsel** an der oberen und unteren Kante jeder Öffnung, gespannt zwischen den ganzen
  Sparren links und rechts. Ein Kamin (mit seinem Abstand, Standard 60) schneidet die Sparren, die
  er trifft; die abgeschnittenen Stücke tragen die Wechsel. Ein Dachfenster **so breit wie der
  lichte Abstand**, in ein Sparrenfeld gesetzt, schneidet keinen Sparren und braucht nur seine
  zwei kurzen Wechsel. Die Hinweise sagen, welche Öffnungen ohne Schnitt auskämen.

Ausgaben, für `-o out/haus`:

| Datei | Was es ist |
| --- | --- |
| `haus.frame.svg` (`.png` mit `--png`) | Sparrenplan 1:50 über den Wänden des Geschosses, Legende und Holzliste |
| `haus.frame.json` | Jedes Bauteil (Art, Querschnitt, Rechteck im Grundriss, Länge in Dachneigung), die Öffnungen, die Hinweise |
| `haus.cutlist.csv` | Art, Querschnitt, Länge (auf 10 mm aufgerundet), Anzahl |
| `haus.pv.svg` (`.png` mit `--png`) | Mit PV-Feldern: der PV-Belegungsplan, im größten Maßstab, der auf A3 passt (siehe [PV](#pv)) |
| `haus.pv.csv` | Mit PV-Feldern: Seite, Reihe, Spalte, Rechteck im Grundriss und Abstände in Dachneigung jedes Moduls |
| `haus.design.md` | Mit einem `design`-Block: die Vorbemessung für den Tragwerksplaner |
| `haus.btlx` | Mit `--btlx`: die Bauteile als BTLx-2.1.0-Teile für Abbundsoftware und -maschinen (rudimentär, siehe unten) |

Längen sind in Dachneigung gemessen, ohne Lot- und Kervenschnitte an First und Traufe.

## Benutzung

```sh
npm install archlang-roof @chanmeng666/archlang
npx archlang-roof plan.arch --config plan.roof.json -o out/plan --png
npx archlang-roof plan.arch --config plan.roof.json -o out/plan --dormer E   # mit Schleppgaube
npx archlang-roof plan.arch --config plan.roof.json -o out/plan --dormer E --dormer-type gable   # mit Giebelgaube
```

`--no-design` übergeht den `design`-Block der Konfiguration und behält die angegebenen Querschnitte.

```js
import { readFileSync } from "node:fs";
import { planFrame, nodeWorld, frameSvg, pvSvg, cutListCsv } from "archlang-roof";

const frame = planFrame(readFileSync("plan.arch", "utf8"), config, { world: nodeWorld("plan.arch") });
frame.notes;    // [{ code, message }]
frame.members;  // ridge, rafter, rafter-cut, header
frameSvg(frame);
pvSvg(frame);   // mit PV-Feldern; { scale: 100 } setzt den Maßstab
cutListCsv(frame.cutList);
```

`layoutFrame` nimmt statt eines Plans einfache Zahlen, für den Einsatz ohne ArchLang.

## Konfiguration

```json
{
  "level": 2,
  "ridge": { "axis": "y", "at": 4455 },
  "pitch": 26,
  "ridgeBeam": { "width": 160, "depth": 240 },
  "rafter": { "width": 100, "depth": 200, "clear": 680 },
  "align": 10345,
  "chimneyClearance": 60,
  "roofWindows": [
    { "label": "bedroom", "side": "E", "at": 10345, "across": 7470, "width": 680, "length": 1180 }
  ]
}
```

| Schlüssel | Bedeutung |
| --- | --- |
| `level` | Das Geschoss, dessen `roof` und Kamine verwendet werden (Standard: das oberste) |
| `ridge.axis`, `ridge.at` | Der First läuft entlang `x` oder `y`, an dieser Koordinate der anderen Achse |
| `pitch` | Dachneigung in Grad: eine Zahl für beide Dachflächen oder je Seite (`{ "W": 26, "E": 32 }`) |
| `ridgeBeam`, `rafter` | Querschnitte in mm; `rafter.clear` ist der lichte Abstand zwischen den Sparren |
| `align` | Entlang des Firsts: die Mitte eines Sparrenfelds |
| `chimneyClearance` | Abstand um die Außenseite eines Kamins, mm (Standard 60) |
| `roofWindows` | `at` entlang des Firsts (Mitte), `across` die Lage seiner Mitte im Grundriss, `width`, `length` in Dachneigung, `side` (W/E oder N/S, Standard aus `across`) |
| `dormers` | Mehrere Gauben, eine Liste neben oder statt `dormer`: `[{ "label": "Whg. 7", "side": "S", "from": 3550, "to": 6550, "type": "shed", "top": 2300 }]`, jede gesetzt durch die Außenseiten ihrer Wangen entlang des Firsts (`from`/`to`; die getroffenen Sparren werden geschnitten und auf die ganzen Sparren daneben ausgewechselt) oder wie `dormer` mit `at`/`length`; `type`, `pitch`, `top`, `status` wie bei `dormer`. **`"auto"`** (oder `{ "auto": true, "type": "shed", "top": 2300 }`) liest sie aus dem Plan: je Dachseite ist die Kniestocklinie die Linie, an der die meisten Wohnräume zur Traufe hin enden; wo ein Wohnraum (kein Abstell- oder Verkehrsraum) mindestens 300 darüber hinaus bis an die Traufwand reicht, sitzt eine Gaube, ihre Außenseiten die der Wände daneben. Ohne jede Gaubenangabe werden gefundene Gauben nur vorgeschlagen (`N_DORMER_CANDIDATES`). Hinweise melden überlappende Gauben und eine Pfette, die durch eine Gaube läuft |
| `joints` | Stöße in neuen Firstpfetten und Pfetten, die länger als die Lieferlänge sind: `{ "maxLength": 13000 }` (Standard 18000 für Brettschichtholz, 13000 für Vollholz), `false` für keine. Möglichst wenige Stücke, jeder Stoß über einem Auflager (beide Enden liegen darauf; Auflagerlänge und Verbinder nach Statiker), jedes Stück für sich bemessen; keine in einem bestehenden Dach oder einem verbleibenden Bestandsträger |
| `roof` | Index des Dachs im Geschoss, wenn quer zum First mehrere liegen |
| `buildUp` | Der Dachaufbau über den Sparren, z. B. sichtbare Sparren mit Aufsparrendämmung: `{ "exposed": true, "layers": [{ "name": "boarding", "thickness": 24, "load": 0.12 }, …], "screwRd": 2.0 }` (mm, kN/m² Dachfläche, von den Sparren nach oben). Ergibt `g` (Schichten plus Sparren), die Höhe der Dachhaut über den Sparren, Sichtqualität und die Hangabtriebskraft für die Schrauben durch die Dämmung (mit Abstand, wenn `screwRd`, der Bemessungswert des Herstellers je Schraube, angegeben ist) |
| `purlins` | Mittelpfetten für lange Sparren: `[{ "side": "W", "at": 1230, "supports": [-8490, 0] }]`, die Pfettenachse `at` quer zum First, `supports` entlang der Pfette (Wände oder Stützen, `what` benennt sie); wahlweise `from`/`to`, `label` und `width`/`depth` ohne `design`-Block |
| `fireWalls` | Brandwände quer zum First: `[{ "v": 17060, "thickness": 500, "what": "Trennwand 6/6a" }]` oder nur die Achse `[17060]` (300 dick), `v` entlang des Firsts. Kein Bauteil läuft darüber: Firstpfette und Pfetten enden an ihren Seiten und liegen dort auf, jedes Stück wird für sich bemessen; an jeder Seite liegt ein Sparren bündig an, Hinweise melden ein breiteres Feld daneben, eine Öffnung oder PV-Module darüber. Noch nicht mit `design.search`. Das Brandschutzrecht selbst (Höhe über Dach, Abstände) prüft das Tool nicht |

First, Neigung und Dachfenster (`roof_window`) kommen aus dem Plan, wenn sein Dach sie angibt; die Konfiguration geht vor. Traufschalung (`eavesBoarding`) und Fußpfetten (`design.wallPlates`): siehe [PARAMETER.de.md](docs/PARAMETER.de.md).

## BTLx-Export

`--btlx` schreibt den Dachstuhl als [BTLx](https://www.design2machine.com/btlx/index.html) 2.1.0,
das offene Austauschformat von design2machine, das Abbundsoftware und -maschinen lesen. Die Datei
ist gegen das offizielle Schema gültig. Der Export ist **rudimentär**:

- jedes Bauteil (Firstpfette, Pfetten, Sparren, geschnittene Sparren, Wechsel) ist ein Teil mit
  Querschnitt, Festigkeitsklasse und seiner Lage im Projekt (x = Plan-x, y = −Plan-y, z nach oben;
  `btlx.ridgeTop` in der Konfiguration ist die Höhe der Sparrenoberkante an der Firstlinie,
  Standard 0, oder `btlx.roofTop` die Höhe der Dachhaut dort, abzüglich `buildUp`); mit
  `buildUp.exposed` ist jedes Teil als Sichtqualität markiert;
- die Sparren bekommen ihre Endschnitte (`JackRafterCut`): lotrecht an der Traufkante und an der
  Firstpfette, rechtwinklig, wo sie an einem Wechsel enden. Ein verbreiterter Wechselsparren ist
  ein Teil dieser Breite;
- eine **Kerve** (`BirdsMouth`) über jedem Auflager, das ein Sparren überquert: den Fußpfetten
  (selbst keine Teile: `btlx.birdsmouth.plate` breit, Standard 140, mittig auf den Traufwänden aus
  der Bemessung) und den Mittelpfetten. Lotschnitt an der unteren Seite des Auflagers, waagrechte
  Auflagefläche auf seiner Oberseite; die Tiefe ist höchstens so groß, dass die Auflagefläche über
  das ganze Auflager reicht, und höchstens `btlx.birdsmouth.depth` rechtwinklig zum Sparren
  (Standard h/4). Die Oberkante einer Pfette liegt auf der Auflagefläche. `"birdsmouth": false`
  lässt sie weg;
- der **Firstanschluss** ist wählbar, `btlx.ridgeJoint`:
  - `"butt"` (Standard): die Sparren enden mit Lotschnitt an der Seite der Firstpfette, oben bündig
    mit ihrer Oberkante (eingehängt, z. B. mit Balkenschuhen);
  - `"birdsmouth"`: die Sparren laufen über die Firstpfette bis zur Firstlinie, sind auf sie
    aufgekervt und treffen den Gegensparren mit lotrechtem Firstschnitt; die Firstpfette liegt
    tiefer, ihre Oberkante auf der Auflagefläche;
- **nur was zu fertigen ist**: Ein neues Dach geht ganz hinaus; bei einem bestehenden (`roof …
  status existing` im Plan, ArchLang mit ChanMeng666/archlang#1906, oder `"roofStatus": "existing"`
  in der Konfiguration) bleiben Firstpfette, Pfetten und Sparren, und nur die neuen Bauteile gehen
  hinaus: die Wechsel neuer Öffnungen (ein Dachfenster mit `"status": "new"`, eine Gaube), eine
  **Aufdopplung** neben einem bestehenden Wechselsparren, der mehr Breite braucht, und die
  Firstpfette einer Giebelgaube. Für eine neue Öffnung geschnittene Sparren sind `modified`
  (Schnitt vor Ort). Jedes Teil trägt seinen Status (`Package`, `UserAttribute Status`);
  `btlx.exportExisting: true` schreibt alle Teile;
- das **Zubehör**, das die neuen Teile brauchen, je Teil (`UserAttribute Hardware`), in den
  Projektattributen und in `<prefix>.hardware.csv`: Balkenschuhe für Wechsel, für die an einem
  neuen Wechsel geschnittenen Sparren und (eingehängter First) für die Sparren am Firstbalken, ein
  Sparrenpfettenanker je Kerve, die Auflager eines neuen Trägers, die Verbindungsmittel einer
  Aufdopplung. Typ und Größe folgen den Querschnitten; die Produkte wählt der Statiker;
- keine Blätter, Zapfen, Bohrungen oder Verbindungsmittel, keine Gaubensparren, Wangen oder Fußpfetten, keine Lattung.

```json
"roofStatus": "existing",
"roofWindows": [{ "label": "bedroom", "status": "new", … }],
"btlx": { "roofTop": 8780, "ridgeJoint": "butt", "birdsmouth": { "depth": 40, "plate": 160 }, "exportExisting": false }
```

Ein echtes Projekt zum Nachprüfen, mit allen Exporten (Sparrenpläne, Holzlisten, Vorbemessungen,
BTLx mit Kerven): [`examples/haus9_9a`](https://github.com/gerontec/archlang-section/tree/main/roof/examples/haus9_9a).
Zimmerer und Entwickler: bitte meldet, was eure Software daraus macht.

Beispiel: [`examples/haus.btlx`](https://github.com/gerontec/archlang-section/blob/main/roof/examples/haus.btlx),
aus `example/haus.arch` mit
[`examples/haus.roof.json`](https://github.com/gerontec/archlang-section/blob/main/roof/examples/haus.roof.json):
`npx archlang-roof ../example/haus.arch --config examples/haus.roof.json -o out/haus --btlx`.

Die Kerven folgen dem BTLx-2.1-Handbuch (BirdsMouth: Bezugspunkt an der Kervenspitze,
Inclination1 = Auflagefläche, Inclination2 = Lotschnitt, beide von +X gemessen). Die Datei in einem BTLx-Viewer öffnen und von der Software des Zimmerers vervollständigen lassen,
bevor etwas abgebunden wird. Die eigenen Formate BVN/BVX von Hundegger sind nicht veröffentlicht;
deren Maschinen lesen auch BTLx.

## Die Datei des Zimmerers gegen unsere (compare)

```sh
npx archlang-roof compare out/haus.btlx zimmerer.btlx -o out/aenderungen.csv
```

```
changed  2 x rafter: section 100 x 220 -> 100 x 240 (no. 4, 5)
changed  1 x purlin: moved x 0, y 0, height -40 (no. 2)
gone     1 x header 100 x 220, 1200 long (no. 31)
new      1 x Pfosten 120 x 120, 2300 long (no. 88)
27 the same, 3 changed, 1 gone, 1 new
```

Die Abbundsoftware gibt nach der Bearbeitung wieder BTLx aus; hier steht, was danach anders ist (*changed* geändert, *gone* entfallen, *new* neu). Führend bleiben
Plan und Konfiguration: Was du übernehmen willst, dort eintragen und die Bemessung neu laufen lassen.

- **Nach der Lage, nicht nach der Nummer.** Andere Programme nummerieren neu, drehen Hölzer um oder wählen eine andere Bezugsseite. Ein als Ganzes verschobenes
  Projekt wird erkannt und herausgerechnet, ein gedrehtes nicht. Liegt ein Holz weit von seinem Platz, hilft die Nummer mit dem Namen.
- Verglichen werden Querschnitt, Länge, Lage, Neigung, Güte und je Bearbeitungsart Anzahl und größte Tiefe. Verschiebungen stehen in Planachsen (x nach rechts,
  y auf dem Blatt nach unten). `--tol` legt fest, wie viele mm bei Lage und Länge als gleich gelten (Vorgabe 2).
- **Nicht verglichen** werden die übrigen Werte einer Bearbeitung (eine entlang des Sparrens verschobene Kerve), Verbindungsmittel und ob die Änderung trägt.
- Schreibt ein Programm eine Kerve als andere Bearbeitung (etwa als Blatt), erscheint das als geänderte Bearbeitung.
- Fehlercode 0: gleich, 1: Unterschiede, 2: Datei nicht lesbar. Das alte BTL-Textformat wird nicht gelesen.

Lesen und Achslage sind an öffentlichen Dateien aus cadwork 3d und COMPAS Timber erprobt; eine Datei, die von hier hinausging und aus einem Abbundprogramm zurückkam, noch nicht.

## Bestand und Delta (against)

Mit `against` konstruiert das Tool auch das bestehende Dach, aus dem Bestandsplan und einer eigenen
Konfiguration, und vergleicht beide Dachstühle Bauteil für Bauteil geometrisch (Beispiel im englischen
README). Ein Bauteil auf derselben Linie unter derselben Ebene (bis 50 mm) bleibt (`existing`); ein
teilweise gedecktes behält diesen Teil und bekommt ein neues Anschlussstück (`extension`, Stoß im
Zubehör); der Rest ist neu; was vom Bestand kein neues Bauteil übernimmt, steht in
`<prefix>.demolish.csv`. Eine bestehende Firstpfette oder Pfette unter der neuen Ebene wird von selbst
zur Pfette des neuen Dachs (`reuse`). Trägt ihr Querschnitt nicht, setzt das Tool Stiele darunter; mit
`"verified": true` in der Bestandskonfiguration (vom Statiker geprüft) vergleicht es stattdessen die
neue Last mit der heutigen und behält sie ohne Stiele, wenn die neue nicht größer ist. BTLx, Holzliste
und Zubehör enthalten dann nur, was zu fertigen ist.

## Polygondach (Walme und Kehlen)

Für ein Haus, das kein Rechteck ist: den Traufumriss angeben und für jede Kante `eave` (Traufe) oder `gable`
(Giebel). Alle Traufen haben dieselbe Neigung, oder `pitch` nennt je Kante eine; die Flächen treffen sich in Firsten, Graten und Kehlen, so wie
das gerade Skelett (straight skeleton) des Umrisses sie ergibt. Der Umriss muss entlang x und y laufen
(rechtwinklig); ein Giebel steht zwischen zwei Traufen, die rechtwinklig auf ihn zulaufen.

```json
{ "polygonRoof": {
    "outline": [[-500, 4550], [14650, 4550], [14650, 11575], [9000, 11575], [9000, 17150], [-500, 17150]],
    "edges": ["eave", "gable", "eave", "eave", "gable", "eave"],
    "pitch": 45, "eaves": 800 } }
```

`"edges": "auto"` (oder ohne `edges`) lässt das Tool die einfachste Dachform selbst wählen: möglichst wenige
Grate und Kehlen, dann möglichst kleine Giebelwände (siehe [docs/PARAMETER.de.md](docs/PARAMETER.de.md#polygondach)).
`"ridges": "level"` hebt alle Firste auf die Höhe des höchsten: Das Tool rechnet die steilere Neigung der
schmaleren Flügel aus, sodass die Firste ohne Absatz zusammentreffen. `--mesh` schreibt das Dach als
geschlossenen Körper für 3D.

Ohne `outline` nimmt das Tool das `roof polygon …` des Plans auf `level`, ohne ein solches die Außenwände und den
Überstand. Ohne `pitch`, `edges` oder `eaves` gelten die Werte des Dachs im Plan, wenn es seine Neigung angibt; sonst geben die
Dachzimmer die Neigung vor: so steil, dass man an ihrem Rand gerade noch stehen kann. Zwei Tore, die sich gegenüberstehen, bilden eine Durchfahrt, die frei von Säulen bleibt. Kante i läuft von Punkt i zu Punkt
i+1; `eaves` ist die Traufhöhe über dem Fußboden der Ebene; `minJack` (Standard 300) lässt kürzere Schifter weg.

**Zwei Bauweisen.** Mit `design`-Block wählt `design.frame`, welche gezeichnet wird:

| `design.frame` | Dachstuhl |
| --- | --- |
| ohne Angabe, `"auto"` oder `"simple"` | alte Bauweise: schlanke Pfetten (C24) auf Stützen, eine Zange an jedem Paar gegenüberliegender Sparren, Streben, keine Firstpfette |
| `"ridge"` | Firstpfetten aus Leimholz von Giebel zu Giebel |

Gerechnet werden immer beide. `<prefix>.delta.csv` und `design.delta` im JSON enthalten den Unterschied ihrer Lastpunkte,
einzeln und als Summen je Giebel, innen, Überstand und Traufen: Die alte Bauweise bringt mehr, aber kleinere Lasten ins
Hausinnere, die Firstpfetten wenige große auf die Giebel. Regeln und Einstellungen:
[docs/PARAMETER.de.md](docs/PARAMETER.de.md#polygondach).

So geht es: Bei einem rechtwinkligen Umriss laufen die Trauflinien gleich schnell nach innen und bleiben auf
Gehrung; der Weg eines Punkts das Dach hinauf ist sein L-unendlich-Abstand zum Umriss, und er liegt auf der
Fläche der Kante, deren senkrechter Abstand genau diesem Weg entspricht. Die Nachbarn eines Giebels werden
nach außen verlängert und die Flächen an der Giebellinie abgeschnitten. Firste, Grate und Kehlen ergeben sich
exakt.

Schreibt `<prefix>.frame.svg` (Dachaufsicht mit First-, Grat- und Kehllinien, Firsthöhen und allen Sparren),
`<prefix>.frame.json` und `<prefix>.cutlist.csv`, mit Bemessung auch `<prefix>.delta.csv`.

## Pultdach über Eck (Veranda)

Eine Konfiguration mit `leanTo` konstruiert stattdessen ein Pultdach am Haus, über Ecken gezogen in
Flächen gleicher Neigung, mit einem Grat, wo zwei Flächen zusammentreffen, etwa über einer Veranda.
Der Umriss ist das `roof polygon` des Plans auf dieser Ebene; die Konfiguration gibt die Wandlinie,
an der es hängt (Beispiel wie oben im englischen README: `wall`, `high`, `low`, `posts`).

Umrisskanten auf der Wandlinie sind die hohe Kante, Kanten, die sie berühren, Ortgänge, die übrigen
Traufen: je eine Fläche, Grate auf den Winkelhalbierenden bis zur Wand. Das Tragwerk: Wandpfetten,
Traufpfetten auf Stützen (an den Gratfüßen auf Gehrung), Sparren bis zur Wand, Schifter bis zum Grat
(Schiftschnitt), Grate abgegratet. `posts: "auto"` setzt die Stützen selbst (an jeden Gratfuß, an
jedes Ortgangende und dazwischen kein Feld über `postSpacing`; eine Stütze auf einer Mauer beginnt
auf deren Krone), sonst die `column`s des Plans. Mit `design`: Sparren, Grate und Traufpfetten
bemessen, Stützen auf Knicken, Ankerkraft der Wandpfetten; `design.snow.drift { h, b1, upperPitch }`
setzt die Verwehung am Haus an (EN 1991-1-3 5.3.6). Ausgabe wie beim Satteldach (`--btlx`: jedes
Bauteil ein Part).

## Vorbemessung

Mit einem `design`-Block werden die Querschnitte gewählt statt angegeben:

```json
"design": {
  "snow": { "zone": "3", "altitude": 681 },
  "g": 1.0,
  "pvLoad": 0.15,
  "serviceClass": 1
}
```

| Schlüssel | Bedeutung |
| --- | --- |
| `snow.zone`, `snow.altitude` | Deutsche Schneelastzone (1, 1a, 2, 2a, 3) und Höhe des Bauorts in m: s_k nach DIN EN 1991-1-3/NA. Oder `snow.sk` direkt in kN/m² (andere Länder) |
| `g` | Ständige Last in kN/m² Dachfläche: Deckung, Lattung, Dämmung, Bekleidung und Sparren (Standard 1,0) |
| `pvLoad` | Zusätzliche kN/m² auf Dachflächen mit PV (Standard 0,15) |
| `serviceClass` | Nutzungsklasse 1, 2 oder 3 (EN 1995-1-1), Standard 1 |
| `rafterMaterial`, `ridgeMaterial` | `C24` oder `GL24h` (Standard C24 und GL24h) |
| `eaves`, `ridgeSupports` | Ersetzen die aus dem Plan gelesenen Auflager: `eaves.lo` / `eaves.hi` (u der Fußpfetten), `ridgeSupports` (v jedes Auflagers oder `{ "v": …, "what": "north wall", "bearing": 240 }`, `bearing` seine Breite in Balkenrichtung, sonst aus Wand oder Stütze des Plans an dieser Stelle) |
| `select` | `false` weist die konfigurierten Querschnitte nach, statt sie zu wählen |
| `search` | Sucht die Auflager der Firstpfette (außer bei `ridgeSupports`) und jeder Pfette ohne `supports`, siehe unten |

### Auflagersuche

Mit `design.search` wählt das Werkzeug die Auflager der Firstpfette und der Pfetten selbst:
welche der möglichen Auflager entlang der Trägerlinie verwendet werden, sodass Träger und Auflager
zusammen am wenigsten kosten. Kandidaten sind die Wände quer zur Linie (Außenwände mit
`costs.exterior`, Standard 0, andere Wände mit `costs.partition`, Standard 500, für eine Stütze
darauf), die Stützen des Plans auf der Linie (`costs.column`, Standard 0) und die in der
Konfiguration angegebenen.

```json
"design": {
  "search": {
    "maxSupports": 4, "keep": 3, "beamPerM3": 1200,
    "ridge": {
      "maxDepth": 400,
      "candidates": [{ "v": -8800, "what": "steel column outside the north wall, footing", "cost": 2500 }],
      "forbid": [{ "from": -5200, "to": -2600, "why": "no wall under it in the garage" }]
    }
  }
},
"purlins": [{ "side": "W", "at": 1230, "search": { "candidates": [{ "v": 0, "what": "north wall Haus" }] } }]
```

Die Suche läuft rekursiv in die Tiefe über die Kandidaten in ihrer Reihenfolge entlang der Linie
(Branch and Bound). Jede Menge aus zwei oder mehr Auflagern wird vollständig bemessen
(Durchlaufträger, der kleinste Querschnitt innerhalb `maxDepth`, der nachgewiesen ist); die Kosten
sind die Kosten der Auflager plus das Trägervolumen mal `beamPerM3`. Ein Zweig endet, wenn

1. seine bisherigen Kosten plus der billigste Träger die `keep`-beste Lösung erreichen (Schranke);
2. das erste Auflager so weit innen liegt, dass der Kragarm selbst mit dem tiefsten zulässigen
   Querschnitt versagt;
3. der Abstand zum nächsten Kandidaten selbst mit der günstigsten Durchlaufwirkung
   (|M| ≥ qL²/16, V ≥ qL/2) mit dem tiefsten Querschnitt versagt, denn jeder spätere Kandidat
   vergrößert ihn nur;
4. er `maxSupports` Auflager hat.

Ein Kandidat aus der Konfiguration ersetzt einen aus dem Plan im Umkreis von 50 mm; `forbid`
streicht Kandidaten in einem Bereich (ein Raum darunter, in dem nichts eine Stütze trägt, eine Tür,
ein Stellplatz). Die `keep` besten Lösungen gehen in den Hinweis `N_SEARCH` und in den Bericht; die
erste wird verwendet. Trägt keine Lösung den Träger, bricht der Lauf mit einem Fehler ab, der die
Kandidaten nennt. Der Plan sagt nichts darüber, was unter dem Dachgeschoss steht; eine Trennwand,
die weiter unten auf nichts steht, braucht deshalb ein `forbid` oder höhere Kosten.

So funktioniert es:

- **Auflager aus dem Plan.** Die Sparren liegen auf den Traufwänden (je Seite die längste Außenwand
  parallel zum First, in ihrer Achse) und auf der Firstpfette. Die Firstpfette liegt auf den
  Außenwänden quer zu ihr (den Giebeln) und auf jeder `column` auf ihrer Linie.
- **Lasten.** Schnee s = μ1 · s_k (μ1 aus der Neigung) auf die Grundfläche, die ständige Last auf
  die Dachfläche. Kombinationen im GZT 1,35 G und 1,35 G + 1,5 S mit kmod für ständig und für Schnee
  (kurz bis 1000 m, mittel darüber); γ_M = 1,3.
- **Bauteile.** Jeder Sparren ist ein Träger über seine Grundrisslänge, mit dem Traufüberstand als
  Kragarm; die Firstpfette ist ein Durchlaufträger über ihre Auflager, belastet durch die Sparren
  beider Dachflächen und ihr Eigengewicht. Von einer Öffnung geschnittene Sparren geben ihre Last an
  die Wechsel, die Wechsel an die Sparren neben der Öffnung (die Wechselsparren); wo diese der
  Firstpfette mehr oder weniger geben als ein regulärer Sparren, kommt der Unterschied als
  Einzellast darauf.
- **Nachweise** (EN 1995-1-1 mit DIN EN 1995-1-1/NA): Biegung und Schub sowie die Durchbiegungen
  w_inst,Q ≤ l/300, w_fin − w_G,inst ≤ l/200, w_net,fin ≤ l/300 für jedes Feld und jeden Kragarm.
  Ein Ende, das auf seinem Auflager bleibt (höchstens die halbe Wand oder Stütze hinter der Achse),
  liegt auf und kragt nicht aus; dort entfällt die Durchbiegungsprüfung.
- **Pfetten.** Eine Mittelpfette macht jeden Sparren ihrer Dachfläche zum Zweifeldträger
  (Fußpfette, Mittelpfette, Firstpfette). Die Pfette ist ein waagrechter Träger über ihre Auflager,
  belastet durch die Auflagerkraft eines regulären Sparrens und ihr Eigengewicht, und wird wie die
  Firstpfette gewählt; die Auflagerkräfte ihrer Stützen stehen im Bericht.
- **Wahl.** Die Sparrenhöhe (die Breite bleibt, damit auch das Raster), die kleinste
  Brettschichtholz-Firstpfette und für jeden Wechsel der Sparrenquerschnitt, wenn er nachgewiesen
  ist, sonst der kleinste, der es ist. Braucht ein Wechselsparren mehr Breite, steht das im Bericht
  (z. B. gedoppelt). Danach wird der Dachstuhl mit den gewählten Querschnitten neu angelegt.
- **Bericht.** `design.md`: Grundlagen, Lasten je Dachfläche, die Querschnitte mit ihren
  Ausnutzungen, die Nachweise im Einzelnen und die Auflagerkräfte: Linienlasten auf die Traufwände,
  Einzellasten auf Giebel und Stützen, für die Lastweiterleitung bis zu den Fundamenten.

### Säulen und Kopfbänder

`design.posts` bemisst die Säulen unter Firstpfette und Mittelpfetten und steift sie mit `"braces": true` durch Kopfbänder aus,
wie bei einer großen Scheune mit flachem Pfettendach von rund 20°:

```json
"design": { "snow": { "zone": "3", "altitude": 700 }, "ridgeMaterial": "C24", "ridgeSupports": [0, 5000, 10000],
            "posts": { "plate": 4500, "braces": { "reach": 1200 } } }
```

`plate` ist die Höhe der Fußpfette über dem Säulenfuß. Die Bänder verkürzen die Spannweiten: Bei einer Scheune von 14 × 30 m mit
Säulen alle 5 m und 3,9 kN/m² Schnee am Boden werden die Mittelpfetten in C24 240/360 statt 160/520. Pfette, Säulen und Bänder
werden als ein ebener Rahmen gerechnet. Bänder und Säulenköpfe drücken, ziehen aber nicht; was unbekannt ist (wie weit die Anschlüsse
schlupfen und nachgeben, wie fest das Gebäude den Rahmen in Firstrichtung hält), wird in beiden Grenzfällen gerechnet, der ungünstigste zählt.
Nachgewiesen werden die Säulen auf Knicken mit der Biegung aus ungleichen Bändern, im Restquerschnitt zwischen den Versätzen und
auf Pfettenauflagerung, die Bänder auf Knicken und Stirnversatz. Die Kommandozeile schreibt auch `<prefix>.posts.svg`, jede Pfette
von der Seite. Ausprobieren:

```sh
archlang-roof examples/barn/barn.arch -c examples/barn/barn.roof.json -o out/barn --png
```

**Wind ist nicht gerechnet, und bei einem so flachen Dach mit weitem Überstand zählt er** (`W_WIND_UPLIFT`): Die Konstruktion muss
nach unten verankert werden. Nicht enthalten: liegender Stuhl (schräge Säulen, die die Tenne frei halten), Bänder quer zum First,
Holznägel, das Vorholz am Versatz. Säulen und Bänder stehen in der Holzliste, nicht in der BTLx.

### Gauben

`--dormer W` (oder `"dormer": { "side": "W" }` in der Konfiguration) setzt eine Schleppgaube in die
Mitte dieser Dachfläche. Ihre Länge ist etwa ein Drittel der längeren Hausseite (die größte
geschlossene Außenwand), auf ganze Sparrenfelder gerundet und mittig zum Haus. Ihre Frontwand
steht über der Traufwand, ihr oberes Ende trifft das Dach `top` (im Grundriss, Standard 1000) unter
der Firstpfette; `pitch` ist ihre Dachneigung (Standard 15°, ANGENOMMEN), `length` ersetzt das
Drittel und `at` (entlang des Firsts) die Mitte: Es werden die nächstgelegenen Sparrenfelder
genommen. Die Öffnung wird gewechselt wie jede andere; mit einem `design`-Block belastet ihr Dach
den oberen Wechsel und ihre Frontwand die Traufwand. Das Tragwerk der Gaube selbst (Frontwand,
Wangen, Gaubensparren) wird nicht bemessen. Ein Dachfenster oder PV-Feld auf derselben Dachfläche
wird als Kollision gemeldet.

`--dormer-type gable` (oder `"type": "gable"`) macht daraus eine Giebelgaube: Eine waagrechte
Firstpfette quer zum Hauptfirst, von der Frontwand bis zum oberen Wechsel, trägt die halbe Breite
des Gaubendachs und wird bemessen; ihre Auflagerkraft kommt als Einzellast auf den oberen Wechsel.
Die Traufen der Gaube liegen auf Fußpfetten auf den Wangen, die auf den Wechselsparren stehen
(Linienlast über die Traufenlänge, bis die Traufen das Hauptdach treffen; die Kehlen und
Schiftersparren dahinter werden nicht bemessen). Standardneigung 20°.

## PV

Jeder Eintrag in `pv` belegt eine Dachfläche mit Modulen, Reihe für Reihe von der Traufe (oder von
knapp unter einem Dachfenster) bis zum First:

```json
"pv": [{
  "side": "W",
  "module": { "length": 1767, "width": 1041, "wp": 410 },
  "orientation": "portrait",
  "columns": 7,
  "along": { "from": "chimney dgkamin", "to": 14340 },
  "margins": { "verge": 150, "opening": 300, "ridge": 300 },
  "firstRow": { "below": "room west (existing)", "gap": 250 },
  "lanes": [{ "from": "room west (existing)", "towards": "N" }]
}]
```

| Schlüssel | Bedeutung |
| --- | --- |
| `module` | Länge, Breite (mm) und Wp |
| `orientation` | `portrait` (Längsseite in Dachneigung, Standard) oder `landscape` |
| `columns` | Module je Reihe; Standard so viele, wie passen |
| `along.from`, `along.to` | Der Abschnitt entlang des Firsts: eine Koordinate oder die Beschriftung einer Öffnung (ihre ferne Kante) |
| `margins` | `eaves`, `ridge`, `verge`, `opening` (um Dachfenster), `chimney` (zusätzlich zum Abstand des Kamins selbst, Standard 0), `fireWall` (Abstand zu den Flächen einer Brandwand, Standard 500) |
| `firstRow.below` | Die erste Reihe knapp unter diesem Dachfenster beginnen, `gap` darunter, statt am Traufrand |
| `lanes` | Eine Wartungsgasse freihalten: in den Reihen neben einer Öffnung keine Module `towards` N/S/E/W davon |
| `rows` | Höchstens so viele Reihen |
| `slide` | `false` hält das Feld mittig; standardmäßig wandert es entlang des Firsts, innerhalb des Ortgangrands, an die Stelle mit den meisten Modulen |
| `lift` | Höhe der Module über dem Dach (für 3D), Standard 120 |
| `fireWalls` | `false` legt ein Feld über die `fireWalls`; sonst teilt eine Brandwand das Feld in ein Feld je Abschnitt (`part`), `margins.fireWall` von den Wandflächen entfernt (nicht mit `columns`). Den Abstand selbst regelt das Brandschutzrecht, er wird nicht geprüft |

Module innerhalb der Ränder eines Dachfensters oder Kamins entfallen. Die Hinweise nennen Reihen,
Anzahl und kWp. Das Feld des Beispiels (17 Module: 7 / 3 / 7 um ein Dachfenster, eine Gasse
nördlich davon) ist im Sparrenplan oben eingezeichnet.

**Auf einer Gaube.** `"pv": {}` in einer `dormer` (oder in einem Eintrag von `dormers`, oder neben
`"auto": true` für alle) legt Module auf das Dach der Gaube, bei einer Giebelgaube auf beide Seiten:

```json
"dormers": { "auto": true, "type": "gable", "pitch": 15, "top": 2300, "width": 3360, "overhang": 0,
             "pv": { "module": { "length": 1722, "width": 1134, "wp": 430 }, "margins": { "ridge": 15, "eaves": 0 } } }
```

`width` neben `"auto": true` ist die gebaute Breite der Gauben über die Wangen, wenn der Plan eine andere
zeigt (ihre Mitte bleibt). `overhang` ist der Überstand des Gaubendachs über die Wangen, `front` der über die Vorderwand auf der
Traufwand (Vorgabe 300 bzw. wie `overhang`, ANGENOMMEN). Die Module bleiben auf dem Gaubendach und frei
von den Kehlen: `margins` `ridge` 50, `eaves` 50, `valley` 100, `front` 100; ohne `orientation` gilt die
Lage, in der mehr Module passen. Das Feld auf der Hauptdachfläche hält Abstand zu einem Gaubendach mit
so gegebenem oder angenommenem Überstand, und die Gaube wird mit `design.pvLoad` bemessen.

**An Balkonbrüstungen.** `balconyPv` hängt Module senkrecht an die Brüstungen der Balkone im Plan, in
jedem Geschoss: an jedes `outdoor … balcony`, dessen `rail` die gewünschte Seite hat (eine Loggia ohne
Brüstung dort wird übergangen).

```json
"balconyPv": { "side": "S", "count": 1, "module": { "length": 1722, "width": 1134, "wp": 430 } }
```

`side` N/S/E/W (S = `bottom` im Plan), `orientation` `landscape` (Vorgabe, quer) oder `portrait`, `count`
je Balkon (Vorgabe 1; weniger, wo er zu schmal ist, mit Warnung), `tilt` 90, `margin` 50 zu den Enden der
Brüstung, `gap` 20, `levels` für nur einzelne Geschosse. Der PV-Plan zeigt sie als Strich an der Brüstung
mit einer Tabellenzeile je Geschoss, `haus.pv.csv` listet sie. Ein Modul, das selbst die Absturzsicherung
ist, braucht dafür eine Zulassung; das wird nicht geprüft.

**An einer ganzen Fassade.** `facadePv` belegt die Außenwand einer Seite mit senkrechten Modulen:

```json
"facadePv": { "side": "E", "module": { "length": 1722, "width": 1134, "wp": 430 } }
```

Die Maße kommen aus dem Plan: die Wand Geschoss für Geschoss, die Geschosshöhen, Fenster und Türen mit
Brüstung und Sturz, Balkone auf dieser Seite sowie `# @roof ridge=12030 t=300` (Oberkante Dach am First
und Dachstärke) und `# @ground -1350` (für eine Seite: `# @ground -1020 side=E`), mm über dem Fußboden
von level 0. Die Belegung sucht das Tool selbst: Reihen oder Spalten, quer und hochkant gemischt, die
Wand geteilt, wo das mehr Module bringt, und der Rest gefüllt. `margins` `edge` 200, `roof` 200,
`opening` 150, `ground` 300; `orientation` legt eine Lage fest; eine Liste ergibt mehrere Fassaden.
`haus.facade-E.svg` (`.png`) ist die Ansicht, nummeriert Teil.Nummer wie in `haus.pv.csv`, deren
Neigungsspalten dann die Höhen enthalten. Befestigung, Wind und Brandschutz werden nicht geprüft.

`haus.pv.svg` ist ein eigener Plan: die Module mit der Nummer Reihe.Spalte wie in `haus.pv.csv`, die
Öffnungen, Brandwände und der First, eine Maßkette entlang jeder Traufe und eine Tabelle der Felder
mit Reihen, kWp und Rändern. Öffnungen sind nummeriert, mit einer Liste darunter, wo ihre Namen keinen
Platz haben.

![PV-Belegungsplan des Beispielhauses](https://raw.githubusercontent.com/gerontec/archlang-section/main/roof/docs/pv-plan.png)

## Grenzen

- Ein Satteldach: zwei Dachflächen und ein gerader First. Der First darf außermittig liegen, und
  jede Dachfläche darf ihre eigene Neigung haben (ein asymmetrisches Satteldach, siehe
  `examples/haus_nord.roof.json`). Die Traufkanten sind die Kanten des Dachumrisses, ein
  außermittiger First ergibt also zwei Traufhöhen. Ein Dachumriss, der kein Rechteck ist, wird über
  sein umschließendes Rechteck abgebunden (mit Warnung). Noch keine Walme, Kehlen, Kehlbalken; eine
  Gaube je Dach (Schlepp- oder Giebelgaube), in ganzen Sparrenfeldern.
- Die Bemessung ist eine Vorbemessung: kein Wind, kein verwehter oder außergewöhnlicher Schnee,
  keine Normalkräfte, Verbindungen, Auflagerpressung und Stützenknicken (beides nur mit `design.posts`), Kippen der Firstpfette oder
  Brand. Die Randsparren und die Sparren neben Öffnungen werden mit der Lasteinzugsbreite eines
  regulären Sparrens angesetzt.
- Öffnungen sind Rechtecke im Grundriss. Ein Kamin ist das umschließende Rechteck seines
  `wall … chimney`-Rings.
- PV: ein rechteckiges Raster je Dachfläche, durchgehend dasselbe Modul.

## Beispiel

Der Plan in [`../example/haus.arch`](https://github.com/gerontec/archlang-section/blob/main/example/haus.arch)
hat ein Satteldach mit 26° und dem First entlang y bei x 4455. Mit
[`examples/haus.roof.json`](https://github.com/gerontec/archlang-section/blob/main/roof/examples/haus.roof.json)
hat der Dachstuhl 20 Sparren je Dachfläche. Der Kamin schneidet einen Sparren und ist über zwei
Sparrenfelder gewechselt. Die vier Dachfenster sind 680 breit und liegen je in einem Sparrenfeld.
`npm run example` schreibt das nach `out/`.

Mit dem Bauort Lenggries (Schneelastzone 3, 681 m: s_k = 3,71 kN/m²) wählt die Vorbemessung
Sparren 100/220 C24 und eine Firstpfette 200/360 GL24h auf den beiden Giebelwänden und den zwei
Stützen im Dachgeschoss (die stärker belastete Stütze trägt 129 kN Bemessungslast); die zwei
Sparren neben dem Kamin brauchen 150 Breite (gedoppelt). Mit `--dormer E` ist die Gaube 4580 licht
(6 Sparrenfelder, ein Drittel des 13,28 m langen Hauses), ihr oberer Wechsel 120/320 GL24h, die
Sparren daneben 300 breit, die Firstpfette 160/520, und sie kollidiert mit dem Dachfenster des Bads.

Das zweite Haus im selben Plan (Haus Nord, Dach auf Ebene 1) hat ein asymmetrisches Satteldach: Sein
First liegt 3230 östlich der Westseite, bei 26° auf beiden Seiten ist die östliche Dachfläche
im Grundriss also 7390 lang, die westliche 4350, und die Traufen liegen 3,6 m und 2,2 m unter dem
First ([`examples/haus_nord.roof.json`](https://github.com/gerontec/archlang-section/blob/main/roof/examples/haus_nord.roof.json)).
Der Kamin des anderen Hauses steht im selben Geschoss, aber außerhalb dieses Dachs, und bleibt außen vor.

![Sparrenplan des asymmetrischen Satteldachs](https://raw.githubusercontent.com/gerontec/archlang-section/main/roof/docs/framing-plan-asymmetric.png)

## Lizenz

MIT
