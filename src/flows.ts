/** Welcher Windmill-Flow welche Funktion übernimmt. Eine neue Funktion bekommt hier ihren Eintrag. */
import { readFileSync } from "node:fs";

export const DEFAULT_FLOWS = {
  aufgaben: "f/lernbegleiter/aufgaben_erstellen",
  lernkonzept: "f/lernbegleiter/lernkonzept_erstellen",
};
export type FlowPaths = Record<keyof typeof DEFAULT_FLOWS, string>;

/** Vorgaben, überschrieben durch die Datei. "" schaltet Windmill für diese Funktion ab. Fehlt die Datei, gelten die Vorgaben. */
export function loadFlows(file: string): FlowPaths {
  let text: string;
  try { text = readFileSync(file, "utf8"); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return { ...DEFAULT_FLOWS }; throw e; }
  let own: unknown; try { own = JSON.parse(text); } catch { throw new Error(`${file} ist kein gültiges JSON.`); }
  if (!own || typeof own !== "object" || Array.isArray(own)) throw new Error(`${file} muss ein Objekt sein, zum Beispiel {"lernkonzept":""}.`);
  for (const [k, v] of Object.entries(own)) {
    if (!Object.hasOwn(DEFAULT_FLOWS, k)) throw new Error(`${file}: „${k}“ gibt es nicht. Möglich sind ${Object.keys(DEFAULT_FLOWS).join(", ")}.`);
    if (typeof v !== "string" || (v && !/^[fu]\/[\w-]+\/[\w-]+$/.test(v))) throw new Error(`${file}: „${k}“ braucht den Pfad eines Flows in Windmill oder "".`);
  }
  return { ...DEFAULT_FLOWS, ...(own as Partial<FlowPaths>) };
}
