import { randomUUID } from "node:crypto";
import { z } from "zod";
import { isDate, TIERS } from "./learn.ts";
import type { TaskType } from "./tasks.ts";

/** Der Chat links: Die KI schlägt Schritte vor, gespeichert wird erst nach einem Tipp auf den Knopf. */
const title = z.string().trim().min(1).max(120), day = z.string().refine(isDate), path = z.string().max(200).default("");
const EVENT_KINDS = ["schularbeit", "test", "hausuebung", "sonstiges"] as const;
const EXERCISES = ["mc", "luecke", "rechnen", "offen", "zuordnen", "reihe"] as const;
export const StepSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("aufgaben"), konzept: title, pfad: path, anzahl: z.number().int().min(1).max(12).default(5), typen: z.array(z.enum(EXERCISES)).default([]), wunsch: z.string().max(300).default("") }),
  z.object({ art: z.literal("karten"), konzept: title, pfad: path, karten: z.array(z.object({ vorne: z.string().trim().min(1).max(1000), hinten: z.string().trim().min(1).max(1000) })).min(1).max(20) }),
  z.object({ art: z.literal("thema"), pfad: z.string().trim().min(1).max(200), konzepte: z.array(z.object({ titel: title, notiz: z.string().max(3000).default(""), stufe: z.enum(["", ...TIERS]).catch(""), baut_auf: z.array(z.string().max(200)).max(8).catch([]) })).min(1).max(8) }),
  z.object({ art: z.literal("termin"), titel: title, typ: z.enum(EVENT_KINDS), tag: day, pfad: path, notiz: z.string().max(1000).default("") }),
  z.object({ art: z.literal("termin_aendern"), termin: z.string(), titel: title.optional(), tag: day.optional(), notiz: z.string().max(1000).optional(), erledigt: z.boolean().optional() }),
  z.object({ art: z.literal("termin_loeschen"), termin: z.string() }),
  z.object({ art: z.literal("lernplan"), termin: z.string().default(""), pfad: path, bis: day.optional(), minuten: z.number().int().min(5).max(240).optional() }),
  z.object({ art: z.literal("oeffnen"), ziel: z.enum(["quiz", "karten", "test", "tutor", "notiz", "kalender", "lernplan", "import"]), konzept: z.string().max(120).default(""), pfad: path, anzahl: z.number().int().min(1).max(20).default(8), minuten: z.number().int().min(0).max(60).default(0) }),
]);
type Raw = z.infer<typeof StepSchema>;

export type Suggestion = {
  id: string; kind: Raw["art"]; state: "offen" | "erledigt" | "verworfen";
  /** Überschrift, Einzelheiten und Beschriftung des Knopfs, fertig zum Anzeigen. */
  title: string; lines: string[]; button: string;
  /** Nur bei kind "oeffnen": Die Oberfläche öffnet das selbst, der Server speichert nichts. */
  open?: { target: string; cid: string | null; path: string; n: number; minutes: number };
};
type Stored = Suggestion & { raw: Raw; eventId?: string; after?: string; made?: string };
export type HelpMessage = { id: string; who: "u" | "t"; text: string; fotos?: number; dateien?: string[]; bild?: string; suggestions?: Suggestion[] };
export type StoredMessage = Omit<HelpMessage, "suggestions"> & { suggestions?: Stored[] };

export const publicMessages = (ms: StoredMessage[]): HelpMessage[] => ms.map((m) => ({ id: m.id, who: m.who, text: m.text, ...(m.fotos ? { fotos: m.fotos } : {}), ...(m.dateien ? { dateien: m.dateien } : {}), ...(m.suggestions ? { suggestions: m.suggestions.map(({ id, kind, state, title, lines, button, open }) => ({ id, kind, state, title, lines, button, ...(open ? { open } : {}) })) } : {}) }));

