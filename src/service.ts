import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { FORMATS, TopicPlan, type Ai, type Lesson, type Source, type TopicOrder } from "./ai.ts";
import type { Workflows } from "./workflows.ts";
import { addToSection, move, setSection, startAfterLesson, startChat, type Chat, type Message } from "./tutor.ts";
import { findConcept, prepare, publicMessages, type StoredMessage } from "./assistent.ts";
import { tx } from "./db.ts";
import { addDays, addNeeds, applyAnswer, streakOf, sm2, buildPlan, DEFAULT_RULES, isDate, isSafe, learningPath, statusOf, TIERS, today, waitsFor, type Memory, type Rules, type Step, type Tier } from "./learn.ts";
import { DEFAULT_FLOWS, type FlowPaths } from "./flows.ts";
// Fehlermeldungen der Prüfung auf Deutsch, wie der Rest der App.
z.config(z.locales.de());
import { gradeOf, parseCard, review } from "./srs.ts";
import { gradeTask, publicTask, questionOf, RATINGS, solutionOf, TaskSchema, TYPES, WEIGHT, type Task, type TaskType } from "./tasks.ts";

/** Alle Abläufe der App. REST und MCP rufen dieselben Funktionen auf. */
export class AppError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
const missing = (what: string) => new AppError(404, `${what} nicht gefunden.`);

const name = z.string().trim().min(1).max(120);
const day = z.string().refine(isDate, "Datum bitte als JJJJ-MM-TT.");
const path = z.string().trim().max(200).transform((p) => p.split("/").map((x) => x.trim()).filter(Boolean).join("/"));
const ids = z.array(z.string().max(120)).max(200);
const level = z.enum(["einfach", "mittel", "fach"]);
const id = z.uuid().optional();
const tier = z.enum(["", ...TIERS]);
const days = z.array(z.boolean()).length(7).refine((d) => d.some(Boolean), "Mindestens ein Lerntag.");
const types = z.array(z.enum(TYPES as [TaskType, ...TaskType[]])).min(1);
const RulesSchema = z.object({ safe: z.number().min(0.05).max(0.95), master: z.number().max(1), gain: z.number().min(0.01).max(0.5), loss: z.number().min(0).max(0.5), newPerDay: z.number().int().min(0).max(200).default(DEFAULT_RULES.newPerDay) }).refine((r) => r.master > r.safe, "„gemeistert“ muss über „sicher“ liegen.");

/** Schulart und Schulstufe (1–13, 0 = keine Angabe). Damit findet der Tutor den passenden österreichischen Lehrplan. */
export const SCHOOLS = ["", "Volksschule", "Mittelschule", "AHS", "BHS", "andere"] as const;
const school = z.enum(SCHOOLS), grade = z.number().int().min(0).max(13);
export const Input = {
  profile: z.object({ id, name, age: z.string().max(40).default(""), school: school.default(""), grade: grade.default(0), level: level.default("einfach"), goal: z.string().max(300).default(""), minutes: z.number().int().min(5).max(1440).default(15), rules: RulesSchema.default(DEFAULT_RULES) }),
  profilePatch: z.object({ name, age: z.string().max(40), school, grade, level, goal: z.string().max(300), minutes: z.number().int().min(5).max(1440), rules: RulesSchema }).partial(),
  concept: z.object({ id, title: name, path, body: z.string().max(50_000).default(""), source: z.string().max(300).default(""), tags: z.array(z.string().max(60)).max(20).default([]), prereq: ids.default([]), tier: tier.default(""), type: z.enum(["concept", "journal"]).default("concept"), sourceId: z.uuid().nullable().default(null), pages: z.array(z.number().int().min(0).max(7)).max(8).default([]), generate: z.boolean().default(false) }),
  conceptPatch: z.object({ title: name, path, body: z.string().max(50_000), source: z.string().max(300), tags: z.array(z.string().max(60)).max(20), prereq: ids, tier }).partial(),
  tree: z.object({ path }),
  topicDone: z.object({ path }),
  topic: z.object({ id, thema: z.string().trim().min(1).max(200), fach: z.string().trim().max(120).default(""), ziel: z.string().trim().max(300).default(""), vorwissen: z.string().trim().max(1000).default("") }),
  generate: z.object({ n: z.number().int().min(1).max(20).default(12), types: types.default(TYPES), wish: z.string().max(300).default("") }),
  run: z.object({ mode: z.enum(["quiz", "test", "karten"]), path: path.default(""), cids: ids.default([]), types: types.optional(), n: z.number().int().min(1).max(50).default(8), due: z.boolean().default(false) }),
  answer: z.object({ id: z.uuid().optional(), task: z.string(), answer: z.union([z.string().max(8000), z.array(z.string().max(1000)).max(10)]) }),
  chat: z.object({ id: z.uuid(), text: z.string().trim().max(4000).default(""), images: z.array(z.base64()).max(8).default([]), dokumente: z.array(z.object({ name: z.string().trim().min(1).max(200), text: z.string().max(30_000) })).max(4).default([]) }).refine((x) => x.text || x.images.length || x.dokumente.length, "Bitte etwas schreiben oder eine Datei anhängen."),
  source: z.object({ id, name: z.string().trim().max(300).default(""), hint: z.string().trim().max(200).default(""), text: z.string().max(40_000).default(""), images: z.array(z.base64()).max(8).default([]) }).refine((x) => x.text.trim() || x.images.length, "Bitte ein Foto oder Text angeben."),
  event: z.object({ id, title: name, kind: z.enum(["schularbeit", "test", "hausuebung", "sonstiges"]), day, path: path.default(""), cids: ids.default([]), note: z.string().max(1000).default(""), done: z.boolean().default(false) }),
  eventPatch: z.object({ title: name, kind: z.enum(["schularbeit", "test", "hausuebung", "sonstiges"]), day, path, cids: ids, note: z.string().max(1000), done: z.boolean() }).partial(),
  plan: z.object({ id, eventId: z.string().nullable().default(null), path: path.default(""), cids: ids.default([]), end: day.optional(), minutes: z.number().int().min(5).max(1440).optional(), days: days.default([true, true, true, true, true, false, true]) }),
  step: z.object({ done: z.boolean(), day }).partial(),
};

type Row = Record<string, any>;
export type Profile = { id: string; name: string; level: string; goal: string; minutes: number; rules: Rules; age: string; school: string; grade: number; created: string };
export type Concept = Memory & { id: string; profile: string; title: string; path: string; body: string; source: string; tags: string[]; prereq: string[]; tier: Tier; type: "concept" | "journal"; sourceId: string | null; pages: number[]; created: string };
export type Plan = { id: string; eventId: string | null; path: string; cids: string[]; end: string; minutes: number; days: boolean[]; items: Step[]; missing: number };

export type Service = ReturnType<typeof createService>;
/** Was die KI über die lernende Person wissen muss: Sprachniveau plus Alter. "einfach" heißt für 9 Jahre etwas anderes als für 13. */
export const schulstufe = (p: { school?: string; grade?: number }) => p.grade ? `${p.school ? p.school + ", " : ""}${p.grade}. Schulstufe` : p.school ?? "";
export const niveau = (p: { level: string; age: string; school?: string; grade?: number }) => {
  const hint: Record<string, string> = { "unter 10": "Grundschulkind, sehr kurze Sätze, Alltagsbeispiele, erst mit einem kleinen Beispiel erklären, dann fragen", "10 bis 13": "Unterstufe, kurze Sätze, Beispiele aus dem Alltag", "14 bis 17": "Oberstufe, Fachbegriffe mit kurzer Erklärung", "18 oder älter": "erwachsen, Fachsprache erlaubt, darf knapp und anspruchsvoll sein" };
  const base = p.age ? `${p.level}, Alter ${p.age}${hint[p.age] ? ` (${hint[p.age]})` : ""}` : p.level;
  const st = schulstufe(p);
  return st ? `${base}, Österreich ${st} (Stoff und Schwierigkeit am Lehrplan dieser Stufe ausrichten)` : base;
};

/** Prüft Fotos aus der App: nur JPEG, zusammen höchstens 14 MB. */
function jpegs(list: string[]) {
  const images = list.map((b) => Buffer.from(b, "base64"));
  if (images.some((b) => b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff)) throw new AppError(400, "Fotos bitte als JPEG senden.");
  if (images.reduce((n, b) => n + b.length, 0) > 14_000_000) throw new AppError(413, "Die Fotos sind zusammen zu groß.");
  return images;
}

/** Was vom Anhang im Gespräch bleibt: Anzahl, Dateinamen und was darauf stand. Die Dateien selbst werden nicht gespeichert. */
function anhang(x: { dokumente: { name: string; text: string }[] }, fotos: number, gelesen: string) {
  const bild = gelesen || x.dokumente.map((d) => d.text).join("\n").slice(0, 2000);
  return { ...(fotos ? { fotos } : {}), ...(x.dokumente.length ? { dateien: x.dokumente.map((d) => d.name) } : {}), ...(bild ? { bild } : {}) };
}

