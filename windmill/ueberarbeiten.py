# Schritt 3: beanstandete Aufgaben überarbeiten. Ohne Beanstandung (Aufgabe oder Satz) läuft nichts.
from f.lernbegleiter.llm import ask, data, regeln

def main(pruefung: dict, konzept: dict, niveau: str, formate: list):
    xs, bs, satz = pruefung.get("aufgaben", []), pruefung.get("befund", []), pruefung.get("satz", "")
    bad = [b for b in bs if not b["ok"]]
    if not bad:
        return xs
    raw = ask(f"""Überarbeite diese Aufgaben, Niveau "{niveau}", so dass das genannte Problem behoben ist. Behalte das Format jeder Aufgabe bei.
{"Nutze die Überarbeitung auch, um diese Lücke im ganzen Satz zu schließen, soweit es passt: " + satz if satz else ""}
Regeln für den Satz:
{regeln(niveau)}
Formate:
""" + "\n".join(formate) + """
Antworte mit {"aufgaben":[{"i":0,"aufgabe":{…}}]}.
""" + data({"konzept": konzept.get("title"), "notizen": (konzept.get("body") or "")[:8000],
            "bestandene": [x for x, b in zip(xs, bs) if b["ok"]],
            "zu_ueberarbeiten": [{"i": b["i"], "aufgabe": xs[b["i"]], "problem": b["problem"]} for b in bad]}))
    fixed = {f.get("i"): f.get("aufgabe") for f in (raw.get("aufgaben", []) if isinstance(raw, dict) else []) if isinstance(f, dict) and isinstance(f.get("aufgabe"), dict)}
    return [fixed.get(i, x) for i, x in enumerate(xs)]
