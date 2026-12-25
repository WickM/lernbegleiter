# Lernbegleiter-Server, Stufe 1

Ein Container mit REST-Schnittstelle, MCP-Zugang für OpenClaw und einer schlanken Web-App. Alle Daten liegen in einer SQLite-Datei im Volume `daten`.

**Enthalten:** Profile, Konzepte, Aufgabenpool mit Karteikarten und sechs Aufgabentypen, Wiederholungsplan, Quiz und Test, Kalender, Lernpläne, Aufgaben erzeugen und offene Antworten bewerten über OpenClaw.

**Noch nicht enthalten:** Tutor-Chat, Foto- und PDF-Import, die volle Oberfläche aus den Mockups, Nutzung ohne Verbindung zum Server.

## Starten

Du brauchst Docker mit Compose.

```bash
cp .env.beispiel .env
openssl rand -hex 32        # Ergebnis bei MCP_TOKEN eintragen
nano .env                   # APP_PASSWORT und LLM_TOKEN eintragen
docker compose up -d --build
curl http://127.0.0.1:8080/api/status
```

Danach öffnest du auf dem Server `http://127.0.0.1:8080`. Mit `BEISPIELDATEN=ja` gibt es ein Profil „Kind 1“ zum Ausprobieren.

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

`LLM_URL` hängt davon ab, wo OpenClaw läuft:

| OpenClaw läuft | `LLM_URL` | Zu beachten |
|---|---|---|
| als Container im selben Docker-Netz | `http://<containername>:18789` | beide Dienste in ein gemeinsames Netz legen |
| direkt auf demselben Server | `http://host.docker.internal:18789` | Das Gateway hört ab Werk nur auf `loopback`, das erreicht ein Container nicht. `gateway.bind` muss die Docker-Adresse des Servers einschließen (`custom` oder `lan`), und die Firewall sollte den Port nach außen sperren |
| auf einem anderen Rechner | dessen Adresse im VPN | `gateway.bind: "tailnet"` |

**Wichtig:** Das Gateway-Token gibt laut OpenClaw vollen Zugriff auf das Gateway. Es gehört nur in `.env`. Über den Lernbegleiter erreichen Texte von Kindern und Schulmaterial den Agenten. Lege dafür in OpenClaw einen eigenen Agenten ohne Shell-, Schreib- und Browser-Werkzeuge an und trage ihn als `LLM_MODELL=openclaw/<agentId>` ein. Lass ihm ein harmloses Lese-Werkzeug, denn ganz ohne Werkzeuge bricht OpenClaw den Lauf ab.

Ohne KI läuft alles weiter. Offene Antworten zählen dann nach Stichwörtern.

## OpenClaw greift auf den Lernbegleiter zu (MCP)

So kannst du OpenClaw zum Beispiel sagen: „Trag am 12. Jänner die Mathe-Schularbeit ein und mach einen Lernplan.“

```json5
{
  mcp: { servers: { lernbegleiter: {
    url: "http://127.0.0.1:8080/mcp",
    transport: "streamable-http",
    headers: { Authorization: "Bearer ${MCP_TOKEN}" },
  } } },
}
```

`MCP_TOKEN` muss auch in der Umgebung von OpenClaw gesetzt sein. Läuft OpenClaw im Container, lautet die Adresse `http://lernbegleiter:8080/mcp`. Prüfen: `openclaw mcp doctor lernbegleiter --probe`.

Werkzeuge: `profile_auflisten`, `heute`, `lernstand`, `konzepte_suchen`, `konzept_lesen`, `konzept_anlegen`, `aufgaben_hinzufuegen`, `termine_auflisten`, `termin_eintragen`, `lernplan_erstellen`. Löschen und Mastery setzen geht über MCP nicht. Gib diese Werkzeuge nicht dem Agenten, der als `LLM_MODELL` eingetragen ist.

## REST

Alle Adressen beginnen mit `/api`. Anmeldung mit Cookie (`POST /anmelden {"password"}`) oder `Authorization: Bearer <APP_PASSWORT>`. Fehler kommen als `{"fehler": "…"}`.

| Adresse | Zweck |
|---|---|
| `GET, POST /profile` · `GET, PATCH, DELETE /profile/:id` | Profile, `rules` enthält Schwellen und Punkte. Löschen mit `?name=` bestätigen |
| `GET /profile/:id/heute` · `/lernstand` · `/export` | Tagesübersicht, Stand, vollständiger Export |
| `GET, POST /profile/:id/konzepte` · `GET, PATCH, DELETE /konzepte/:id` | Konzepte mit Notiz |
| `GET, POST /konzepte/:id/aufgaben` · `POST /konzepte/:id/aufgaben/erzeugen` · `GET /auftraege/:id` | Aufgabenpool, Erzeugung im Hintergrund |
| `POST /aufgaben/:id/melden` · `/freigeben` · `DELETE /aufgaben/:id` | Aufgabe aus dem Umlauf nehmen, freigeben, löschen |
| `POST /profile/:id/durchlaeufe` | `{"mode":"karten"\|"quiz"\|"test","path","cids","types","n","due"}` |
| `POST /durchlaeufe/:id/antworten` · `/abschliessen` · `GET /durchlaeufe/:id` | `{"id","task","answer"}`. Dieselbe `id` zählt nur einmal |
| `GET, POST /profile/:id/termine` · `PATCH, DELETE /termine/:id` | Kalender. Verschieben rechnet den Lernplan neu |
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

Node 22.18 oder neuer. `npm install`, `npm test`, `npm run check`. TypeScript läuft ohne Build-Schritt.
