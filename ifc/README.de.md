# IFC für ArchLang

[English](README.md) · **Deutsch**

Schreibt einen ArchLang-Plan als IFC4 und liest IFC-Dateien (2x3 und 4) zurück: das Gebäude als `.arch`-Entwurf, die Haustechnik als Liste. Prüft, wo Leitungen durch Wände und Decken gehen.

> archlang-ifc ist ein eigenständiges Community-Paket. Es ist nicht Teil von ArchLang und wurde von den ArchLang-Betreuern nicht geprüft. Es prüft keine Normen und Vorschriften.

![Ein zweigeschossiges Haus, als IFC4 exportiert und in Bonsai geöffnet: das ganze Haus, das Erdgeschoss und das Obergeschoss.](https://raw.githubusercontent.com/gerontec/archlang-section/main/ifc/docs/two-storey.png)

*ArchLangs Beispiel [two-storey.arch](https://github.com/ChanMeng666/archlang/blob/main/examples/two-storey.arch), geschrieben mit `archlang-ifc export two-storey.arch -o two-storey.ifc`, geöffnet in Bonsai (Blender). Die Farben sind für das Bild ergänzt, die Datei enthält keine.*

```sh
npm install -g archlang-ifc
pip install ifcopenshell shapely numpy

archlang-ifc export haus.arch -o haus.ifc   # Plan hinausgeben
archlang-ifc import sanitaer.ifc --services sanitaer.jsonl   # Planung eines Fachplaners einlesen
archlang-ifc check haus.arch sanitaer.jsonl --min-fall 2   # Durchdringungen und Gefälle prüfen
archlang-ifc ask haus.arch sanitaer.jsonl -o anfragen.bcf   # Durchbrüche, über die Statik und Holzbau entscheiden
archlang-ifc check haus.arch sanitaer.jsonl --answers beantwortet.bcf   # mit deren Entscheidungen
archlang-ifc services haus.arch sanitaer.jsonl -o entwurf.ifc   # Leitungsliste als IFC-Teilmodell
archlang-ifc mep haus.arch -o entwurf.jsonl   # die Sanitärplanung von archlang-mep als solche Liste
archlang-ifc import architekt.ifc -o entwurf.arch   # fremdes Gebäude als Entwurf
archlang-ifc import irgendwas.ifc --report   # nur zählen, was drinsteht
```

Die Werkzeuge sind in Python (IfcOpenShell) und Node (ArchLang) geschrieben; das npm-Paket bringt einen Befehl für beides mit.

Aus einer Kopie des Repositorys lassen sich die `.py`-Dateien auch direkt starten: `arch2ifc.py` (export), `ifc2arch.py` (import), `services2ifc.py` (services), `check_services.py` (check), `ask.py` (ask). Ein anderes Python, etwa aus einer virtuellen Umgebung: `ARCHLANG_PYTHON=/pfad/zum/venv/bin/python`.

Meldungen auf Deutsch oder Englisch: `--lang de|en`, sonst nach der Systemsprache.

## Motivation

An einem Einfamilienhaus planen schnell sieben Büros: Architektur, Heizung/Lüftung/Sanitär, Elektro, Statik, Holzbau, Innenausbau, Licht. Jedes hat seine eigene Software, und beim Statiker und beim Holzbauer muss alles zusammenlaufen. Oft kommt dort nur ein Strangschema an, aus dem jemand echte Leitungen machen muss.

Ein Programm für alle wird es nicht geben. Gebraucht wird eine gemeinsame Sprache zwischen den Programmen, und die gibt es schon: IFC. Dieses Modul erfindet deshalb kein neues Format, sondern schließt ArchLang an das vorhandene an.

## Die Norm

**IFC** (Industry Foundation Classes) ist das offene, herstellerneutrale Datenmodell für Bauwerke, gepflegt von [buildingSMART](https://technical.buildingsmart.org/standards/ifc/) und genormt als **ISO 16739-1**.

| | |
|---|---|
| IFC 2x3 | ältere Fassung, noch weit verbreitet: wird gelesen |
| **IFC4** (ISO 16739-1:2018) | wird gelesen und **geschrieben** |
| IFC 4.3 (ISO 16739-1:2024) | bringt vor allem Verkehrswege und Infrastruktur: nicht getestet |
| IFC5 | in Entwicklung |

Eine IFC-Datei enthält keine Striche, sondern Bauteile: Eine Wand weiß, dass sie eine Wand ist, in welchem Geschoss sie steht und welche Öffnung in ihr sitzt. Jedes Bauteil hat eine weltweit eindeutige Kennung, die `GlobalId`. Die Datei ist Text nach ISO 10303-21 (STEP).

Zwei Nachbarnormen von buildingSMART gehören zum Ablauf. **BCF** transportiert Rückfragen zu einem Bauteil samt Kamerablick: Geschrieben wird 2.1, gelesen werden 2.1 und 3.0. **IDS** beschreibt prüfbar, welche Angaben eine Lieferung enthalten muss; das ist **noch nicht eingebaut**.

## Rückkopplung: So kommt die Fachplanung zurück

**Grundregel:** Jeder ändert nur sein eigenes Modell. Der Architekt gibt den Plan hinaus, der Fachplaner liefert sein **Teilmodell** zurück. Niemand schreibt in die Datei des anderen.

**Besprochen wird in 3D.** Ob ein Rohr durch einen Balken läuft, sieht man im Grundriss nicht und im Strangschema erst recht nicht. Weil alle Teilmodelle denselben Nullpunkt haben, legt man sie in einem IFC-Betrachter übereinander und sieht das ganze Haus mit allen Gewerken.

![Der Architekt gibt den Plan als IFC hinaus, die Fachplaner liefern ihr Gewerk als IFC zurück, alles wird in 3D übereinandergelegt und geprüft, Statik und Holzbau entscheiden, der Architekt ändert den Plan.](https://raw.githubusercontent.com/gerontec/archlang-section/main/ifc/docs/concept.svg)

| Schritt | Wer | Was | Stand |
|---|---|---|---|
| 1. Hinausgeben | Architekt | `haus.ifc` aus dem Plan, als Referenz | ✅ |
| 2. Planen | Fachplaner | in der eigenen Software; Nullpunkt und Geschosse bleiben | seine Software |
| 3. Zurückgeben | Fachplaner | `sanitaer.ifc`: nur eigene Bauteile in 3D, dazu Durchbruchsvorschläge (`ProvisionForVoid`) | seine Software |
| 4. Ansehen | alle | Modelle übereinander in 3D | jeder IFC-Betrachter, der mehrere Modelle lädt |
| 5. Einlesen | Architekt | Leitungen und Anfragen als Liste mit Maßen in Plankoordinaten | ✅ |
| 6. Prüfen | Programm | Leitung gegen Wand und Decke, fehlende Durchbrüche, Gefälle | ✅ |
| 7. Entscheiden | Statik, Holzbau | Freigabe oder Ablehnung je Anfrage in der BCF-Datei | ✅ Frage und Antwort |
| 8. Nächste Runde | Architekt | Plan ändern, neu hinausgeben | ✅ Kennungen bleiben gleich |

**Warum Schritt 8 wichtig ist:** Die `GlobalId` wird aus Planname, Geschoss und Bauteil-ID gebildet. Dieselbe Wand behält sie in jeder Ausgabe, und das Programm des Fachplaners kann erkennen, was neu, geändert oder entfallen ist. Dafür brauchen Wände und Türen im Plan ein eigenes `id=`; automatisch vergebene Namen können sich verschieben. Der Planname darf sich ebenfalls nicht ändern.

**Was 3D nicht ersetzt:** Ein Strangschema wird auch durch IFC nicht zur Leitung. Der Fachplaner muss den Verlauf im Raum planen und als 3D-Körper liefern. Ohne Körper gibt es nichts einzulesen, und das Programm meldet das.

### Was die Prüfung sagt

```
Spuele    Wand kz                  bei [7052, 5650, 485]   angefragt (D1)
Fallrohr  Decke unter Geschoss 0   bei [3750, 5750, 0]     offen im Plan (durchbruch)
Altrohr   Wand aw                  bei [750, 5296, 2244]   Bestand
Dusche    Wand t1                  bei [3521, 7800, 2300]  FEHLT
```

*Offen* heißt: Der Plan hat dort schon eine Öffnung. *Angefragt*: Der Fachplaner hat den Durchbruch vorgeschlagen, entschieden ist noch nichts. *Bestand*: Das Rohr liegt schon (`"status": "Bestand"`). *FEHLT*: Leitung durch die Wand, aber keine Anfrage; das Programm endet dann mit Fehlercode 1. Wände der Kategorie `vorwand` sind für Leitungen gemacht und zählen nicht.

Rohre, die sich überschneiden, ohne verbunden zu sein, werden als *KOLLISION* gemeldet, ebenfalls mit Fehlercode 1. Rohre, deren Enden sich treffen oder die an einem anderen Rohr enden, gelten als verbunden, auch bei verschiedenen Systemen: Ein Warmwasserrohr, das in ein Kaltwasserrohr gezeichnet ist, fällt nicht auf. Dämmung wird nicht berücksichtigt.

Nicht geprüft werden Möbel, Treppen, Träger und Stützen. **Ein Unterzug, der nicht im Plan steht, wird nicht gefunden.**

### Wer entscheidet, und wie die Antwort zurückkommt

`ask` schreibt eine [BCF-Datei](https://technical.buildingsmart.org/standards/bcf/) mit einem Thema je Durchbruchsanfrage. Man lädt sie zusammen mit den IFC-Dateien in ein Programm, das BCF liest: Jedes Thema stellt die Kamera vor die Durchdringung und wählt Rohr, Anfrage und Wand oder Decke aus. Auch ein Rohr ohne Anfrage wird ein Thema, für seinen Fachplaner.

Wer entscheidet, setzt den Status des Themas auf `Approved` (freigegeben) oder `Rejected` (abgelehnt). Kennt das Programm beides nicht, genügt ein Kommentar nur mit diesem Wort. Danach weiß die Prüfung Bescheid:

```
$ archlang-ifc check haus.arch sanitaer.jsonl --answers beantwortet.bcf
Spuele    Wand kz                  bei [7052, 5650, 485]   freigegeben (D1); Statiker 2026-02-03; nur mit Hülse
Dusche    Wand t1                  bei [3521, 7800, 2300]  ABGELEHNT (D3); Statiker 2026-02-03; Träger darüber
```

- **Nichts gilt aus Versehen als freigegeben.** `Closed` oder „freigegeben, wenn verschoben“ ist keine Entscheidung. Widersprechen sich Status und Kommentar, bleibt die Anfrage offen.
- **Eine Freigabe gilt nur für genau diesen Kasten.** Verschiebt oder ändert der Fachplaner die Anfrage, muss neu gefragt werden; die Prüfung meldet, dass die alte Antwort nicht mehr passt.
- **Mehrere Büros:** alle Dateien bei `--answers` angeben. Eine Ablehnung genügt, eine Freigabe braucht jede Datei, die nach dem Durchbruch fragt.
- `ask ... --answers beantwortet.bcf` lässt weg, was schon entschieden ist.
- Das Programm prüft nicht, wer geantwortet hat. Der Name ist der, den das andere Programm in die Datei geschrieben hat.
- Den freigegebenen Durchbruch zeichnet der Architekt noch in den Plan ein; danach ist die Durchdringung *offen*.

### Eine Zeile der Liste

```json
{"id":"AW-1","type":"pipe","ifc_class":"IfcPipeSegment","level":0,"system":"Schmutzwasser","from":[1000,2000,500],"to":[1000,-1000,440],"length":3000.6,"diameter":110,"guid":"…"}
```

Millimeter in Plankoordinaten von ArchLang (y zeigt nach unten), die Höhe über dem Boden des Geschosses. Formstücke, Geräte und Durchbruchsanfragen (`void_request`) stehen mit `min` und `max` als Kasten darin. Wahlfrei sind `system_type` (das Medium in IFC-Schreibweise, etwa `SEWAGE` oder `DOMESTICCOLDWATER`) und bei Geräten `ifc_class` und `predefined`.

Ein aus einem Stück gebogenes Rohr, etwa ein Heizkreis im Fußboden, hat `points` (drei oder mehr) statt `from` und `to`. Daraus wird ein `IfcPipeSegment` (`FLEXIBLESEGMENT`) mit seiner Länge und ohne Formstücke an den Bögen.

### Formstücke und Verbindungen

Wo sich Rohre eines Systems treffen, schreibt `services` ein `IfcPipeFitting` (`BEND`, `JUNCTION` oder `TRANSITION`) und verbindet die Anschlüsse, damit andere Programme dem Strang folgen können. Der Körper ist eine Kugel, die die Stelle markiert, kein Produkt mit echten Maßen. Eine Liste, die schon Formstücke enthält, etwa aus der IFC-Datei eines Fachplaners, bekommt keine weiteren.

### Sanitärplanung aus archlang-mep

[archlang-mep](https://github.com/bytesCaleb/archlang-mep) plant Haustechnik auf einem Grundriss, in 2D. `archlang-ifc mep` macht aus dem Sanitärteil eine Liste mit Höhen, die `services` und `check` weiterverarbeiten. Es muss zusätzlich installiert sein: `npm install archlang-mep`.

- Aus der Planung übernommen: Wege, Nennweiten, Gefälle, Tiefe der Grundleitungen, Höhe der Anschlüsse.
- **Hier angenommen und an jedem Stück vermerkt:** die Lagen in der Decke, die Wasserleitung vom Netz 450 mm tief, das Gelände 150 mm unter dem Fußboden (`--ground`). Durchmesser sind Nennweiten.
- Weggelassen und gemeldet: Warmwasserspeicher, Entlüftungen, Kanalanschluss und Abwasserleitungen, die der Regelsatz nicht bemisst. Im Beispielplan bemisst sie nur `nz`.
- Ein Geschoss je Aufruf (`--level`), nur Sanitär, keine Elektroplanung.

## Was übertragen wird

| ArchLang | IFC | zurück nach `.arch` |
|---|---|---|
| Wand | je gerader Abschnitt eine `IfcWall` mit Achse und Schicht | ✅ gerade Wände, Ecken wieder verbunden |
| Tür, Fenster, Öffnung | `IfcOpeningElement` mit `IfcDoor` / `IfcWindow`, Anschlag und Höhen | ✅ |
| Raum | `IfcSpace` mit Nettofläche | ✅ |
| Stütze | `IfcColumn` | ✅ als Rechteck |
| `load_bearing` | `Pset_WallCommon.LoadBearing` | ✅ |
| Kamin, Decke, Treppe, Dach, Möbel, Geländer, Gelände | passende Klasse mit 3D-Körper | nein, wird gemeldet |

Zu beachten:

- **Deckendicken sind angenommen** (Vorgabe von archlang-3d), weil der Plan keine angibt. Ein Dach wird nur geschrieben, wenn der Plan eines enthält.
- `LoadBearing` ist die Notiz des Planers, kein statischer Nachweis. Ohne Notiz bleibt die Angabe weg, statt „nicht tragend“ zu behaupten.
- Ein eingelesenes Gebäude ist ein **Entwurf zum Prüfen**. Was nicht passt, wird mit Klasse und Anzahl gemeldet.
- Vermessungskoordinaten werden beim Einlesen zum Nullpunkt verschoben; der Versatz steht im Kopf der `.arch`. Die Liste der Haustechnik wird nicht verschoben.

## Test

```sh
python3 -m unittest discover -s tests
```

Geprüft werden Rundlauf (Wandflächen, Öffnungen mit Anschlag, Räume), Wandvolumen, IFC-Schema, gleichbleibende Kennungen, das Einlesen eines Sanitärmodells in IFC 2x3 und IFC4, der Weg Liste → IFC → Liste, die Prüfung der Durchdringungen, Formstücke mit ihren Verbindungen, Kollisionen, der Beispielplan von archlang-mep sowie Fragen und Antworten per BCF. Die BCF-Dateien sind außerdem gegen die offiziellen Schemas 2.1 geprüft und mit einer unabhängigen Bibliothek gelesen. Mit der Software von Fachplanern ist das Modul noch nicht erprobt.

Eigenständiges Paket, nicht Teil von ArchLang und von dessen Betreuern nicht geprüft. Es prüft keine Normen und ersetzt keinen Fachplaner. MIT-Lizenz.
