import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import type { Config } from "./config.ts";
import { AppError, Input, TaskSchema, type Service } from "./service.ts";

export const safeEqual = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
export const bearer = (req: Request) => /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";

const COOKIE = "lernbegleiter", MAX_AGE = 90 * 864e5;
const TaskInput = z.object({ tasks: z.array(TaskSchema).min(1).max(50) });

export function apiRouter(service: Service, cfg: Config) {
  const r = express.Router();
  // Der Schlüssel hängt am Passwort: Ein neues Passwort meldet alle Geräte ab.
  const sign = (x: string) => createHmac("sha256", "anmeldung:" + cfg.password).update(x).digest("base64url");
  const validCookie = (req: Request) => {
    const v = (req.headers.cookie ?? "").split(/; */).find((c) => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1) ?? "";
    const [exp, rnd, sig] = v.split(".");
    return !!exp && !!rnd && !!sig && Number(exp) > Date.now() && safeEqual(sig, sign(`${exp}.${rnd}`));
  };

  // Bremst das Raten von Passwörtern: nach 10 Fehlversuchen insgesamt eine Minute Pause.
  let fails: number[] = [];
  const checkPassword = (given: string) => {
    fails = fails.filter((t) => t > Date.now() - 60_000);
    if (fails.length >= 10) throw new AppError(429, "Zu viele Versuche. Bitte warte eine Minute.");
    if (safeEqual(given, cfg.password)) return true;
    fails.push(Date.now()); return false;
  };

  const json = express.json({ limit: "1mb" }), photos = express.json({ limit: "20mb" });
  r.use((q, s, next) => (/^\/(profile\/[^/]+\/(quellen|assistent)|konzepte\/[^/]+\/chat)\/?$/.test(q.path) ? next() : json(q, s, next)));
  r.get("/status", (_q, s) => { s.json({ ok: true }); });
  r.post("/anmelden", (q, s) => {
    if (!checkPassword(z.object({ password: z.string().max(500) }).parse(q.body).password)) throw new AppError(401, "Das Passwort stimmt nicht.");
    const v = `${Date.now() + MAX_AGE}.${randomBytes(9).toString("base64url")}`;
    s.cookie(COOKIE, `${v}.${sign(v)}`, { httpOnly: true, sameSite: "strict", secure: q.secure, maxAge: MAX_AGE, encode: String }).json({ ok: true });
  });
  r.post("/abmelden", (_q, s) => { s.clearCookie(COOKIE).json({ ok: true }); });
  r.use((q, _s, next) => { if (validCookie(q) || (bearer(q) && checkPassword(bearer(q)))) return next(); throw new AppError(401, "Bitte anmelden."); });

  const id = (q: Request, k = "id") => String(q.params[k]);
  const text = (x: unknown) => (typeof x === "string" ? x : undefined);

  r.get("/info", (_q, s) => { s.json({ today: service.today(), ai: service.hasAi }); });
  r.get("/profile", (_q, s) => { s.json(service.profiles()); });
  r.post("/profile", (q, s) => { s.status(201).json(service.createProfile(Input.profile.parse(q.body))); });
  r.get("/profile/:id", (q, s) => { s.json(service.profile(id(q))); });
  r.patch("/profile/:id", (q, s) => { s.json(service.updateProfile(id(q), Input.profilePatch.parse(q.body))); });
  r.delete("/profile/:id", (q, s) => { service.deleteProfile(id(q), text(q.query.name) ?? ""); s.status(204).end(); });
  r.get("/profile/:id/export", (q, s) => { s.attachment("lernbegleiter-export.json").json(service.exportProfile(id(q))); });
  r.get("/profile/:id/alles", (q, s) => { s.json(service.snapshot(id(q))); });
  r.post("/profile/:id/quellen", photos, (q, s) => { s.status(202).json(service.createSource(id(q), Input.source.parse(q.body))); });
  r.get("/quellen/:id", (q, s) => { s.json(service.source(id(q))); });
  r.get("/quellen/:id/bilder/:n", (q, s) => { s.type("jpeg").set("Cache-Control", "private, max-age=86400").send(service.image(id(q), Number(q.params.n))); });
  r.delete("/quellen/:id", (q, s) => { service.deleteSource(id(q)); s.status(204).end(); });
  r.get("/profile/:id/heute", (q, s) => { s.json(service.todayView(id(q))); });
  r.get("/rangliste", (_q, s) => { s.json(service.ranking()); });
  r.get("/profile/:id/lernstand", (q, s) => { s.json(service.progress(id(q), text(q.query.path))); });

  r.get("/profile/:id/konzepte", (q, s) => { s.json(service.concepts(id(q), { path: text(q.query.path), q: text(q.query.q) })); });
  r.post("/profile/:id/ordnen", async (q, s) => { s.json(await service.suggestTree(id(q), Input.tree.parse(q.body).path)); });
  r.post("/profile/:id/lernkonzepte", (q, s) => { s.status(202).json(service.orderTopic(id(q), Input.topic.parse(q.body))); });
  r.get("/profile/:id/lernkonzepte", (q, s) => { s.json(service.topics(id(q))); });
  r.post("/lernkonzepte/:id/ergebnis", (q, s) => { s.json(service.deliverTopic(id(q), q.body)); });
  r.get("/lernkonzepte/:id", (q, s) => { s.json(service.topic(id(q))); });
  r.post("/lernkonzepte/:id/angelegt", (q, s) => { s.json(service.topicDone(id(q), Input.topicDone.parse(q.body))); });
  r.delete("/lernkonzepte/:id", (q, s) => { service.deleteTopic(id(q)); s.status(204).end(); });
  r.post("/konzepte/:id/lektion", (q, s) => { s.json(service.lesson(id(q), z.object({ neu: z.boolean().default(false) }).parse(q.body ?? {}).neu)); });
  r.post("/konzepte/:id/lektion/ueben", (q, s) => { s.json(service.practice(id(q), z.object({ frage: z.boolean().default(false) }).parse(q.body ?? {}).frage)); });
  r.post("/profile/:id/konzepte", (q, s) => { s.status(201).json(service.createConcept(id(q), Input.concept.parse(q.body))); });
  r.get("/konzepte/:id", (q, s) => { s.json(service.concept(id(q))); });
  r.patch("/konzepte/:id", (q, s) => { s.json(service.updateConcept(id(q), Input.conceptPatch.parse(q.body))); });
  r.delete("/konzepte/:id", (q, s) => { service.deleteConcept(id(q)); s.status(204).end(); });

  r.post("/konzepte/:id/chat", photos, async (q, s) => { s.json(await service.chat(id(q), Input.chat.parse(q.body))); });
  r.delete("/konzepte/:id/chat", (q, s) => { service.resetChat(id(q)); s.status(204).end(); });
  r.delete("/fehler/:id", (q, s) => { service.deleteError(id(q)); s.status(204).end(); });

  r.post("/profile/:id/assistent", photos, async (q, s) => { s.json(await service.help(id(q), Input.chat.parse(q.body))); });
  r.post("/profile/:id/assistent/:vorschlag", (q, s) => { s.json(service.decide(id(q), id(q, "vorschlag"), z.object({ ok: z.boolean() }).parse(q.body).ok)); });
  r.delete("/profile/:id/assistent", (q, s) => { service.resetHelp(id(q)); s.status(204).end(); });

  r.get("/konzepte/:id/aufgaben", (q, s) => { s.json(service.tasks(id(q))); });
  r.post("/konzepte/:id/aufgaben", (q, s) => { s.status(201).json(service.addTasks(id(q), TaskInput.parse(q.body).tasks, "hand")); });
  r.post("/konzepte/:id/aufgaben/erzeugen", (q, s) => { s.status(202).json(service.generate(id(q), Input.generate.parse(q.body ?? {}))); });
  r.get("/auftraege/:id", (q, s) => { s.json(service.job(id(q))); });
  r.post("/aufgaben/:id/melden", (q, s) => { s.json(service.setTaskStatus(id(q), "gemeldet")); });
  r.post("/konzepte/:id/entwuerfe/freigeben", (q, s) => { s.json(service.releaseDrafts(id(q))); });
  r.post("/aufgaben/:id/freigeben", (q, s) => { s.json(service.setTaskStatus(id(q), "aktiv")); });
  r.delete("/aufgaben/:id", (q, s) => { service.deleteTask(id(q)); s.status(204).end(); });

  r.post("/profile/:id/durchlaeufe", (q, s) => { s.status(201).json(service.startRun(id(q), Input.run.parse(q.body))); });
  r.get("/durchlaeufe/:id", (q, s) => { s.json(service.run(id(q))); });
  r.post("/durchlaeufe/:id/antworten", async (q, s) => { s.json(await service.answer(id(q), Input.answer.parse(q.body))); });
  r.post("/antworten/:id/richtig", (q, s) => { s.json(service.acceptAnswer(id(q))); });
  r.post("/durchlaeufe/:id/abschliessen", (q, s) => { s.json(service.closeRun(id(q))); });

  r.get("/profile/:id/termine", (q, s) => { s.json(service.events(id(q), { from: text(q.query.von), to: text(q.query.bis) })); });
  r.post("/profile/:id/termine", (q, s) => { s.status(201).json(service.createEvent(id(q), Input.event.parse(q.body))); });
  r.patch("/termine/:id", (q, s) => { s.json(service.updateEvent(id(q), Input.eventPatch.parse(q.body))); });
  r.delete("/termine/:id", (q, s) => { service.deleteEvent(id(q)); s.status(204).end(); });

  r.get("/profile/:id/lernplaene", (q, s) => { s.json(service.plans(id(q))); });
  r.post("/profile/:id/lernplaene", (q, s) => { s.status(201).json(service.createPlan(id(q), Input.plan.parse(q.body))); });
  r.patch("/lernplaene/:id/schritte/:step", (q, s) => { s.json(service.updateStep(id(q), id(q, "step"), Input.step.parse(q.body))); });
  r.delete("/lernplaene/:id", (q, s) => { service.deletePlan(id(q)); s.status(204).end(); });

  r.use((_q, _s) => { throw new AppError(404, "Diese Adresse gibt es nicht."); });
  return r;
}

export function errorHandler(e: unknown, _q: Request, s: Response, next: NextFunction) {
  if (s.headersSent) return next(e);
  if (e instanceof AppError) { s.locals.fehler = e.message; return void s.status(e.status).json({ fehler: e.message }); }
  if (e instanceof z.ZodError) { const m = e.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ` : "") + i.message).join(" "); s.locals.fehler = m; return void s.status(400).json({ fehler: m }); }
  const status = (e as { status?: number }).status;
  if (status && status < 500) return void s.status(status).json({ fehler: "Die Anfrage ist ungültig." });
  console.error(e); s.status(500).json({ fehler: "Interner Fehler." });
}
