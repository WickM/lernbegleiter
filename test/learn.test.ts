import assert from "node:assert/strict";
import test from "node:test";
import { addDays, applyAnswer, buildPlan, DEFAULT_RULES, isDate, learningPath, today, waitsFor, type Memory } from "../src/learn.ts";
import { gradeTask, parseNumber, publicTask, TaskSchema, type Task } from "../src/tasks.ts";

const fresh: Memory = { mastery: 0, ef: 2.5, reps: 0, interval: 0, due: null, last_seen: null };
const good = { score: 1, weight: 1, q: 4, card: false };

test("Datum: Zeitzone, Schaltjahr und Zeitumstellung", () => {
  assert.equal(today("Europe/Vienna", new Date("2026-12-25T23:30:00Z")), "2026-12-26");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29"); assert.equal(addDays("2027-03-27", 2), "2027-03-29");
  assert.equal(isDate("2027-02-30"), false);
});
test("Wiederholung: 1 Tag, 6 Tage, dann länger, bei Fehler zurück auf morgen", () => {
  let c = applyAnswer(fresh, good, DEFAULT_RULES, "2027-01-01"); assert.equal(c.due, "2027-01-02"); assert.equal(c.mastery, 0.1);
  assert.equal(applyAnswer(c, good, DEFAULT_RULES, "2027-01-01").due, "2027-01-02", "zweite Übung am selben Tag");
  c = applyAnswer(c, good, DEFAULT_RULES, "2027-01-02"); assert.equal(c.due, "2027-01-08");
  c = applyAnswer(c, good, DEFAULT_RULES, "2027-01-08"); assert.equal(c.interval, 15);
  c = applyAnswer(c, { score: 0, weight: 1, q: 1, card: false }, DEFAULT_RULES, "2027-01-23"); assert.equal(c.due, "2027-01-24"); assert.equal(c.mastery, 0.25);
  assert.equal(applyAnswer(c, { score: 0, weight: 0.4, q: 1, card: true }, DEFAULT_RULES, "2027-01-24").mastery, 0.25, "Karte kostet nichts");
});
test("Lernplan: Voraussetzungen zuerst, Test am letzten Lerntag, Minuten eingehalten", () => {
  const cs = [{ ...fresh, id: "b", prereq: ["a"] }, { ...fresh, id: "a", prereq: ["b2"] }, { ...fresh, id: "b2", prereq: ["a"] }];
  assert.equal(learningPath(cs).length, 3);
  let n = 0; const p = buildPlan([{ ...fresh, id: "b", prereq: ["a"] }, { ...fresh, id: "a", prereq: [] }], { start: "2027-01-04", end: "2027-01-15", minutes: 15, days: [true, true, true, true, true, false, false], busy: { "2027-01-04": 15 }, rules: DEFAULT_RULES, newId: () => String(n++) });
  assert.equal(p.items.at(-1)!.kind, "test"); assert.equal(p.items.at(-1)!.day, "2027-01-15"); assert.equal(p.missing, 0);
  assert.equal(p.items.find((x) => x.kind === "lernen")!.cid, "a"); assert.ok(p.items.every((x) => x.day > "2027-01-04"));
  const per: Record<string, number> = {}; p.items.forEach((x) => { per[x.day] = (per[x.day] ?? 0) + x.min; }); assert.ok(Object.values(per).every((m) => m <= 15));
});
test("Bewertung je Aufgabentyp", () => {
  const t = (x: unknown) => TaskSchema.parse(x);
  const gap = t({ t: "luecke", q: "____ und ____", gaps: [["Sauerstoff", "O2"], ["Wasser"]] });
  assert.equal(gradeTask(gap, ["Sauerstof", "wasser"]), 1); assert.equal(gradeTask(gap, ["O₂", "Luft"]), 0.5); assert.equal(gradeTask(gap, "x"), 0);
  const calc = t({ t: "rechnen", q: "1/2 + 1/4", sol: "3/4" });
  for (const v of ["3/4", "6/8", "0,75", " 0.75 "]) assert.equal(gradeTask(calc, v), 1, v); for (const v of ["4/3", "", "3/0"]) assert.equal(gradeTask(calc, v), 0, v);
  assert.equal(parseNumber("-1 1/2"), -1.5);
  const mc = t({ t: "mc", q: "?", right: "A", wrong: ["B", "C"] }); assert.equal(gradeTask(mc, "a"), 1); assert.equal(gradeTask(mc, "B"), 0);
  const order = t({ t: "reihe", q: "?", steps: ["1", "2", "3"] }); assert.equal(gradeTask(order, ["1", "2", "3"]), 1); assert.equal(gradeTask(order, ["1", "3", "2"]), 0.5);
  assert.throws(() => t({ t: "luecke", q: "ohne", gaps: [["x"]] })); assert.throws(() => t({ t: "mc", q: "?", right: "A", wrong: ["a"] }));
});
test("Die App bekommt nie die Lösung vorab", () => {
  const xs: Task[] = [{ t: "mc", q: "?", right: "GEHEIM", wrong: ["B"], why: "GRUND" }, { t: "luecke", q: "____", gaps: [["GEHEIM"]], why: "GRUND" }, { t: "rechnen", q: "?", sol: "GEHEIM", why: "GRUND" }, { t: "offen", q: "?", sol: "GEHEIM", keys: [["GEHEIM"]], why: "GRUND" }];
  xs.slice(1).forEach((x) => assert.doesNotMatch(JSON.stringify(publicTask("i", "c", x)), /GEHEIM|GRUND/)); assert.doesNotMatch(JSON.stringify(publicTask("i", "c", xs[0]!)), /GRUND|right/);
  for (let i = 0; i < 50; i++) assert.notDeepEqual((publicTask("id" + i, "c", { t: "reihe", q: "?", steps: ["1", "2", "3"], why: "" }) as any).steps, ["1", "2", "3"]);
});

