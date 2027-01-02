/*
 * Gemeinsame Datenschicht für Computer und Handy.
 *
 * Der Zustand hat die Form der Mockups: Konzepte nach Titel, Tage als Abstand zu heute (0 = heute).
 * `dispatch` ändert ihn sofort und schickt die Änderung an den Server. Danach gilt der Stand des Servers.
 */
import { useEffect, useMemo, useSyncExternalStore } from "react";

export const uid = () => { // crypto.randomUUID gibt es nur mit HTTPS
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + x.toString(16).padStart(2, "0")).join("");
};

/* ───── Anfragen ───── */

export class ApiFehler extends Error { constructor(status, message) { super(message); this.status = status; } }
let onLogout = () => {};
export const setOnLogout = (f) => { onLogout = f; };

export async function api(method, path, body) {
  let r;
  try { r = await fetch("api" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) }); }
  catch { throw new ApiFehler(0, "Keine Verbindung zum Server."); }
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (r.status === 401 && path !== "/anmelden") onLogout();
  if (!r.ok) throw new ApiFehler(r.status, data?.fehler || "Das hat nicht geklappt.");
  return data;
}

/* ───── Umrechnen zwischen Server und Oberfläche ───── */

const noon = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const offset = (iso, today) => (iso === null ? null : Math.round((noon(iso) - noon(today)) / 864e5));
const iso = (off) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export const emptyUi = () => ({ panes: [{ tabs: [], active: null }], focus: 0, collapsed: {}, last: null, tests: {}, unsent: {} });
const UI_KEYS = Object.keys(emptyUi());

function toProfile(x, old) {
  const title = Object.fromEntries(x.concepts.map((c) => [c.id, c.title])), names = (ids) => ids.map((i) => title[i]).filter(Boolean);
  const concepts = Object.fromEntries(x.concepts.map((c) => {
    const n = { id: c.title, sid: c.id, type: c.type, folder: c.path || "Eingang", body: c.body, source: c.source, tags: c.tags, prereqs: names(c.prereq), tier: c.tier || "", waits: names(c.waits || []),
      mastery: c.mastery, ef: c.ef, reps: c.reps, interval: c.interval, due: offset(c.due, x.today), last_seen: offset(c.last_seen, x.today),
      errors: c.errors.map((e) => ({ id: e.id, text: e.text, when: offset(e.day, x.today) })), counts: c.counts, drafts: c.drafts || 0, working: c.working,
      photos: c.sourceId ? c.pages.map((k) => `api/quellen/${c.sourceId}/bilder/${k}`) : [], sourceId: c.sourceId, pages: c.pages, quiz: [], tutor: null };
    // Merkt sich, was sich geändert hat. Die Oberfläche hebt es kurz hervor.
    const o = old?.concepts[c.title]; n.flash = o?.flash;
    if (o) { const keys = ["mastery", "due", "last_seen", "errors", "body", "tier"].filter((k) => JSON.stringify(o[k]) !== JSON.stringify(n[k])); if (keys.length) n.flash = { at: Date.now(), id: uid(), keys, delta: Math.round((n.mastery - o.mastery) * 100) / 100 }; }
    return [c.title, n];
  }));
  const ui = old || emptyUi();
  return { ...Object.fromEntries(UI_KEYS.map((k) => [k, ui[k]])), ...x.profile, streak: x.streak, streakInfo: x.streakInfo ?? { current: x.streak, best: x.streak, joker: true }, ranking: x.ranking ?? [], ai: x.ai, assistant: x.assistant, next: names(x.next || []), asking: old?.asking ?? null, topicBy: x.topicBy ?? "", topics: x.topics ?? [], concepts,
    events: x.events.map((e) => ({ ...e, day: offset(e.day, x.today), cids: names(e.cids) })),
    plans: Object.fromEntries(x.plans.map((p) => [p.id, { ...p, end: offset(p.end, x.today), cids: names(p.cids), items: p.items.map((s) => ({ ...s, day: offset(s.day, x.today), cid: s.cid && title[s.cid] })).filter((s) => s.cid !== undefined) }])),
    chats: Object.fromEntries(Object.entries(x.chats).filter(([id]) => title[id]).map(([id, c]) => [title[id], { ...c, typing: false }])) };
}

/* ───── Zustand ───── */

// Der Server führt einen neuen Plan mit dem Plan desselben Termins zusammen. Dann gilt seine id.
const movedPlans = new Map();
export const planId = (id) => movedPlans.get(id) ?? id;