export function createService(db: DatabaseSync, o: { tz: string; approve: boolean; ai: Ai | null; flows?: Workflows | null; paths?: FlowPaths; now?: () => Date }) {
  const paths = o.paths ?? { ...DEFAULT_FLOWS, lernkonzept: "" };
  const clock = () => (o.now?.() ?? new Date());
  const day0 = () => today(o.tz, clock());
  const stamp = () => clock().toISOString();
  const all = (sql: string, ...a: any[]) => db.prepare(sql).all(...a) as Row[];
  const get = (sql: string, ...a: any[]) => db.prepare(sql).get(...a) as Row | undefined;
  const run = (sql: string, ...a: any[]) => db.prepare(sql).run(...a);

  const toProfile = (r: Row) => ({ ...r, rules: { ...DEFAULT_RULES, ...JSON.parse(r.rules) } }) as Profile;
  const toConcept = (r: Row) => ({ ...r, tags: JSON.parse(r.tags), prereq: JSON.parse(r.prereq), pages: JSON.parse(r.pages) }) as Concept;
  const toEvent = (r: Row) => ({ ...r, cids: JSON.parse(r.cids) as string[], done: !!r.done }) as Row & { id: string; path: string; cids: string[]; day: string; kind: string; title: string; done: boolean };
  const toPlan = (r: Row) => { const { profile: _, ...x } = r; return { ...x, cids: JSON.parse(r.cids), days: JSON.parse(r.days), items: JSON.parse(r.items) } as Plan; };

  const profile = (id: string) => { const r = get("SELECT * FROM profiles WHERE id = ?", id); if (!r) throw missing("Profil"); return toProfile(r); };
  const concept = (id: string) => { const r = get("SELECT * FROM concepts WHERE id = ?", id); if (!r) throw missing("Konzept"); return toConcept(r); };
  const concepts = (pid: string) => all("SELECT * FROM concepts WHERE profile = ? ORDER BY path, created, title", pid).map(toConcept);
  const task = (id: string) => { const r = get("SELECT * FROM tasks WHERE id = ?", id); if (!r) throw missing("Aufgabe"); return { ...r, data: JSON.parse(r.data) as Task } as { id: string; cid: string; status: string; origin: string; data: Task }; };
  const view = (c: Concept, r: Rules) => ({ ...c, status: statusOf(c, r) });
  const inPath = (c: Concept, p: string) => c.type !== "journal" && (p === "" || c.path === p || c.path.startsWith(p + "/"));
  /** Leere cids heißt alles aus dem Ordner oder Fach. */
  const scope = (cs: Concept[], x: { path: string; cids: string[] }) => cs.filter((c) => (x.cids.length ? x.cids.includes(c.id) : inPath(c, x.path)));
  const own = (pid: string, cids: string[]) => { const known = new Set(all("SELECT id FROM concepts WHERE profile = ?", pid).map((r) => r.id)); if (cids.some((c) => !known.has(c))) throw new AppError(400, "Ein Konzept gehört nicht zu diesem Profil."); };
  /** Nur neue Verweise prüfen: Ein gelöschtes Konzept darf in alten Einträgen stehen, sonst ließen sie sich nicht mehr ändern. */
  const added = (now: string[], before: string[]) => now.filter((c) => !before.includes(c));
  const unique = <T>(f: () => T, message: string): T => { try { return f(); } catch (e) { if (/UNIQUE/.test(String(e))) throw new AppError(409, message); throw e; } };

  const plans = (pid: string) => all("SELECT * FROM plans WHERE profile = ? ORDER BY end", pid).map(toPlan);
  const savePlan = (pid: string, p: Plan) => { run(`INSERT INTO plans (id, profile, eventId, path, cids, end, minutes, days, items, missing) VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET eventId = excluded.eventId, path = excluded.path, cids = excluded.cids, end = excluded.end, minutes = excluded.minutes, days = excluded.days, items = excluded.items, missing = excluded.missing`,
    p.id, pid, p.eventId, p.path, JSON.stringify(p.cids), p.end, p.minutes, JSON.stringify(p.days), JSON.stringify(p.items), p.missing); return p; };
  /** Rechnet einen Plan (neu). Erledigte Schritte bleiben, andere Pläne belegen ihre Minuten. */
  const makePlan = (p: Profile, x: Omit<Plan, "items" | "missing"> & { items?: Step[] }, mayBeEmpty = false) => {
    const busy: Record<string, number> = {};
    plans(p.id).filter((q) => q.id !== x.id).flatMap((q) => q.items).filter((s) => !s.done).forEach((s) => { busy[s.day] = (busy[s.day] ?? 0) + s.min; });
    const cs = scope(concepts(p.id), x);
    // Verschobenes bleibt, solange der Tag noch kommt, vor dem Ziel liegt und das Konzept noch dazugehört.
    const kept = (x.items ?? []).filter((s) => s.done || (s.moved && s.day >= day0() && s.day <= x.end && cs.some((c) => c.id === s.cid)));
    if (!cs.length && !mayBeEmpty) throw new AppError(400, "Zu diesem Thema gibt es noch keine Konzepte.");
    const b = buildPlan(cs, { start: day0(), end: x.end, minutes: x.minutes, days: x.days, busy, fixed: kept, cap: Math.max(p.minutes, x.minutes), exam: !!x.eventId && isExam(get("SELECT kind FROM events WHERE id = ?", x.eventId)?.kind), rules: p.rules, newId: randomUUID });
    const items = [...kept, ...b.items.filter((s) => !kept.some((k) => k.kind === s.kind && k.cid === s.cid))].sort((a, c) => a.day.localeCompare(c.day));
    return savePlan(p.id, { ...x, items, missing: b.missing });
  };

  const addTasks = (cid: string, xs: Task[], origin: string, status: string) => xs.reduce((n, x) => n + Number(run("INSERT OR IGNORE INTO tasks (id, cid, t, data, status, origin, created) VALUES (?,?,?,?,?,?,?)", randomUUID(), cid, x.t, JSON.stringify(x), status, origin, stamp()).changes), 0);
  const machineStatus = o.approve ? "entwurf" : "aktiv";

  /** Schwächste Konzepte zuerst, reihum je eine Aufgabe und dabei die Typen gemischt. Lange nicht gefragte Aufgaben zuerst. */
  const pick = (cs: Concept[], ts: TaskType[], n: number, only?: Set<string>) => {
    const queues = [...cs].sort((a, b) => a.mastery - b.mastery).map((c) => {
      const xs = all(`SELECT t.id, t.t FROM tasks t WHERE t.cid = ? AND t.status = 'aktiv'
        ORDER BY COALESCE((SELECT MAX(created) FROM answers WHERE task = t.id), ''), t.created`, c.id).filter((x) => ts.includes(x.t) && (!only || only.has(x.id)));
      const by = ts.map((t) => xs.filter((x) => x.t === t)); const out: string[] = [];
      while (by.some((q) => q.length)) by.forEach((q) => { const x = q.shift(); if (x) out.push(x.id); });
      return out;
    });
    const out: string[] = [];
    while (out.length < n && queues.some((q) => q.length)) for (const q of queues) { const x = q.shift(); if (x && out.length < n) out.push(x); }
    return out;
  };

  const getRun = (id: string) => { const r = get("SELECT * FROM runs WHERE id = ?", id); if (!r) throw missing("Durchlauf"); return { ...r, tasks: JSON.parse(r.tasks) as string[], closed: !!r.closed } as { id: string; profile: string; mode: "quiz" | "test" | "karten"; tasks: string[]; closed: boolean }; };
  /** Lösung und Begründung. Die Aufgabe kann inzwischen gelöscht sein. */
  const reveal = (id: string) => { const r = get("SELECT data FROM tasks WHERE id = ?", id); if (!r) return {}; const t = JSON.parse(r.data) as Task; return { solution: solutionOf(t), why: t.t === "karte" ? "" : t.why }; };
  const feedback = (a: Row) => ({ id: a.id, task: a.task, cid: a.cid, question: a.question, answer: JSON.parse(a.answer), score: a.score, gradedBy: a.graded_by, comment: a.comment, before: a.before, after: a.after, ...reveal(a.task) });
  const runView = (id: string) => {
    const r = getRun(id), done = all("SELECT * FROM answers WHERE run = ? ORDER BY created, rowid", id), open = r.mode === "test" && !r.closed;
    const ts = r.tasks.flatMap((t) => { try { const x = task(t); return [publicTask(x.id, x.cid, x.data)]; } catch { return []; } });
    return { id, mode: r.mode, closed: r.closed, tasks: ts, answered: [...new Set(done.map((a) => a.task))], ...(open ? {} : { answers: done.map(feedback), points: done.reduce((n, a) => n + a.score, 0) }) };
  };

  const noteError = (cid: string, text: string, answer: string | null) => run("INSERT OR IGNORE INTO errors (id, cid, text, day, answer) VALUES (?,?,?,?,?)", randomUUID(), cid, text.slice(0, 300), day0(), answer);
  const errors = (cid: string) => all("SELECT id, text, day FROM errors WHERE cid = ? ORDER BY day DESC, rowid DESC LIMIT 30", cid);
  const saveMemory = (id: string, n: Memory) => run("UPDATE concepts SET mastery = ?, ef = ?, reps = ?, interval = ?, due = ?, last_seen = ? WHERE id = ?", n.mastery, n.ef, n.reps, n.interval, n.due, n.last_seen, id);
  const memory = ({ mastery, ef, reps, interval, due, last_seen }: Memory): Memory => ({ mastery, ef, reps, interval, due, last_seen });
  /** FSRS pro Aufgabe: speichert den neuen Stand und gibt den vorherigen zurück (für „Meine Antwort war richtig“). */
  const reviewTask = (taskId: string, cid: string, score: number, rating: unknown, at: Date) => {
    const r = get("SELECT * FROM reviews WHERE task = ?", taskId), prev = r ? r.card as string : null;
    const next = review(prev ? parseCard(prev) : null, gradeOf(score, rating), at), due = today(o.tz, next.due);
    run("INSERT INTO reviews (task, cid, card, due, first) VALUES (?,?,?,?,?) ON CONFLICT (task) DO UPDATE SET card = excluded.card, due = excluded.due", taskId, cid, JSON.stringify(next), due, today(o.tz, at));
    return prev;
  };
  /** Ein Konzept mit geübten Aufgaben ist fällig, sobald seine früheste Aufgabe fällig ist. */
  const syncDue = (cid: string) => {
    const m = get("SELECT MIN(r.due) AS d FROM reviews r JOIN tasks t ON t.id = r.task WHERE r.cid = ? AND t.status = 'aktiv'", cid);
    if (m?.d) run("UPDATE concepts SET due = ? WHERE id = ?", m.d, cid);
  };
  const dueOf = (cid: string, fallback: string | null) => (get("SELECT MIN(r.due) AS d FROM reviews r JOIN tasks t ON t.id = r.task WHERE r.cid = ? AND t.status = 'aktiv'", cid)?.d as string | null) ?? fallback;
  /** Einmalig: bisherige Antworten in FSRS nachspielen, damit nichts als neu gilt, was schon geübt wurde. */
  if (!get("SELECT 1 FROM meta WHERE k = 'fsrs'")) tx(db, () => {
    for (const a of all("SELECT a.task, a.cid, a.score, a.answer, a.created, t.t FROM answers a JOIN tasks t ON t.id = a.task ORDER BY a.created, a.rowid")) reviewTask(a.task, a.cid, a.score, a.t === "karte" ? JSON.parse(a.answer) : undefined, new Date(a.created));
    for (const c of all("SELECT DISTINCT cid FROM reviews")) syncDue(c.cid);
    run("INSERT INTO meta (k, v) VALUES ('fsrs', ?)", new Date().toISOString());
  });
  const comma = (x: number) => x.toFixed(2).replace(".", ",");
  const chatOf = (c: Concept): Chat => { const r = get("SELECT data FROM chats WHERE cid = ?", c.id); return r ? JSON.parse(r.data) : startChat(c.title, c.last_seen); };
  const saveChat = (cid: string, x: Chat) => run("INSERT INTO chats (cid, data) VALUES (?,?) ON CONFLICT (cid) DO UPDATE SET data = excluded.data", cid, JSON.stringify(x));
  const talking = new Set<string>();
  const helpOf = (pid: string): StoredMessage[] => { const r = get("SELECT data FROM assistant WHERE profile = ?", pid); return r ? JSON.parse(r.data) : []; };
  const saveHelp = (pid: string, ms: StoredMessage[]) => { run("INSERT INTO assistant (profile, data) VALUES (?,?) ON CONFLICT (profile) DO UPDATE SET data = excluded.data", pid, JSON.stringify(ms.slice(-100))); return publicMessages(ms.slice(-100)); };
  const sourceView = (r: Row) => ({ id: r.id, status: r.status, name: r.name, text: r.text, path: r.path, proposals: JSON.parse(r.proposals), pages: JSON.parse(r.pages), message: r.message, images: Number(get("SELECT COUNT(*) AS n FROM images WHERE source = ?", r.id)!.n) });
  /** Vorgeschlagene Voraussetzungen als Titel: nur solche, die es gibt oder die mit vorgeschlagen sind, ohne Kreise. */
  const needsByTitle = (pid: string, xs: { title: string; baut_auf: string[] }[]) => {
    const names = new Map([...concepts(pid), ...xs].map((y) => [y.title.toLowerCase(), y.title]));
    return addNeeds(xs.map((y) => ({ key: y.title, needs: y.baut_auf.map((t) => names.get(t.trim().toLowerCase())).filter((t) => t !== undefined) })));
  };
  type TopicRow = { id: string; status: string; thema: string; fach: string; ziel: string; vorwissen: string; origin: string; path: string; message: string; created: string; sources: Source[]; proposals: { title: string; note: string; tier: Tier; needs: string[] }[] };
  const toTopic = (r: Row): TopicRow => { const { profile: _, concepts: k, ...x } = r; return { ...x, sources: JSON.parse(r.sources), proposals: JSON.parse(k) } as TopicRow; };
  const topicRow = (id: string) => { const r = get("SELECT * FROM topics WHERE id = ?", id); if (!r) throw missing("Lernkonzept"); return r; };
  const topicsOf = (pid: string) => all("SELECT * FROM topics WHERE profile = ? ORDER BY created DESC, rowid DESC", pid).map(toTopic);
  /** Das angelegte Lernkonzept, zu dem ein Konzept gehört: das mit dem genauesten Ordner. */
  const topicFor = (c: Concept) => topicsOf(c.profile).filter((t) => t.status === "angelegt" && t.path && inPath(c, t.path)).sort((a, b) => b.path.length - a.path.length)[0];
  const words = (x: string) => new Set(x.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? []);
  /** Der Auftrag: Wunsch, Niveau und was in der App schon da ist. Nie ein Name. Notizen gehen nur zu verwandten Konzepten mit. */
  const topicOrder = (p: Profile, x: { id: string; thema: string; fach: string; ziel: string; vorwissen: string }): TopicOrder => {
    const cs = concepts(p.id).filter((c) => c.type !== "journal"), want = words(`${x.thema} ${x.ziel}`);
    const near = new Set(cs.map((c) => ({ c, n: [...words(`${c.title} ${c.path}`)].filter((w) => want.has(w)).length * 3 + [...words(c.body)].filter((w) => want.has(w)).length })).filter((y) => y.n > 0).sort((a, b) => b.n - a.n).slice(0, 8).map((y) => y.c.id));
    return { auftrag: x.id, thema: x.thema, fach: x.fach, ziel: x.ziel, vorwissen: x.vorwissen, niveau: niveau(p), ordner: [...new Set(cs.map((c) => c.path))].slice(0, 60), vorhandene_konzepte: [...cs].sort((a, b) => Number(near.has(b.id)) - Number(near.has(a.id))).slice(0, 150).map((c) => ({ titel: c.title, stand: statusOf(c, p.rules), ...(near.has(c.id) ? { notiz: c.body.slice(0, 600) } : {}) })) };
  };
  /** Prüft ein Lernkonzept von außen und legt es als Vorschlag ab. Konzepte entstehen erst, wenn es jemand in der App bestätigt. */
  const topicReady = (tid: string, pid: string, r: z.output<typeof TopicPlan>) => {
    const xs = r.konzepte.map((k) => ({ title: k.titel, note: k.notiz, tier: k.stufe, baut_auf: k.baut_auf })), needs = needsByTitle(pid, xs);
    run("UPDATE topics SET status = 'fertig', path = ?, concepts = ?, sources = ?, message = '' WHERE id = ?", Input.tree.shape.path.parse(r.path), JSON.stringify(xs.map(({ baut_auf: _, ...y }) => ({ ...y, needs: needs.get(y.title) ?? [] }))), JSON.stringify(r.quellen), tid);
    console.log(`Lernkonzept ${tid} fertig: ${xs.length} Vorschläge für „${r.path}“, wartet auf Bestätigung in der App.`);
  };
  const makeTopic = async (tid: string) => {
    const r = topicRow(tid), pid = r.profile as string;
    try {
      const x = topicOrder(profile(pid), r as any);
      const open = () => get("SELECT status FROM topics WHERE id = ?", tid)?.status === "wartet"; // sonst inzwischen verworfen oder schon über MCP oder REST geliefert
      const got = r.origin === "windmill" ? await o.flows!.run(paths.lernkonzept, { auftrag: x }) : r.origin === "lernagent" ? await o.ai!.agentTopic(x) : await o.ai!.planTopic(x);
      if (open()) topicReady(tid, pid, TopicPlan.parse(got));
    } catch (e) { console.warn("Lernkonzept nicht erstellt:", (e as Error).message); run("UPDATE topics SET status = 'fehler', message = 'Das Lernkonzept ist nicht fertig geworden. Bitte versuch es gleich noch einmal.' WHERE id = ? AND status = 'wartet'", tid); }
  };
  const topicBy = () => (o.flows && paths.lernkonzept ? "windmill" : o.ai?.hasAgent ? "lernagent" : o.ai ? "ki" : "");

  /** Woran Lektion und Tutor anknüpfen können: die Voraussetzungen und alles, was schon geübt ist. */
  const knownTo = (c: Concept) => {
    const others = concepts(c.profile).filter((y) => y.id !== c.id && y.type !== "journal"), pre = others.filter((y) => c.prereq.includes(y.id));
    return { baut_auf: pre.slice(0, 5).map((y) => ({ titel: y.title, notiz: y.body.slice(0, 500) })), bekannt: others.filter((y) => y.last_seen !== null || pre.includes(y)).slice(0, 80).map((y) => y.title) };
  };
  /** Die geprüfte Lektion gehört auch in die Notiz. setSection stellt neue Abschnitte voran, darum von hinten nach vorn. */
  const noteLesson = (cid: string, l: Lesson) => {
    const parts = [["Merksatz", l.merksatz], ["Beispiel aus der Lektion", l.beispiel], ["Erklärung", l.erklaerung]] as const;
    run("UPDATE concepts SET body = ? WHERE id = ?", parts.reduce((body, [h, text]) => setSection(body, h, text), concept(cid).body), cid);
  };
  const lessonOf = (cid: string) => { const r = get("SELECT * FROM lessons WHERE cid = ?", cid); return r ? { status: r.status as string, message: r.message as string, lesson: r.data ? JSON.parse(r.data) as Lesson : null } : null; };
  const writeLesson = async (cid: string) => {
    try { const c = concept(cid), t = topicFor(c), x = await o.ai!.lesson(c, c.tier, niveau(profile(c.profile)), { ...knownTo(c), ...(t?.ziel ? { ziel: t.ziel } : {}), ...(t?.sources.length ? { quellen: t.sources.map(({ titel, inhalt }) => ({ titel, inhalt })) } : {}) }); run("UPDATE lessons SET status = 'fertig', data = ?, message = '' WHERE cid = ?", JSON.stringify(x), cid); noteLesson(cid, x); }
    catch (e) { console.warn("Lektion nicht geschrieben:", (e as Error).message); run("UPDATE lessons SET status = 'fehler', message = 'Die Lektion ist nicht fertig geworden. Bitte versuch es gleich noch einmal.' WHERE cid = ?", cid); }
  };
  const readSource = async (id: string) => {
    try {
      const r = get("SELECT * FROM sources WHERE id = ?", id)!, p = profile(r.profile);
      const folders = [...new Set(concepts(p.id).filter((c) => c.type !== "journal").map((c) => c.path))];
      const x = await o.ai!.readSource(all("SELECT data FROM images WHERE source = ? ORDER BY n", id).map((i) => Buffer.from(i.data)), r.text, niveau(p), folders, r.hint, concepts(p.id).filter((c) => c.type !== "journal").map((c) => c.title));
      const needs = needsByTitle(p.id, x.proposals);
      run("UPDATE sources SET status = 'fertig', text = ?, path = ?, proposals = ?, pages = ? WHERE id = ?", x.text, x.path, JSON.stringify(x.proposals.map(({ stufe, baut_auf: _, ...y }) => ({ ...y, page: y.page - 1, tier: stufe, needs: needs.get(y.title) ?? [] }))), JSON.stringify(x.pages.map((y) => ({ ...y, page: y.page - 1 }))), id);
    } catch (e) { console.warn("Material nicht gelesen:", (e as Error).message); run("UPDATE sources SET status = 'fehler', message = 'Das Lesen hat nicht geklappt. Bitte versuch es gleich noch einmal.' WHERE id = ?", id); }
  };

  /** Der Lernweg: was vor einem Konzept noch sitzen sollte und was als Nächstes dran ist. Hier rechnen Regeln, nicht die KI. */
  const guide = (p: Profile, all: Concept[]) => {
    const cs = all.filter((c) => c.type !== "journal"), now = day0(), soon = addDays(now, 7);
    const exams = service.events(p.id, { from: now }).filter((e) => !e.done && isExam(e.kind));
    // Steht eine Prüfung in den nächsten sieben Tagen an, wartet ihr Stoff nicht mehr auf den Stamm.
    const free = new Set(exams.filter((e) => e.day <= soon && (e.path || e.cids.length)).flatMap((e) => scope(cs, e).map((c) => c.id)));
    const waits = waitsFor(cs, p.rules, free), open = learningPath(cs).filter((c) => !isSafe(c, p.rules)), ready = open.filter((c) => !waits.get(c.id)!.length);
    const last = cs.filter((c) => c.last_seen !== null).sort((a, b) => b.last_seen!.localeCompare(a.last_seen!))[0];
    // Zuerst das Fach der nächsten Prüfung, sonst das zuletzt gelernte.
    const list = bySubject(ready.length ? ready : open, exams[0]?.path || last?.path || "");
    // Was heute schon dran war, rückt nach hinten.
    return { waits, next: [...list.filter((c) => c.last_seen !== now), ...list.filter((c) => c.last_seen === now)] };
  };

  const taskFlow = !!(o.flows && paths.aufgaben), canGenerate = !!(o.ai || taskFlow);
  const FlowResult = z.object({ aufgaben: z.array(z.unknown()).max(60), verworfen: z.array(z.unknown()).max(60).default([]), protokoll: z.record(z.string(), z.unknown()).default({}) });
  /** Erstellen, Prüfen, Überarbeiten und Nachprüfen laufen in Windmill. Hier zählt nur, was das Format der App erfüllt. */
  const viaWindmill = async (c: { title: string; body: string; source: string }, level: string, ts: TaskType[], n: number, have: string[], wish: string) => {
    const r = FlowResult.parse(await o.flows!.run(paths.aufgaben, { konzept: { title: c.title, body: c.body, source: c.source }, niveau: level, formate: ts.map((t) => FORMATS[t]), n, vorhanden: have.slice(0, 60), wunsch: wish }));
    const xs = r.aufgaben.map((x) => TaskSchema.safeParse(x)).filter((x) => x.success).map((x) => x.data).filter((x) => ts.includes(x.t)).slice(0, n);
    const v = typeof r.protokoll.prompt_version === "string" ? ` (${r.protokoll.prompt_version})` : "";
    return { xs, origin: "windmill", note: r.verworfen.length ? `Die Prüfung in Windmill hat ${r.verworfen.length} Aufgaben verworfen${v}.` : "" };
  };

  let working = false;
  const queue = async () => { // eine Erzeugung nach der anderen
    if (working || !canGenerate) return; working = true;
    try {
      for (let j; (j = get("SELECT * FROM jobs WHERE status = 'wartet' ORDER BY created LIMIT 1"));) {
        const { cid, n, types: ts, wish } = { cid: j.cid as string, ...(JSON.parse(j.message) as { n: number; types: TaskType[]; wish?: string }) };
        try {
          const c = concept(cid), p = profile(c.profile);
          const have = all("SELECT data FROM tasks WHERE cid = ?", cid).map((r) => questionOf(JSON.parse(r.data)));
          const { xs, origin, note } = taskFlow ? await viaWindmill(c, niveau(p), ts, n, have, wish ?? "") : { xs: await o.ai!.createTasks(c, niveau(p), ts, n, have, wish), origin: "ki", note: "" };
          const added = tx(db, () => addTasks(cid, xs, origin, machineStatus));
          run("UPDATE jobs SET status = 'fertig', added = ?, message = ? WHERE id = ?", added, [added < n ? `${n - added} Vorschläge haben die Prüfung nicht bestanden oder waren doppelt.` : "", note].filter(Boolean).join(" "), j.id);
        } catch (e) { run("UPDATE jobs SET status = 'fehler', message = ? WHERE id = ?", e instanceof z.ZodError ? "Die KI hat ein falsches Format geliefert." : String((e as Error).message).slice(0, 300), j.id); }
      }
    } finally { working = false; }
  };

  const service = {
    today: day0, hasAi: !!o.ai, canGenerate,
    /** Nach einem Neustart: offene Aufträge fortsetzen, abgebrochenes Lesen als Fehler zeigen. */
    resume() { run("UPDATE topics SET status = 'fehler', message = 'Der Server wurde neu gestartet. Bitte noch einmal versuchen.' WHERE status = 'wartet'"); run("UPDATE lessons SET status = 'fehler', message = 'Der Server wurde neu gestartet. Bitte noch einmal versuchen.' WHERE status = 'wartet'"); run("UPDATE sources SET status = 'fehler', message = 'Der Server wurde neu gestartet. Bitte noch einmal versuchen.' WHERE status = 'wartet'"); return queue(); },
    /** Alles für die Oberfläche in einem Abruf. */
    snapshot(pid: string) {
      const p = profile(pid), cs = concepts(pid), group = <T,>(xs: Row[], f: (r: Row) => T) => { const m = new Map<string, T[]>(); xs.forEach((r) => m.set(r.cid, [...(m.get(r.cid) ?? []), f(r)])); return m; };
      const err = group(all("SELECT e.id, e.cid, e.text, e.day FROM errors e JOIN concepts c ON c.id = e.cid WHERE c.profile = ? ORDER BY e.day DESC, e.rowid DESC", pid), ({ id, text, day }) => ({ id, text, day }));
      const count = group(all("SELECT t.cid, t.t, COUNT(*) AS n FROM tasks t JOIN concepts c ON c.id = t.cid WHERE c.profile = ? AND t.status = 'aktiv' GROUP BY t.cid, t.t", pid), (r) => [r.t, r.n] as const);
      const drafts = new Map(all("SELECT t.cid, COUNT(*) AS n FROM tasks t JOIN concepts c ON c.id = t.cid WHERE c.profile = ? AND t.status = 'entwurf' GROUP BY t.cid", pid).map((r) => [r.cid as string, Number(r.n)]));
      const way = guide(p, cs);
      const busy = new Set(all("SELECT cid FROM jobs WHERE status = 'wartet'").map((r) => r.cid));
      return { today: day0(), ai: !!o.ai, topicBy: topicBy(), topics: topicsOf(pid), profile: p, events: service.events(pid), plans: plans(pid),
        concepts: cs.map((c) => ({ ...view(c, p.rules), errors: err.get(c.id) ?? [], counts: Object.fromEntries(count.get(c.id) ?? []), drafts: drafts.get(c.id) ?? 0, working: busy.has(c.id), waits: way.waits.get(c.id) ?? [] })), next: way.next.map((c) => c.id),
        chats: Object.fromEntries(all("SELECT h.cid, h.data FROM chats h JOIN concepts c ON c.id = h.cid WHERE c.profile = ?", pid).map((r) => [r.cid, JSON.parse(r.data) as Chat])),
        assistant: publicMessages(helpOf(pid)), streak: service.streak(pid), streakInfo: service.streakInfo(pid), ranking: service.ranking() };
    },
    /** Lerntage eines Profils: Tage mit Antwort oder mit geübtem Konzept. */
    streak(pid: string) { return service.streakInfo(pid).current; },
    streakInfo(pid: string) {
      return streakOf([...all("SELECT DISTINCT day FROM answers WHERE profile = ?", pid).map((r) => r.day as string), ...all("SELECT DISTINCT last_seen AS day FROM concepts WHERE profile = ? AND last_seen IS NOT NULL", pid).map((r) => r.day as string)], day0());
    },
    /** Rangliste der ganzen Familie nach aktueller Streak, bei Gleichstand nach Rekord. */
    ranking() {
      return service.profiles().map((p) => ({ id: p.id, name: p.name, ...service.streakInfo(p.id) }))
        .sort((a, b) => b.current - a.current || b.best - a.best || a.name.localeCompare(b.name));
    },
    profiles: () => all("SELECT * FROM profiles ORDER BY created").map(toProfile),
    profile,
    createProfile(x: z.output<typeof Input.profile>) {
      const id = x.id ?? randomUUID();
      unique(() => run("INSERT INTO profiles (id, name, age, school, grade, level, goal, minutes, rules, created) VALUES (?,?,?,?,?,?,?,?,?,?)", id, x.name, x.age, x.school, x.grade, x.level, x.goal, x.minutes, JSON.stringify(x.rules), stamp()), "Dieses Profil gibt es schon.");
      return profile(id);
    },
    updateProfile(id: string, x: z.output<typeof Input.profilePatch>) {
      const p = { ...profile(id), ...x };
      unique(() => run("UPDATE profiles SET name = ?, age = ?, school = ?, grade = ?, level = ?, goal = ?, minutes = ?, rules = ? WHERE id = ?", p.name, p.age, p.school, p.grade, p.level, p.goal, p.minutes, JSON.stringify(p.rules), id), "Dieses Profil gibt es schon.");
      return p;
    },
    deleteProfile(id: string, confirm: string) {
      if (profile(id).name !== confirm) throw new AppError(400, "Zum Löschen bitte den Namen des Profils bestätigen.");
      run("DELETE FROM profiles WHERE id = ?", id);
    },
    exportProfile(id: string) {
      const p = profile(id);
      return { exported: stamp(), profile: p, concepts: concepts(id), tasks: all("SELECT t.* FROM tasks t JOIN concepts c ON c.id = t.cid WHERE c.profile = ?", id).map((t) => ({ ...t, data: JSON.parse(t.data) })), answers: all("SELECT * FROM answers WHERE profile = ? ORDER BY created", id), events: service.events(id), plans: plans(id), topics: topicsOf(id), errors: all("SELECT e.* FROM errors e JOIN concepts c ON c.id = e.cid WHERE c.profile = ?", id),
        lessons: all("SELECT l.cid, l.data FROM lessons l JOIN concepts c ON c.id = l.cid WHERE c.profile = ? AND l.data <> ''", id).map((l) => ({ cid: l.cid, ...JSON.parse(l.data) })),
        chats: all("SELECT h.* FROM chats h JOIN concepts c ON c.id = h.cid WHERE c.profile = ?", id).map((h) => ({ cid: h.cid, ...JSON.parse(h.data) })),
        assistant: publicMessages(helpOf(id)),
        sources: all("SELECT * FROM sources WHERE profile = ?", id).map((q) => ({ ...sourceView(q), images: all("SELECT data FROM images WHERE source = ? ORDER BY n", q.id).map((i) => Buffer.from(i.data).toString("base64")) })) };
    },

    concepts: (pid: string, x: { path?: string; q?: string } = {}) => { const p = profile(pid), q = (x.q ?? "").toLowerCase(); return concepts(pid).filter((c) => inPath(c, x.path ?? "") && (c.title + c.tags.join()).toLowerCase().includes(q)).map((c) => view(c, p.rules)); },
    concept(id: string) {
      const c = concept(id);
      return { ...view(c, profile(c.profile).rules), taskCount: Object.fromEntries(all("SELECT t, COUNT(*) AS n FROM tasks WHERE cid = ? AND status = 'aktiv' GROUP BY t", id).map((r) => [r.t, r.n])),
        entwuerfe: Number(get("SELECT COUNT(*) AS n FROM tasks WHERE cid = ? AND status = 'entwurf'", id)!.n),
        errors: errors(id) };
    },
    createConcept(pid: string, x: z.output<typeof Input.concept>) {
      profile(pid); own(pid, x.prereq); const id = x.id ?? randomUUID();
      if (get("SELECT 1 FROM concepts WHERE id = ? AND profile = ?", id, pid)) return service.concept(id); // doppelt gesendet
      if (x.sourceId && !get("SELECT 1 FROM sources WHERE id = ? AND profile = ?", x.sourceId, pid)) throw missing("Material");
      unique(() => run("INSERT INTO concepts (id, profile, title, path, body, source, tags, prereq, tier, type, sourceId, pages, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", id, pid, x.title, x.path, x.body, x.source, JSON.stringify(x.tags), JSON.stringify(x.prereq), x.tier, x.type, x.sourceId, JSON.stringify(x.pages), stamp()), `„${x.title}“ gibt es in diesem Profil schon.`);
      if (x.generate && canGenerate && x.type === "concept") service.generate(id, Input.generate.parse({}));
      return service.concept(id);
    },
    updateConcept(id: string, x: z.output<typeof Input.conceptPatch>) {
      const old = concept(id), c = { ...old, ...x }; own(c.profile, added(c.prereq, old.prereq));
      if (c.prereq.includes(id)) throw new AppError(400, "Ein Konzept kann nicht seine eigene Voraussetzung sein.");
      unique(() => run("UPDATE concepts SET title = ?, path = ?, body = ?, source = ?, tags = ?, prereq = ?, tier = ? WHERE id = ?", c.title, c.path, c.body, c.source, JSON.stringify(c.tags), JSON.stringify(c.prereq), c.tier, id), `„${c.title}“ gibt es in diesem Profil schon.`);
      return service.concept(id);
    },
    deleteConcept(id: string) { concept(id); run("DELETE FROM concepts WHERE id = ?", id); },

    /** Gibt ein Lernkonzept in Auftrag: beim Windmill-Flow, beim Lernagenten oder, wenn beides fehlt, bei der KI ohne Recherche. */
    orderTopic(pid: string, x: z.output<typeof Input.topic>) {
      profile(pid); const tid = x.id ?? randomUUID(), old = get("SELECT * FROM topics WHERE id = ? AND profile = ?", tid, pid); if (old) return toTopic(old); // doppelt gesendet
      const by = topicBy(); if (!by) throw new AppError(503, "Lernkonzepte erstellt die KI. Bitte OpenClaw verbinden.");
      if (topicsOf(pid).filter((t) => t.status === "wartet").length >= 3) throw new AppError(409, "Es werden schon drei Lernkonzepte erstellt. Bitte warte, bis eines fertig ist.");
      run("INSERT INTO topics (id, profile, status, thema, fach, ziel, vorwissen, origin, created) VALUES (?,?,'wartet',?,?,?,?,?,?)", tid, pid, x.thema, x.fach, x.ziel, x.vorwissen, by, stamp());
      void makeTopic(tid); return toTopic(topicRow(tid));
    },
    topics: (pid: string) => { profile(pid); return topicsOf(pid); },
    /** Das Ergebnis zu einem Auftrag, wenn Agent oder Flow es selbst einträgt. Darf auch nach einer Zeitüberschreitung noch kommen. */
    deliverTopic(tid: string, plan: unknown) {
      const r = topicRow(tid); if (!["wartet", "fehler"].includes(r.status)) throw new AppError(409, "Zu diesem Auftrag gibt es schon ein Lernkonzept.");
      topicReady(tid, r.profile, TopicPlan.parse(plan)); return toTopic(topicRow(tid));
    },
    /** Ein fertiges Lernkonzept von außen, zum Beispiel über MCP. Es wartet in der App auf Bestätigung. */
    offerTopic(pid: string, x: z.output<typeof Input.topic>, plan: unknown) {
      profile(pid); const r = TopicPlan.parse(plan), tid = randomUUID();
      return tx(db, () => { run("INSERT INTO topics (id, profile, status, thema, fach, ziel, vorwissen, origin, created) VALUES (?,?,'wartet',?,?,?,?,'mcp',?)", tid, pid, x.thema, x.fach, x.ziel, x.vorwissen, stamp()); topicReady(tid, pid, r); return toTopic(topicRow(tid)); });
    },
    topic: (tid: string) => toTopic(topicRow(tid)),
    /** Nach dem Anlegen: Ziel und Quellen gelten ab jetzt für diesen Ordner. Die Vorschläge haben ausgedient. */
    topicDone(tid: string, x: z.output<typeof Input.topicDone>) {
      if (!["fertig", "angelegt"].includes(topicRow(tid).status)) throw new AppError(409, "Dieses Lernkonzept ist noch nicht fertig.");
      const r = topicRow(tid), n = concepts(r.profile as string).filter((c) => inPath(c, x.path)).length;
      (n ? console.log : console.warn)(`Lernkonzept ${tid} angelegt in „${x.path}“: ${n} Konzepte im Ordner${n ? "" : " – keine angekommen"}.`);
      run("UPDATE topics SET status = 'angelegt', path = ?, concepts = '[]' WHERE id = ?", x.path, tid); return toTopic(topicRow(tid));
    },
    deleteTopic(tid: string) { topicRow(tid); run("DELETE FROM topics WHERE id = ?", tid); },
    /** Liefert die Lektion oder lässt sie im Hintergrund schreiben. Mit again wird sie neu geschrieben. */
    lesson(cid: string, again = false) {
      concept(cid); const old = lessonOf(cid);
      // Lektionen von früher stehen noch nicht in der Notiz.
      if (old?.status === "fertig" && !again && !concept(cid).body.includes("## Merksatz\n")) noteLesson(cid, old.lesson!);
      if (old && (old.status === "wartet" || (old.status === "fertig" && !again))) return old;
      if (!o.ai) throw new AppError(503, "Lektionen schreibt die KI. Bitte OpenClaw verbinden.");
      run("INSERT INTO lessons (cid, status, created) VALUES (?,'wartet',?) ON CONFLICT (cid) DO UPDATE SET status = 'wartet', data = '', message = '', created = excluded.created", cid, stamp());
      void writeLesson(cid); return lessonOf(cid)!;
    },
    /** Nach der Lektion: neues Gespräch, das mit der Frage aus der Lektion beginnt. */
    practice(cid: string, ask = false) {
      const c = concept(cid), l = lessonOf(cid)?.lesson; if (!l) throw new AppError(409, "Zu diesem Konzept gibt es noch keine Lektion.");
      if (talking.has(cid)) throw new AppError(409, "Der Tutor schreibt noch.");
      const x = startAfterLesson(l.frage, c.last_seen, ask); saveChat(cid, x); return x;
    },

    /** Schlägt für ein Thema Stufen und Voraussetzungen vor. Gespeichert wird nichts, das bestätigt der Mensch. */
    async suggestTree(pid: string, path: string) {
      const p = profile(pid), every = concepts(pid), cs = scope(every, { path, cids: [] }).slice(0, 60);
      if (!cs.length) throw new AppError(400, "Zu diesem Thema gibt es noch keine Konzepte.");
      if (!o.ai) throw new AppError(503, "Vorschläge macht die KI. Bitte OpenClaw verbinden.");
      let r; try { r = await o.ai.arrange(path, cs.map((c) => ({ titel: c.title, notiz: c.body.replace(/^#+ .*$/gm, "").trim().slice(0, 240) })), niveau(p)); }
      catch (e) { console.warn("Thema nicht geordnet:", (e as Error).message); throw new AppError(502, "Die KI ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal."); }
      const idOf = (t: string) => findConcept(cs, t)?.id;
      const found = new Map(r.flatMap((x) => { const k = idOf(x.titel); return k ? [[k, x] as const] : []; }));
      const needs = addNeeds([...found].map(([key, x]) => ({ key, needs: x.baut_auf.map(idOf).filter((k) => k !== undefined) })), new Map(every.map((c) => [c.id, c.prereq])));
      return cs.map((c) => ({ id: c.id, tier: found.get(c.id)?.stufe || c.tier, prereq: needs.get(c.id) ?? c.prereq }));
    },

    deleteError(id: string) { if (!run("DELETE FROM errors WHERE id = ?", id).changes) throw missing("Eintrag"); },

    /** Eine Nachricht an den Tutor. Dieselbe id zweimal zu schicken zählt nur einmal. */
    async chat(cid: string, x: z.output<typeof Input.chat>) {
      const c = concept(cid), p = profile(c.profile), chat = chatOf(c);
      if (chat.msgs.some((m) => m.id === x.id)) return chat;
      if (!o.ai) throw new AppError(503, "Der Tutor braucht eine KI. Bitte OpenClaw verbinden.");
      if (talking.has(cid)) throw new AppError(409, "Der Tutor schreibt noch.");
      const images = jpegs(x.images);
      talking.add(cid);
      try {
        const unreachable = (e: unknown) => { console.warn("Tutor nicht erreichbar:", (e as Error).message); return new AppError(502, "Der Tutor ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal."); };
        /** Freier Modus: Die KI gestaltet, Lernstand und Notiz rechnet und schreibt der Server. */
        const free = async () => {
          let a; try { a = await o.ai!.frei(c, niveau(p), chat, x.text, images, x.dokumente); } catch (e) { throw unreachable(e); }
          return tx(db, () => {
            const now = concept(cid), today = day0(), before = memory(now), used = chat.auftrag ? chat.punkte ?? 0 : 0;
            // Höchstens sechs Antworten je Auftrag zählen, sonst wäre mit leichten Fragen alles gemeistert.
            const gain = used < 6 ? (a.urteil === "richtig" ? 1 : a.urteil === "teilweise" ? 0.5 : 0) : 0;
            const after: Memory = { ...before };
            if (a.urteil) {
              Object.assign(after, { mastery: Math.min(1, Math.round((now.mastery + p.rules.gain * gain) * 100) / 100), due: now.due ?? addDays(today, 1), last_seen: today });
              saveMemory(cid, after); syncDue(cid);
              if (a.urteil !== "richtig") noteError(cid, a.fehler || "Antwort passte noch nicht.", null);
            }
            const neu = a.material.replace(/^#+\s*/gm, ""), passt = !!neu && now.body.length + neu.length < 49_000 && !now.body.includes(neu);
            if (passt) run("UPDATE concepts SET body = ? WHERE id = ?", addToSection(now.body, "Aus dem Material", neu), cid);
            const msgs: Message[] = [...chat.msgs, { id: x.id, who: "u", text: x.text, ...anhang(x, images.length, a.bild), skip: true }, { id: randomUUID(), who: "t", text: a.reply }];
            const changes = [passt && "Stoff in die Notiz übernommen", after.mastery !== before.mastery && `Mastery ${comma(before.mastery)} → ${comma(after.mastery)}`].filter(Boolean);
            if (changes.length) msgs.push({ id: randomUUID(), who: "s", text: changes.join(" · ") });
            const { auftrag: _a, stoff: alt, punkte: _p, ...rest } = chat;
            // Nach dem freien Teil geht es mit der Hilfe-Leiter weiter. Ein schon abgeschlossenes Gespräch beginnt sie nicht als "fertig".
            const next: Chat = { ...rest, ...(rest.phase === "fertig" ? { phase: "leiter" as const, stage: 0, tries: 0 } : {}), msgs,
              ...(a.ende ? {} : { auftrag: a.auftrag || chat.auftrag || "Wie du es möchtest", punkte: used + (a.urteil ? 1 : 0), ...(neu || alt ? { stoff: [alt, neu].filter(Boolean).join("\n").slice(-12_000) } : {}) }) };
            saveChat(cid, next); return next;
          });
        };
        if (chat.auftrag) return await free();
        const known = knownTo(c), l = lessonOf(cid)?.lesson, ziel = topicFor(c)?.ziel;
        const thema = concepts(c.profile).filter((y) => y.id !== cid && y.type !== "journal" && y.path === c.path).slice(0, 20).map((y) => ({ titel: y.title, stand: statusOf(y, p.rules), notiz: chat.phase === "fertig" ? y.body.slice(0, 300) : "" }));
        let a; try { a = await o.ai.tutor(c, niveau(p), chat, x.text, { ...known, thema, ...(ziel ? { ziel } : {}), ...(l ? { lektion: `${l.erklaerung}\n${l.beispiel}` } : {}) }, images, x.dokumente); } catch (e) { throw unreachable(e); }
        const verdict = a.verdict;
        if (verdict === "auftrag") return await free();
        return tx(db, () => {
          const m = move(chat, verdict), now = concept(cid), today = day0();
          const before: Memory = memory(now), after: Memory = { ...before, mastery: Math.min(1, Math.round((now.mastery + p.rules.gain * m.gain) * 100) / 100), due: now.due ?? addDays(today, 1) };
          if (m.q !== undefined) Object.assign(after, sm2({ ...before, last_seen: chat.seenBefore }, m.q, today));
          if (chat.phase !== "fertig" && !["anderes", "rueckfrage", "weiter"].includes(a.verdict)) { after.last_seen = today; saveMemory(cid, after); syncDue(cid); after.due = dueOf(cid, after.due); } // geübte Aufgaben: FSRS bestimmt den Termin, nicht SM-2
          if (m.error) noteError(cid, a.error || `Antwort „${(x.text || a.bild || "Anhang").slice(0, 60)}“ passte noch nicht.`, null);
          const msgs: Message[] = [...chat.msgs, { id: x.id, who: "u", text: x.text, ...anhang(x, images.length, a.bild), ...(["richtig", "teilweise", "falsch"].includes(a.verdict) ? {} : { skip: true }) }, { id: randomUUID(), who: "t", text: a.reply, ...(m.rung !== undefined ? { rung: m.rung } : {}), ...(m.tag ? { tag: m.tag } : {}) }];
          const changes = [after.mastery !== before.mastery && `Mastery ${comma(before.mastery)} → ${comma(after.mastery)}`, m.error && "Fehler notiert", m.q !== undefined && "Erklärung in der Notiz", m.connect && "Verbindung in der Notiz"].filter(Boolean);
          if (changes.length) msgs.push({ id: randomUUID(), who: "s", text: changes.join(" · ") });
          if (m.q !== undefined) { // eigene Worte aus der letzten Phase in die Notiz
            const from = chat.msgs.findLastIndex((y) => y.tag === "Erklären"), own = msgs.slice(from + 1).filter((y) => y.who === "u" && !y.skip && y.text).map((y) => y.text).join(" ");
            if (own) run("UPDATE concepts SET body = ? WHERE id = ?", setSection(now.body, "Eigene Erklärung", own), cid);
          }
          if (m.connect) { // „Woran erinnert dich das?“: die eigene Antwort, wenn möglich als Link auf das andere Konzept
            const to = known.bekannt.find((t) => t.toLowerCase() === a.verbindung.trim().toLowerCase()), own = (x.text || a.bild).replace(/\s+/g, " ").slice(0, 300);
            run("UPDATE concepts SET body = ? WHERE id = ?", addToSection(now.body, "Verbindungen", to ? `- [[${to}]]: ${own}` : `- ${own}`), cid);
          }
          const next: Chat = { ...chat, ...m.set, msgs }; saveChat(cid, next); return next;
        });
      } finally { talking.delete(cid); }
    },
    resetChat(cid: string) { concept(cid); if (talking.has(cid)) throw new AppError(409, "Der Tutor schreibt noch."); run("DELETE FROM chats WHERE cid = ?", cid); },

    /** Eine Nachricht an den Assistenten. Er schlägt nur vor, siehe decide(). */
    async help(pid: string, x: z.output<typeof Input.chat>) {
      const p = profile(pid), old = helpOf(pid); if (old.some((m) => m.id === x.id)) return publicMessages(old);
      if (!o.ai) throw new AppError(503, "Der Assistent braucht eine KI. Bitte OpenClaw verbinden.");
      if (talking.has(pid)) throw new AppError(409, "Der Assistent schreibt noch.");
      const images = jpegs(x.images);
      talking.add(pid);
      try {
        const cs = concepts(pid).filter((c) => c.type !== "journal"), now = day0(), refs = new Map<string, string>(), folders: Record<string, string[]> = {};
        cs.slice(0, 200).forEach((c) => (folders[c.path] ??= []).push(c.title));
        const events = service.events(pid) as { id: string; title: string; kind: string; day: string; path: string; done: boolean }[], near = events.filter((e) => e.day >= addDays(now, -14)).slice(0, 40);
        near.forEach((e, i) => refs.set(`t${i + 1}`, e.id));
        const world = { heute: `${now}, ${new Date(`${now}T12:00:00Z`).toLocaleDateString("de-AT", { weekday: "long", timeZone: "UTC" })}`, ordner: folders, termine: near.map((e, i) => ({ termin: `t${i + 1}`, titel: e.title, typ: e.kind, tag: e.day, pfad: e.path, erledigt: e.done })),
          plaene: plans(pid).map((q) => ({ pfad: q.path, bis: q.end, offen: q.items.filter((s) => !s.done).length, heute: q.items.filter((s) => !s.done && s.day <= now).length })), faellig: cs.filter((c) => c.due !== null && c.due <= now).map((c) => c.title).slice(0, 40) };
        const talk = old.slice(-12).map((m) => (m.who === "u" ? { mensch: m.text, ...(m.bild ? { auf_dem_foto: m.bild } : {}) } : { assistent: m.text, ...(m.suggestions?.length ? { vorschlaege: m.suggestions.map((y) => `${y.title} (${y.state})`) } : {}) }));
        let a; try { a = await o.ai.help(niveau(p), world, talk, x.text, images, x.dokumente); } catch (e) { console.warn("Assistent nicht erreichbar:", (e as Error).message); throw new AppError(502, "Der Assistent ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal."); }
        const { list, dropped } = prepare(a.schritte, { concepts: cs, events, refs });
        const reply = dropped ? `${a.reply}\n\n${list.length ? "Einen Teil davon" : "Das"} konnte ich nicht vorbereiten. Sag es mir bitte noch einmal genauer.` : a.reply;
        return saveHelp(pid, [...helpOf(pid), { id: x.id, who: "u", text: x.text, ...anhang(x, images.length, a.bild) }, { id: randomUUID(), who: "t", text: reply, ...(list.length ? { suggestions: list } : {}) }]);
      } finally { talking.delete(pid); }
    },
    /** Führt einen Vorschlag aus oder verwirft ihn. Ein zweiter Tipp ändert nichts mehr. */
    decide(pid: string, sid: string, ok: boolean) {
      const p = profile(pid), ms = helpOf(pid), every = ms.flatMap((m) => m.suggestions ?? []), a = every.find((y) => y.id === sid); if (!a) throw missing("Vorschlag");
      if (a.state !== "offen") return publicMessages(ms);
      if (!ok) { a.state = "verworfen"; return saveHelp(pid, ms); }
      const r = a.raw, inbox = (x: string) => Input.concept.shape.path.parse(x) || "Eingang";
      const target = (t: string, path: string) => findConcept(concepts(pid), t)?.id ?? service.createConcept(pid, Input.concept.parse({ title: t, path: inbox(path), source: "Im Chat angelegt" })).id;
      if (r.art === "aufgaben") service.generate(target(r.konzept, r.pfad), Input.generate.parse({ n: r.anzahl, wish: r.wunsch, types: r.typen.length ? r.typen : TYPES.filter((t) => t !== "karte") }));
      else if (r.art === "karten") service.addTasks(target(r.konzept, r.pfad), r.karten.map((k) => TaskSchema.parse({ t: "karte", front: k.vorne, back: k.hinten })), "hand");
      else if (r.art === "thema") {
        const made = r.konzepte.filter((k) => !findConcept(concepts(pid), k.titel)).map((k) => ({ k, id: service.createConcept(pid, Input.concept.parse({ title: k.titel, path: inbox(r.pfad), body: k.notiz, tier: k.stufe, source: "Im Chat angelegt", generate: true })).id }));
        const cs = concepts(pid), needs = addNeeds(made.map(({ k, id }) => ({ key: id, needs: k.baut_auf.map((t) => findConcept(cs, t)?.id).filter((y) => y !== undefined) })), new Map(cs.map((c) => [c.id, c.prereq])));
        made.forEach(({ id }) => { const prereq = needs.get(id); if (prereq?.length) service.updateConcept(id, { prereq }); });
      }
      else if (r.art === "termin") a.made = service.createEvent(pid, Input.event.parse({ title: r.titel, kind: r.typ, day: r.tag, path: r.pfad, note: r.notiz })).id;
      else if (r.art === "termin_loeschen") service.deleteEvent(a.eventId!);
      else if (r.art === "termin_aendern") service.updateEvent(a.eventId!, Input.eventPatch.parse({ ...(r.titel ? { title: r.titel } : {}), ...(r.tag ? { day: r.tag } : {}), ...(r.notiz !== undefined ? { note: r.notiz } : {}), ...(r.erledigt !== undefined ? { done: r.erledigt } : {}) }));
      else if (r.art === "lernplan") {
        const first = a.after && every.find((y) => y.id === a.after); if (first && first.state !== "erledigt") throw new AppError(409, "Trag bitte zuerst den Termin ein.");
        service.createPlan(pid, Input.plan.parse({ eventId: a.eventId ?? (first ? first.made : null), path: r.pfad, end: r.bis, minutes: r.minuten ?? p.minutes }));
      }
      a.state = "erledigt"; return saveHelp(pid, ms);
    },
    resetHelp(pid: string) { profile(pid); if (talking.has(pid)) throw new AppError(409, "Der Assistent schreibt noch."); run("DELETE FROM assistant WHERE profile = ?", pid); },

    /** Material lesen lassen. Fotos bleiben gespeichert, bis das Material gelöscht wird. */
    createSource(pid: string, x: z.output<typeof Input.source>) {
      profile(pid); if (!o.ai) throw new AppError(503, "Zum Lesen braucht es eine KI. Bitte OpenClaw verbinden.");
      const id = x.id ?? randomUUID(), old = get("SELECT * FROM sources WHERE id = ? AND profile = ?", id, pid); if (old) return sourceView(old);
      const images = jpegs(x.images);
      tx(db, () => {
        run("INSERT INTO sources (id, profile, status, name, text, hint, created) VALUES (?,?,'wartet',?,?,?,?)", id, pid, x.name || (images.length ? "Foto" : "Eingefügter Text"), x.text, x.hint, stamp());
        images.forEach((b, n) => run("INSERT INTO images (source, n, data) VALUES (?,?,?)", id, n, b));
      });
      void readSource(id); return service.source(id);
    },
    source(id: string) { const r = get("SELECT * FROM sources WHERE id = ?", id); if (!r) throw missing("Material"); return sourceView(r); },
    image(id: string, n: number) { const r = get("SELECT data FROM images WHERE source = ? AND n = ?", id, n); if (!r) throw missing("Foto"); return Buffer.from(r.data); },
    deleteSource(id: string) { service.source(id); tx(db, () => { run("UPDATE concepts SET sourceId = NULL WHERE sourceId = ?", id); run("DELETE FROM sources WHERE id = ?", id); }); },

    /** Vollständige Aufgaben mit Lösung, für die Verwaltung durch Erwachsene. */
    tasks: (cid: string) => { concept(cid); return all("SELECT * FROM tasks WHERE cid = ? ORDER BY created", cid).map((t) => ({ id: t.id, status: t.status, origin: t.origin, data: JSON.parse(t.data) as Task })); },
    addTasks(cid: string, xs: Task[], origin: "hand" | "mcp") { concept(cid); const status = origin === "hand" ? "aktiv" : machineStatus; return { added: tx(db, () => addTasks(cid, xs, origin, status)), status }; },
    /** Gibt alle Entwürfe eines Konzepts frei (Einstellung aufgaben_freigeben). */
    releaseDrafts(cid: string) { concept(cid); return { released: Number(run("UPDATE tasks SET status = 'aktiv' WHERE cid = ? AND status = 'entwurf'", cid).changes) }; },
    setTaskStatus(id: string, status: "aktiv" | "gemeldet") { task(id); run("UPDATE tasks SET status = ? WHERE id = ?", status, id); return { id, status }; },
    deleteTask(id: string) { task(id); run("DELETE FROM tasks WHERE id = ?", id); },
    generate(cid: string, x: z.output<typeof Input.generate>) {
      concept(cid); if (!canGenerate) throw new AppError(503, "Es ist keine KI verbunden. Bitte LLM_URL oder WINDMILL_URL setzen.");
      const open = get("SELECT * FROM jobs WHERE cid = ? AND status = 'wartet'", cid); if (open) return service.job(open.id);
      const id = randomUUID(); run("INSERT INTO jobs (id, cid, status, message, created) VALUES (?,?,'wartet',?,?)", id, cid, JSON.stringify(x), stamp());
      void queue(); return service.job(id);
    },
    job(id: string) { const j = get("SELECT * FROM jobs WHERE id = ?", id); if (!j) throw missing("Auftrag"); return { id, cid: j.cid, status: j.status, added: j.added, message: j.status === "wartet" ? "" : j.message }; },

    startRun(pid: string, x: z.output<typeof Input.run>) {
      profile(pid); own(pid, x.cids);
      let cs = scope(concepts(pid), x), only: Set<string> | undefined;
      const ts: TaskType[] = x.mode === "karten" ? ["karte"] : (x.types ?? TYPES).filter((t) => t !== "karte");
      if (x.due) { // wie bei Anki: fällige Aufgaben, dazu neue bis zum Tageslimit, nur aus schon begonnenen Konzepten
        const now = day0(), seen = cs.filter((c) => c.last_seen !== null || (c.due !== null && c.due <= now));
        const dueT = seen.flatMap((c) => all("SELECT r.task FROM reviews r JOIN tasks t ON t.id = r.task WHERE r.cid = ? AND r.due <= ? AND t.status = 'aktiv'", c.id, now).map((r) => r.task as string));
        const left = Math.max(0, profile(pid).rules.newPerDay - Number(get("SELECT COUNT(*) AS n FROM reviews r JOIN concepts c ON c.id = r.cid WHERE c.profile = ? AND r.first = ?", pid, now)!.n));
        const fresh = seen.flatMap((c) => all("SELECT t.id, t.t FROM tasks t WHERE t.cid = ? AND t.status = 'aktiv' AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.task = t.id) ORDER BY t.created", c.id).filter((t) => ts.includes(t.t)).map((t) => t.id as string)).slice(0, left);
        only = new Set([...dueT, ...fresh]); cs = seen;
      }
      const picked = pick(cs, ts, x.n, only);
      if (!picked.length) throw new AppError(404, x.mode === "karten" ? "Dazu gibt es noch keine Karteikarten." : "Dazu gibt es noch keine Aufgaben.");
      const id = randomUUID(); run("INSERT INTO runs (id, profile, mode, tasks, created) VALUES (?,?,?,?,?)", id, pid, x.mode, JSON.stringify(picked), stamp());
      return runView(id);
    },
    run: runView,
    closeRun(id: string) { getRun(id); run("UPDATE runs SET closed = 1 WHERE id = ?", id); return runView(id); },
    /** Bewertet eine Antwort und rechnet Mastery und Termin neu. Dieselbe id zweimal zu schicken zählt nur einmal. */
    async answer(runId: string, x: z.output<typeof Input.answer>) {
      const r = getRun(runId), hide = r.mode === "test";
      const reply = (a: Row) => (hide ? { id: a.id, saved: true } : feedback(a));
      const again = () => { const a = x.id && get("SELECT * FROM answers WHERE id = ?", x.id); if (a && a.run !== runId) throw new AppError(409, "Diese Antwort-Id ist schon vergeben."); return a; };
      if (!r.tasks.includes(x.task)) throw new AppError(400, "Diese Aufgabe gehört nicht zum Durchlauf.");
      const t = task(x.task), old = again(); if (old) return reply(old);
      if (r.closed) throw new AppError(409, "Dieser Durchlauf ist abgeschlossen.");
      const answered = () => r.mode !== "karten" && !!get("SELECT 1 FROM answers WHERE run = ? AND task = ?", runId, x.task);
      if (answered()) throw new AppError(409, "Diese Aufgabe ist schon beantwortet.");
      if (t.data.t === "karte" && !(RATINGS as readonly unknown[]).includes(x.answer)) throw new AppError(400, `Karten bewertest du mit ${RATINGS.join(", ")}.`);
      let score = gradeTask(t.data, x.answer), by = t.data.t === "karte" ? "selbst" : "regel", comment = "";
      if (t.data.t === "offen" && o.ai && typeof x.answer === "string" && x.answer.trim()) {
        try { const g = await o.ai.gradeOpen(t.data, x.answer, niveau(profile(r.profile))); score = g.score; comment = g.comment; by = "ki"; }
        catch (e) { console.warn("KI-Bewertung nicht möglich, Stichwörter zählen:", (e as Error).message); comment = "Nach Stichwörtern bewertet, die KI war nicht erreichbar."; }
      }
      return tx(db, () => { // während der KI-Bewertung kann dieselbe Antwort noch einmal angekommen sein
        const twice = again(); if (twice) return reply(twice);
        if (answered()) throw new AppError(409, "Diese Aufgabe ist schon beantwortet.");
        const c = concept(t.cid), p = profile(r.profile), now = day0(), card = t.data.t === "karte";
        const q = x.answer === "leicht" && card ? 5 : score === 1 ? 4 : score ? 3 : 1;
        const n = applyAnswer(c, { score, weight: WEIGHT[t.data.t], q, card }, p.rules, now), id = x.id ?? randomUUID();
        saveMemory(c.id, n); const prev = reviewTask(t.id, c.id, score, card ? x.answer : undefined, clock()); syncDue(c.id); n.due = dueOf(c.id, n.due);
        run("INSERT INTO answers (id, profile, run, cid, task, question, answer, score, graded_by, comment, before, after, day, created, state, card) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", id, p.id, runId, c.id, t.id, questionOf(t.data), JSON.stringify(x.answer), score, by, comment, c.mastery, n.mastery, now, stamp(), JSON.stringify(memory(c)), prev);
        if (score === 0 && !card) noteError(c.id, `Quiz: ${questionOf(t.data)}`, id);
        const a = reply(get("SELECT * FROM answers WHERE id = ?", id)!);
        return hide ? a : { ...a, due: n.due, status: statusOf(n, p.rules) };
      });
    },

    /** „Meine Antwort war richtig“: rechnet ab dem Stand vor der Antwort neu. Geht nur für die letzte Antwort zum Konzept. */
    acceptAnswer(id: string) {
      const a = get("SELECT * FROM answers WHERE id = ?", id); if (!a) throw missing("Antwort");
      return tx(db, () => {
        const t = task(a.task), r = getRun(a.run), p = profile(a.profile);
        if (t.data.t === "karte" || (r.mode === "test" && !r.closed)) throw new AppError(409, "Das geht hier nicht.");
        if (a.score === 1) return feedback(a);
        const c = concept(a.cid), last = get("SELECT id FROM answers WHERE cid = ? ORDER BY created DESC, rowid DESC LIMIT 1", a.cid)!;
        if (last.id !== id || c.mastery !== a.after || a.day !== day0()) throw new AppError(409, "Zu diesem Konzept wurde inzwischen weitergeübt.");
        const n = applyAnswer(JSON.parse(a.state), { score: 1, weight: WEIGHT[t.data.t], q: 4, card: false }, p.rules, a.day); saveMemory(c.id, n);
        if (a.card) run("UPDATE reviews SET card = ? WHERE task = ?", a.card, a.task); else run("DELETE FROM reviews WHERE task = ?", a.task);
        reviewTask(a.task, a.cid, 1, undefined, new Date(a.created)); syncDue(c.id); n.due = dueOf(c.id, n.due);
        run("UPDATE answers SET score = 1, graded_by = 'selbst', after = ? WHERE id = ?", n.mastery, id); run("DELETE FROM errors WHERE answer = ?", id);
        return { ...feedback(get("SELECT * FROM answers WHERE id = ?", id)!), due: n.due, status: statusOf(n, p.rules) };
      });
    },

    events: (pid: string, x: { from?: string; to?: string } = {}) => { profile(pid); return all("SELECT * FROM events WHERE profile = ? AND day >= ? AND day <= ? ORDER BY day, title", pid, x.from ?? "0000", x.to ?? "9999").map(toEvent).map(({ profile: _, ...e }) => e); },
    createEvent(pid: string, x: z.output<typeof Input.event>) {
      profile(pid); own(pid, x.cids); const id = x.id ?? randomUUID();
      if (x.day < day0() && !x.done) throw new AppError(400, "Der Termin liegt in der Vergangenheit. Bitte ein späteres Datum wählen oder als erledigt eintragen.");
      if (get("SELECT 1 FROM events WHERE id = ?", id)) throw new AppError(409, "Diesen Termin gibt es schon.");
      run("INSERT INTO events (id, profile, title, kind, day, path, cids, note, done) VALUES (?,?,?,?,?,?,?,?,?)", id, pid, x.title, x.kind, x.day, x.path, JSON.stringify(x.cids), x.note, Number(x.done));
      return { ...x, id };
    },
    /** Ein verschobener Termin rechnet seinen Lernplan neu. */
    updateEvent(id: string, x: z.output<typeof Input.eventPatch>) {
      const row = get("SELECT * FROM events WHERE id = ?", id); if (!row) throw missing("Termin");
      const old = toEvent(row), e = { ...old, ...x }; own(row.profile, added(e.cids, old.cids));
      if (x.day && x.day !== old.day && x.day < day0() && !e.done) throw new AppError(400, "Der Termin liegt in der Vergangenheit. Bitte ein späteres Datum wählen oder als erledigt eintragen.");
      return tx(db, () => {
        run("UPDATE events SET title = ?, kind = ?, day = ?, path = ?, cids = ?, note = ?, done = ? WHERE id = ?", e.title, e.kind, e.day, e.path, JSON.stringify(e.cids), e.note, Number(e.done), id);
        const p = profile(row.profile), end = addDays(e.day, -1);
        const scope = e.path !== old.path || JSON.stringify(e.cids) !== JSON.stringify(old.cids);
        if ((e.day !== old.day || scope) && end >= day0()) plans(p.id).filter((q) => q.eventId === id).forEach((q) => makePlan(p, { ...q, end, ...(scope ? { path: e.path, cids: e.cids } : {}) }, !scope));
        const { profile: _, ...out } = e as Row; return out;
      });
    },
    deleteEvent(id: string) { if (!run("DELETE FROM events WHERE id = ?", id).changes) throw missing("Termin"); },

    plans: (pid: string) => { profile(pid); return plans(pid); },
    /** Mit eventId übernimmt der Plan Thema und Konzepte des Termins und endet am Tag davor. */
    createPlan(pid: string, x: z.output<typeof Input.plan>) {
      const p = profile(pid); own(pid, x.cids);
      const row = x.eventId ? get("SELECT * FROM events WHERE id = ? AND profile = ?", x.eventId, pid) : undefined;
      if (x.eventId && !row) throw missing("Termin");
      // Ohne Termin: die nächste offene Schularbeit oder den nächsten Test im selben Fach/Thema übernehmen.
      const near = (a: string, b: string) => a === b || a.startsWith(b + "/") || b.startsWith(a + "/");
      const auto = !row && x.path && !x.cids.length ? service.events(pid, { from: addDays(day0(), 1) }).find((q) => !q.done && isExam(q.kind) && q.path && near(q.path, x.path)) : undefined;
      const e = (row && toEvent(row)) || auto, eventId = x.eventId ?? auto?.id ?? null;
      const last = e && addDays(e.day, -1), end = x.end && last && x.end > last ? last : x.end ?? last;
      if (!end) throw new AppError(400, "Bitte ein Zieldatum angeben.");
      if (end < day0()) throw new AppError(400, "Das Ziel liegt in der Vergangenheit oder heute ist schon der Termin.");
      if (end > addDays(day0(), 366)) throw new AppError(400, "Das Ziel darf höchstens ein Jahr entfernt sein.");
      const before = plans(pid).find((q) => (eventId ? q.eventId === eventId : q.id === x.id));
      return tx(db, () => makePlan(p, { id: before?.id ?? x.id ?? randomUUID(), items: before?.items, eventId, path: x.path || e?.path || "", cids: x.cids.length ? x.cids : e?.cids ?? [], end, minutes: x.minutes ?? p.minutes, days: x.days }));
    },
    updateStep(planId: string, stepId: string, x: z.output<typeof Input.step>) {
      const row = get("SELECT * FROM plans WHERE id = ?", planId); if (!row) throw missing("Lernplan");
      const p = toPlan(row); if (!p.items.some((s) => s.id === stepId)) throw missing("Schritt");
      return savePlan(row.profile, { ...p, items: p.items.map((s) => (s.id === stepId ? { ...s, ...x, ...(x.day && x.day !== s.day ? { moved: true } : {}) } : s)).sort((a, b) => a.day.localeCompare(b.day)) });
    },
    deletePlan(id: string) { if (!run("DELETE FROM plans WHERE id = ?", id).changes) throw missing("Lernplan"); },

    /** Was heute ansteht: fällige Konzepte, Schritte aus Lernplänen, Termine und die nächste Prüfung. */
    todayView(pid: string) {
      const p = profile(pid), now = day0(), cs = concepts(pid).filter((c) => c.type !== "journal"), title = new Map(cs.map((c) => [c.id, c.title]));
      const ev = service.events(pid), exam = ev.find((e) => !e.done && e.day >= now && isExam(e.kind)) ?? null, way = guide(p, cs);
      return { date: now, minutes: p.minutes,
        due: cs.filter((c) => c.due !== null && c.due <= now).sort((a, b) => a.due!.localeCompare(b.due!)).map((c) => ({ ...pickShort(view(c, p.rules)), cards: Number(get("SELECT COUNT(*) AS n FROM tasks WHERE cid = ? AND t = 'karte' AND status = 'aktiv'", c.id)!.n), dueTasks: Number(get("SELECT COUNT(*) AS n FROM reviews r JOIN tasks t ON t.id = r.task WHERE r.cid = ? AND r.due <= ? AND t.status = 'aktiv'", c.id, now)!.n) })),
        next: way.next.slice(0, 3).map((c) => pickShort(view(c, p.rules))),
        steps: plans(pid).flatMap((q) => q.items.filter((s) => !s.done && s.day <= now).map((s) => ({ ...s, planId: q.id, title: s.cid ? title.get(s.cid) ?? "" : q.path }))),
        events: ev.filter((e) => e.day === now), exam };
    },
    progress(pid: string, path = "") {
      const p = profile(pid), cs = concepts(pid).filter((c) => inPath(c, path)), count = { neu: 0, unsicher: 0, sicher: 0, gemeistert: 0 } as Record<string, number>;
      cs.forEach((c) => { count[statusOf(c, p.rules)]!++; });
      return { concepts: cs.length, average: cs.length ? Math.round((cs.reduce((a, c) => a + c.mastery, 0) / cs.length) * 100) / 100 : 0, status: count,
        weakest: cs.filter((c) => c.last_seen !== null && !isSafe(c, p.rules)).sort((a, b) => a.mastery - b.mastery).slice(0, 5).map((c) => pickShort(view(c, p.rules))) };
    },
  };
  return service;
}
const isExam = (kind: unknown) => kind === "schularbeit" || kind === "test";
/** Reihum je Fach, damit kein Fach aus „Als Nächstes“ verschwindet. Das Fach der nächsten Prüfung zuerst. */
const bySubject = <T extends { path: string }>(xs: T[], first: string) => {
  const subj = (p: string) => p.split("/")[0] ?? "", g = new Map<string, T[]>();
  if (first) g.set(subj(first), []);
  xs.forEach((x) => { const k = subj(x.path); g.set(k, [...(g.get(k) ?? []), x]); });
  const qs = [...g.values()], out: T[] = [];
  while (qs.some((q) => q.length)) qs.forEach((q) => { const x = q.shift(); if (x) out.push(x); });
  return out;
};
const pickShort = (c: Concept & { status: string }) => ({ id: c.id, title: c.title, path: c.path, tier: c.tier, status: c.status, mastery: c.mastery, due: c.due });
export { TaskSchema };