test("Lernplan: Auffrischen kurz vor dem Test, wenn sonst eine lange Lücke bleibt", () => {
  let n = 0; const p = buildPlan([{ ...fresh, id: "a", prereq: [] }], { start: "2027-01-04", end: "2027-01-20", minutes: 15, days: [true, true, true, true, true, true, true], rules: DEFAULT_RULES, newId: () => String(n++) });
  const quiz = p.items.filter((x) => x.kind === "quiz"); assert.equal(quiz.length, 2); assert.ok(quiz[1]!.day >= "2027-01-17", quiz[1]!.day); assert.equal(p.missing, 0);
  const short = buildPlan([{ ...fresh, id: "a", prereq: [] }], { start: "2027-01-04", end: "2027-01-09", minutes: 15, days: [true, true, true, true, true, true, true], rules: DEFAULT_RULES, newId: () => String(n++) });
  assert.equal(short.items.filter((x) => x.kind === "quiz").length, 1, "kurzer Plan ohne Extra-Quiz");
});

test("Streak: Joker überbrückt einen Tag pro Woche, Rekord bleibt", async () => {
  const { streakOf } = await import("../src/learn.ts");
  // Mo 2026-12-21 bis So 2026-12-27
  assert.deepEqual(streakOf([], "2026-12-23"), { current: 0, best: 0, joker: true });
  assert.deepEqual(streakOf(["2026-12-21", "2026-12-22"], "2026-12-23"), { current: 2, best: 2, joker: true });
  assert.deepEqual(streakOf(["2026-12-21", "2026-12-23"], "2026-12-23"), { current: 2, best: 2, joker: false });
  assert.deepEqual(streakOf(["2026-12-21", "2026-12-23"], "2026-12-25"), { current: 0, best: 2, joker: false });
  assert.deepEqual(streakOf(["2026-12-20", "2026-12-22", "2026-12-24", "2026-12-25"], "2026-12-25"), { current: 2, best: 2, joker: false });
  // Joker der Vorwoche ist in der neuen Woche wieder frei
  assert.deepEqual(streakOf(["2026-12-26", "2026-12-28"], "2026-12-29"), { current: 2, best: 2, joker: true });
});

test("FSRS: gut verlängert, nochmal holt zurück, leicht weiter als gut", async () => {
  const { review, gradeOf } = await import("../src/srs.ts");
  const t0 = new Date("2027-01-04T10:00:00Z"), days = (d: Date) => Math.round((d.getTime() - t0.getTime()) / 864e5);
  const good = review(null, gradeOf(1), t0), easy = review(null, gradeOf(0, "leicht"), t0), again = review(null, gradeOf(0), t0);
  assert.ok(days(good.due) >= 1 && days(easy.due) > days(good.due)); assert.ok(days(again.due) <= 1);
  const later = review(good, gradeOf(1), good.due); assert.ok(later.scheduled_days > good.scheduled_days);
  const lapse = review(later, gradeOf(0, "nochmal"), later.due); assert.ok(lapse.scheduled_days < later.scheduled_days && lapse.scheduled_days <= 3 && lapse.lapses === 1);
  assert.equal(gradeOf(0.5), 2); assert.equal(gradeOf(1, "schwer"), 2);
});

test("Lernplan ohne Prüfung: kein Abschlusstest, der letzte Tag gehört dem Lernen", () => {
  let n = 0; const p = buildPlan([{ ...fresh, id: "a", prereq: [] }], { start: "2027-01-04", end: "2027-01-04", minutes: 15, days: [true, true, true, true, true, true, true], exam: false, rules: DEFAULT_RULES, newId: () => String(n++) });
  assert.deepEqual(p.items.map((x) => x.kind), ["lernen"]);
});
test("Wissensbaum: Reihenfolge je Ordner, Warten ohne Sackgasse", () => {
  const c = (id: string, tier: "" | "stamm" | "ast" | "blatt", prereq: string[] = [], path = "x") => ({ ...fresh, id, tier, prereq, path });
  assert.deepEqual(learningPath([c("b", "blatt"), c("a", "ast"), c("y", "stamm", [], "y"), c("s", "stamm")]).map((x) => x.id), ["s", "a", "b", "y"]);
  const w = waitsFor([c("s", "stamm", ["b"]), c("b", "blatt"), c("m", "ast", ["n"]), c("n", "ast", ["m"])], DEFAULT_RULES);
  assert.deepEqual([w.get("b"), w.get("s"), w.get("m"), w.get("n")], [[], ["b"], ["s"], ["s"]]);
});

test("Lernplan: Verschobenes bleibt, Folgeschritte rechnen ab dem neuen Tag", () => {
  let n = 0; const p = buildPlan([{ ...fresh, id: "a", prereq: [] }, { ...fresh, id: "b", prereq: [] }], { start: "2027-01-04", end: "2027-01-20", minutes: 300, days: [true, true, true, true, true, true, true], rules: DEFAULT_RULES, newId: () => String(n++),
    fixed: [{ id: "x", kind: "lernen", cid: "a", min: 10, day: "2027-01-08", done: false, moved: true }] });
  const day = (kind: string, cid: string) => p.items.find((s) => s.kind === kind && s.cid === cid)?.day;
  assert.deepEqual([day("lernen", "a"), day("karten", "a"), day("quiz", "a"), day("lernen", "b")], [undefined, "2027-01-09", "2027-01-11", "2027-01-04"]);
});
