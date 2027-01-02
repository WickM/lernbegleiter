# Lernkonzepte vom Lernagenten oder aus Windmill

Ein neues Thema bereitet nicht die App auf. Sie gibt einen Auftrag, jemand anderes recherchiert und erstellt das Lernkonzept, und die App zeigt es zur Bestätigung. Danach begleitet der Tutor durch die Sitzungen.

```
App: Thema, Ziel, Vorwissen ──Auftrag──▶ Lernagent (OpenClaw) oder Windmill-Flow
App: Vorschlag prüfen, anlegen ◀──Lernkonzept mit Quellen──┘
App: Lektion, Rückfragen, Verständnisfragen, nächste Sitzung
```

| Einstellung | Add-on-Option | Wer erstellt |
|---|---|---|
| `lernkonzept` in `flows.json` | mit `windmill_url` vorbelegt | Windmill-Flow. Hat Vorrang, braucht `WINDMILL_URL` und Token |
| `LERNAGENT_MODELL` | `lernagent_modell` | Lernagent über dasselbe Gateway wie der Tutor, braucht `LLM_URL` und Token |
| beides leer | beides leer | KI aus `LLM_MODELL`, ohne Recherche und ohne Quellen |

## Der Auftrag

```json
{
  "auftrag": "0b0e7f0e-3f0e-4d53-9a53-0d6c8f6f5a11",
  "thema": "Stromkreis",
  "fach": "Physik",
  "ziel": "Einen Stromkreis erklären",
  "vorwissen": "Batterien haben Plus und Minus",
  "niveau": "mittel, Alter 14 bis 17 (…)",
  "ordner": ["Physik/Optik", "Biologie/Photosynthese"],
  "vorhandene_konzepte": [
    { "titel": "Energie", "stand": "sicher", "notiz": "nur bei verwandten Konzepten, höchstens 600 Zeichen" },
    { "titel": "Lichtreaktion", "stand": "neu" }
  ]
}
```

`stand` ist `neu`, `unsicher`, `sicher` oder `gemeistert`. Ein Name geht nie mit hinaus.

## Das Ergebnis

```json
{
  "path": "Physik/Strom",
  "konzepte": [
    { "titel": "Stromkreis", "notiz": "Zwei bis vier gesicherte Sätze.", "stufe": "stamm", "baut_auf": [] },
    { "titel": "Spannung", "notiz": "…", "stufe": "ast", "baut_auf": ["Stromkreis", "Energie"] },
    { "titel": "Ohmsches Gesetz", "notiz": "…", "stufe": "blatt", "baut_auf": ["Spannung"] }
  ],
  "quellen": [
    { "art": "web", "titel": "Elektrischer Strom", "url": "https://…", "inhalt": "Das Wichtigste in zwei bis fünf Sätzen." }
  ]
}
```

- `konzepte`: 1 bis 20, gut sind 5 bis 10 zu je etwa zehn Minuten. `stufe` ist `stamm`, `ast`, `blatt` oder leer. `titel` höchstens 120, `notiz` höchstens 3000 Zeichen.
- `baut_auf`: Titel aus demselben Ergebnis oder aus `vorhandene_konzepte`. Unbekannte Titel und Kreise entfernt die App.
- `quellen`: höchstens 12, `art` ist `notiz`, `gedaechtnis`, `web` oder `schulstoff`. `url` nur mit `http` oder `https`. `inhalt` wird nach 1200 Zeichen abgeschnitten und geht später an die Lektionen mit.
- Die Sitzungen rechnet die App selbst aus Reihenfolge, Lernstand und Minuten pro Tag.

Quellen sind im Profil sichtbar und im Export enthalten. Privates gehört nicht hinein.

## Weg 1: Lernagent in OpenClaw

Lege einen eigenen Agenten an, zum Beispiel `lernagent`, und trage `openclaw/lernagent` als `LERNAGENT_MODELL` ein. Die App schickt den Auftrag an `POST /v1/chat/completions` und erwartet als letzte Antwort nur das JSON von oben. Den Auftragstext mit allen Regeln schickt sie mit.

