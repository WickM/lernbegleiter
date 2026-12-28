# Schritt 5: nur bestandene Aufgaben zurückgeben, dazu das Protokoll. Die App prüft danach noch das Format.
from f.lernbegleiter.llm import PROMPT_VERSION, model

def main(erste: dict, zweite: dict, n: int):
    # Von leicht nach schwer, die Stufe kommt aus der Nachprüfung. sorted ist stabil, gleiche Stufen behalten ihre Reihenfolge.
    ok = [x for x, b in sorted(((x, b) for x, b in zip(zweite["aufgaben"], zweite["befund"]) if b["ok"]), key=lambda xb: xb[1].get("stufe", 2))][:n]
    weg = [{"aufgabe": x, "problem": b["problem"]} for x, b in zip(zweite["aufgaben"], zweite["befund"]) if not b["ok"]]
    return {"aufgaben": ok, "verworfen": weg,
            "protokoll": {"prompt_version": PROMPT_VERSION, "modell": model(),
                          "runde1_beanstandet": sum(not b["ok"] for b in erste["befund"]),
                          "runde2_beanstandet": len(weg), "stufen": sorted(b.get("stufe", 2) for b in zweite["befund"] if b["ok"])[:n],
                          "satz_runde1": erste.get("satz", ""), "satz_runde2": zweite.get("satz", "")}}
