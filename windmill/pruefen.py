# Schritt 2 und 4: unabhängige Prüfung jeder Aufgabe. Wird zweimal im Flow verwendet (vor und nach dem Überarbeiten).
from f.lernbegleiter.llm import ask, data

KRITERIEN = """- loesbar: Die Aufgabe ist mit den Notizen lösbar, ohne Stoff, der darin fehlt.
- richtig: Die hinterlegte Lösung ist fachlich korrekt und die einzige richtige.
- eindeutig: Die Frage ist klar formuliert, ein Kind versteht, was verlangt ist.
- niveau: Die Schwierigkeit passt zum Niveau, nicht zu leicht, nicht zu schwer."""

def main(aufgaben: list, konzept: dict, niveau: str):
    if not aufgaben:
        return {"aufgaben": [], "befund": []}
    raw = ask(f"""Du prüfst Aufgaben für Kinder, Niveau "{niveau}". Prüfe jede Aufgabe streng nach diesen Kriterien:
{KRITERIEN}
Rechne oder löse jede Aufgabe zuerst selbst, bevor du urteilst.
Antworte mit {{"befund":[{{"i":0,"ok":true,"problem":""}}]}}, ein Eintrag pro Aufgabe, i ist die Position. Bei ok=false nenne das Problem in einem kurzen Satz.
""" + data({"konzept": konzept.get("title"), "notizen": (konzept.get("body") or "")[:8000], "aufgaben": aufgaben}))
    by = {b.get("i"): b for b in (raw.get("befund", []) if isinstance(raw, dict) else []) if isinstance(b, dict)}
    # Fehlt ein Urteil, gilt die Aufgabe als nicht bestanden.
    befund = [{"i": i, "ok": bool(by.get(i, {}).get("ok")), "problem": str(by.get(i, {}).get("problem") or ("" if by.get(i, {}).get("ok") else "kein Urteil"))[:300]} for i in range(len(aufgaben))]
    return {"aufgaben": aufgaben, "befund": befund}
