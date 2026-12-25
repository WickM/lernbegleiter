# Schnittstellen

Zwei Zugänge führen zu denselben Daten: MCP für OpenClaw und REST für die Web-App oder eigene Skripte.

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

Werkzeuge: `profile_auflisten`, `heute`, `lernstand`, `konzepte_suchen`, `konzept_lesen`, `konzept_anlegen`, `aufgaben_hinzufuegen`, `termine_auflisten`, `termin_eintragen`, `lernplan_erstellen`. Löschen und Mastery setzen geht über MCP nicht. Gib diese Werkzeuge nicht dem Agenten, der als `LLM_MODELL` eingetragen ist.

## REST

Alle Adressen beginnen mit `/api`. Anmeldung mit Cookie (`POST /anmelden {"password"}`) oder `Authorization: Bearer <APP_PASSWORT>`. Fehler kommen als `{"fehler": "…"}`.

| Adresse | Zweck |
|---|---|
| `GET, POST /profile` · `GET, PATCH, DELETE /profile/:id` | Profile, `rules` enthält Schwellen und Punkte. Löschen mit `?name=` bestätigen |
| `GET /profile/:id/heute` · `/lernstand` · `/export` | Tagesübersicht, Stand, vollständiger Export |
| `GET, POST /profile/:id/konzepte` · `GET, PATCH, DELETE /konzepte/:id` | Konzepte mit Notiz |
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

Felder der Aufgabentypen stehen in [`src/tasks.ts`](../src/tasks.ts), die der Eingaben in [`src/service.ts`](../src/service.ts) unter `Input`.
