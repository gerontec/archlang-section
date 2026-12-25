# Release Notes: archlang-roof

[English](https://github.com/gerontec/archlang-section/blob/main/roof/CHANGELOG.md) · **Deutsch**

## Noch nicht veröffentlicht (nach 0.15.0)

Auf `main`, noch nicht auf npm. Alles hier betrifft das **Polygondach** (`polygonRoof`); Sattel- und Pultdächer rechnet
das Tool wie bisher.

### Geändert: kann Ergebnisse verändern

- **Die alte Bauweise ist jetzt der Standard.** Mit `design`-Block und ohne `design.frame` (oder mit `"auto"`) baut das Tool
  das Dach mit schlanken Vollholzpfetten auf Stützen, Zangen und Streben, wie vor dem Leimholz. Bis 0.15.0 zeichnete es
  Firstpfetten aus Leimholz. Wer die behalten will, setzt `"design": { "frame": "ridge" }`.
- Ohne `design`-Block ändert sich nichts: Firstpfetten mit den angegebenen Querschnitten.

### Neu

- **Pfetten auf Stützen** (`design.frame: "simple"`, CLI `--simple`): Pfetten, Stützen, Grat-, Kehl- und normale Sparren in
  C24 bemessen. Pfetten und Stützen richten sich nach den Trennwänden des Dachgeschosses, wenn der Plan welche hat. Die
  Regeln folgen dem Zimmererhandbuch TM 5-460 (1960):
  - eine Zange an jedem Paar gegenüberliegender Sparren, auf Zug nachgewiesen; Sparren ohne Gegenüber bekommen einen
    eigenen, stärkeren Querschnitt
  - Wechsel und Wechselsparren an Öffnungen immer mindestens doppelt
  - Deckenbalken unter den Stützen von tragender Mauer zu tragender Mauer, in Richtung der Sparren
  - Pfetten über `stockLength` (Standard 8000 mm, angenommen) über einer Stütze oder Mauer gestoßen
  - weitere Einstellungen: `postSpacing`, `purlinAt`
- **Beide Bauweisen gerechnet, mit dem Delta der Lastpunkte.** Gleich welche gezeichnet wird, das Tool rechnet auch die
  andere. `design.delta` in `<prefix>.frame.json` und die neue Datei `<prefix>.delta.csv` enthalten jeden Lastpunkt und die
  Summen je Giebel, innen, Überstand und Traufen; die Meldung `I_LOAD_DELTA` fasst es zusammen. Ein Beispiel steht unter
  der 3D-Ansicht von [Haus 3](https://gerontec.github.io/archlang-houses/house-3/) („Remove roof covering“).
- **Eine Neigung je Traufe**: `pitch` darf eine Liste sein, ein Wert je Kante; Schnee und Eigengewicht folgen jeder Fläche.
- **`"ridges": "level"`** bringt alle Firste auf eine Höhe, indem die schmaleren Flügel steiler werden.
- **`--mesh`** schreibt das Dach als geschlossenen Körper für 3D (`<prefix>.roof.obj`, `mesh` im JSON).
- Die größten Punktlasten stehen in kN im Dachplan; Hölzer, die an einer Stelle enden, zählen als ein Punkt.

### Behoben

- Überlappende Flächen über Traufen in einer Flucht (T- und U-Umriss) und der doppelt gezählte Hauptfirst beim T.
- Die Füße von Grat- und Kehlsparren werden dort gesucht, wo sie die Mauer kreuzen, nicht an der Traufspitze.

### Bekannte Lücken

- Den Abstand zum Kamin prüft das Tool für Sparren, Wechsel und Wechselsparren, noch nicht für Pfetten.
- Nicht nachgewiesen: Deckenbalken unter den Stützen, Nagelung der Zangen, Streben, Wind.

Wie immer eine Vorbemessung, kein Standsicherheitsnachweis.

## 0.15.0 (24.12.2026)

- Polygondach: Grate und Kehlen über rechtwinkligem Umriss, `edges: "auto"`, Öffnungen mit Wechseln.
- Dessen Vorbemessung, mit Auflagern und Mauerwerk darunter aus dem Plan, und die größten Punktlasten.
- Parameterreferenz auf Englisch und Deutsch.

Ältere Fassungen: siehe die [Commits](https://github.com/gerontec/archlang-section/commits/main/roof).
