#!/bin/sh
# Liest die Add-on-Optionen aus /data/options.json und startet den Server als User node.
set -eu
O=/data/options.json
get() { jq -r --arg k "$1" '.[$k] // empty | tostring' "$O"; }
yn() { [ "$(get "$1")" = "true" ] && echo ja || echo nein; }

export APP_PASSWORT="$(get app_passwort)"
export MCP_TOKEN="$(get mcp_token)"
export LLM_URL="$(get llm_url)"
export LLM_TOKEN="$(get llm_token)"
export LLM_MODELL="$(get llm_modell)"
export LLM_ZEITLIMIT_SEK="$(get llm_zeitlimit_sek)"
export LERNAGENT_MODELL="$(get lernagent_modell)"
# Eigene Zuordnung der Windmill-Flows, optional. Liegt im Konfigurationsordner des Add-ons.
export FLOWS_DATEI="/config/flows.json"
export WINDMILL_URL="$(get windmill_url)"
export WINDMILL_TOKEN="$(get windmill_token)"
export WINDMILL_WORKSPACE="$(get windmill_workspace)"
export AUFGABEN_FREIGEBEN="$(yn aufgaben_freigeben)"
export BEISPIELDATEN="$(yn beispieldaten)"
export TZ="$(get tz)"

if [ "${#APP_PASSWORT}" -lt 10 ]; then
  echo "[lernbegleiter] FEHLER: app_passwort fehlt oder ist kürzer als 10 Zeichen. In der Add-on-Konfiguration setzen." >&2
  exit 1
fi

mkdir -p "$DATEN_ORDNER"
chown -R node:node "$DATEN_ORDNER"
echo "[lernbegleiter] Daten in $DATEN_ORDNER, KI: ${LLM_URL:-aus}, MCP: $([ -n "$MCP_TOKEN" ] && echo an || echo aus), Windmill: ${WINDMILL_URL:-aus}"
exec su-exec node node src/server.ts
