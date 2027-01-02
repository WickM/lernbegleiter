# Lernbegleiter

Selbst gehostete Lern-App für die Familie, für Computer und Handy. Ein Container mit Web-App, REST-Schnittstelle und MCP-Zugang für OpenClaw. Alle Daten liegen in einer SQLite-Datei im Volume `daten`.

**So wird gelernt:** Du nennst ein Thema oder fotografierst Schulstoff. Die KI bereitet es als Wissensbaum auf: Stamm (Grundidee), Äste (große Teile), Blätter (Einzelheiten). Zu jedem Konzept gibt es eine kurze Lektion, dann probierst du selbst, erklärst es dem Tutor und verknüpfst es mit etwas Bekanntem. Der Lernweg zeigt, was als Nächstes dran ist.

**Enthalten:** Profile, Konzepte als verlinkte Notizen, Lernweg und Lektionen, Tutor-Chat mit Hilfe-Leiter und freiem Modus („prüf mich über diese Seiten“), ein Assistent, der per Chat Aufgaben, Karten, Themen, Termine und Lernpläne anlegt, Fotos und Text vom Schulstoff einlesen, Bilder, PDF und Word im Tutor-Chat und im Assistenten, Karteikarten und sechs Aufgabentypen, Wiederholungsplan, Quiz und Test, Kalender und Lernpläne. Lektionen, Themen, Tutor, Assistent, Einlesen, neue Aufgaben und die Bewertung offener Antworten laufen über OpenClaw.

**Noch nicht enthalten:** PDF-Import als Lernmaterial, Link-Import, Nutzung ohne Verbindung zum Server.

## Starten

Du brauchst Docker mit Compose.

```bash
cp .env.beispiel .env
openssl rand -hex 32        # Ergebnis bei MCP_TOKEN eintragen
nano .env                   # APP_PASSWORT, LLM_URL und LLM_TOKEN eintragen
docker compose up -d --build
curl http://127.0.0.1:8080/api/status
```

Danach öffnest du auf dem Server `http://127.0.0.1:8080`. Mit `BEISPIELDATEN=ja` gibt es ein Profil „Kind 1“ zum Ausprobieren.

### In Home Assistant

Unter Einstellungen, Add-ons, Add-on-Store dieses Repository hinzufügen: `https://github.com/WickM/lernbegleiter`. Danach „Lernbegleiter“ installieren und `app_passwort` setzen. Die übrigen Einstellungen stehen in [lernbegleiter/DOCS.md](lernbegleiter/DOCS.md).

## Am Handy

Der Container ist absichtlich nur vom Server selbst erreichbar. Mit Tailscale auf Server und Handys gibst du ihn im privaten Netz mit HTTPS frei:

```bash
tailscale serve --bg 8080
```

Öffne die angezeigte Adresse am Handy und wähle im Browser „Zum Startbildschirm hinzufügen“. Statt Tailscale geht auch ein Reverse Proxy mit HTTPS. Dann steht die Anmeldung aber im Internet.

## OpenClaw als LLM

Der Server nutzt die OpenAI-kompatible Schnittstelle des Gateways. Sie ist in OpenClaw ab Werk aus:

```json5
{
  gateway: { http: { endpoints: { chatCompletions: { enabled: true } } } },
}
```

### Fall A: OpenClaw ist ein Container auf demselben Server

Beide Container brauchen ein gemeinsames Docker-Netz. So findest du Namen und Netz von OpenClaw:

```bash
docker ps --format '{{.Names}}  {{.Networks}}'
```

Trage beides in `.env` ein, hier mit dem Container `openclaw` im Netz `openclaw_default`:

```bash
LLM_URL=http://openclaw:18789
COMPOSE_FILE=compose.yaml:compose.openclaw-netz.yaml
OPENCLAW_NETZ=openclaw_default
```

### Fall B: OpenClaw hat eine eigene Adresse im Heimnetz