const remember = (s) => { try {
  localStorage.setItem("lb-app", JSON.stringify({ theme: s.theme, active: s.active }));
  Object.values(s.profiles).forEach((p) => localStorage.setItem("lb-ui-" + p.id, JSON.stringify(Object.fromEntries(UI_KEYS.map((k) => [k, p[k]])))));
} catch { /* privater Modus: dann ohne Merken */ } };
const recall = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };

/** Lädt alle Profile. Liefert null, wenn es noch keins gibt. */
export async function load() {
  const list = await api("GET", "/profile"); if (!list.length) return null;
  const app = recall("lb-app") || {}, all = await Promise.all(list.map((p) => api("GET", `/profile/${p.id}/alles`)));
  const profiles = Object.fromEntries(all.map((x) => [x.profile.id, toProfile(x, { ...emptyUi(), ...recall("lb-ui-" + x.profile.id), concepts: {} })]));
  return { theme: app.theme || "dark", demo: false, active: profiles[app.active] ? app.active : list[0].id, profiles };
}

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

export function createStore(reducer, start, onError) {
  let state = start, version = 0, open = 0, chain = Promise.resolve();
  const listeners = new Set(), drafts = new Map(); // drafts: Tippen in Notizen, gesammelt gespeichert
  const put = (s) => { if (s === state) return; state = s; remember(s); listeners.forEach((f) => f()); };
  const local = (a) => put(reducer(state, a));
  const setProfile = (pid, f) => state.profiles[pid] && put({ ...state, profiles: { ...state.profiles, [pid]: f(state.profiles[pid]) } });

  /** Holt den Stand vom Server. Wartet noch etwas, holt das Ende der Warteschlange ihn später. */
  async function refresh(pid = state.active) {
    if (open || drafts.size) return;
    const v = version, x = await api("GET", `/profile/${pid}/alles`);
    if (v === version) setProfile(pid, (p) => toProfile(x, p));
  }
  const quietly = (pid) => refresh(pid).catch((e) => { if (e.status !== 401) onError(e); });
  /** Änderungen gehen der Reihe nach hinaus. */
  function enqueue(pid, job) {
    version++; open++;
    const done = chain.then(job).catch((e) => { if (e.status !== 401) onError(e); }).finally(() => { version++; if (--open === 0) return quietly(pid); });
    chain = done; return done;
  }
  function flush() {
    const jobs = [...drafts.values()]; drafts.clear();
    return Promise.all(jobs.map(({ timer, pid, sid, patch }) => { clearTimeout(timer); return enqueue(pid, () => api("PATCH", `/konzepte/${sid}`, patch)); }));
  }

  const sidOf = (p, titles) => titles.map((t) => p.concepts[t]?.sid).filter(Boolean);
  const eventBody = (p, e) => ({ ...pick(e, ["title", "kind", "path", "note", "done"]), day: iso(e.day), cids: sidOf(p, e.cids) });

  /** Übersetzt eine Aktion in Anfragen. Ohne Eintrag bleibt sie auf diesem Gerät. */
  function send(a, before, pid) {
    const p = state.profiles[pid], old = before.profiles[pid];
    switch (a.type) {
      case "profile": return void quietly(a.id);
      case "addProfile": { const x = a.profile; return enqueue(x.id, () => api("POST", "/profile", pick(x, ["id", "name", "age", "school", "grade", "level", "goal", "minutes", "rules"]))); }
      case "patchProfile": {
        const main = pick(a.patch, ["name", "age", "school", "grade", "level", "goal", "minutes", "rules"]);
        if (Object.keys(main).length) enqueue(pid, () => api("PATCH", `/profile/${pid}`, main));
        if (a.patch.plans) sendPlans(p, old, pid);
        if (a.patch.cards) a.patch.cards.filter((k) => !(old.cards || []).some((x) => x.id === k.id)).forEach((k) => enqueue(pid, () => api("POST", `/konzepte/${p.concepts[k.cid].sid}/aufgaben`, { tasks: [{ t: "karte", front: k.front, back: k.back }] })));
        return;
      }
      case "patchConcept": {
        const c = old.concepts[a.id]; if (!c?.sid) return;
        if (a.patch.errors) c.errors.filter((e) => e.id && !a.patch.errors.some((x) => x.id === e.id)).forEach((e) => enqueue(pid, () => api("DELETE", `/fehler/${e.id}`)));
        const patch = pick(a.patch, ["body", "source", "tags", "tier"]); if (!Object.keys(patch).length) return;
        const d = drafts.get(c.sid); if (d) clearTimeout(d.timer);
        version++; drafts.set(c.sid, { pid, sid: c.sid, patch: { ...d?.patch, ...patch }, timer: setTimeout(flush, 900) });
        return;
      }
      case "addConcepts": return a.items.filter((c) => !old.concepts[c.id]).forEach((c) => {
        const sid = uid(); c = { ...c, sid }; setProfile(pid, (q) => ({ ...q, concepts: { ...q.concepts, [c.id]: { ...q.concepts[c.id], sid } } }));
        enqueue(pid, () => api("POST", `/profile/${pid}/konzepte`, { id: sid, title: c.id, path: c.folder, body: c.body, source: c.source, tags: c.tags.map((t) => t.slice(0, 60)), prereq: sidOf(state.profiles[pid], c.prereqs), tier: c.tier || "", type: c.type, sourceId: c.sourceId ?? null, pages: c.pages ?? [], generate: c.type === "concept" }));
      });
      case "event": { const e = a.event, known = old.events.some((x) => x.id === e.id);
        return enqueue(pid, () => (known ? api("PATCH", `/termine/${e.id}`, eventBody(p, e)) : api("POST", `/profile/${pid}/termine`, { id: e.id, ...eventBody(p, e) }))); }
      case "delEvent": return enqueue(pid, () => api("DELETE", `/termine/${a.id}`));
      case "resetChat": return old.chats[a.id] && enqueue(pid, () => api("DELETE", `/konzepte/${p.concepts[a.id].sid}/chat`));
      case "userMsg": return enqueue(pid, async () => {
        try { await api("POST", `/konzepte/${p.concepts[a.id].sid}/chat`, { id: uid(), text: a.text, images: a.images || [], dokumente: a.dokumente || [] }); }
        catch (e) { setProfile(pid, (q) => ({ ...q, unsent: { ...q.unsent, [a.id]: { text: a.text, anhang: a.anhang } }, chats: { ...q.chats, [a.id]: { ...q.chats[a.id], typing: false, msgs: q.chats[a.id].msgs.slice(0, -1) } } })); throw e; }
      });
    }
  }
  function sendPlans(p, old, pid) {
    const was = old.plans || {}, now = p.plans;
    Object.keys(was).filter((id) => !now[id]).forEach((id) => enqueue(pid, () => api("DELETE", `/lernplaene/${id}`)));
    Object.values(now).filter((x) => x !== was[x.id]).forEach((x) => {
      const o = was[x.id], same = !x.pending && o && x.items.length === o.items.length && x.items.every((s) => o.items.some((y) => y.id === s.id));
      if (same) x.items.forEach((s) => { const y = o.items.find((z) => z.id === s.id); if (y.done !== s.done || y.day !== s.day) enqueue(pid, () => api("PATCH", `/lernplaene/${x.id}/schritte/${s.id}`, { done: s.done, day: iso(s.day) })); });
      else enqueue(pid, async () => { const r = await api("POST", `/profile/${pid}/lernplaene`, { id: x.id, eventId: x.eventId ?? null, path: x.path, cids: sidOf(p, x.cids || []), end: iso(x.end), minutes: x.minutes, days: x.days }); if (r.id !== x.id) movedPlans.set(x.id, r.id); });
    });
  }

  const store = {
    get: () => state,
    subscribe: (f) => { listeners.add(f); return () => listeners.delete(f); },
    dispatch(a) {
      // Bewertung und Tutor-Antwort kommen vom Server, das Zurücksetzen gab es nur im Mockup.
      if (["answer", "tutorReply", "reset"].includes(a.type)) return;
      const before = state, pid = a.type === "addProfile" ? a.profile.id : a.pid || state.active;
      local(a); send(a, before, pid);
    },
    refresh, flush,

    /* Üben */
    /** ref: "due", "note:<Titel>", "topic:<Ordner>" oder { path, cids }. */
    async startRun({ mode, ref, types, n }) {
      await flush(); await chain;
      const p = state.profiles[state.active], x = { mode, n, ...(types ? { types } : {}) };
      if (ref === "due") x.due = true;
      else if (typeof ref === "string") { if (ref.startsWith("note:")) x.cids = sidOf(p, [ref.slice(5)]); else x.path = ref.slice(6); }
      else { x.path = ref.path; x.cids = sidOf(p, ref.cids || []); }
      const r = await api("POST", `/profile/${p.id}/durchlaeufe`, x), title = Object.fromEntries(Object.values(p.concepts).map((c) => [c.sid, c.id]));
      return { id: r.id, tasks: r.tasks.map((t) => ({ ...t, key: t.id, cid: title[t.cid] })) };
    },
    /** v hat die Form aus emptyAnswer. answerId bleibt bei einem zweiten Versuch gleich, dann zählt sie einmal. */
    async answer(runId, x, v, answerId) { const r = await api("POST", `/durchlaeufe/${runId}/antworten`, { id: answerId, task: x.id, answer: toAnswer(x, v) }); version++; quietly(); return r; },
    async finishRun(runId) { const r = await api("POST", `/durchlaeufe/${runId}/abschliessen`); version++; quietly(); return r; },
    async acceptAnswer(answerId) { const r = await api("POST", `/antworten/${answerId}/richtig`); version++; quietly(); return r; },
    async releaseDrafts(title) { const p = state.profiles[state.active]; await chain; const r = await api("POST", `/konzepte/${p.concepts[title].sid}/entwuerfe/freigeben`); version++; await refresh(); return r; },
    reportTask: (id) => api("POST", `/aufgaben/${id}/melden`),
    async createTasks(title) { const p = state.profiles[state.active]; await chain; await api("POST", `/konzepte/${p.concepts[title].sid}/aufgaben/erzeugen`, {}); await refresh(); },

    /* Lernen */
    /** Gibt ein Lernkonzept in Auftrag. Es entsteht im Hintergrund und steht dann in p.topics. */
    async orderTopic(x) { const pid = state.active, r = await api("POST", `/profile/${pid}/lernkonzepte`, { id: uid(), ...x }); version++; await quietly(pid); return r; },
    /** Nach dem Anlegen der Konzepte: Ziel und Quellen gelten ab jetzt für diesen Ordner. */
    async topicDone(id, path) { const pid = state.active; await chain; await api("POST", `/lernkonzepte/${id}/angelegt`, { path }); version++; await quietly(pid); },
    async deleteTopic(id) { const pid = state.active; await api("DELETE", `/lernkonzepte/${id}`); version++; await quietly(pid); },
    /** Stufen und Voraussetzungen für ein vorhandenes Thema vorschlagen lassen, nach Titel. */
    async suggestTree(path) {
      const p = state.profiles[state.active], title = Object.fromEntries(Object.values(p.concepts).map((c) => [c.sid, c.id]));
      return (await api("POST", `/profile/${p.id}/ordnen`, { path })).map((x) => ({ id: title[x.id], tier: x.tier, prereqs: x.prereq.map((i) => title[i]).filter(Boolean) })).filter((x) => x.id);
    },
    /** Speichert Stufen und Voraussetzungen mehrerer Konzepte. */
    async saveTree(rows) {
      const p = state.profiles[state.active]; await flush(); await chain;
      try { for (const x of rows) await api("PATCH", `/konzepte/${p.concepts[x.id].sid}`, { tier: x.tier, prereq: sidOf(p, x.prereqs) }); } finally { version++; await quietly(p.id); }
    },
    /** Holt die Lektion. Fehlt sie, schreibt der Server sie im Hintergrund, dann ist status "wartet". */
    async lesson(title, neu = false) { const c = state.profiles[state.active].concepts[title]; await flush(); await chain; const r = await api("POST", `/konzepte/${c.sid}/lektion`, { neu });
      // Die fertige Lektion steht jetzt in der Notiz. Ein alter Stand würde sie beim Bearbeiten überschreiben.
      if (r.status === "fertig") await quietly(state.active);
      return r; },
    /** Beginnt nach der Lektion ein neues Gespräch mit ihrer Frage. */
    async practice(title, frage = false) { await flush(); await chain; const pid = state.active, x = await api("POST", `/konzepte/${state.profiles[pid].concepts[title].sid}/lektion/ueben`, { frage }); version++; setProfile(pid, (p) => ({ ...p, chats: { ...p.chats, [title]: { ...x, typing: false } } })); quietly(pid); },

    /* Assistent: p.assistant ist das Gespräch, p.asking die Nachricht, auf die er gerade antwortet. */
    async askAssistant(text, images = [], dokumente = []) {
      const pid = state.active, set = (x) => setProfile(pid, (p) => ({ ...p, ...x })); set({ asking: text || "Datei" });
      try { await flush(); await chain; const r = await api("POST", `/profile/${pid}/assistent`, { id: uid(), text, images, dokumente }); version++; set({ assistant: r, asking: null }); } catch (e) { set({ asking: null }); throw e; }
    },
    /** Führt einen Vorschlag aus (ok) oder verwirft ihn. */
    async decide(id, ok) { const pid = state.active; await flush(); await chain; const r = await api("POST", `/profile/${pid}/assistent/${id}`, { ok }); version++; setProfile(pid, (p) => ({ ...p, assistant: r })); await quietly(pid); },
    async resetAssistant() { const pid = state.active; await api("DELETE", `/profile/${pid}/assistent`); version++; setProfile(pid, (p) => ({ ...p, assistant: [] })); },

    /* Material lesen. images: JPEG als Base64 ohne Vorspann, siehe shrink(). */
    async readSource({ images = [], text = "", name = "", hint = "" }, stopped = () => false) {
      // Geht am Handy der Bildschirm aus, reißt die Verbindung kurz ab. Dieselbe id zweimal zu senden schadet nicht.
      const patient = async (f) => { for (let n = 0; ; n++) try { return await f(); } catch (e) { if (e.status !== 0 || n >= 6 || stopped()) throw e; await new Promise((ok) => setTimeout(ok, 1500 * (n + 1))); } };
      const id = uid(), pid = state.active; let r = await patient(() => api("POST", `/profile/${pid}/quellen`, { id, images, text, name, hint }));
      while (r.status === "wartet" && !stopped()) { await new Promise((ok) => setTimeout(ok, 1500)); if (!stopped()) r = await patient(() => api("GET", `/quellen/${id}`)); }
      if (r.status === "fehler") { api("DELETE", `/quellen/${id}`).catch(() => {}); throw new ApiFehler(502, r.message); }
      return r;
    },
    deleteSource: (id) => api("DELETE", `/quellen/${id}`),
  };
  return store;
}

