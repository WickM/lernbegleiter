import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Ai } from "./ai.ts";
import { tx } from "./db.ts";
import { addDays, applyAnswer, buildPlan, DEFAULT_RULES, isDate, isSafe, learningPath, statusOf, today, type Memory, type Rules, type Step } from "./learn.ts";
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
const level = z.enum(["einfach", "normal", "detailliert"]);
const days = z.array(z.boolean()).length(7).refine((d) => d.some(Boolean), "Mindestens ein Lerntag.");
const types = z.array(z.enum(TYPES as [TaskType, ...TaskType[]])).min(1);
const RulesSchema = z.object({ safe: z.number().min(0.05).max(0.95), master: z.number().max(1), gain: z.number().min(0.01).max(0.5), loss: z.number().min(0).max(0.5) }).refine((r) => r.master > r.safe, "„gemeistert“ muss über „sicher“ liegen.");

export const Input = {
  profile: z.object({ name, level: level.default("einfach"), goal: z.string().max(300).default(""), minutes: z.number().int().min(5).max(240).default(15), rules: RulesSchema.default(DEFAULT_RULES) }),
  profilePatch: z.object({ name, level, goal: z.string().max(300), minutes: z.number().int().min(5).max(240), rules: RulesSchema }).partial(),
  concept: z.object({ title: name, path, body: z.string().max(50_000).default(""), source: z.string().max(300).default(""), tags: z.array(z.string().max(60)).max(20).default([]), prereq: ids.default([]) }),
  conceptPatch: z.object({ title: name, path, body: z.string().max(50_000), source: z.string().max(300), tags: z.array(z.string().max(60)).max(20), prereq: ids }).partial(),
  generate: z.object({ n: z.number().int().min(1).max(20).default(12), types: types.default(TYPES) }),
  run: z.object({ mode: z.enum(["quiz", "test", "karten"]), path: path.default(""), cids: ids.default([]), types: types.optional(), n: z.number().int().min(1).max(50).default(8), due: z.boolean().default(false) }),
  answer: z.object({ id: z.uuid().optional(), task: z.string(), answer: z.union([z.string().max(8000), z.array(z.string().max(1000)).max(10)]) }),
  event: z.object({ title: name, kind: z.enum(["schularbeit", "test", "hausuebung", "sonstiges"]), day, path: path.default(""), cids: ids.default([]), note: z.string().max(1000).default(""), done: z.boolean().default(false) }),
  eventPatch: z.object({ title: name, kind: z.enum(["schularbeit", "test", "hausuebung", "sonstiges"]), day, path, cids: ids, note: z.string().max(1000), done: z.boolean() }).partial(),
  plan: z.object({ eventId: z.string().nullable().default(null), path: path.default(""), cids: ids.default([]), end: day.optional(), minutes: z.number().int().min(5).max(240).optional(), days: days.default([true, true, true, true, true, false, true]) }),
  step: z.object({ done: z.boolean(), day }).partial(),
};

type Row = Record<string, any>;
export type Profile = { id: string; name: string; level: string; goal: string; minutes: number; rules: Rules; created: string };
export type Concept = Memory & { id: string; profile: string; title: string; path: string; body: string; source: string; tags: string[]; prereq: string[]; created: string };
export type Plan = { id: string; eventId: string | null; path: string; cids: string[]; end: string; minutes: number; days: boolean[]; items: Step[]; missing: number };

