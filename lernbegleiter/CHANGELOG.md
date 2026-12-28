# Changelog
## 0.5.2
- Tabs lassen sich am Computer per Ziehen umsortieren und in die andere Hälfte der geteilten Ansicht verschieben. Wird eine Hälfte leer, schließt sich die Teilung.
- „Ansicht teilen“ öffnet rechts ein verwandtes Konzept oder eine leere Hälfte, nicht mehr den Graph. Der nächste geöffnete Tab landet dort.
- Die geteilte Ansicht liegt bis 760 px Breite nebeneinander, darunter untereinander (bisher schon ab 1100 px).
## 0.5.1
- Behoben: Nach einem Tutor-Gespräch galt ein schon geübtes Konzept als nicht fällig, obwohl seine Aufgaben laut FSRS fällig waren. Der Tutor setzte den Termin noch nach SM-2.
- Lernpläne rechnet nur noch der Server. Bisher rechnete die Oberfläche einen eigenen Plan, der nach dem Laden umsprang. Beim Anlegen steht kurz „Der Plan wird berechnet“.
- Behoben: Hängte der Server einen neuen Plan an eine Schularbeit mit bestehendem Plan, zeigte die Oberfläche wieder das leere Formular.
- Intern: Gemeinsame Teile von Handy und Computer stehen in `oberflaeche/gemeinsam.jsx`.
## 0.5.0
- Wiederholung pro Aufgabe und Karte mit FSRS (`ts-fsrs`, Zielbehaltensquote 90 %, höchstens 365 Tage, leichte Streuung der Termine). Bisher galt ein Termin pro Konzept nach SM-2.
- Ein Konzept ist fällig, sobald seine früheste Aufgabe fällig ist. Die Mastery bleibt pro Konzept.
- „Heute fällig“ als Quiz oder Karten nimmt nur die fälligen Aufgaben, dazu neue bis zum Tageslimit (Lernregeln: „Neue Aufgaben pro Tag“, Vorgabe 20).
- Beim ersten Start werden alle bisherigen Antworten einmal in FSRS nachgespielt. Danach können sich Termine verschieben.
## 0.4.0
- Streak mit Wochen-Joker: Pro Woche (ab Montag) überbrückt ein Joker einen fehlenden Tag. Erst der zweite fehlende Tag bricht die Folge.
- Persönlicher Rekord bleibt nach einem Abriss sichtbar.
- Streak-Rangliste der ganzen Familie (Handy: „Heute“, Desktop: Fußzeile), `GET /rangliste` und MCP-Werkzeug `rangliste`.
## 0.3.0
- Aufgaben erstellen kann über Windmill laufen (`windmill_url`, `windmill_token`): Flow `f/lernbegleiter/aufgaben_erstellen` mit Erstellen → Prüfen (lösbar, richtig, eindeutig, Niveau) → Überarbeiten → Nachprüfen. Die App prüft das Ergebnis danach selbst und vermerkt, wie viele Aufgaben verworfen wurden.
- Ohne Windmill erstellt die App die Aufgaben wie bisher selbst.
## 0.2.2
- Tagesbudget gilt über alle Lernpläne eines Profils.
- Zusätzliches Auffrischen kurz vor dem Test bei langer Lücke.
- Plan für ein Fach übernimmt die nächste passende Prüfung.
- Keine Termine in der Vergangenheit (außer als erledigt).
- „Als Nächstes“ zeigt alle Fächer.
- Prüfmeldungen auf Deutsch; Hinweis und MCP-Werkzeug `voraussetzungen_setzen`.

## 0.2.1
- `llm_url`, `llm_token` und `mcp_token` sind jetzt wirklich optional. Vorher war `llm_url` leer vorbelegt, was Home Assistant als ungültige Adresse ablehnt.
- Home Assistant hält das Add-on während einer Sicherung kurz an, damit die Datenbank vollständig gesichert wird.
- Quiz und Karteikarten starten auch nach Zehntausenden Antworten schnell.
- Notizen und Termine lassen sich wieder ändern, wenn ein verknüpftes Konzept gelöscht wurde.
- Die Oberfläche wird komprimiert übertragen. Falsche Einstellungen melden sich im Protokoll verständlich.
## 0.2.0
- Erstes Home-Assistant-Add-on (App-Stand 0.2.0).