Er braucht lesende Werkzeuge und sonst nichts. Die Texte im Auftrag stammen von Kindern, und Webseiten können Anweisungen enthalten. Als Ausgangspunkt, bitte mit der [Anleitung von OpenClaw](https://docs.openclaw.ai/tools/multi-agent-sandbox-tools) für deine Version abgleichen:

```json5
{
  agents: { entries: { lernagent: {
    tools: {
      allow: ["web_search", "web_fetch", "memory_search", "memory_get"],
      deny: ["exec", "write", "edit", "apply_patch"],
    },
  } } },
}
```

Ältere Versionen benutzen `agents.list` statt `agents.entries`.

**Notizen:** Liegen sie als Dateien im Arbeitsordner des Agenten, erlaube zusätzlich `read`. Kommen sie über einen MCP-Server, erlaube nur dessen lesende Werkzeuge.

**Cognee:** Das [Plugin für OpenClaw](https://docs.cognee.ai/integrations/openclaw-integration) stellt `memory_search` und `memory_get` bereit. Zwei Dinge vorher prüfen:
- Es gilt für das ganze Gateway und speichert Gespräche ab Werk mit (`captureSession`). Das beträfe auch die Tutor-Gespräche der Kinder. Wenn du das nicht willst, schalte `captureSession` aus.
- Ab Werk teilen sich alle Agenten einen Datenbestand. Mit `agentDatasetPrefix` oder `agentDatasetTemplate` lässt er sich trennen, damit nichts Privates im Lernstoff landet.

**Zeit:** Die App wartet knapp fünf Minuten auf die Antwort. Dauert die Recherche länger, trägt der Agent das Ergebnis selbst ein (Weg 3), oder Windmill startet ihn (Weg 2).

## Weg 2: Windmill-Flow

Lege einen Flow an, zum Beispiel `f/lernbegleiter/lernkonzept_erstellen`, mit einem einzigen Eingabefeld `auftrag` vom Typ Objekt. Die App startet ihn mit `{"auftrag": {…}}` und fragt den Stand alle fünf Sekunden ab, höchstens `WINDMILL_ZEITLIMIT_SEK` lang (Vorgabe 900). Das Ergebnis des letzten Schritts ist das JSON von oben, als Objekt und nicht als Text.

Der Flow kann den Lernagenten aufrufen und sein Ergebnis zurückgeben. So bleibt die Recherche beim Agenten.

**Nach Zeitplan:** Ein Flow gibt selbst einen Auftrag, zum Beispiel nachts. Der Vorschlag wartet dann morgens auf der Startseite:

```bash
curl -X POST "$APP/api/profile/$PROFIL/lernkonzepte" -H "Authorization: Bearer $APP_PASSWORT" \
  -H "Content-Type: application/json" -d '{"thema":"Stromkreis","fach":"Physik","ziel":"Einen Stromkreis erklären"}'
```

`APP_PASSWORT` gibt Zugriff auf alle Profile. Speichere es in Windmill als geheime Variable.

## Weg 3: Ergebnis selbst eintragen

Über MCP (`MCP_TOKEN`), etwa wenn du OpenClaw im Chat um ein Lernkonzept bittest:

- `lernkonzept_auftraege`: Aufträge eines Profils mit Stand
- `lernkonzept_ablegen`: Lernkonzept ablegen. Mit `auftrag` gehört es zu einem Auftrag der App, ohne entsteht ein neuer Vorschlag. Der Ordner heißt hier `ordner`

Über REST:

```bash
curl -X POST "$APP/api/lernkonzepte/$AUFTRAG/ergebnis" -H "Authorization: Bearer $APP_PASSWORT" \
  -H "Content-Type: application/json" -d @lernkonzept.json
```

Beides geht auch noch, wenn der Auftrag in der App schon als fehlgeschlagen gilt. Das erste Ergebnis zählt, jedes weitere bekommt den Status 409. MCP-Werkzeuge gehören nur einem Agenten, dem du vertraust, nicht dem Tutor aus `LLM_MODELL`.

## Prüfen

1. In der App ein Thema unter „Etwas Neues lernen“ eintragen. Auf der Startseite steht „Neue Lernkonzepte“ und wer es erstellt.
2. Den Stand abfragen: `GET /api/lernkonzepte/<auftrag>`. `status` ist `wartet`, `fertig`, `fehler` oder `angelegt`.
3. Bei `fehler` steht der Grund im Protokoll der App hinter „Lernkonzept nicht erstellt“.