export type Service = ReturnType<typeof createService>;
export function createService(db: DatabaseSync, o: { tz: string; approve: boolean; ai: Ai | null; now?: () => Date }) {
  const clock = () => (o.now?.() ?? new Date());
  const day0 = () => today(o.tz, clock());
  const stamp = () => clock().toISOString();
  const all = (sql: string, ...a: any[]) => db.prepare(sql).all(...a) as Row[];
  const get = (sql: string, ...a: any[]) => db.prepare(sql).get(...a) as Row | undefined;
  const run = (sql: string, ...a: any[]) => db.prepare(sql).run(...a);

  const toProfile = (r: Row) => ({ ...r, rules: JSON.parse(r.rules) }) as Profile;
  const toConcept = (r: Row) => ({ ...r, tags: JSON.parse(r.tags), prereq: JSON.parse(r.prereq) }) as Concept;
  const toEvent = (r: Row) => ({ ...r, cids: JSON.parse(r.cids) as string[], done: !!r.done }) as Row & { id: string; path: string; cids: string[]; day: string; kind: string; title: string; done: boolean };
  const toPlan = (r: Row) => { const { profile: _, ...x } = r; return { ...x, cids: JSON.parse(r.cids), days: JSON.parse(r.days), items: JSON.parse(r.items) } as Plan; };

  const profile = (id: string) => { const r = get("SELECT * FROM profiles WHERE id = ?", id); if (!r) throw missing("Profil"); return toProfile(r); };
  const concept = (id: string) => { const r = get("SELECT * FROM concepts WHERE id = ?", id); if (!r) throw missing("Konzept"); return toConcept(r); };
  const concepts = (pid: string) => all("SELECT * FROM concepts WHERE profile = ? ORDER BY path, created, title", pid).map(toConcept);
  const task = (id: string) => { const r = get("SELECT * FROM tasks WHERE id = ?", id); if (!r) throw missing("Aufgabe"); return { ...r, data: JSON.parse(r.data) as Task } as { id: string; cid: string; status: string; origin: string; data: Task }; };
  const view = (c: Concept, r: Rules) => ({ ...c, status: statusOf(c, r) });
  const inPath = (c: Concept, p: string) => p === "" || c.path === p || c.path.startsWith(p + "/");
  /** Leere cids heißt alles aus dem Ordner oder Fach. */
  const scope = (cs: Concept[], x: { path: string; cids: string[] }) => cs.filter((c) => (x.cids.length ? x.cids.includes(c.id) : inPath(c, x.path)));
  const own = (pid: string, cids: string[]) => { const known = new Set(all("SELECT id FROM concepts WHERE profile = ?", pid).map((r) => r.id)); if (cids.some((c) => !known.has(c))) throw new AppError(400, "Ein Konzept gehört nicht zu diesem Profil."); };
  const unique = <T>(f: () => T, message: string): T => { try { return f(); } catch (e) { if (/UNIQUE/.test(String(e))) throw new AppError(409, message); throw e; } };

  const plans = (pid: string) => all("SELECT * FROM plans WHERE profile = ? ORDER BY end", pid).map(toPlan);
  const savePlan = (pid: string, p: Plan) => { run(`INSERT INTO plans (id, profile, eventId, path, cids, end, minutes, days, items, missing) VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET eventId = excluded.eventId, path = excluded.path, cids = excluded.cids, end = excluded.end, minutes = excluded.minutes, days = excluded.days, items = excluded.items, missing = excluded.missing`,
    p.id, pid, p.eventId, p.path, JSON.stringify(p.cids), p.end, p.minutes, JSON.stringify(p.days), JSON.stringify(p.items), p.missing); return p; };
  /** Rechnet einen Plan (neu). Erledigte Schritte bleiben, andere Pläne belegen ihre Minuten. */
  const makePlan = (p: Profile, x: Omit<Plan, "items" | "missing"> & { items?: Step[] }) => {
    const busy: Record<string, number> = {};
    plans(p.id).filter((q) => q.id !== x.id).flatMap((q) => q.items).filter((s) => !s.done).forEach((s) => { busy[s.day] = (busy[s.day] ?? 0) + s.min; });
    const kept = (x.items ?? []).filter((s) => s.done);
    const cs = scope(concepts(p.id), x);
    if (!cs.length) throw new AppError(400, "Zu diesem Thema gibt es noch keine Konzepte.");
    const b = buildPlan(cs, { start: day0(), end: x.end, minutes: x.minutes, days: x.days, busy, rules: p.rules, newId: randomUUID });
    const items = [...kept, ...b.items.filter((s) => !kept.some((k) => k.kind === s.kind && k.cid === s.cid))].sort((a, c) => a.day.localeCompare(c.day));
    return savePlan(p.id, { ...x, items, missing: b.missing });
  };

  const addTasks = (cid: string, xs: Task[], origin: string, status: string) => xs.reduce((n, x) => n + Number(run("INSERT OR IGNORE INTO tasks (id, cid, t, data, status, origin, created) VALUES (?,?,?,?,?,?,?)", randomUUID(), cid, x.t, JSON.stringify(x), status, origin, stamp()).changes), 0);
  const machineStatus = o.approve ? "entwurf" : "aktiv";

  /** Schwächste Konzepte zuerst, reihum je eine Aufgabe und dabei die Typen gemischt. Lange nicht gefragte Aufgaben zuerst. */
  const pick = (cs: Concept[], ts: TaskType[], n: number) => {
    const queues = [...cs].sort((a, b) => a.mastery - b.mastery).map((c) => {
      const xs = all(`SELECT t.id, t.t FROM tasks t LEFT JOIN (SELECT task, MAX(created) AS last FROM answers GROUP BY task) a ON a.task = t.id
        WHERE t.cid = ? AND t.status = 'aktiv' ORDER BY COALESCE(a.last, ''), t.created`, c.id).filter((x) => ts.includes(x.t));
      const by = ts.map((t) => xs.filter((x) => x.t === t)); const out: string[] = [];
      while (by.some((q) => q.length)) by.forEach((q) => { const x = q.shift(); if (x) out.push(x.id); });
      return out;
    });
    const out: string[] = [];
    while (out.length < n && queues.some((q) => q.length)) for (const q of queues) { const x = q.shift(); if (x && out.length < n) out.push(x); }
    return out;
  };

  const getRun = (id: string) => { const r = get("SELECT * FROM runs WHERE id = ?", id); if (!r) throw missing("Durchlauf"); return { ...r, tasks: JSON.parse(r.tasks) as string[], closed: !!r.closed } as { id: string; profile: string; mode: "quiz" | "test" | "karten"; tasks: string[]; closed: boolean }; };
  const feedback = (a: Row) => ({ id: a.id, task: a.task, cid: a.cid, question: a.question, answer: JSON.parse(a.answer), score: a.score, gradedBy: a.graded_by, comment: a.comment, before: a.before, after: a.after });
  const runView = (id: string) => {
    const r = getRun(id), done = all("SELECT * FROM answers WHERE run = ? ORDER BY created, rowid", id), open = r.mode === "test" && !r.closed;
    const ts = r.tasks.flatMap((t) => { try { const x = task(t); return [publicTask(x.id, x.cid, x.data)]; } catch { return []; } });
    return { id, mode: r.mode, closed: r.closed, tasks: ts, answered: [...new Set(done.map((a) => a.task))], ...(open ? {} : { answers: done.map(feedback), points: done.reduce((n, a) => n + a.score, 0) }) };
  };

  let working = false;
  const queue = async () => { // eine Erzeugung nach der anderen
    if (working || !o.ai) return; working = true;
    try {
      for (let j; (j = get("SELECT * FROM jobs WHERE status = 'wartet' ORDER BY created LIMIT 1"));) {
        const { cid, n, types: ts } = { cid: j.cid as string, ...(JSON.parse(j.message) as { n: number; types: TaskType[] }) };
        try {
          const c = concept(cid), p = profile(c.profile);
          const have = all("SELECT data FROM tasks WHERE cid = ?", cid).map((r) => questionOf(JSON.parse(r.data)));
          const xs = await o.ai.createTasks(c, p.level, ts, n, have);
          const added = tx(db, () => addTasks(cid, xs, "ki", machineStatus));
          run("UPDATE jobs SET status = 'fertig', added = ?, message = ? WHERE id = ?", added, added < n ? `${n - added} Vorschläge haben die Prüfung nicht bestanden oder waren doppelt.` : "", j.id);
        } catch (e) { run("UPDATE jobs SET status = 'fehler', message = ? WHERE id = ?", e instanceof z.ZodError ? "Die KI hat ein falsches Format geliefert." : String((e as Error).message).slice(0, 300), j.id); }
      }
    } finally { working = false; }
  };

  const service = {
    today: day0, hasAi: !!o.ai, resume: queue,
    profiles: () => all("SELECT * FROM profiles ORDER BY created").map(toProfile),
    profile,
    createProfile(x: z.output<typeof Input.profile>) {
      const id = randomUUID();
      unique(() => run("INSERT INTO profiles (id, name, level, goal, minutes, rules, created) VALUES (?,?,?,?,?,?,?)", id, x.name, x.level, x.goal, x.minutes, JSON.stringify(x.rules), stamp()), "Dieses Profil gibt es schon.");
      return profile(id);
    },
    updateProfile(id: string, x: z.output<typeof Input.profilePatch>) {
      const p = { ...profile(id), ...x };
      unique(() => run("UPDATE profiles SET name = ?, level = ?, goal = ?, minutes = ?, rules = ? WHERE id = ?", p.name, p.level, p.goal, p.minutes, JSON.stringify(p.rules), id), "Dieses Profil gibt es schon.");
      return p;
    },
    deleteProfile(id: string, confirm: string) {
      if (profile(id).name !== confirm) throw new AppError(400, "Zum Löschen bitte den Namen des Profils bestätigen.");
      run("DELETE FROM profiles WHERE id = ?", id);
    },
    exportProfile(id: string) {
      const p = profile(id);
      return { exported: stamp(), profile: p, concepts: concepts(id), tasks: all("SELECT t.* FROM tasks t JOIN concepts c ON c.id = t.cid WHERE c.profile = ?", id).map((t) => ({ ...t, data: JSON.parse(t.data) })), answers: all("SELECT * FROM answers WHERE profile = ? ORDER BY created", id), events: service.events(id), plans: plans(id) };
    },

    concepts: (pid: string, x: { path?: string; q?: string } = {}) => { const p = profile(pid), q = (x.q ?? "").toLowerCase(); return concepts(pid).filter((c) => inPath(c, x.path ?? "") && (c.title + c.tags.join()).toLowerCase().includes(q)).map((c) => view(c, p.rules)); },
    concept(id: string) {
      const c = concept(id);
      return { ...view(c, profile(c.profile).rules), taskCount: Object.fromEntries(all("SELECT t, COUNT(*) AS n FROM tasks WHERE cid = ? AND status = 'aktiv' GROUP BY t", id).map((r) => [r.t, r.n])),
        errors: all("SELECT question, answer, day FROM answers WHERE cid = ? AND score = 0 AND graded_by <> 'selbst' ORDER BY created DESC LIMIT 10", id).map((r) => ({ ...r, answer: JSON.parse(r.answer) })) };
    },
    createConcept(pid: string, x: z.output<typeof Input.concept>) {
      profile(pid); own(pid, x.prereq); const id = randomUUID();
      unique(() => run("INSERT INTO concepts (id, profile, title, path, body, source, tags, prereq, created) VALUES (?,?,?,?,?,?,?,?,?)", id, pid, x.title, x.path, x.body, x.source, JSON.stringify(x.tags), JSON.stringify(x.prereq), stamp()), `„${x.title}“ gibt es in diesem Profil schon.`);
      return service.concept(id);
    },
    updateConcept(id: string, x: z.output<typeof Input.conceptPatch>) {
      const c = { ...concept(id), ...x }; own(c.profile, c.prereq);
      if (c.prereq.includes(id)) throw new AppError(400, "Ein Konzept kann nicht seine eigene Voraussetzung sein.");
      unique(() => run("UPDATE concepts SET title = ?, path = ?, body = ?, source = ?, tags = ?, prereq = ? WHERE id = ?", c.title, c.path, c.body, c.source, JSON.stringify(c.tags), JSON.stringify(c.prereq), id), `„${c.title}“ gibt es in diesem Profil schon.`);
      return service.concept(id);
    },
    deleteConcept(id: string) { concept(id); run("DELETE FROM concepts WHERE id = ?", id); },

    /** Vollständige Aufgaben mit Lösung, für die Verwaltung durch Erwachsene. */
    tasks: (cid: string) => { concept(cid); return all("SELECT * FROM tasks WHERE cid = ? ORDER BY created", cid).map((t) => ({ id: t.id, status: t.status, origin: t.origin, data: JSON.parse(t.data) as Task })); },
    addTasks(cid: string, xs: Task[], origin: "hand" | "mcp") { concept(cid); return { added: tx(db, () => addTasks(cid, xs, origin, origin === "hand" ? "aktiv" : machineStatus)) }; },
    setTaskStatus(id: string, status: "aktiv" | "gemeldet") { task(id); run("UPDATE tasks SET status = ? WHERE id = ?", status, id); return { id, status }; },
    deleteTask(id: string) { task(id); run("DELETE FROM tasks WHERE id = ?", id); },
    generate(cid: string, x: z.output<typeof Input.generate>) {
      concept(cid); if (!o.ai) throw new AppError(503, "Es ist keine KI verbunden. Bitte LLM_URL setzen.");
      const open = get("SELECT * FROM jobs WHERE cid = ? AND status = 'wartet'", cid); if (open) return service.job(open.id);
      const id = randomUUID(); run("INSERT INTO jobs (id, cid, status, message, created) VALUES (?,?,'wartet',?,?)", id, cid, JSON.stringify(x), stamp());
      void queue(); return service.job(id);
    },
    job(id: string) { const j = get("SELECT * FROM jobs WHERE id = ?", id); if (!j) throw missing("Auftrag"); return { id, cid: j.cid, status: j.status, added: j.added, message: j.status === "wartet" ? "" : j.message }; },

    startRun(pid: string, x: z.output<typeof Input.run>) {
      profile(pid); own(pid, x.cids);
      let cs = scope(concepts(pid), x); if (x.due) cs = cs.filter((c) => c.due !== null && c.due <= day0());
      const ts: TaskType[] = x.mode === "karten" ? ["karte"] : (x.types ?? TYPES).filter((t) => t !== "karte");
      const picked = pick(cs, ts, x.n);
      if (!picked.length) throw new AppError(404, x.mode === "karten" ? "Dazu gibt es noch keine Karteikarten." : "Dazu gibt es noch keine Aufgaben.");
      const id = randomUUID(); run("INSERT INTO runs (id, profile, mode, tasks, created) VALUES (?,?,?,?,?)", id, pid, x.mode, JSON.stringify(picked), stamp());
      return runView(id);
    },
    run: runView,
    closeRun(id: string) { getRun(id); run("UPDATE runs SET closed = 1 WHERE id = ?", id); return runView(id); },
    /** Bewertet eine Antwort und rechnet Mastery und Termin neu. Dieselbe id zweimal zu schicken zählt nur einmal. */
    async answer(runId: string, x: z.output<typeof Input.answer>) {
      const r = getRun(runId), hide = r.mode === "test";
      const reply = (a: Row, t?: Task) => (hide ? { id: a.id, saved: true } : { ...feedback(a), ...(t ? { solution: solutionOf(t), why: t.t === "karte" ? "" : t.why } : {}) });
      const again = () => { const a = x.id && get("SELECT * FROM answers WHERE id = ?", x.id); if (a && a.run !== runId) throw new AppError(409, "Diese Antwort-Id ist schon vergeben."); return a; };
      if (!r.tasks.includes(x.task)) throw new AppError(400, "Diese Aufgabe gehört nicht zum Durchlauf.");
      const t = task(x.task), old = again(); if (old) return reply(old, t.data);
      if (r.closed) throw new AppError(409, "Dieser Durchlauf ist abgeschlossen.");
      const answered = () => r.mode !== "karten" && !!get("SELECT 1 FROM answers WHERE run = ? AND task = ?", runId, x.task);
      if (answered()) throw new AppError(409, "Diese Aufgabe ist schon beantwortet.");
      if (t.data.t === "karte" && !(RATINGS as readonly unknown[]).includes(x.answer)) throw new AppError(400, `Karten bewertest du mit ${RATINGS.join(", ")}.`);
      let score = gradeTask(t.data, x.answer), by = t.data.t === "karte" ? "selbst" : "regel", comment = "";
      if (t.data.t === "offen" && o.ai && typeof x.answer === "string" && x.answer.trim()) {
        try { const g = await o.ai.gradeOpen(t.data, x.answer, profile(r.profile).level); score = g.score; comment = g.comment; by = "ki"; }
        catch (e) { console.warn("KI-Bewertung nicht möglich, Stichwörter zählen:", (e as Error).message); comment = "Nach Stichwörtern bewertet, die KI war nicht erreichbar."; }
      }
      return tx(db, () => { // während der KI-Bewertung kann dieselbe Antwort noch einmal angekommen sein
        const twice = again(); if (twice) return reply(twice, t.data);
        if (answered()) throw new AppError(409, "Diese Aufgabe ist schon beantwortet.");
        const c = concept(t.cid), p = profile(r.profile), now = day0(), card = t.data.t === "karte";
        const q = x.answer === "leicht" && card ? 5 : score === 1 ? 4 : score ? 3 : 1;
        const n = applyAnswer(c, { score, weight: WEIGHT[t.data.t], q, card }, p.rules, now), id = x.id ?? randomUUID();
        run("UPDATE concepts SET mastery = ?, ef = ?, reps = ?, interval = ?, due = ?, last_seen = ? WHERE id = ?", n.mastery, n.ef, n.reps, n.interval, n.due, n.last_seen, c.id);
        run("INSERT INTO answers (id, profile, run, cid, task, question, answer, score, graded_by, comment, before, after, day, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", id, p.id, runId, c.id, t.id, questionOf(t.data), JSON.stringify(x.answer), score, by, comment, c.mastery, n.mastery, now, stamp());
        const a = reply(get("SELECT * FROM answers WHERE id = ?", id)!, t.data);
        return hide ? a : { ...a, due: n.due, status: statusOf(n, p.rules) };
      });
    },

    events: (pid: string, x: { from?: string; to?: string } = {}) => { profile(pid); return all("SELECT * FROM events WHERE profile = ? AND day >= ? AND day <= ? ORDER BY day, title", pid, x.from ?? "0000", x.to ?? "9999").map(toEvent).map(({ profile: _, ...e }) => e); },
    createEvent(pid: string, x: z.output<typeof Input.event>) {
      profile(pid); own(pid, x.cids); const id = randomUUID();
      run("INSERT INTO events (id, profile, title, kind, day, path, cids, note, done) VALUES (?,?,?,?,?,?,?,?,?)", id, pid, x.title, x.kind, x.day, x.path, JSON.stringify(x.cids), x.note, Number(x.done));
      return { id, ...x };
    },
    /** Ein verschobener Termin rechnet seinen Lernplan neu. */
    updateEvent(id: string, x: z.output<typeof Input.eventPatch>) {
      const row = get("SELECT * FROM events WHERE id = ?", id); if (!row) throw missing("Termin");
      const old = toEvent(row), e = { ...old, ...x }; own(row.profile, e.cids);
      return tx(db, () => {
        run("UPDATE events SET title = ?, kind = ?, day = ?, path = ?, cids = ?, note = ?, done = ? WHERE id = ?", e.title, e.kind, e.day, e.path, JSON.stringify(e.cids), e.note, Number(e.done), id);
        const p = profile(row.profile), end = addDays(e.day, -1);
        if (e.day !== old.day && end >= day0()) plans(p.id).filter((q) => q.eventId === id).forEach((q) => makePlan(p, { ...q, end }));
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
      const e = row && toEvent(row), end = x.end ?? (e && addDays(e.day, -1));
      if (!end) throw new AppError(400, "Bitte ein Zieldatum angeben.");
      if (end < day0()) throw new AppError(400, "Das Ziel liegt in der Vergangenheit oder heute ist schon der Termin.");
      if (end > addDays(day0(), 366)) throw new AppError(400, "Das Ziel darf höchstens ein Jahr entfernt sein.");
      const before = x.eventId ? plans(pid).find((q) => q.eventId === x.eventId) : undefined;
      return tx(db, () => makePlan(p, { id: before?.id ?? randomUUID(), items: before?.items, eventId: x.eventId, path: x.path || e?.path || "", cids: x.cids.length ? x.cids : e?.cids ?? [], end, minutes: x.minutes ?? p.minutes, days: x.days }));
    },
    updateStep(planId: string, stepId: string, x: z.output<typeof Input.step>) {
      const row = get("SELECT * FROM plans WHERE id = ?", planId); if (!row) throw missing("Lernplan");
      const p = toPlan(row); if (!p.items.some((s) => s.id === stepId)) throw missing("Schritt");
      return savePlan(row.profile, { ...p, items: p.items.map((s) => (s.id === stepId ? { ...s, ...x } : s)).sort((a, b) => a.day.localeCompare(b.day)) });
    },
    deletePlan(id: string) { if (!run("DELETE FROM plans WHERE id = ?", id).changes) throw missing("Lernplan"); },

    /** Was heute ansteht: fällige Konzepte, Schritte aus Lernplänen, Termine und die nächste Prüfung. */
    todayView(pid: string) {
      const p = profile(pid), now = day0(), cs = concepts(pid), title = new Map(cs.map((c) => [c.id, c.title]));
      const ev = service.events(pid);
      return { date: now, minutes: p.minutes,
        due: cs.filter((c) => c.due !== null && c.due <= now).sort((a, b) => a.due!.localeCompare(b.due!)).map((c) => ({ ...pickShort(view(c, p.rules)), cards: Number(get("SELECT COUNT(*) AS n FROM tasks WHERE cid = ? AND t = 'karte' AND status = 'aktiv'", c.id)!.n) })),
        next: learningPath(cs).filter((c) => c.last_seen === null).slice(0, 3).map((c) => pickShort(view(c, p.rules))),
        steps: plans(pid).flatMap((q) => q.items.filter((s) => !s.done && s.day <= now).map((s) => ({ ...s, planId: q.id, title: s.cid ? title.get(s.cid) ?? "" : q.path }))),
        events: ev.filter((e) => e.day === now), exam: ev.find((e) => !e.done && e.day >= now && (e.kind === "schularbeit" || e.kind === "test")) ?? null };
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
const pickShort = (c: Concept & { status: string }) => ({ id: c.id, title: c.title, path: c.path, status: c.status, mastery: c.mastery, due: c.due });
export { TaskSchema };
