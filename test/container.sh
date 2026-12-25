#!/bin/sh
# Prüft das fertige Add-on-Image so, wie Home Assistant es startet. Aufruf: sh test/container.sh <image>
set -eu
image=$1 name=lernbegleiter-test-$$ port=${PORT:-18080} dir=$(mktemp -d)
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; docker run --rm --entrypoint rm -v "$dir:/data" "$image" -rf /data/lernbegleiter >/dev/null 2>&1 || true; rm -rf "$dir"' EXIT
fail() { echo "FEHLER: $1" >&2; docker logs "$name" >&2 2>&1 || true; exit 1; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
chmod 755 "$dir" # mktemp legt den Ordner nur für den eigenen Benutzer an, /data in Home Assistant ist für alle lesbar
url=http://127.0.0.1:$port

# Ohne Passwort startet nichts, und das Protokoll sagt warum.
echo '{"app_passwort":null,"tz":"Europe/Vienna"}' > "$dir/options.json"
if out=$(docker run --rm -v "$dir:/data" "$image" 2>&1); then fail "startet ohne Passwort"; fi
echo "$out" | grep -q app_passwort || fail "keine Erklärung zum fehlenden Passwort: $out"

# Nur die Pflichtfelder und MCP, wie nach dem ersten Ausfüllen im Formular.
echo '{"app_passwort":"container-test-1","mcp_token":"mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm","llm_modell":"openclaw/default","llm_zeitlimit_sek":120,"aufgaben_freigeben":false,"beispieldaten":true,"tz":"Europe/Vienna"}' > "$dir/options.json"
wait_up() { i=0; until [ "$(code "$url/api/status")" = 200 ]; do i=$((i + 1)); [ $i -lt 30 ] || fail "antwortet nicht"; sleep 1; done; }
docker run -d --name "$name" -p "127.0.0.1:$port:8080" -v "$dir:/data" "$image" >/dev/null
wait_up
auth="Authorization: Bearer container-test-1"
[ "$(code "$url/")" = 200 ] || fail "Oberfläche fehlt"
[ "$(code "$url/app.js")" = 200 ] || fail "app.js fehlt"
[ "$(code "$url/api/profile")" = 401 ] || fail "Profile ohne Anmeldung lesbar"
curl -s -H "$auth" "$url/api/profile" | grep -q "Kind 1" || fail "Beispielprofil fehlt"
[ "$(code -X POST "$url/mcp")" = 401 ] || fail "MCP ohne Token erreichbar"
docker exec "$name" ps -o user,args | grep -q '^node .*src/server.ts' || fail "Server läuft nicht als Benutzer node"
docker exec "$name" ls /data/lernbegleiter/sicherungen | grep -q '\.db$' || fail "Sicherung fehlt"

# Neustart: sauber beenden, Daten bleiben, kein zweites Beispielprofil.
curl -s -o /dev/null -H "$auth" -H 'content-type: application/json' -d '{"name":"Bleibt"}' "$url/api/profile"
docker stop -t 8 "$name" >/dev/null
[ "$(docker inspect -f '{{.State.ExitCode}}' "$name")" = 0 ] || fail "beendet sich nicht sauber"
docker start "$name" >/dev/null; wait_up
[ "$(curl -s -H "$auth" "$url/api/profile" | grep -o '"name"' | wc -l)" = 2 ] || fail "Daten nach dem Neustart falsch"
echo "Container in Ordnung."
