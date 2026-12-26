# Schritt 3: nur beanstandete Aufgaben überarbeiten. Ohne Beanstandung läuft nichts.
from f.lernbegleiter.llm import ask, data

def main(pruefung: dict, konzept: dict, niveau: str, formate: list):
    xs, bs = pruefung.get("aufgaben", []), pruefung.get("befund", [])
    bad = [b for b in bs if not b["ok"]]
    if not bad:
        return xs
    raw = ask(f"""Überarbeite diese Aufgaben für Kinder, Niveau "{niveau}", so dass das genannte Problem behoben ist. Behalte das Format jeder Aufgabe bei.
Formate:
""" + "\n".join(formate) + """
Antworte mit {"aufgaben":[{"i":0,"aufgabe":{…}}]}.
""" + data({"konzept": konzept.get("title"), "notizen": (konzept.get("body") or "")[:8000],
            "zu_ueberarbeiten": [{"i": b["i"], "aufgabe": xs[b["i"]], "problem": b["problem"]} for b in bad]}))
    fixed = {f.get("i"): f.get("aufgabe") for f in (raw.get("aufgaben", []) if isinstance(raw, dict) else []) if isinstance(f, dict) and isinstance(f.get("aufgabe"), dict)}
    return [fixed.get(i, x) for i, x in enumerate(xs)]
