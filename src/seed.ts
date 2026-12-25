import type { Service } from "./service.ts";
import { Input, TaskSchema } from "./service.ts";
import { addDays, weekday } from "./learn.ts";

/** Beispieldaten zum Ausprobieren, nur bei leerer Datenbank und BEISPIELDATEN=ja. */
export function seed(s: Service) {
  const p = s.createProfile(Input.profile.parse({ name: "Kind 1", goal: "Bio-Test schaffen" }));
  const add = (title: string, path: string, body: string, prereq: string[], tasks: unknown[]) => { const c = s.createConcept(p.id, Input.concept.parse({ title, path, body, prereq })); s.addTasks(c.id, tasks.map((t) => TaskSchema.parse(t)), "hand"); return c.id; };
  const chl = add("Chlorophyll", "Biologie/Photosynthese", "Chlorophyll ist der grüne Farbstoff im Blatt. Er fängt Licht ein.", [], [
    { t: "karte", front: "Chlorophyll", back: "Grüner Farbstoff im Blatt. Er fängt Licht ein." }, { t: "karte", front: "Welche Lichtfarben nutzt Chlorophyll?", back: "Vor allem Rot und Blau." },
    { t: "luecke", q: "Chlorophyll nimmt rotes und ____ Licht auf. Das ____ Licht wirft es zurück.", gaps: [["blaues", "blau"], ["grüne", "grün"]], why: "Was zurückgeworfen wird, sehen wir. Darum sind Blätter grün." },
    { t: "mc", q: "Warum werden viele Blätter im Herbst gelb?", right: "Das Chlorophyll wird abgebaut, andere Farbstoffe werden sichtbar.", wrong: ["Das Blatt nimmt gelbes Licht auf.", "Das Chlorophyll färbt sich gelb.", "Dem Blatt fehlt Sauerstoff."], why: "Die gelben Farbstoffe waren schon vorher da." }]);
  add("Lichtreaktion", "Biologie/Photosynthese", "Licht liefert die Energie, um Wasser zu spalten. Dabei entsteht Sauerstoff.", [chl], [
    { t: "karte", front: "Woher kommt der Sauerstoff bei der Photosynthese?", back: "Aus dem Wasser." }, { t: "karte", front: "Photolyse", back: "Spaltung von Wasser mithilfe von Lichtenergie." },
    { t: "luecke", q: "Bei der Lichtreaktion wird ____ gespalten. Dabei wird ____ frei.", gaps: [["Wasser", "H2O"], ["Sauerstoff", "O2"]], why: "Übrig bleibt Sauerstoff." },
    { t: "offen", q: "Was passiert bei der Lichtreaktion mit dem Wasser?", sol: "Es wird mit Lichtenergie gespalten, dabei wird Sauerstoff frei.", keys: [["gespalten", "spaltet", "zerlegt"], ["sauerstoff", "o2"]] }]);
  add("Brüche addieren", "Mathematik/Bruchrechnen", "Zuerst den gemeinsamen Nenner suchen, dann die Zähler addieren.", [], [
    { t: "karte", front: "Was brauchst du, bevor du Brüche addierst?", back: "Einen gemeinsamen Nenner." }, { t: "rechnen", q: "1/2 + 1/4", sol: "3/4", why: "1/2 ist 2/4." }, { t: "rechnen", q: "2/3 + 1/6", sol: "5/6", why: "2/3 ist 4/6." },
    { t: "reihe", q: "Bringe die Schritte in die richtige Reihenfolge.", steps: ["Gemeinsamen Nenner suchen", "Brüche erweitern", "Zähler addieren", "Ergebnis kürzen"] }]);
  let day = addDays(s.today(), 11); while (weekday(day) > 4) day = addDays(day, 1);
  const e = s.createEvent(p.id, Input.event.parse({ title: "Bio-Test Photosynthese", kind: "test", day, path: "Biologie/Photosynthese" }));
  s.createPlan(p.id, Input.plan.parse({ eventId: e.id }));
}
