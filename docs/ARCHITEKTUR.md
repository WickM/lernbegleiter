# Architektur

Dieses Dokument beschreibt, wie der Lernbegleiter gebaut ist und warum. Die ersten Abschnitte kommen ohne Programmierkenntnisse aus. Ab „Der Code im Überblick“ wird es technischer. Stand: Version 0.2.1.

- [Das große Bild](#das-große-bild)
- [Was die KI darf und was nicht](#was-die-ki-darf-und-was-nicht)
- [Wie die App Lernen misst](#wie-die-app-lernen-misst)
- [Wie der Tutor hilft](#wie-der-tutor-hilft)
- [Wie ein Lernplan entsteht](#wie-ein-lernplan-entsteht)
- [Wichtige Abläufe](#wichtige-abläufe)
- [Welche Daten gespeichert werden](#welche-daten-gespeichert-werden)
- [Sicherheit und Privatsphäre](#sicherheit-und-privatsphäre)
- [Der Code im Überblick](#der-code-im-überblick)
- [Entscheidungen und ihre Gründe](#entscheidungen-und-ihre-gründe)
- [Bekannte Grenzen](#bekannte-grenzen)

## Das große Bild

Es gibt ein einziges Programm, das in einem Container läuft. Es liefert die Web-App aus, nimmt Anfragen entgegen, rechnet und speichert.

```mermaid
flowchart TB
  subgraph Geraete["Geräte der Familie"]
    PC["Computer"]
    H["Handy"]
  end
  subgraph Container["Container Lernbegleiter"]
    WEB["Web-App<br/>fertige Dateien"]
    REST["REST-Schnittstelle<br/>/api"]
    MCP["MCP-Zugang<br/>/mcp"]
    S["Lernlogik und Abläufe"]
    DB[("SQLite-Datei")]
    B[("14 Tagessicherungen")]
  end
  OC["OpenClaw Gateway"]
  PC -->|lädt| WEB
  H -->|lädt| WEB
  PC -->|"Familien-Passwort"| REST
  H -->|"Familien-Passwort"| REST
  REST --> S
  MCP --> S
  S --> DB
  DB --> B
  S -->|"Text und Fotos"| OC
  OC -.->|"eigenes Token"| MCP
```

OpenClaw kommt in zwei Rollen vor, die nichts miteinander zu tun haben:

1. **Als KI für die App.** Der Lernbegleiter fragt OpenClaw, zum Beispiel: „Ist diese Antwort richtig?“ Dafür sind `LLM_URL` und `LLM_TOKEN` da.
2. **Als Helfer für die Eltern.** Jemand schreibt OpenClaw: „Trag am 12. Jänner die Mathe-Schularbeit ein.“ OpenClaw ruft dafür den Lernbegleiter über MCP auf. Dafür ist `MCP_TOKEN` da.

Beide Rollen sind freiwillig und lassen sich einzeln weglassen.

## Was die KI darf und was nicht

Eine KI kann sich irren. Deshalb trifft sie keine Entscheidung, die den Lernstand direkt verändert.

| Aufgabe | Die KI | Der Server |
|---|---|---|
| Tutor | ordnet die Antwort ein (richtig, teilweise, falsch, …) und formuliert die Erwiderung | bestimmt die nächste Hilfestufe, die Mastery und den Termin |
| Offene Antwort | gibt 0, 0,5 oder 1 und einen Kommentar | rechnet daraus Mastery und Termin. Fällt die KI aus, zählen Stichwörter |
| Alle anderen Aufgaben | nichts | bewertet nach festen Regeln |
| Neue Aufgaben | schreibt sie | prüft das Format und lässt die KI jede Aufgabe ein zweites Mal ohne Lösung rechnen. Was nicht übereinstimmt, fällt weg. Karteikarten durchlaufen nur die Formatprüfung |
| Material lesen | liest Fotos oder Text und schlägt Konzepte vor | zeigt die Vorschläge. Angelegt wird, was der Mensch auswählt |
| Assistent | schlägt Schritte vor | prüft jeden Vorschlag und führt ihn erst nach dem Tipp auf den Knopf aus |

Wer mit einer Bewertung nicht einverstanden ist, kann „Meine Antwort war richtig“ wählen. Der Server rechnet dann ab dem Stand vor der Antwort neu. Das geht am selben Tag und nur für die letzte Antwort zu einem Konzept.

## Wie die App Lernen misst

Zu jedem Konzept speichert der Server zwei Dinge: **wie gut** es sitzt (Mastery) und **wann** es wieder drankommt.

### Mastery und Status

| Status | Bedeutung (Standardwerte) |
|---|---|
| neu | noch nie geübt |
| unsicher | geübt, Mastery unter 0,50 |
| sicher | ab 0,50 |
| gemeistert | ab 0,85 |

Eine richtige Antwort bringt bis zu +0,10, eine teilweise richtige die Hälfte. Wie viel davon ankommt, hängt vom Aufgabentyp ab, denn frei zu erinnern ist schwerer, als etwas wiederzuerkennen:

| Aufgabentyp | Gewicht | Richtige Antwort |
|---|---|---|
| Offene Frage | 1,0 | +0,10 |
| Rechnen, Lückentext, Zuordnen, Reihenfolge | 0,7 | +0,07 |
| Multiple Choice, Karteikarte | 0,4 | +0,04 |

Eine falsche Antwort in Quiz oder Test kostet 0,05. Bei Karteikarten kostet ein Fehler nichts, ebenso im Tutor-Chat. Dort bringt eine richtige Antwort bis zu +0,10, und nur die Hälfte, wenn vorher schon die Teillösung nötig war. Beide Schwellen, der Gewinn und der Abzug lassen sich je Profil in den Lernregeln einstellen.

### Wiederholung

Der Abstand folgt dem Verfahren SM-2, das viele Karteikarten-Programme in ähnlicher Form verwenden:

```mermaid
flowchart LR
  A["1 Tag"] -->|gewusst| B["6 Tage"] -->|gewusst| C["etwa 15 Tage"] -->|gewusst| D["immer länger,<br/>höchstens 1 Jahr"]
  B -->|"nicht gewusst"| A
  C -->|"nicht gewusst"| A
  D -->|"nicht gewusst"| A
```

Fällt ein Konzept leicht, wächst der Abstand schneller, fällt es schwer, langsamer. Mehrmals am selben Tag zu üben verlängert ihn nicht.

Ein Quiz beginnt bei den schwächsten Konzepten, mischt die Aufgabentypen und nimmt zuerst Aufgaben, die lange nicht dran waren.

## Wie der Tutor hilft

Ein Gespräch läuft durch fünf Phasen. Die Regeln dafür stehen fest im Code ([`src/tutor.ts`](../src/tutor.ts)).

```mermaid
stateDiagram-v2
  state "Vorwissen: Was weißt du schon?" as V
  state "Hilfe-Leiter" as L
  state "Anwenden auf einen neuen Fall" as T
  state "Mit eigenen Worten erklären" as F
  state "Fertig, Erklärung steht in der Notiz" as E
  [*] --> V
  V --> L
  L --> L: nächste Stufe
  L --> T: richtig, oder Lösung gezeigt
  T --> F: richtig, oder nach zwei Versuchen
  F --> E: erklärt, oder nach zwei Versuchen
  E --> [*]
```

Die Hilfe-Leiter hat fünf Stufen: **Denkfrage → Hinweis → stärkerer Hinweis → Teillösung → Lösung**. Nach zwei erfolglosen Versuchen oder auf Wunsch geht es eine Stufe weiter. Ist das Kind frustriert, zeigt der Tutor gleich die Lösung und stellt danach eine leichte neue Frage.

Je weniger Hilfe nötig war, desto schneller wachsen die Abstände zwischen den Wiederholungen. Missverständnisse landen im Fehlerprotokoll des Konzepts.

## Wie ein Lernplan entsteht

Der Plan verteilt den Stoff eines Termins auf die gewählten Lerntage, ohne die Minuten pro Tag zu überschreiten:

1. Voraussetzungen kommen vor den Konzepten, die darauf aufbauen.
2. Jedes noch unsichere Konzept bekommt drei Schritte: mit dem Tutor lernen (10 Minuten), frühestens am nächsten Tag Karteikarten (5), frühestens zwei Tage danach ein Quiz (5).
3. Was schon sicher ist, bekommt nur einmal Karteikarten.
4. Am letzten Lerntag steht ein Abschlusstest. Der Plan endet am Tag vor dem Termin.
5. Minuten, die andere Lernpläne schon belegen, werden abgezogen. Was nicht hineinpasst, wird als fehlend gezählt.

Ändern sich Datum oder Stoff des Termins, rechnet der Server den Plan neu. Erledigte Schritte bleiben.

## Wichtige Abläufe

### Eine Frage im Quiz beantworten

```mermaid
sequenceDiagram
  actor K as Kind
  participant A as Web-App
  participant S as Server
  participant O as OpenClaw
  participant D as Datenbank
  K->>A: tippt eine Antwort
  A->>S: Antwort mit eigener Kennung
  opt nur bei offenen Fragen
    S->>O: Frage, Musterantwort, Antwort
    O-->>S: Punkte und Kommentar
  end
  S->>S: Mastery und nächsten Termin berechnen
  S->>D: Antwort und neuen Stand speichern
  S-->>A: Ergebnis, Lösung, Begründung
  A-->>K: Rückmeldung, geänderte Werte leuchten kurz auf
```

Die Kennung sorgt dafür, dass eine doppelt gesendete Antwort nur einmal zählt, etwa bei schlechtem Empfang. Die Lösung einer Aufgabe schickt der Server erst nach der Antwort, im Test erst nach dem Abschluss. Nur Karteikarten enthalten ihre Rückseite von Anfang an.

### Schulstoff fotografieren

```mermaid
sequenceDiagram
  actor K as Kind
  participant A as Web-App
  participant S as Server
  participant O as OpenClaw
  K->>A: fotografiert eine Heftseite
  A->>A: Foto verkleinern
  A->>S: Fotos senden
  S-->>A: angenommen, wird gelesen
  S->>O: Fotos und Auftrag
  O-->>S: Text und höchstens acht Konzepte
  A->>S: fragt nach, bis das Lesen fertig ist
  K->>A: wählt aus und benennt um
  A->>S: Konzepte anlegen
  S->>O: Aufgaben dazu schreiben lassen
```

Neue Aufgaben entstehen im Hintergrund, ein Auftrag nach dem anderen. Nach einem Neustart macht der Server mit offenen Aufträgen weiter.

### Den Assistenten um etwas bitten

Der Server schickt der KI Ordner, Konzepte, Termine und Lernpläne des Profils als Hintergrund mit. Zurück kommen eine Antwort und eine Liste von Schritten. Schritte, die nicht passen, etwa zu einem unbekannten Termin, fallen weg. Der Rest erscheint als Karte mit einem Knopf zum Ausführen, etwa „Eintragen“, und einem zum Verwerfen. Ein zweiter Tipp auf denselben Vorschlag bewirkt nichts.

## Welche Daten gespeichert werden

Alles liegt in einer SQLite-Datei, `lernbegleiter.db`. Die wichtigsten Tabellen:

```mermaid
erDiagram
  profiles ||--o{ concepts : "hat"
  profiles ||--o{ events : "hat"
  profiles ||--o{ plans : "hat"
  profiles ||--o{ runs : "hat"
  profiles ||--o{ sources : "hat"
  profiles ||--o| assistant : "Gespräch"
  concepts ||--o{ tasks : "hat"
  concepts ||--o| chats : "Gespräch"
  concepts ||--o{ errors : "hat"
  concepts ||--o{ jobs : "hat"
  runs ||--o{ answers : "enthält"
  events ||--o{ plans : "gehört zu"
  sources ||--o{ images : "enthält"
```

| Tabelle | Inhalt |
|---|---|
| `profiles` | Name, Alter, Niveau, Ziel, Minuten am Tag, Lernregeln |
| `concepts` | Notiz, Ordner, Voraussetzungen, Mastery und Wiederholung. Sitzungsnotizen liegen auch hier |
| `tasks` | Aufgaben und Karteikarten mit Lösung und Status |
| `runs`, `answers` | Durchläufe (Karten, Quiz, Test) und jede einzelne Antwort |
| `chats`, `assistant` | Gespräche mit Tutor und Assistent |
| `errors` | Fehlerprotokoll je Konzept |
| `events`, `plans` | Termine und Lernpläne |
| `sources`, `images` | gelesenes Material und die Fotos dazu |
| `jobs` | Aufträge für neue Aufgaben |

Wird ein Profil gelöscht, verschwinden alle seine Daten mit. In den Tagessicherungen stehen sie noch, bis diese nach und nach ersetzt sind.

Neue Versionen passen die Datenbank beim Start selbst an. Eine ältere Version verweigert den Start mit einer neueren Datenbank, damit nichts beschädigt wird.

## Sicherheit und Privatsphäre

- **Ein gemeinsames Passwort.** Die Familie teilt sich das Passwort. Wer angemeldet ist, sieht alle Profile. Profile trennen den Lernstand, sie schützen ihn nicht voreinander.
- **Anmeldung.** Sie gilt 90 Tage je Gerät. Ein neues Passwort meldet alle Geräte ab. Nach zehn falschen Versuchen ist eine Minute Pause.
- **Netz.** Mit Docker Compose ist die App nur vom Server selbst erreichbar. Zu den Geräten kommt sie zum Beispiel über Tailscale. Das Home-Assistant-Add-on öffnet Port 8080 im Heimnetz, dort ohne Verschlüsselung. Ins offene Internet gehört die App nicht.
- **Was zur KI geht.** Lernstoff, Antworten, Gesprächsverlauf, Niveau, Termine und Fotos. Der Name des Profils wird nie mitgeschickt. Schreibt ein Kind seinen Namen in den Chat oder steht er auf einem Foto, geht er mit. Wohin OpenClaw die Daten weitergibt, hängt vom dort eingestellten Modell ab.
- **Schutz vor untergeschobenen Anweisungen.** Lernstoff und Antworten sind in der Anfrage als Daten gekennzeichnet. Verlässlich ist das allein nicht. Darum soll die App einen eigenen OpenClaw-Agenten ohne Shell-, Schreib- und Browser-Werkzeuge verwenden, siehe [Betrieb](BETRIEB.md#für-beide-fälle).
- **Was OpenClaw über MCP darf.** Lesen sowie Konzepte, Aufgaben, Termine und Lernpläne anlegen. Löschen und Mastery setzen geht nicht, und die einzelnen Antworten aus Quiz und Test sind nicht abrufbar.
- **Container.** Der Server läuft ohne Administratorrechte. Mit Docker Compose ist auch das Dateisystem außer dem Datenordner schreibgeschützt.

## Der Code im Überblick

```mermaid
flowchart TB
  subgraph Oberflaeche["oberflaeche/ (React)"]
    M["main.jsx<br/>Anmeldung, Computer oder Handy"]
    DE["desktop.jsx"]
    HA["handy.jsx"]
    G["uebungen.jsx, assistent.jsx<br/>gemeinsame Teile"]
    V["verbindung.js<br/>Datenschicht"]
    M --> DE & HA
    DE & HA --> G
    DE & HA --> V
  end
  subgraph Server["src/ (TypeScript)"]
    API["api.ts<br/>REST"]
    MC["mcp.ts<br/>MCP"]
    SV["service.ts<br/>alle Abläufe"]
    R["learn.ts, tasks.ts, tutor.ts, assistent.ts<br/>Regeln ohne Datenbank"]
    AI["ai.ts<br/>Gespräch mit OpenClaw"]
    DBT["db.ts<br/>Datenbank, Sicherung"]
  end
  V --> API
  API --> SV
  MC --> SV
  SV --> R
  SV --> AI
  SV --> DBT
```

| Ort | Aufgabe |
|---|---|
| `src/server.ts`, `app.ts`, `config.ts` | Start, Zusammenbau, Einstellungen aus der Umgebung |
| `src/service.ts` | alle Abläufe. REST und MCP rufen dieselben Funktionen auf |
| `src/learn.ts` | Mastery, Wiederholung, Lernplan |
| `src/tasks.ts` | Aufgabentypen und ihre Bewertung |
| `src/tutor.ts` | Regeln der Hilfe-Leiter |
| `src/assistent.ts` | prüft die Vorschläge des Assistenten und macht sie lesbar |
| `src/ai.ts` | Anfragen an die KI und Prüfung ihrer Antworten |
| `src/api.ts`, `mcp.ts` | die beiden Zugänge, siehe [Schnittstellen](SCHNITTSTELLEN.md) |
| `src/db.ts`, `wiederherstellen.ts`, `seed.ts` | Datenbank, Sicherung, Beispieldaten |
| `oberflaeche/` | die Web-App. `npm run web` baut sie nach `web/` |
| `lernbegleiter/` | das Home-Assistant-Add-on. Es verpackt denselben Server |
| `test/` | Tests für Lernregeln, Server, Add-on-Einstellungen und Container |
| `mockups/` | die ersten Entwürfe mit Beispieldaten, nicht mehr in Verwendung |

**Wie die Oberfläche Daten hält.** `verbindung.js` lädt beim Start alles in einem Abruf. Eine Änderung erscheint sofort und geht danach der Reihe nach an den Server. Anschließend gilt dessen Stand. Tippen in einer Notiz wird kurz gesammelt und dann gespeichert. Offene Tabs und das Farbschema merkt sich nur das jeweilige Gerät.

**Vom Code zum Add-on.** Bei jedem Pull Request laufen auf GitHub die Tests, danach wird das Image gebaut und einmal wie in Home Assistant gestartet. Nur von `main` wird es veröffentlicht.

## Entscheidungen und ihre Gründe

| Entscheidung | Grund | Preis dafür |
|---|---|---|
| Ein Container, eine Datenbankdatei (SQLite) | leicht zu betreiben und zu sichern, reicht für eine Familie | nicht für viele gleichzeitige Nutzer gedacht |
| Web-App statt App-Store-App | eine Fassung für alle Geräte, am Handy als Symbol auf dem Startbildschirm | braucht eine Verbindung zum Server |
| Zwei Oberflächen, eine Datenschicht | Handy und Computer werden verschieden bedient | neue Ansichten sind oft zweimal zu bauen |
| Regeln im Code statt bei der KI | Lernstand ist nachvollziehbar, testbar und bei jedem Modell gleich | der Tutor ist weniger frei |
| Assistent schlägt nur vor | kein versehentliches Anlegen oder Löschen | ein Tipp mehr |
| KI über OpenClaw | das Modell lässt sich dort wechseln, ohne die App zu ändern | OpenClaw muss laufen und erreichbar sein |
| TypeScript ohne Build-Schritt im Server | weniger Teile, der laufende Code ist der gelesene | braucht Node ab 22.18 |

## Bekannte Grenzen

- PDF-Dateien und Links lassen sich noch nicht einlesen.
- Ohne Verbindung zum Server funktioniert die App nicht.
- Unsichere Voraussetzungen sperren nichts. Lernpfad und Lernplan ordnen den Stoff, jedes Konzept bleibt aber jederzeit offen.
- Neue Aufgaben erscheinen ab Werk ohne Freigabe. Für `AUFGABEN_FREIGEBEN=ja` gibt es in der App noch keine Seite, nur die REST-Schnittstelle.
- Es gibt keine Obergrenze für die Kosten der KI.
- Das Add-on gibt es nur für Rechner mit amd64-Prozessor, nicht für den Raspberry Pi.
- Mit einem echten OpenClaw, einem echten Handy und einem echten Home Assistant ist Version 0.2.1 noch nicht erprobt.
