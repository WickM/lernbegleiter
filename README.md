# Lernbegleiter

Der Lernbegleiter ist eine Lern-App für die Familie, die auf dem eigenen Server läuft. Ein KI-Tutor hilft beim Verstehen, statt Aufgaben fertig zu lösen. Die App merkt sich, was jemand schon kann, und legt es zur passenden Zeit wieder vor.

![Oberfläche am Computer: links der Assistent, in der Mitte die Notiz, rechts der Tutor](docs/bilder/computer.png)

<sub>Alle Bilder zeigen Beispieldaten. Die Antworten der KI sind für die Aufnahme nachgestellt.</sub>

## Die Idee

Lernstoff wird in kleine **Konzepte** zerlegt, zum Beispiel „Lichtreaktion“ oder „Brüche addieren“. Jedes Konzept ist eine Notiz, ähnlich wie in Obsidian, und lässt sich mit anderen verlinken. Zu jedem Konzept gibt es einen Wert von 0 bis 1, die **Mastery**. Sie zeigt, wie gut es sitzt.

```mermaid
flowchart LR
  A["Stoff hineinbringen<br/>Foto, Text oder Chat"] --> B["Konzepte<br/>als Notizen"]
  B --> C["Verstehen<br/>mit dem Tutor"]
  C --> D["Üben<br/>Karten, Quiz, Test"]
  D --> E["Mastery und nächster<br/>Termin werden berechnet"]
  E -->|"wieder fällig"| D
  E -->|"noch unsicher"| C
```

## Was die App kann

| Teil | Was er macht |
|---|---|
| **Profile** | Jede Person hat eigene Notizen, einen eigenen Lernstand und eigene Lernregeln. |
| **Tutor** | Fragt zuerst nach dem Vorwissen und hilft dann in Stufen: Denkfrage, Hinweis, stärkerer Hinweis, Teillösung, Lösung. Am Ende erklärt das Kind das Konzept selbst, und diese Erklärung kommt in die Notiz. |
| **Assistent** | Der Chat links. Er bereitet auf Zuruf Aufgaben, Karteikarten, Themen, Termine und Lernpläne vor. Gespeichert wird erst nach einem Tipp auf den Knopf. |
| **Material** | Liest bis zu acht Fotos vom Schulstoff oder eingefügten Text und schlägt höchstens acht Konzepte vor. |
| **Üben** | Karteikarten und sechs Aufgabentypen: Multiple Choice, Lückentext, Rechnen, offene Frage, Zuordnen, Reihenfolge. |
| **Quiz und Test** | Das Quiz gibt nach jeder Antwort Rückmeldung mit Begründung, der Test erst am Schluss. |
| **Lerneinheit** | Eine geführte Runde: zurückblicken, aufwärmen, Vorwissen prüfen, Lücken schließen, Quiz, Abschluss mit Sitzungsnotiz. |
| **Kalender und Lernplan** | Verteilt den Stoff bis zur Schularbeit auf die Lerntage. Wird der Termin verschoben, rechnet der Plan neu. |

Am Handy gibt es eine eigene Oberfläche mit denselben Daten:

<img src="docs/bilder/handy.png" alt="Oberfläche am Handy: links die Seite Heute, rechts eine Notiz" width="560">

## Wie es zusammenhängt

```mermaid
flowchart LR
  G["Computer und Handy<br/>im Browser"] <--> S["Lernbegleiter<br/>ein Container"]
  S <--> D[("Datenbank<br/>eine Datei")]
  S -->|"stellt Fragen an die KI"| O["OpenClaw"]
  O -.->|"kann Termine und Aufgaben eintragen"| S
```

- **Der Server rechnet, die KI formuliert.** Die KI schreibt Texte und beurteilt offene Antworten. Mastery, Wiederholungstermine und Lernpläne berechnet immer der Server nach festen Regeln.
- **Die Daten liegen bei dir.** Alles steht in einer Datei auf dem eigenen Server. Lernstoff, Antworten und Fotos gehen zur KI, der Name des Profils nicht.
- **Ohne KI geht es weiter.** Üben, Wiederholen, Kalender und Lernplan funktionieren auch dann. Tutor, Assistent, Einlesen und neue Aufgaben brauchen OpenClaw.

Mehr dazu steht in der [Architekturbeschreibung](docs/ARCHITEKTUR.md).

## Schnell ausprobieren

Du brauchst Docker mit Compose.

```bash
cp .env.beispiel .env
nano .env                   # APP_PASSWORT mit mindestens 10 Zeichen eintragen, für den Anfang LLM_URL leeren
docker compose up -d --build
```

Öffne danach auf dem Server `http://127.0.0.1:8080`. Ein Beispielprofil „Kind 1“ ist schon angelegt.

Die Installation als Home-Assistant-Add-on, der Zugang vom Handy, OpenClaw und das Sichern sind unter [Betrieb](docs/BETRIEB.md) beschrieben.

## Stand der Dinge

Version 0.2.1 ist die erste Fassung für die Familie.

**Automatisch getestet** sind Lernregeln, Schnittstellen, Datenbank und der Start des Add-on-Containers. Die KI ist in diesen Tests nachgestellt. **Noch zu erproben** sind ein echtes OpenClaw, ein echtes Handy und ein echtes Home Assistant.

**Noch nicht enthalten:**

- Import von PDF-Dateien und Links
- Nutzung ohne Verbindung zum Server
- eine Seite in der App, auf der Erwachsene neue Aufgaben freigeben. Mit `AUFGABEN_FREIGEBEN=ja` geht das bisher nur über die [REST-Schnittstelle](docs/SCHNITTSTELLEN.md#rest).

## Weiterlesen

| Dokument | Wofür |
|---|---|
| [Architektur](docs/ARCHITEKTUR.md) | wie die App gebaut ist und warum |
| [Betrieb](docs/BETRIEB.md) | installieren, OpenClaw verbinden, sichern und wiederherstellen |
| [Schnittstellen](docs/SCHNITTSTELLEN.md) | MCP für OpenClaw und REST |
| [Home-Assistant-Add-on](lernbegleiter/DOCS.md) | Einstellungen des Add-ons |
| [Änderungen](lernbegleiter/CHANGELOG.md) | was sich je Version geändert hat |

## Entwickeln

Node 22.18 oder neuer.

```bash
npm install
npm run web      # baut die Oberfläche aus oberflaeche/ nach web/
npm test
npm run check
npm start        # braucht APP_PASSWORT in der Umgebung
```

Jeder Pull Request läuft auf GitHub durch die Tests und startet das Add-on-Image einmal wie in Home Assistant (`test/container.sh`). Von `main` wird es danach veröffentlicht. Für eine neue Version die Nummer in `package.json`, `lernbegleiter/config.yaml` und `lernbegleiter/CHANGELOG.md` erhöhen.
