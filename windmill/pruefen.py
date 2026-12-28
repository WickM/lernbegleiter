# Schritt 2 und 4: unabhängige Prüfung jeder Aufgabe. Wird zweimal im Flow verwendet (vor und nach dem Überarbeiten).
from f.lernbegleiter.llm import ask, data, regeln

KRITERIEN = """- loesbar: Die Aufgabe ist mit den Notizen lösbar, ohne Stoff, der darin fehlt.
- richtig: Die hinterlegte Lösung ist fachlich korrekt und die einzige richtige. Musterantworten zu Rechnungen enthalten den Weg, wo er verlangt ist.
- eindeutig: Die Frage ist klar formuliert, die lernende Person versteht, was verlangt ist. Höchstens drei Zeilen.
- niveau: Die Schwierigkeit passt zum Niveau und zur Schulstufe, nicht zu leicht, nicht zu schwer.
- neu: Die Aufgabe wiederholt keine vorhandene und keine andere im Satz, auch nicht mit anderen Zahlen."""

def stufe(x) -> int:
    try:
        return min(3, max(1, int(x)))
    except (TypeError, ValueError):
        return 2

def main(aufgaben: list, konzept: dict, niveau: str, vorhanden: list = []):
    if not aufgaben:
        return {"aufgaben": [], "befund": [], "satz": ""}
    raw = ask(f"""Du prüfst Aufgaben, Niveau "{niveau}". Prüfe jede Aufgabe streng nach diesen Kriterien:
{KRITERIEN}
Rechne oder löse jede Aufgabe zuerst selbst, bevor du urteilst.
Prüfe danach den ganzen Satz gegen diese Regeln und beschreibe in "satz" knapp, was fehlt (leer, wenn alles passt). Einzelne Aufgaben fallen nur durch, wenn sie selbst ein Kriterium verletzen, nicht wegen des Satzes:
{regeln(niveau)}
Antworte mit {{"befund":[{{"i":0,"ok":true,"problem":"","stufe":1}}],"satz":""}}, ein Eintrag pro Aufgabe, i ist die Position. stufe ist 1 (Grundlage), 2 (mittel) oder 3 (anspruchsvoll). Bei ok=false nenne das Problem in einem kurzen Satz.
""" + data({"konzept": konzept.get("title"), "notizen": (konzept.get("body") or "")[:8000], "schon_vorhanden": vorhanden[:60], "aufgaben": aufgaben}))
    by = {b.get("i"): b for b in (raw.get("befund", []) if isinstance(raw, dict) else []) if isinstance(b, dict)}
    # Fehlt ein Urteil, gilt die Aufgabe als nicht bestanden.
    befund = [{"i": i, "ok": bool(by.get(i, {}).get("ok")), "problem": str(by.get(i, {}).get("problem") or ("" if by.get(i, {}).get("ok") else "kein Urteil"))[:300], "stufe": stufe(by.get(i, {}).get("stufe"))} for i in range(len(aufgaben))]
    satz = str(raw.get("satz") or "")[:500] if isinstance(raw, dict) else ""
    return {"aufgaben": aufgaben, "befund": befund, "satz": satz}
