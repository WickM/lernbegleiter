# Windmill-Flows des Lernbegleiters

Quelltext der Skripte unter `f/lernbegleiter/` im Windmill-Workspace. Der Flow `f/lernbegleiter/aufgaben_erstellen`
verkettet: `erstellen` → `pruefen` → `ueberarbeiten` → `pruefen` (nachprüfen) → `ergebnis`.

Variablen in Windmill: `f/lernbegleiter/llm_url`, `f/lernbegleiter/llm_token` (geheim), `f/lernbegleiter/llm_modell`.
Die Aufgabenformate schickt die App mit, damit das Schema nur an einer Stelle lebt (`src/ai.ts`, `FORMATS`).
Prompt-Änderung: `PROMPT_VERSION` in `llm.py` hochzählen, sie landet im Protokoll jedes Auftrags.
