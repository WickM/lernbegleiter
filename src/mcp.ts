import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import { z } from "zod";
import { bearer, safeEqual } from "./api.ts";
import { TIERS } from "./learn.ts";
import { AppError, Input, SCHOOLS, TaskSchema, type Service } from "./service.ts";

/** Werkzeuge für OpenClaw. Absichtlich ohne Löschen und ohne Zugriff auf Antworten im Wortlaut. */
function build(service: Service) {
  const m = new McpServer({ name: "lernbegleiter", version: "0.1.0" }, { instructions: "Lernbegleiter der Familie. Rufe zuerst profile_auflisten auf. Datumswerte sind JJJJ-MM-TT. Konzepte bilden einen Wissensbaum: stamm = Grundidee, ast = großer Teil, blatt = Einzelheit. Zuerst kommt der Stamm. Mastery und Termine rechnet der Server, sie lassen sich hier nicht setzen." });
  const answer = (f: () => unknown) => {
    try { return { content: [{ type: "text" as const, text: JSON.stringify(f()) }] }; }
    catch (e) { if (e instanceof AppError) return { isError: true, content: [{ type: "text" as const, text: e.message }] }; throw e; }
  };
  const profil = z.string().describe("Name oder Id des Profils");
  const pid = (x: string) => { const p = service.profiles().find((q) => q.id === x || q.name.toLowerCase() === x.trim().toLowerCase()); if (!p) throw new AppError(404, "Profil nicht gefunden."); return p.id; };
  const cid = (p: string, x: string) => { const c = service.concepts(p).find((q) => q.id === x || q.title.toLowerCase() === x.trim().toLowerCase()); if (!c) throw new AppError(404, `Konzept „${x}“ nicht gefunden.`); return c.id; };
  const read = { annotations: { readOnlyHint: true, openWorldHint: false } }, write = { annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } };
  const konzepte = z.array(z.string()).default([]).describe("Titel oder Ids. Leer heißt alles aus dem Ordner.");
  const stufe = z.enum(["", ...TIERS]).describe("stamm = Grundidee des Themas, ast = großer Teil, blatt = Einzelheit, leer = nicht eingeordnet");
  const ordner = z.string().default("").describe("Fach oder Fach/Thema, zum Beispiel Biologie/Photosynthese");

  m.registerTool("profile_auflisten", { ...read, description: "Listet die Lernprofile der Familie.", inputSchema: {} }, () => answer(() => service.profiles().map(({ id, name, age, school, grade, level, minutes }) => ({ id, name, age, schulart: school, schulstufe: grade, level, minutes }))));
  const ALTER = { "unter 10": "einfach", "10 bis 13": "einfach", "14 bis 17": "mittel", "18 oder älter": "fach" } as const;
  m.registerTool("profil_anlegen", { ...write, description: "Legt ein neues Lernprofil an. Das Niveau folgt aus dem Alter, außer es wird angegeben.", inputSchema: { name: z.string().min(1).max(60), alter: z.enum(["unter 10", "10 bis 13", "14 bis 17", "18 oder älter"]), niveau: z.enum(["einfach", "mittel", "fach"]).optional(), schulart: z.enum(SCHOOLS).default("").describe("Volksschule, Mittelschule, AHS, BHS oder andere"), schulstufe: z.number().int().min(0).max(13).default(0).describe("Österreichische Schulstufe 1–13, 0 = unbekannt (AHS 7. Klasse = 11. Schulstufe)"), ziel: z.string().max(300).default(""), minuten: z.number().int().min(5).max(240).default(15) } },
    (x) => answer(() => { if (service.profiles().some((q) => q.name.toLowerCase() === x.name.trim().toLowerCase())) throw new AppError(409, "Dieses Profil gibt es schon."); const { id, name, age, school, grade, level, minutes } = service.createProfile(Input.profile.parse({ name: x.name.trim(), age: x.alter, school: x.schulart, grade: x.schulstufe, level: x.niveau ?? ALTER[x.alter], goal: x.ziel, minutes: x.minuten })); return { id, name, age, schulart: school, schulstufe: grade, level, minutes }; }));
  m.registerTool("schulstufe_setzen", { ...write, description: "Setzt Schulart und Schulstufe eines Profils. Nur auf ausdrückliche Angabe von Kind oder Eltern, nie aus dem Alter raten.", inputSchema: { profil, schulart: z.enum(SCHOOLS), schulstufe: z.number().int().min(0).max(13).describe("Österreichische Schulstufe 1–13, 0 = unbekannt") } },
    (x) => answer(() => { const { id, name, school, grade } = service.updateProfile(pid(x.profil), Input.profilePatch.parse({ school: x.schulart, grade: x.schulstufe })); return { id, name, schulart: school, schulstufe: grade }; }));
  m.registerTool("heute", { ...read, description: "Was heute ansteht: next sind die Konzepte, die im Lernweg als Nächstes dran sind, dazu fällige Wiederholungen, Lernplan-Schritte, Termine und die nächste Prüfung.", inputSchema: { profil } }, (x) => answer(() => service.todayView(pid(x.profil))));
  m.registerTool("rangliste", { ...read, description: "Streak-Rangliste der Familie: Lerntage in Folge, Rekord und ob der Wochen-Joker noch frei ist.", inputSchema: {} }, () => answer(() => service.ranking()));
  m.registerTool("lernstand", { ...read, description: "Lernstand eines Profils, wahlweise nur für ein Fach oder Thema.", inputSchema: { profil, ordner } }, (x) => answer(() => service.progress(pid(x.profil), x.ordner)));
  m.registerTool("konzepte_suchen", { ...read, description: "Sucht Konzepte nach Titel, Schlagwort oder Ordner.", inputSchema: { profil, ordner, suche: z.string().default("") } }, (x) => answer(() => service.concepts(pid(x.profil), { path: x.ordner, q: x.suche }).slice(0, 50).map(({ id, title, path, tier, status, mastery, due }) => ({ id, title, path, stufe: tier, status, mastery, due }))));
  m.registerTool("konzept_lesen", { ...read, description: "Liest ein Konzept mit Notiz und Zahl der Aufgaben. taskCount zählt nur freigegebene, entwuerfe die noch nicht freigegebenen.", inputSchema: { profil, konzept: z.string() } }, (x) => answer(() => { const { errors: _, ...c } = service.concept(cid(pid(x.profil), x.konzept)); return c; }));
  m.registerTool("konzept_anlegen", { ...write, description: "Legt ein neues Konzept mit Notiz an.", inputSchema: { profil, titel: z.string(), ordner: z.string(), notiz: z.string().default(""), stufe: stufe.default(""), quelle: z.string().default(""), voraussetzungen: z.array(z.string()).default([]).describe("Titel oder Ids") } },
    (x) => answer(() => {
      const p = pid(x.profil), c = service.createConcept(p, Input.concept.parse({ title: x.titel, path: x.ordner, body: x.notiz, source: x.quelle, tier: x.stufe, prereq: x.voraussetzungen.map((v) => cid(p, v)) }));
      const others = c.prereq.length ? [] : service.concepts(p, { path: c.path }).filter((q) => q.id !== c.id).map((q) => q.title);
      return others.length ? { ...c, hinweis: `Keine Voraussetzungen gesetzt. Im selben Ordner gibt es: ${others.join(", ")}. Mit voraussetzungen_setzen nachtragen, falls eines davon vorher kommen soll.` } : c;
    }));
  m.registerTool("lernkonzept_auftraege", { ...read, description: "Listet die Lernkonzepte eines Profils mit Stand: wartet (Auftrag ist offen), fertig (wartet auf Bestätigung in der App), fehler, angelegt.", inputSchema: { profil } }, (x) => answer(() => service.topics(pid(x.profil)).slice(0, 30).map((t) => ({ auftrag: t.id, status: t.status, thema: t.thema, fach: t.fach, ziel: t.ziel, vorwissen: t.vorwissen, ordner: t.path, erstellt: t.created }))));
  m.registerTool("lernkonzept_ablegen", { ...write, description: "Legt ein fertiges Lernkonzept für ein neues Thema ab: fünf bis zehn Konzepte als Wissensbaum mit Quellen. Es erscheint in der App als Vorschlag, Konzepte entstehen erst nach der Bestätigung dort. Vorher mit konzepte_suchen und lernstand nachsehen, was schon da ist. Nur Lernstoff, nichts Privates über Personen. Gehört es zu einem Auftrag der App, gib dessen Nummer als auftrag an.", inputSchema: { profil, auftrag: z.uuid().optional().describe("Nummer aus lernkonzept_auftraege oder aus dem Auftrag der App"), thema: z.string(), ordner, ziel: z.string().default("").describe("Was die Person danach können will"),
    konzepte: z.array(z.object({ titel: z.string(), notiz: z.string().default("").describe("Zwei bis vier gesicherte Sätze"), stufe: stufe.default(""), baut_auf: z.array(z.string()).default([]).describe("Titel, die man vorher verstanden haben muss") })).min(1).max(20),
    quellen: z.array(z.object({ art: z.enum(["notiz", "gedaechtnis", "web", "schulstoff"]), titel: z.string(), url: z.string().default(""), inhalt: z.string().default("").describe("Das Wichtigste in zwei bis fünf Sätzen") })).max(12).default([]) } },
    (x) => answer(() => { const p = pid(x.profil), plan = { path: x.ordner, konzepte: x.konzepte, quellen: x.quellen };
      if (x.auftrag && !service.topics(p).some((t) => t.id === x.auftrag)) throw new AppError(404, "Diesen Auftrag gibt es bei diesem Profil nicht.");
      const t = x.auftrag ? service.deliverTopic(x.auftrag, plan) : service.offerTopic(p, Input.topic.parse({ thema: x.thema, ziel: x.ziel }), plan); return { id: t.id, thema: t.thema, konzepte: t.proposals.length, quellen: t.sources.length, hinweis: "Wartet in der App auf der Startseite auf Bestätigung." }; }));
  m.registerTool("voraussetzungen_setzen", { ...write, description: "Setzt die Voraussetzungen eines Konzepts neu. Leere Liste entfernt alle.", inputSchema: { profil, konzept: z.string(), voraussetzungen: z.array(z.string()).describe("Titel oder Ids") } },
    (x) => answer(() => { const p = pid(x.profil), c = cid(p, x.konzept), pre = x.voraussetzungen.map((v) => cid(p, v)); if (pre.includes(c)) throw new AppError(400, "Ein Konzept kann nicht seine eigene Voraussetzung sein."); const { errors: _, ...out } = service.updateConcept(c, Input.conceptPatch.parse({ prereq: pre })) as any; return out; }));
  m.registerTool("stufe_setzen", { ...write, description: "Ordnet ein Konzept im Wissensbaum ein.", inputSchema: { profil, konzept: z.string(), stufe } },
    (x) => answer(() => { const { id, title, path, tier } = service.updateConcept(cid(pid(x.profil), x.konzept), { tier: x.stufe }); return { id, title, path, stufe: tier }; }));
  m.registerTool("aufgaben_hinzufuegen", { ...write, description: "Fügt einem Konzept Aufgaben oder Karteikarten hinzu. Lücken im Text als ____ schreiben.", inputSchema: { profil, konzept: z.string(), aufgaben: z.array(TaskSchema).min(1).max(50) } }, (x) => answer(() => { const r = service.addTasks(cid(pid(x.profil), x.konzept), x.aufgaben, "mcp"); return r.status === "entwurf" ? { ...r, hinweis: "Als Entwurf gespeichert (aufgaben_freigeben ist an). Sichtbar erst nach Freigabe in der App beim Konzept." } : r; }));
  m.registerTool("termine_auflisten", { ...read, description: "Listet Schularbeiten, Tests, Hausübungen und andere Termine.", inputSchema: { profil, von: z.string().optional(), bis: z.string().optional() } }, (x) => answer(() => service.events(pid(x.profil), { from: x.von ?? service.today(), to: x.bis })));
  m.registerTool("termin_eintragen", { ...write, description: "Trägt einen Termin in den Kalender ein.", inputSchema: { profil, titel: z.string(), art: Input.event.shape.kind, datum: z.string(), ordner, konzepte, notiz: z.string().default("") } },
    (x) => answer(() => { const p = pid(x.profil); return service.createEvent(p, Input.event.parse({ title: x.titel, kind: x.art, day: x.datum, path: x.ordner, cids: x.konzepte.map((k) => cid(p, k)), note: x.notiz })); }));
  m.registerTool("lernplan_erstellen", { ...write, description: "Erstellt einen Lernplan, entweder zu einem Termin oder zu einem Ordner mit Zieldatum.", inputSchema: { profil, termin_id: z.string().optional(), ordner, konzepte, ziel: z.string().optional(), minuten: z.number().int().optional() } },
    (x) => answer(() => { const p = pid(x.profil); return service.createPlan(p, Input.plan.parse({ eventId: x.termin_id ?? null, path: x.ordner, cids: x.konzepte.map((k) => cid(p, k)), end: x.ziel, minutes: x.minuten })); }));
  return m;
}

export function mcpRouter(service: Service, token: string) {
  const r = express.Router();
  r.use((q, s, next) => { if (safeEqual(bearer(q), token)) return next(); s.status(401).set("WWW-Authenticate", "Bearer").json({ jsonrpc: "2.0", error: { code: -32001, message: "Token fehlt oder ist falsch." }, id: null }); });
  r.post("/", express.json({ limit: "1mb" }), async (q, s) => { // zustandslos: jede Anfrage bekommt eigenen Server und Transport
    const server = build(service), transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    s.on("close", () => { void transport.close(); void server.close(); });
    await server.connect(transport); await transport.handleRequest(q, s, q.body);
  });
  r.all("/", (_q, s) => { s.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Nur POST." }, id: null }); });
  return r;
}
