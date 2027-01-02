# Lernbegleiter – Home-Assistant-Add-on

Die Web-App läuft auf Port **8080** (`http://<HA-IP>:8080`). Daten liegen in `/data/lernbegleiter`
(SQLite + tägliche Sicherungen) und sind damit im HA-Backup enthalten. Während der Sicherung hält Home Assistant das Add-on kurz an.

## Optionen
| Option | Bedeutung |
|---|---|
| `app_passwort` | Pflicht, mind. 10 Zeichen |
| `mcp_token` | Token für OpenClaw-MCP (`/mcp`), mind. 24 Zeichen, nicht gesetzt = MCP aus. Erzeugen: `openssl rand -hex 32` |
| `llm_url` | OpenClaw-Gateway, z. B. `http://<HA-IP>:18789`. Nicht gesetzt = ohne KI |
| `llm_token` | Gateway-Token |
| `llm_modell` | `openclaw/<agentId>` – eigener Agent ohne Shell/Schreib/Browser-Werkzeuge |
| `lernagent_modell` | optional, `openclaw/<agentId>` des Lernagenten, der Lernkonzepte recherchiert und erstellt. Eigener Agent mit nur lesenden Werkzeugen, siehe [Schnittstelle](https://github.com/WickM/lernbegleiter/blob/main/docs/lernkonzept.md). Nicht gesetzt = die KI erstellt sie ohne Recherche |
| `windmill_url` | optional, z. B. `http://192.168.0.6:8800`. Dann übernehmen Windmill-Flows die Aufgaben und die Lernkonzepte, siehe [Flows](#windmill-flows) |
| `windmill_token` | Windmill-Token, das diese Flows ausführen darf |
| `windmill_workspace` | Windmill-Workspace, Standard `admins` |
| `aufgaben_freigeben` | KI-/MCP-Aufgaben erst nach Freigabe sichtbar |
| `beispieldaten` | Beispielprofil beim ersten Start |

## Windmill-Flows
Mit `windmill_url` gelten diese Vorgaben, einzutragen ist nichts:

| Funktion | Flow |
|---|---|
| `aufgaben` | `f/lernbegleiter/aufgaben_erstellen` |
| `lernkonzept` | `f/lernbegleiter/lernkonzept_erstellen` |

Abweichungen stehen in `flows.json` im Konfigurationsordner des Add-ons (`addon_configs/…_lernbegleiter/`).
Ein anderer Pfad ersetzt die Vorgabe, `""` schaltet Windmill für diese Funktion ab, zum Beispiel `{"lernkonzept": ""}`.
Nach einer Änderung das Add-on neu starten.

## OpenClaw → MCP
```json5
mcp: { servers: { lernbegleiter: {
  url: "http://172.30.32.1:8080/mcp", transport: "streamable-http",
  headers: { Authorization: "Bearer ${MCP_TOKEN}" } } } }
```
Handy: über Tailscale/Reverse Proxy mit HTTPS freigeben, nicht direkt ins Internet.
