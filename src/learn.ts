/** Lernlogik ohne Datenbank: Datum, Status, Wiederholung (SM-2) und Lernplan. Hier rechnet nie die KI. */
export type Rules = { safe: number; master: number; gain: number; loss: number; newPerDay: number };
export const DEFAULT_RULES: Rules = { safe: 0.5, master: 0.85, gain: 0.1, loss: 0.05, newPerDay: 20 };
export type Memory = { mastery: number; ef: number; reps: number; interval: number; due: string | null; last_seen: string | null };
export type Step = { id: string; kind: "lernen" | "karten" | "quiz" | "test"; cid: string | null; min: number; day: string; done: boolean; moved?: boolean };

const round2 = (x: number) => Math.round(x * 100) / 100;
export const today = (tz: string, now = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: tz }).format(now);
const utc = (d: string) => Date.parse(d + "T00:00:00Z");
export const addDays = (d: string, n: number) => new Date(utc(d) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / 864e5);
/** Montag ist 0. */
export const weekday = (d: string) => (new Date(utc(d)).getUTCDay() + 6) % 7;
export const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(utc(d)) && addDays(d, 0) === d;

export const statusOf = (c: Memory, r: Rules) => (c.last_seen === null ? "neu" : c.mastery >= r.master ? "gemeistert" : c.mastery >= r.safe ? "sicher" : "unsicher");
export const isSafe = (c: Memory, r: Rules) => ["sicher", "gemeistert"].includes(statusOf(c, r));

