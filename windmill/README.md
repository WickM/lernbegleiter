# Windmill-Flows des Lernbegleiters

Quelltext der Skripte unter `f/lernbegleiter/` im Windmill-Workspace. Der Flow `f/lernbegleiter/aufgaben_erstellen`
verkettet: `erstellen` → `pruefen` → `ueberarbeiten` → `pruefen` (nachprüfen) → `ergebnis`.

Variablen in Windmill: `f/lernbegleiter/llm_url`, `f/lernbegleiter/llm_token` (geheim), `f/lernbegleiter/llm_modell`.
Die Aufgabenformate schickt die App mit, damit das Schema nur an einer Stelle lebt (`src/ai.ts`, `FORMATS`).
Prompt-Änderung: `PROMPT_VERSION` in `llm.py` hochzählen, sie landet im Protokoll jedes Auftrags.

## Regeln (Prompt-Version `aufgaben-2`)
Nach dem Testleitfaden aus dem Noah-Projekt (`brain/03_Projects/Noah/Testleitfaden_Kilo.md`), in `llm.py` (`BASIS`, `STRENG`, `regeln()`):
- **Für alle:** Mischung 40/40/20 von leicht nach schwer, keine Wiederholung mit neuen Zahlen, wechselnde Kontexte, höchstens drei Zeilen, nichts über der Schulstufe.
- **Streng** (Niveau mittel/fach oder ab 14): alle Fragetypen (Berechnung, Interpretation, Begründung, Modellierung, Vergleich, Fehlerdiagnose, Kombination), Rechenweg bei offenen Rechenaufgaben.
- **Kinder:** einfache Wörter, Beispiele in der Aufgabe, kein „Beispiel:“ davor.
- `pruefen` vergibt je Aufgabe eine `stufe` (1–3) und bewertet in `satz` den ganzen Satz. `ueberarbeiten` nutzt das, `ergebnis` sortiert nach Stufe und schreibt beides ins Protokoll.
