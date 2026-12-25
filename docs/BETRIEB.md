# Betrieb

Installieren, verbinden, sichern. Was die App macht, steht in der [README](../README.md), wie sie gebaut ist, in der [Architektur](ARCHITEKTUR.md).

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

Unter Einstellungen, Add-ons, Add-on-Store dieses Repository hinzufügen: `https://github.com/WickM/lernbegleiter`. Danach „Lernbegleiter“ installieren und `app_passwort` setzen. Die übrigen Einstellungen stehen in [lernbegleiter/DOCS.md](../lernbegleiter/DOCS.md).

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

Ohne KI läuft alles weiter. Offene Antworten zählen dann nach Stichwörtern.

Wie OpenClaw umgekehrt auf den Lernbegleiter zugreift, steht unter [Schnittstellen](SCHNITTSTELLEN.md#openclaw-greift-auf-den-lernbegleiter-zu-mcp).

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
