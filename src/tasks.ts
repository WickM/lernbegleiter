import { z } from "zod";

/** Aufgabentypen. Karteikarten liegen im selben Pool. Lösungen stehen nur hier und nie in publicTask. */
const s = z.string().trim().min(1).max(1000);
const why = z.string().max(1000).default("");
export const TaskSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("karte"), front: s, back: s }),
  z.object({ t: z.literal("mc"), q: s, right: s, wrong: z.array(s).min(1).max(5), why }),
  z.object({ t: z.literal("luecke"), q: s, gaps: z.array(z.array(s).min(1)).min(1).max(8), why }),
  z.object({ t: z.literal("rechnen"), q: s, sol: s, why }),
  z.object({ t: z.literal("offen"), q: s, sol: s, keys: z.array(z.array(s).min(1)).min(1).max(8), why }),
  z.object({ t: z.literal("zuordnen"), q: s, pairs: z.array(z.tuple([s, s])).min(2).max(8), why }),
  z.object({ t: z.literal("reihe"), q: s, steps: z.array(s).min(2).max(8), why }),
]).superRefine((x, ctx) => {
  const bad = (message: string) => ctx.addIssue({ code: "custom", message });
  const unique = (xs: string[]) => new Set(xs.map(normalize)).size === xs.length;
  if (x.t === "mc" && !unique([x.right, ...x.wrong])) bad("Antwortmöglichkeiten müssen verschieden sein.");
  if (x.t === "luecke" && x.q.split("____").length - 1 !== x.gaps.length) bad("Zahl der Lücken (____) und Lösungen passt nicht zusammen.");
  if (x.t === "zuordnen" && (!unique(x.pairs.map((p) => p[0])) || !unique(x.pairs.map((p) => p[1])))) bad("Paare müssen eindeutig sein.");
  if (x.t === "reihe" && !unique(x.steps)) bad("Schritte müssen verschieden sein.");
});
export type Task = z.infer<typeof TaskSchema>;
export type TaskType = Task["t"];
export const TYPES: TaskType[] = ["karte", "mc", "luecke", "rechnen", "offen", "zuordnen", "reihe"];
/** Freies Erinnern zählt mehr als Wiedererkennen. */
export const WEIGHT: Record<TaskType, number> = { offen: 1, rechnen: 0.7, luecke: 0.7, zuordnen: 0.7, reihe: 0.7, mc: 0.4, karte: 0.4 };
export const RATINGS = ["nochmal", "schwer", "gut", "leicht"] as const;

export const normalize = (x: string) => x.toLowerCase().replace(/₂/g, "2").replace(/[.!?;:"„“]+$/g, "").replace(/\s+/g, " ").trim();

const distance = (a: string, b: string) => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
};
/** Tippfehler sind bei längeren Wörtern erlaubt, bei Zahlen und Formeln nie. */
export const sameWord = (given: string, wanted: string) => {
  const a = normalize(given), b = normalize(wanted);
  if (a === b) return true;
  if (/\d/.test(a + b) || b.length < 5 || a.length > 60) return false;
  return distance(a, b) <= (b.length >= 9 ? 2 : 1);
};

/** Liest 0,75, 3/4 und 1 1/2. Liefert null, wenn es keine Zahl ist. */
export const parseNumber = (x: string): number | null => {
  const t = x.trim().replace(/−/g, "-").replace(",", ".");
  const m = t.match(/^(-)?(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
  if (m) return Number(m[4]) === 0 ? null : (m[1] ? -1 : 1) * (Number(m[2] ?? 0) + Number(m[3]) / Number(m[4]));
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};

const partial = (ok: number, n: number) => (ok === n ? 1 : ok ? 0.5 : 0);
const words = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Bewertet ohne KI. Ergebnis 0, 0,5 oder 1. */
export function gradeTask(x: Task, v: unknown): number {
  const one = typeof v === "string" ? v : "";
  switch (x.t) {
    case "karte": return ({ nochmal: 0, schwer: 0.5, gut: 1, leicht: 1 } as Record<string, number>)[one] ?? 0;
    case "mc": return normalize(one) === normalize(x.right) ? 1 : 0;
    case "luecke": return partial(x.gaps.filter((ok, i) => ok.some((w) => sameWord(words(v)[i] ?? "", w))).length, x.gaps.length);
    case "rechnen": {
      const a = parseNumber(one), b = parseNumber(x.sol);
      return a !== null && b !== null ? (Math.abs(a - b) < 1e-9 ? 1 : 0) : normalize(one) !== "" && normalize(one) === normalize(x.sol) ? 1 : 0;
    }
    case "offen": return partial(x.keys.filter((alt) => alt.some((k) => normalize(one).includes(normalize(k)))).length, x.keys.length);
    case "zuordnen": return partial(x.pairs.filter((p, i) => words(v)[i] === p[1]).length, x.pairs.length);
    case "reihe": return partial(x.steps.filter((p, i) => words(v)[i] === p).length, x.steps.length);
  }
}

/** Mischt je Aufgabe immer gleich, damit die Reihenfolge beim Neuladen bleibt. */
const shuffled = (xs: string[], seed: string) => {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((h / 2 ** 32) * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  if (out.length > 1 && out.every((x, i) => x === xs[i])) out.push(out.shift()!);
  return out;
};

/** Was die App vor der Antwort sehen darf. Nur Karteikarten enthalten ihre Rückseite. */
export function publicTask(id: string, cid: string, x: Task) {
  const base = { id, cid, t: x.t };
  switch (x.t) {
    case "karte": return { ...base, front: x.front, back: x.back };
    case "mc": return { ...base, q: x.q, opts: shuffled([x.right, ...x.wrong], id) };
    case "zuordnen": return { ...base, q: x.q, left: x.pairs.map((p) => p[0]), right: shuffled(x.pairs.map((p) => p[1]), id) };
    case "reihe": return { ...base, q: x.q, steps: shuffled(x.steps, id) };
    case "luecke": return { ...base, q: x.q, gaps: x.gaps.length };
    default: return { ...base, q: x.q };
  }
}
export const solutionOf = (x: Task): string | string[] => {
  switch (x.t) {
    case "karte": return x.back;
    case "mc": return x.right;
    case "luecke": return x.gaps.map((g) => g[0]!);
    case "zuordnen": return x.pairs.map((p) => p[1]);
    case "reihe": return x.steps;
    default: return x.sol;
  }
};
export const questionOf = (x: Task) => (x.t === "karte" ? x.front : x.q);
