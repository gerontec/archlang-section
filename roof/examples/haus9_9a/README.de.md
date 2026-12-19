# Haus 9 + 9a: ein echtes Dach zum Nachprüfen

[English](README.md) · **Deutsch**

Ein echtes Projekt, veröffentlicht, damit Entwickler und Zimmerer prüfen können, was archlang-roof
daraus macht: zwei bestehende Häuser in Lenggries (Oberbayern, Schneelastzone 3, 681 m) unter einem
Dach. Haus 9 behält sein Satteldach (26°, First x 4455) und bekommt eine Giebelgaube auf der
Ostseite; Haus 9a (das nördliche Haus) übernimmt dieselben Dachflächen und dasselbe Sparrenraster,
mit einer Mittelpfette auf der Westseite und einer Stahlstütze unter dem Firstbalken nördlich des Hauses.

Alles hier ist aus den Dateien in diesem Ordner erzeugt; nichts ist von Hand nachbearbeitet.

| Eingabe | |
| --- | --- |
| `haus.arch` (importiert `haus_nord.arch`, `haus_nord_eg.arch`) | Der ArchLang-Plan beider Häuser |
| `haus9.roof.json`, `haus9a.roof.json` | Dachkonfiguration: First, Neigung, Raster, Dachfenster, PV, Bemessung, Aufbau, BTLx |

| Ausgabe (je Haus) | |
| --- | --- |
| `*.frame.svg` / `.png` | Sparrenplan 1:50 mit Legende und Holzliste |
| `*.frame.json` | Jedes Bauteil mit Koordinaten |
| `*.cutlist.csv` | Holzliste |
| `*.design.md` | Vorbemessung (EN 1995-1-1 mit deutschem NA): Lasten, Querschnitte, Nachweise, Auflagerkräfte |
| `*.btlx` | BTLx 2.1.0: Bauteile, Lage, Endschnitte, Kerven auf Fußpfetten und Mittelpfette |
| `*.hardware.csv` | Zubehör der neuen Teile (Balkenschuhe, Sparrenpfettenanker, Auflager) |
| `haus9.pv.csv` | PV-Belegung Haus 9 |

Das Dach von Haus 9 ist Bestand (`"roofStatus": "existing"`): Seine BTLx enthält nur, was für die
neue Giebelgaube zu fertigen ist (zwei Wechsel, zwei Aufdopplungen neben den Wechselsparren, die
Firstpfette der Gaube); das Dach von Haus 9a ist neu und geht ganz hinaus.

Firstanschluss: Sparren am Firstbalken eingehängt (`"ridgeJoint": "butt"`), Lotschnitt an seiner
Seite, oben bündig mit seiner Oberkante (Balkenschuhe). Kerven auf den Fußpfetten (Breite 140
angenommen) und auf der Mittelpfette West von Haus 9a, Tiefe h/4.

Nachvollziehen:

```sh
cd roof/examples/haus9_9a
node ../../src/cli.js haus.arch --config haus9.roof.json  -o haus9  --btlx --png
node ../../src/cli.js haus.arch --config haus9a.roof.json -o haus9a --btlx --png
```

**Was zu prüfen ist, bitte melden** (als GitHub-Issue in
[gerontec/archlang-section](https://github.com/gerontec/archlang-section/issues), Label „roof“):

- Liest eure Abbundsoftware oder ein BTLx-Viewer die `.btlx`-Dateien, und sitzen Endschnitte und
  Kerven der Sparren dort, wo der Sparrenplan sie zeigt?
- Sind die Querschnitte in `*.design.md` für die angegebenen Lasten plausibel?
- Alles, was ein Zimmerer anders bauen würde.

Eine Vorbemessung, kein Standsicherheitsnachweis: Den Dachstuhl prüft und unterschreibt ein
Tragwerksplaner, die BTLx prüft der Zimmerer vor dem Abbund. Annahmen sind in den Konfigurationen
mit ASSUMED markiert.