type World = { concepts: { id: string; title: string; path: string }[]; events: { id: string; title: string; day: string; path: string }[]; refs: Map<string, string> };
const KIND = { schularbeit: "Schularbeit", test: "Test", hausuebung: "Hausübung", sonstiges: "Termin" };
const TIER = { stamm: "Stamm", ast: "Ast", blatt: "Blatt" };
const TYPE: Record<TaskType, string> = { karte: "Karteikarten", mc: "Multiple Choice", luecke: "Lückentext", rechnen: "Rechnen", offen: "Offene Fragen", zuordnen: "Zuordnen", reihe: "Reihenfolge" };
const OPEN = { quiz: "Quiz starten", karten: "Karteikarten üben", test: "Test starten", tutor: "Mit dem Tutor lernen", notiz: "Notiz öffnen", kalender: "Kalender öffnen", lernplan: "Lernplan öffnen", import: "Fotos hochladen" };
const cleanPath = (p: string) => p.split("/").map((x) => x.trim()).filter(Boolean).join("/");
const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("de-AT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const findConcept = (cs: World["concepts"], t: string) => cs.find((c) => c.title.toLowerCase() === t.trim().toLowerCase());

/** Prüft die Vorschläge der KI und macht sie lesbar. Was nicht passt, fällt weg. */
export function prepare(raws: unknown[], w: World): { list: Stored[]; dropped: number } {
  const list: Stored[] = [];
  for (const x of raws.slice(0, 6)) {
    const p = StepSchema.safeParse(x); if (!p.success) continue;
    const r = p.data, base = { id: randomUUID(), kind: r.art, state: "offen" as const, raw: r };
    const where = (konzept: string, pfad: string) => { const c = findConcept(w.concepts, konzept); return c ? `Konzept: ${c.title}` : `Neues Konzept: ${konzept}, in „${cleanPath(pfad) || "Eingang"}“`; };
    // "neu" meint den Termin, der in derselben Antwort vorgeschlagen wird.
    const event = (ref: string) => { const id = w.refs.get(ref), e = w.events.find((y) => y.id === id); return e ? { eventId: e.id, name: e.title, day: e.day } : null; };
    if (r.art === "aufgaben") list.push({ ...base, title: r.anzahl === 1 ? "1 neue Aufgabe" : `${r.anzahl} neue Aufgaben`, lines: [where(r.konzept, r.pfad), r.typen.length ? `Art: ${r.typen.map((t) => TYPE[t]).join(", ")}` : "Art: gemischt", ...(r.wunsch ? [`Wunsch: ${r.wunsch}`] : [])], button: "Erstellen" });
    else if (r.art === "karten") list.push({ ...base, title: r.karten.length === 1 ? "1 Karteikarte" : `${r.karten.length} Karteikarten`, lines: [where(r.konzept, r.pfad), ...r.karten.map((k) => `${k.vorne} → ${k.hinten}`)], button: "Speichern" });
    else if (r.art === "thema") {
      const fresh = r.konzepte.filter((k, i) => !findConcept(w.concepts, k.titel) && r.konzepte.findIndex((y) => y.titel.toLowerCase() === k.titel.toLowerCase()) === i);
      if (fresh.length) list.push({ ...base, raw: { ...r, konzepte: fresh }, title: `Neues Thema: ${cleanPath(r.pfad).replace(/\//g, " / ")}`, lines: fresh.map((k) => k.titel + (k.stufe ? ` (${TIER[k.stufe]})` : "")), button: "Anlegen" });
    }
    else if (r.art === "termin") list.push({ ...base, title: `${KIND[r.typ]}: ${r.titel}`, lines: [nice(r.tag), ...(r.pfad ? [cleanPath(r.pfad).replace(/\//g, " / ")] : []), ...(r.notiz ? [r.notiz] : [])], button: "Eintragen" });
    else if (r.art === "termin_aendern" || r.art === "termin_loeschen") {
      const e = event(r.termin); if (!e) continue;
      if (r.art === "termin_loeschen") { list.push({ ...base, eventId: e.eventId, title: `Löschen: ${e.name}`, lines: [nice(e.day), "Ein Lernplan dazu verschwindet mit."], button: "Löschen" }); continue; }
      const lines = [r.titel && `Neuer Titel: ${r.titel}`, r.tag && `Neues Datum: ${nice(r.tag)}`, r.notiz !== undefined && `Notiz: ${r.notiz || "leer"}`, r.erledigt !== undefined && (r.erledigt ? "Als erledigt abhaken" : "Wieder offen")].filter((y): y is string => !!y);
      if (lines.length) list.push({ ...base, eventId: e.eventId, title: `Ändern: ${e.name}`, lines, button: "Ändern" });
    }
    else if (r.art === "lernplan") {
      const e = event(r.termin), before = r.termin === "neu" ? list.findLast((y) => y.kind === "termin") : undefined;
      if (!e && !before && !(r.pfad && r.bis)) continue;
      list.push({ ...base, ...(e ? { eventId: e.eventId } : {}), ...(before ? { after: before.id } : {}), title: `Lernplan: ${e?.name ?? (before?.raw.art === "termin" ? before.raw.titel : cleanPath(r.pfad).replace(/\//g, " / "))}`, lines: [r.bis ? `Bis ${nice(r.bis)}` : "Bis zum Tag vor dem Termin", ...(r.minuten ? [`${r.minuten} Minuten am Lerntag`] : [])], button: "Erstellen" });
    }
    else if (r.art === "oeffnen") {
      const c = findConcept(w.concepts, r.konzept), pfad = cleanPath(r.pfad), known = w.concepts.some((y) => y.path === pfad || y.path.startsWith(pfad + "/"));
      if (["tutor", "notiz"].includes(r.ziel) && !c) continue;
      if (["quiz", "karten", "test"].includes(r.ziel) && !c && !known) continue;
      list.push({ ...base, title: OPEN[r.ziel], lines: c ? [c.title] : pfad ? [pfad.replace(/\//g, " / ")] : [], button: "Öffnen", open: { target: r.ziel, cid: c?.id ?? null, path: pfad, n: r.anzahl, minutes: r.minuten } });
    }
  }
  return { list, dropped: raws.length - list.length };
}
