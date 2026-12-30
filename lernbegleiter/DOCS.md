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
| `windmill_url` | optional, z. B. `http://192.168.0.6:8800`. Dann erstellt der Windmill-Flow `f/lernbegleiter/aufgaben_erstellen` die Aufgaben (erstellen → prüfen → überarbeiten → nachprüfen), statt der App selbst |
| `windmill_token` | Windmill-Token, das diesen Flow ausführen darf |
| `windmill_workspace` | Windmill-Workspace, Standard `admins` |
| `lernkonzept_flow` | optional, Pfad eines Windmill-Flows, zum Beispiel `f/lernbegleiter/lernkonzept_erstellen`. Gesetzt gehen Aufträge für Lernkonzepte an den Flow statt direkt an den Lernagenten |
| `aufgaben_freigeben` | KI-/MCP-Aufgaben erst nach Freigabe sichtbar |
| `beispieldaten` | Beispielprofil beim ersten Start |

## OpenClaw → MCP
```json5
mcp: { servers: { lernbegleiter: {
  url: "http://172.30.32.1:8080/mcp", transport: "streamable-http",
  headers: { Authorization: "Bearer ${MCP_TOKEN}" } } } }
```
Handy: über Tailscale/Reverse Proxy mit HTTPS freigeben, nicht direkt ins Internet.
