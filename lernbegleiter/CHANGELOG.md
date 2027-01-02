# Changelog
## 0.7.0
- **Lernen, wie du willst:** Im Tutor-Chat sagen, wie gelernt werden soll, zum Beispiel „Ich habe diese Seiten gelernt, prüf mich ab“. Der Tutor übernimmt den Stoff in die Notiz und fragt nur daraus. Ohne Wunsch bleibt die Hilfe-Leiter.
- **Verschobene Schritte bleiben:** Beim Neuberechnen eines Lernplans behält ein verschobener Schritt seinen Tag, die Folgeschritte richten sich danach.
- **Mehr Lernzeit:** Unter „Andere“ lässt sich die Zeit am Tag frei wählen, ab 5 Minuten. Die im Plan gewählte Zeit gilt jetzt auch, wenn sie über dem Profilwert liegt.
- **Stoff eines Termins:** Konzepte und ganze Themen aus allen Fächern lassen sich auch nachträglich zuordnen. Ein Lernplan zum Termin wird neu gerechnet.
- **Seitenleisten:** Am Computer links und rechts mit der Maus in der Breite ziehbar, Doppelklick setzt zurück.
- Behoben: Ein neues Datum unter „Plan ändern“ wurde bei einem Plan mit Termin still verworfen. Jetzt verschiebt es den Termin, auch im Kalender.
- **Dateien im Chat:** Im Lern-Chat mit dem Tutor und beim Assistenten lassen sich Bilder, PDF und Word (.docx) hochladen, am Handy und am Computer. Bis zu acht Bilder oder PDF-Seiten auf einmal. Die Dateien werden nicht gespeichert, das Gespräch merkt sich, was darin stand.
## 0.6.3
- **Windmill-Flows:** Eine Tabelle ordnet jeder Funktion ihren Flow zu, Vorgaben sind eingebaut. Abweichungen stehen in `flows.json` im Konfigurationsordner des Add-ons. Die Option `lernkonzept_flow` entfällt.
- Achtung: Mit `windmill_url` gehen jetzt auch neue Themen an Windmill. Abschalten mit `{"lernkonzept": ""}`.
## 0.6.2
- **Notiz:** Die geprüfte Lektion steht jetzt in der Notiz (Erklärung, Beispiel, Merksatz). Ältere Lektionen werden beim nächsten Öffnen übernommen.
- **Mehr Tiefe:** Die Lektion erklärt auch, wie etwas funktioniert.
- **Strengere Bewertung:** Nachsprechen und Ein-Wort-Antworten wie „hier“ zählen nicht mehr als richtig. Die Verbindung steht in der Notiz, gibt aber keine Mastery. Dafür zählt die Anwendung auf einen neuen Fall doppelt.
- **Bessere Fragen:** Der Tutor fragt nach Wie und Warum und neuen Fällen, nicht nach Wortlaut, offensichtlicher Auswahl oder schon Gesagtem.
- **Weiterlernen:** Wer im Gespräch weiterlernen will, bekommt neuen Stoff statt derselben Frage.
- **Eigene Erklärung:** In die Notiz kommen nur inhaltliche Antworten.
- Behoben: „Wo machen wir weiter?“ bietet ein anderes Thema erst an, wenn das aktuelle durchgearbeitet ist.
## 0.6.1
- **Protokoll:** Jede Änderung über App oder MCP und jeder Fehler steht jetzt mit Methode, Pfad, Status, Dauer und Fehlertext im Add-on-Protokoll, ohne Inhalte. Abgebrochene Anfragen werden gemeldet.
- **Lernkonzepte nachvollziehbar:** Das Protokoll meldet, wann ein Lernkonzept fertig ist und wie viele Konzepte beim Bestätigen wirklich im Ordner liegen. Liegt dort keines, steht eine Warnung im Protokoll.
## 0.6.0
Lernen steht im Mittelpunkt, Quiz und Test treten zurück.
- **Lern-Chat in der Mitte:** Ein Konzept öffnet sich im Hauptbereich im Lern-Chat, die Notiz liegt einen Klick daneben. „Bring es mir bei“ zeigt die Lektion direkt im Gespräch. Am Computer stehen rechts Lernstand, Voraussetzungen und die zugeklappte Notiz, am Handy sind es die Reiter „Lernen“, „Notiz“ und „Mehr“.
- **Neues Thema lernen:** Thema, Ziel und Vorwissen angeben. Der Lernagent in OpenClaw (`lernagent_modell`) oder ein Windmill-Flow (`lernkonzept_flow`) erstellt im Hintergrund ein Lernkonzept mit Quellen, ohne beide die KI ohne Recherche. Es ist ein Wissensbaum: Stamm (Grundidee), Äste (große Teile), Blätter (Einzelheiten). Jeder Vorschlag lässt sich vor dem Anlegen ändern. Ohne KI bleibt der feste Weg in vier Schritten.
- **Plan über mehrere Sitzungen:** Die Themen-Übersicht zeigt Ziel, nächste Sitzungen und Quellen.
- **Rückfragen jederzeit:** Der Tutor beantwortet sie ohne Punktabzug und führt dann zur offenen Frage zurück. Am Ende fragt die App, wo es weitergeht, stellt auf Wunsch Verständnisfragen zum Konzept oder zum ganzen Thema und bleibt für Fragen offen.
- **Lektion je Konzept:** anknüpfen, Idee, Beispiel, Merksatz. Die KI schreibt sie und prüft sie in einem zweiten Durchlauf. Danach fragt der Tutor nach einem neuen Fall und hilft mit der Hilfe-Leiter.
- **Verknüpfen:** Nach der eigenen Erklärung fragt der Tutor, woran das erinnert. Die Antwort steht als Verbindung in der Notiz, wenn möglich mit Link.
- **Lernweg** als Startseite: Er zeigt, was als Nächstes dran ist. Äste und Blätter warten, bis der Stamm „sicher“ ist (Schwelle aus den Lernregeln). Gesperrt ist nichts, und vor einer Prüfung in den nächsten sieben Tagen wartet ihr Stoff nicht.
- Material importieren: Die KI schlägt Stufe und Voraussetzungen vor. Vorhandene Themen ordnet „Thema ordnen“ in der Themen-Übersicht.
- Punkte im Tutor: Die gelungene eigene Erklärung zählt doppelt, die Verbindung einfach. Lektion und Gespräch ohne Hilfe ergeben mit den Vorgaben 0,50 und damit „sicher“.
- Wer im Tutor kein Vorwissen hat, bekommt zuerst eine kurze Erklärung.
- Lerneinheit: Aufwärmen und Kurzquiz sind freiwillig. Lernpläne ohne Schularbeit oder Test enden ohne Abschlusstest.
- MCP: neue Werkzeuge `lernkonzept_auftraege`, `lernkonzept_ablegen` und `stufe_setzen`, `konzept_anlegen` nimmt `stufe` an, `heute` nennt unter `next` den Lernweg.
## 0.5.6
- Quiz: Die Anzahl der Aufgaben ist beim Start wählbar (6, 10, 15, 20). Bisher fest 6, beim Quiz über fällige Aufgaben 10. Gibt es weniger Aufgaben, sagt das Quiz das.
## 0.5.5
- Profil: neue Felder **Schulart** (Volksschule, Mittelschule, AHS, BHS, andere) und **Schulstufe** (1–13) im Profil-Dialog. Die Auswahl zeigt die Klasse dazu, etwa „11. Schulstufe (7. Klasse)“ bei AHS.
- Die KI bekommt Schulart und Schulstufe mit und richtet Stoff und Schwierigkeit am österreichischen Lehrplan dieser Stufe aus. Ohne Angabe bleibt alles wie bisher.
- MCP: `profil_anlegen` nimmt `schulart` und `schulstufe` an, `profile_auflisten` zeigt sie, neues Werkzeug `schulstufe_setzen` für bestehende Profile.
## 0.5.4
- MCP: neues Werkzeug `profil_anlegen` (Name, Altersstufe, optional Niveau, Ziel, Minuten). Das Niveau folgt aus dem Alter wie in der App. `profile_auflisten` zeigt jetzt auch das Alter.
## 0.5.3
- Behoben: Bei `aufgaben_freigeben: true` verschwanden KI- und MCP-Aufgaben still, weil die App Entwürfe nirgends zeigte. Beim Konzept steht jetzt „N neue Aufgaben warten auf Freigabe“ mit Knopf „Freigeben“ (`POST /api/konzepte/:id/entwuerfe/freigeben`).
- MCP: `aufgaben_hinzufuegen` meldet den Status (`aktiv`/`entwurf`) samt Hinweis, `konzept_lesen` zählt die Entwürfe (`entwuerfe`).
- Die KI bekommt neben dem Niveau das Alter des Profils („unter 10“ … „18 oder älter“). Für Kinder unter 10 erklärt sie zuerst mit einem Beispiel und fragt dann.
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