```bash
LLM_URL=http://192.168.1.50:18789   # Adresse von OpenClaw
ADRESSE=192.168.1.20                # Adresse dieses Servers, nur für MCP nötig
```

Der Weg zwischen den beiden ist dann unverschlüsselt. Im eigenen Heimnetz ist das vertretbar, im Gäste-WLAN nicht.

### Für beide Fälle

`gateway.bind` darf in OpenClaw nicht auf `loopback` stehen, sonst erreicht es kein anderer Container. Nach `docker compose up -d` prüfst du die Verbindung so. Die Ausgabe `200` heißt, dass das Gateway antwortet:

```bash
docker compose exec lernbegleiter node -e "fetch(process.env.LLM_URL + '/v1/models', { headers: { authorization: 'Bearer ' + process.env.LLM_TOKEN } }).then(r => console.log(r.status), e => console.log(e.cause?.code || e.message))"
```

**Wichtig:** Das Gateway-Token gibt laut OpenClaw vollen Zugriff auf das Gateway. Es gehört nur in `.env`. Über den Lernbegleiter erreichen Texte von Kindern und Schulmaterial den Agenten. Lege dafür in OpenClaw einen eigenen Agenten ohne Shell-, Schreib- und Browser-Werkzeuge an und trage ihn als `LLM_MODELL=openclaw/<agentId>` ein. Lass ihm ein harmloses Lese-Werkzeug, denn ganz ohne Werkzeuge bricht OpenClaw den Lauf ab.

### Lernagent für neue Themen

Ein neues Thema bereitet nicht die App auf, sondern ein eigener Agent in OpenClaw oder ein Windmill-Flow. Einrichtung und Format stehen in [docs/lernkonzept.md](docs/lernkonzept.md). Ohne beides erstellt die KI aus `LLM_MODELL` das Lernkonzept ohne Recherche.

Ohne KI läuft alles weiter. Offene Antworten zählen dann nach Stichwörtern.

## OpenClaw greift auf den Lernbegleiter zu (MCP)

So kannst du OpenClaw zum Beispiel sagen: „Trag am 12. Jänner die Mathe-Schularbeit ein und mach einen Lernplan.“

```json5
{
  mcp: { servers: { lernbegleiter: {
    url: "http://lernbegleiter:8080/mcp", // Fall B: http://192.168.1.20:8080/mcp
    transport: "streamable-http",
    headers: { Authorization: "Bearer ${MCP_TOKEN}" },
  } } },
}
```

`MCP_TOKEN` muss auch in der Umgebung von OpenClaw gesetzt sein. Prüfen: `openclaw mcp doctor lernbegleiter --probe`.

Werkzeuge: `profile_auflisten`, `heute`, `lernstand`, `rangliste`, `konzepte_suchen`, `konzept_lesen`, `konzept_anlegen`, `stufe_setzen`, `lernkonzept_auftraege`, `lernkonzept_ablegen`, `aufgaben_hinzufuegen`, `termine_auflisten`, `termin_eintragen`, `lernplan_erstellen`. Löschen und Mastery setzen geht über MCP nicht. Gib diese Werkzeuge nicht dem Agenten, der als `LLM_MODELL` eingetragen ist.

## REST

Alle Adressen beginnen mit `/api`. Anmeldung mit Cookie (`POST /anmelden {"password"}`) oder `Authorization: Bearer <APP_PASSWORT>`. Fehler kommen als `{"fehler": "…"}`.

