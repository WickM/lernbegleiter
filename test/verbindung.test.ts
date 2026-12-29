// @ts-nocheck -- prüft die Oberflächen-Schicht (JavaScript) gegen den echten Server
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { build } from "esbuild";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { seed } from "../src/seed.ts";
import { createService } from "../src/service.ts";

process.env.TZ = "Europe/Vienna"; // Oberfläche und Server rechnen denselben Tag, auch kurz vor Mitternacht UTC
const PW = "familie-test-1", real = globalThis.fetch;
after(() => { globalThis.fetch = real; });

test("Lernplan: Oberfläche schickt nur Eckdaten, der Server rechnet", async () => {
  const db = openDb(":memory:"), service = createService(db, { tz: "Europe/Vienna", approve: false, ai: null });
  seed(service);
  const srv = createApp(service, { port: 0, dataDir: ":memory:", tz: "Europe/Vienna", password: PW, mcpToken: "", approve: false, llm: null }).listen(0);
  await new Promise((ok) => srv.once("listening", ok)); after(() => srv.close());
  const base = `http://127.0.0.1:${srv.address().port}/`, calls = [];
  globalThis.fetch = (u, o = {}) => { calls.push(`${o.method} ${u}`); return real(base + u, { ...o, headers: { ...o.headers, authorization: `Bearer ${PW}` } }); };
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.document = { visibilityState: "visible" };
  const dir = mkdtempSync(join(tmpdir(), "lb-ui-")), file = join(dir, "ui.mjs"), ui = (p) => new URL("../oberflaeche/" + p, import.meta.url).pathname;
  await build({ stdin: { contents: `export { load, createStore, planId } from ${JSON.stringify(ui("verbindung.js"))}; export { requestPlan, withProfile } from ${JSON.stringify(ui("gemeinsam.jsx"))};`, resolveDir: dir, loader: "jsx" },
    bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], outfile: file, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' } });
  const m = await import(file);
  const reducer = (s, a) => a.type === "patchProfile" ? m.withProfile(s, a.pid || s.active, (p) => ({ ...p, ...a.patch })) : a.type === "event" ? m.withProfile(s, s.active, (p) => ({ ...p, events: [...p.events.filter((e) => e.id !== a.event.id), a.event] })) : s;
  const errs = [];
  const start = await m.load(); const st = m.createStore(reducer, start, (e) => errs.push(e.message));
  const settle = async () => { for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 30)); const p = st.get().profiles[st.get().active]; if (!Object.values(p.plans).some((x) => x.pending)) return; } };
  let p = st.get().profiles[st.get().active];
  const path = Object.values(p.concepts).find((c) => c.type !== "journal").folder;
  // 1 neuer Plan: Platzhalter, dann Fassung des Servers
  const ph = m.requestPlan({ path, cids: [], end: 10, minutes: 15, days: [true, true, true, true, true, false, true], eventId: null });
  st.dispatch({ type: "patchProfile", patch: { plans: { ...p.plans, [ph.id]: ph } } });
  p = st.get().profiles[st.get().active]; assert.equal(p.plans[ph.id].pending, true); assert.equal(p.plans[ph.id].items.length, 0);
  await settle(); p = st.get().profiles[st.get().active];
  const sv = p.plans[m.planId(ph.id)]; assert.ok(sv, "Plan unter der id des Servers auffindbar");  assert.ok(!sv.pending); assert.ok(sv.items.length > 1, "Server hat Schritte gerechnet");
  assert.ok(calls.some((c) => c.startsWith("POST api/profile/") && c.endsWith("/lernplaene")));
  const n1 = sv.items.length;
  // 2 Schritt abhaken, dann neu rechnen: Erledigtes bleibt
  const first = sv.items.find((x) => x.kind !== "test");
  st.dispatch({ type: "patchProfile", patch: { plans: { ...p.plans, [sv.id]: { ...sv, items: sv.items.map((x) => x.id === first.id ? { ...x, done: true } : x) } } } });
  await new Promise((r) => setTimeout(r, 300)); p = st.get().profiles[st.get().active];
  assert.ok(calls.some((c) => c.includes(`/lernplaene/${sv.id}/schritte/${first.id}`)), "PATCH Schritt");
  const again = m.requestPlan({ minutes: 30 }, p.plans[sv.id]);
  assert.deepEqual(again.items.map((x) => x.id), [first.id]);
  st.dispatch({ type: "patchProfile", patch: { plans: { ...p.plans, [sv.id]: again } } });
  await settle(); p = st.get().profiles[st.get().active];
  assert.equal(p.plans[sv.id].minutes, 30); assert.ok(p.plans[sv.id].items.some((x) => x.id === first.id && x.done), "erledigter Schritt bleibt");
  // 3 Termin verschieben: kein Plan-POST mehr vom Client, Server rechnet trotzdem
  const ev = { id: crypto.randomUUID(), title: "Test", kind: "test", day: 9, path, cids: [], note: "", done: false };
  st.dispatch({ type: "event", event: ev }); await new Promise((r) => setTimeout(r, 300));
  p = st.get().profiles[st.get().active];
  const pe = m.requestPlan({ path, cids: [], end: 8, minutes: 15, days: [true, true, true, true, true, true, true], eventId: ev.id });
  st.dispatch({ type: "patchProfile", patch: { plans: { ...p.plans, [pe.id]: pe } } }); await settle();
  p = st.get().profiles[st.get().active]; const pid2 = m.planId(pe.id); const endBefore = p.plans[pid2].end;
  const posts = calls.filter((c) => c.endsWith("/lernplaene")).length;
  st.dispatch({ type: "event", event: { ...ev, day: 5 } }); await new Promise((r) => setTimeout(r, 400));
  p = st.get().profiles[st.get().active];
  assert.equal(calls.filter((c) => c.endsWith("/lernplaene")).length, posts, "kein zusätzliches Plan-POST");
  assert.equal(p.plans[pid2].end, 4, "Server hat das Ende auf den Tag vor dem Termin gelegt"); assert.notEqual(endBefore, 4);
  assert.deepEqual(errs, []);
});