/** SM-2: q von 0 bis 5. Unter 3 beginnt die Wiederholung von vorn. */
export function sm2(c: Memory, q: number, now: string): Pick<Memory, "ef" | "reps" | "interval" | "due"> {
  const ef = round2(Math.max(1.3, c.ef + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  if (q < 3) return { ef, reps: 0, interval: 1, due: addDays(now, 1) };
  // Eine zweite Übung am selben Tag verlängert den Abstand nicht.
  if (c.last_seen === now && c.reps > 0) return { ef: c.ef, reps: c.reps, interval: c.interval, due: c.due };
  const interval = c.reps === 0 ? 1 : c.reps === 1 ? 6 : Math.min(365, Math.round(c.interval * ef));
  return { ef, reps: c.reps + 1, interval, due: addDays(now, interval) };
}

/** Wendet eine bewertete Antwort an. Eine nicht gewusste Karte kostet keine Mastery. */
export function applyAnswer(c: Memory, a: { score: number; weight: number; q: number; card: boolean }, r: Rules, now: string): Memory {
  const delta = a.score ? r.gain * a.score * a.weight : a.card ? 0 : -r.loss;
  return { ...sm2(c, a.q, now), mastery: round2(Math.min(1, Math.max(0, c.mastery + delta))), last_seen: now };
}

/** Wissensbaum: Der Stamm trägt das Thema, Äste sind die großen Teile, Blätter die Einzelheiten. "" heißt noch nicht eingeordnet. */
export const TIERS = ["stamm", "ast", "blatt"] as const;
export type Tier = "" | (typeof TIERS)[number];
type Node = { id: string; prereq: string[]; tier?: Tier; path?: string };
const rank = (t?: Tier) => (t === "stamm" ? 0 : t === "blatt" ? 2 : 1);

export type PlanConcept = Memory & Node;
/** Voraussetzungen zuerst, dann je Ordner Stamm, Äste, Blätter, sonst in der gegebenen Reihenfolge. Zyklen werden toleriert. */
export function learningPath<T extends Node>(xs: T[]): T[] {
  const folders = [...new Set(xs.map((c) => c.path))];
  const cs = [...xs].sort((a, b) => folders.indexOf(a.path) - folders.indexOf(b.path) || rank(a.tier) - rank(b.tier));
  const byId = new Map(cs.map((c) => [c.id, c])), seen = new Set<string>(), out: T[] = [];
  const visit = (c: T) => { if (seen.has(c.id)) return; seen.add(c.id); c.prereq.forEach((p) => { const x = byId.get(p); if (x) visit(x); }); out.push(c); };
  cs.forEach(visit);
  return out;
}

/** Kommt man von a über Voraussetzungen zu b? */
const leadsTo = (needs: Map<string, string[]>, a: string, b: string) => {
  const seen = new Set<string>(), todo = [a];
  while (todo.length) { const x = todo.pop()!; if (x === b) return true; if (seen.has(x)) continue; seen.add(x); todo.push(...(needs.get(x) ?? [])); }
  return false;
};
/** Nimmt vorgeschlagene Voraussetzungen auf und lässt weg, was einen Kreis schließen würde. known: was schon gilt. */
export function addNeeds(items: { key: string; needs: string[] }[], known = new Map<string, string[]>()) {
  const g = new Map([...known].map(([k, v]) => [k, [...v]]));
  for (const x of items) for (const n of x.needs) if (!(g.get(x.key) ?? []).includes(n) && !leadsTo(g, n, x.key)) g.set(x.key, [...(g.get(x.key) ?? []), n]);
  return g;
}

/** Was vor einem Konzept noch sitzen sollte: seine Voraussetzungen und der Stamm, bei Blättern ohne Voraussetzung auch die Äste.
 *  Das ist eine Empfehlung, gesperrt wird nichts. free: Konzepte, die wegen einer nahen Prüfung nicht warten. */
export function waitsFor(cs: (Memory & Node)[], r: Rules, free = new Set<string>()): Map<string, string[]> {
  const by = new Map(cs.map((c) => [c.id, c])), own = new Map(cs.map((c) => [c.id, c.prereq.filter((x) => by.has(x))]));
  const above = (c: Node, tier: Tier) => cs.filter((x) => x.tier === tier && (x.path === c.path || (c.path ?? "").startsWith(x.path + "/"))).map((x) => x.id);
  // Erst die Kanten zum Stamm, dann die zu den Ästen. addNeeds lässt weg, was einen Kreis schließt, sonst käme keins davon je dran.
  const needs = addNeeds([...cs.filter((c) => c.tier === "ast" || c.tier === "blatt").map((c) => ({ key: c.id, needs: above(c, "stamm") })),
    ...cs.filter((c) => c.tier === "blatt" && !own.get(c.id)!.length).map((c) => ({ key: c.id, needs: above(c, "ast") }))], own);
  return new Map(cs.map((c) => [c.id, free.has(c.id) || isSafe(c, r) ? [] : needs.get(c.id)!.filter((x) => !isSafe(by.get(x)!, r) && !leadsTo(own, x, c.id))]));
}

/** Verteilt Lernen, Karten, Quiz und Test auf die Lerntage. Einen Test am Ende gibt es nur vor einer Prüfung (exam). busy: Minuten, die andere Pläne schon belegen. cap: Tagesbudget des Profils über alle Pläne. */
export function buildPlan(cs: PlanConcept[], o: { start: string; end: string; minutes: number; days: boolean[]; busy?: Record<string, number>; cap?: number; fixed?: Step[]; exam?: boolean; rules: Rules; newId: () => string }) {
  const n = daysBetween(o.start, o.end);
  const learn = Array.from({ length: Math.max(0, n + 1) }, (_, i) => addDays(o.start, i)).filter((d) => o.days[weekday(d)]);
  const items: Step[] = []; let missing = 0;
  if (!learn.length) return { items, missing: cs.length };
  const exam = o.exam ?? true, testDay = learn[learn.length - 1]!, before = exam && learn.length > 1 ? learn.slice(0, -1) : learn;
  const free: Record<string, number> = Object.fromEntries(learn.map((d) => [d, Math.max(0, Math.min(o.minutes, (o.cap ?? o.minutes) - (o.busy?.[d] ?? 0)))]));
  const testMin = exam ? Math.min(o.minutes, 15) : 0;
  free[testDay]! -= testMin;
  // Erledigte und selbst verschobene Schritte bleiben, wo sie sind. Sie belegen Zeit, und was auf sie folgt, rechnet ab ihrem Tag.
  const fixed = [...(o.fixed ?? [])];
  fixed.forEach((s) => { if (s.kind !== "test" && s.day in free) free[s.day]! -= s.min; });
  const put = (kind: Step["kind"], cid: string, min: number, from: string, optional = false) => {
    const i = fixed.findIndex((s) => s.kind === kind && s.cid === cid);
    if (i >= 0) return fixed.splice(i, 1)[0]!.day;
    const d = before.find((x) => x >= from && free[x]! >= min);
    if (!d) { if (!optional) missing++; return null; }
    free[d]! -= min; items.push({ id: o.newId(), kind, cid, min, day: d, done: false }); return d;
  };
  let from = o.start;
  for (const c of learningPath(cs)) {
    if (isSafe(c, o.rules)) {
      const latest = addDays(testDay, -1), due = c.due ?? o.start;
      put("karten", c.id, 5, [due < latest ? due : latest, o.start].sort()[1]!);
      continue;
    }
    const d = put("lernen", c.id, 10, from); if (!d) continue;
    if (!o.fixed?.some((s) => s.kind === "lernen" && s.cid === c.id)) from = d; // ein verschobener Schritt zieht die anderen Konzepte nicht mit
    const k = put("karten", c.id, 5, addDays(d, 1)); if (k) put("quiz", c.id, 5, addDays(k, 2));
  }
  if (!exam) return { items: items.sort((a, b) => a.day.localeCompare(b.day)), missing };
  // Auffrischen: Wer vor dem Test länger als 4 Tage nicht dran war, bekommt in den letzten Tagen noch ein Quiz.
  const last = new Map<string, string>();
  [...(o.fixed ?? []), ...items].forEach((s) => { if (s.cid && (last.get(s.cid) ?? "") < s.day) last.set(s.cid, s.day); });
  const refresh = [addDays(testDay, -3), o.start].sort()[1]!;
  for (const [c, d] of last) if (daysBetween(d, testDay) > 4) put("quiz", c, 5, refresh > d ? refresh : addDays(d, 1), true);
  items.push({ id: o.newId(), kind: "test", cid: null, min: testMin, day: testDay, done: false });
  return { items: items.sort((a, b) => a.day.localeCompare(b.day)), missing };
}

export type Streak = { current: number; best: number; joker: boolean };
/** Tage in Folge mit Übung. Pro Woche (ab Montag) überbrückt ein Joker einen fehlenden Tag, er zählt aber nicht als Lerntag.
 *  Heute zählt mit, ein noch leerer heutiger Tag bricht die Folge nicht. joker: ob der Joker dieser Woche noch frei ist. */
export function streakOf(days: Iterable<string>, now: string): Streak {
  const ds = new Set([...days].filter((d) => d <= now)), first = [...ds].sort()[0];
  const used = new Set<string>(), week = (d: string) => addDays(d, -weekday(d));
  let current = 0, best = 0;
  if (first) for (let d = first; d <= now; d = addDays(d, 1)) {
    if (ds.has(d)) best = Math.max(best, ++current);
    else if (d === now) break;
    else if (current > 0 && !used.has(week(d))) used.add(week(d));
    else current = 0;
  }
  return { current, best, joker: !used.has(week(now)) };
}