| Adresse | Zweck |
|---|---|
| `GET, POST /profile` · `GET, PATCH, DELETE /profile/:id` | Profile, `rules` enthält Schwellen und Punkte. Löschen mit `?name=` bestätigen |
| `GET /profile/:id/heute` · `/lernstand` · `/export` | Tagesübersicht, Stand, vollständiger Export |
| `GET /rangliste` | Streak, Rekord und Wochen-Joker aller Profile |
| `GET, POST /profile/:id/konzepte` · `GET, PATCH, DELETE /konzepte/:id` | Konzepte mit Notiz |
| `GET, POST /profile/:id/lernkonzepte` · `GET, DELETE /lernkonzepte/:id` · `POST /lernkonzepte/:id/ergebnis` · `/angelegt` | Lernkonzept in Auftrag geben (`{"thema","fach","ziel","vorwissen"}`), Stand abfragen, Ergebnis eintragen, siehe [docs/lernkonzept.md](docs/lernkonzept.md) |
| `POST /profile/:id/ordnen` | vorhandenes Thema ordnen (`{"path"}`), schlägt nur vor |
| `POST /konzepte/:id/lektion` · `/lektion/ueben` | Lektion holen oder schreiben lassen (`{"neu":true}` schreibt sie neu), danach das Tutor-Gespräch damit beginnen (`{"frage":true}` lädt zuerst zu Rückfragen ein) |
| `GET /profile/:id/alles` | alles für die Oberfläche in einer Antwort |
| `POST, DELETE /konzepte/:id/chat` | Tutor-Chat: `{"id","text"}` senden, Gespräch neu beginnen |
| `POST, DELETE /profile/:id/assistent` · `POST /profile/:id/assistent/:vorschlag` | Assistent: `{"id","text"}` senden, Gespräch neu beginnen, Vorschlag mit `{"ok":true}` ausführen oder mit `false` verwerfen |
| `POST /profile/:id/quellen` · `GET, DELETE /quellen/:id` · `GET /quellen/:id/bilder/:n` | Material einlesen: `{"images":[JPEG in Base64],"text","name","hint"}`, dann den Status abfragen |
| `POST /antworten/:id/richtig` · `DELETE /fehler/:id` | Einspruch gegen eine Bewertung, Eintrag im Fehlerprotokoll löschen |
| `GET, POST /konzepte/:id/aufgaben` · `POST /konzepte/:id/aufgaben/erzeugen` · `GET /auftraege/:id` | Aufgabenpool, Erzeugung im Hintergrund |
| `POST /aufgaben/:id/melden` · `/freigeben` · `DELETE /aufgaben/:id` | Aufgabe aus dem Umlauf nehmen, freigeben, löschen |
| `POST /profile/:id/durchlaeufe` | `{"mode":"karten"\|"quiz"\|"test","path","cids","types","n","due"}` |
| `POST /durchlaeufe/:id/antworten` · `/abschliessen` · `GET /durchlaeufe/:id` | `{"id","task","answer"}`. Dieselbe `id` zählt nur einmal |
| `GET, POST /profile/:id/termine` · `PATCH, DELETE /termine/:id` | Kalender. Ändern sich Datum oder Stoff, rechnet der Lernplan neu |
| `GET, POST /profile/:id/lernplaene` · `PATCH /lernplaene/:id/schritte/:schritt` · `DELETE /lernplaene/:id` | Lernpläne, mit `eventId` zu einem Termin |

Felder der Aufgabentypen stehen in `src/tasks.ts`, die der Eingaben in `src/service.ts` unter `Input`.

## Sichern und wiederherstellen

Der Server legt täglich eine Kopie unter `/daten/sicherungen` ab und behält 14. Sie liegen im selben Volume, also kopiere sie regelmäßig auf ein anderes Gerät:

```bash
docker compose cp lernbegleiter:/daten/sicherungen ./sicherungen
```

Wiederherstellen (ersetzt die aktuellen Daten durch den Stand dieses Tages):

```bash
docker compose stop
docker compose run --rm --no-deps lernbegleiter node src/wiederherstellen.ts JJJJ-MM-TT
docker compose up -d
```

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

Der Server in `src/` läuft als TypeScript ohne Build-Schritt. In `mockups/` liegen die ersten Entwürfe der Oberfläche mit Beispieldaten.
