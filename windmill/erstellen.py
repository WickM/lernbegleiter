# Schritt 1: Aufgaben zum Konzept erstellen. Die Formate kommen von der App, die Prüfung des Formats auch.
from f.lernbegleiter.llm import ask, data, regeln

def main(konzept: dict, niveau: str, formate: list, n: int = 8, vorhanden: list = [], wunsch: str = ""):
    raw = ask(f"""Erstelle {n} Aufgaben auf Deutsch zum Konzept, gemischt aus diesen Formaten, Niveau "{niveau}".
{"Richte dich nach dem Wunsch, soweit er zum Konzept passt. " if wunsch else ""}Frage nur, was fachlich gesichert ist und in den Notizen vorkommt.
Regeln für den ganzen Satz:
{regeln(niveau)}
Formate:
""" + "\n".join(formate) + """
Antworte mit {"aufgaben":[…]}, sortiert von leicht nach schwer.
""" + data({"konzept": konzept.get("title"), "notizen": (konzept.get("body") or "")[:8000], "quelle": konzept.get("source", ""),
            "schon_vorhanden": vorhanden[:60], **({"wunsch": wunsch} if wunsch else {})}))
    xs = raw.get("aufgaben", []) if isinstance(raw, dict) else []
    return [x for x in xs if isinstance(x, dict)][: n * 2]