/** Ersetzt useReducer(reducer, start). Liefert [Zustand, dispatch, store]. */
export function useServer(reducer, start, onError) {
  const store = useMemo(() => createStore(reducer, start, onError), []);
  const s = useSyncExternalStore(store.subscribe, store.get);
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") store.refresh().catch(() => {}); else store.flush(); };
    document.addEventListener("visibilitychange", again); window.addEventListener("pagehide", store.flush);
    return () => { document.removeEventListener("visibilitychange", again); window.removeEventListener("pagehide", store.flush); };
  }, []);
  // Solange Aufgaben oder Lernkonzepte entstehen, ab und zu nachsehen.
  const working = Object.values(s.profiles[s.active].concepts).some((c) => c.working) || s.profiles[s.active].topics?.some((t) => t.status === "wartet");
  useEffect(() => { if (!working) return; const t = setInterval(() => store.refresh().catch(() => {}), 4000); return () => clearInterval(t); }, [working, s.active]);
  return [s, store.dispatch, store];
}

/* ───── Aufgaben ───── */

export const emptyAnswer = (x) => x.t === "luecke" ? Array(x.gaps).fill("") : x.t === "mc" ? null : x.t === "zuordnen" ? x.left.map(() => "") : x.t === "reihe" ? x.steps.map((_, i) => i) : "";
export const isAnswered = (x, v) => x.t === "reihe" ? true : x.t === "mc" ? v !== null : Array.isArray(v) ? v.every((y) => y.trim()) : !!v.trim();
export const toAnswer = (x, v) => x.t === "mc" ? (v === null ? "" : x.opts[v]) : x.t === "reihe" ? (v || []).map((i) => x.steps[i]) : v;
/** Antwort oder Lösung als Text. y kommt in der Form des Servers. */
export const showAnswer = (x, y) => x.t === "zuordnen" ? x.left.map((l, i) => `${l}: ${y[i] || "offen"}`).join(", ") : x.t === "reihe" ? (y.length ? y.join(" → ") : "keine Antwort") : x.t === "luecke" ? y.map((z) => z || "offen").join(", ") : y || "keine Antwort";

/* ───── Fotos ───── */

/** Verkleinert ein Foto und liefert es als JPEG in Base64. Die Drehung des Handys ist danach eingerechnet. */
export async function shrink(file, max = 1600) {
  const img = await createImageBitmap(file).catch(() => { throw new ApiFehler(400, "Dieses Bild lässt sich nicht öffnen."); });
  const f = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * f); c.height = Math.round(img.height * f);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); img.close();
  return c.toDataURL("image/jpeg", 0.82).split(",")[1];
}
