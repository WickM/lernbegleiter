/*
 * Oberfläche für das Handy. Daten und Bewertung kommen wie am Computer vom Server, siehe verbindung.js.
 *
 * Aufbau: 1 Hilfsfunktionen · 2 Grundlagen · 3 Lernplan und Kalender · 4 Reducer · 5 Bausteine
 *         6 Ansichten · 7 Fotos vom Schulstoff · 8 Dialoge · 9 App · 10 CSS
 */
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, createContext, useContext } from "react";
import { shrink, uid, useServer } from "./verbindung.js";
import { TYPES, uebungen } from "./uebungen.jsx";
import { assistent } from "./assistent.jsx";

/* ───────────────────────── 1 Hilfsfunktionen ───────────────────────── */

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const round2 = (x) => Math.round(x * 100) / 100;
const num = (x) => x.toFixed(2).replace(".", ",");

// Termine werden als Abstand in Tagen zu heute gehalten (0 = heute, -2 = vorgestern).
const dayDate = (off) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + off); return d; };
const fmtDate = (off) => dayDate(off).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
const relDay = (off) => off === null || off === undefined ? "noch offen"
  : off === 0 ? "heute" : off === 1 ? "morgen" : off === -1 ? "gestern"
  : off > 0 ? `in ${off} Tagen` : `vor ${-off} Tagen`;

const STATUS = {
  neu: { label: "neu", color: "var(--neu)" },
  unsicher: { label: "unsicher", color: "var(--unsicher)" },
  sicher: { label: "sicher", color: "var(--sicher)" },
  gemeistert: { label: "gemeistert", color: "var(--gemeistert)" },
};
// Lernregeln: Vorgaben, je Profil einstellbar (Dialog „Lernregeln einstellen“).
const DEFAULT_RULES = { safe: 0.5, master: 0.85, gain: 0.1, loss: 0.05, newPerDay: 20 };
// Regeln des Profils, das gerade gezeigt oder verändert wird. Gesetzt in `reducer` und in der App.
let rules = DEFAULT_RULES;
const applyRules = (p) => { rules = p?.rules || DEFAULT_RULES; };
// „Neu“ heißt: noch nie geübt.
const statusOf = (c) => c.last_seen === null ? "neu" : c.mastery >= rules.master ? "gemeistert" : c.mastery >= rules.safe ? "sicher" : "unsicher";
const isDue = (c) => c.type !== "journal" && c.due !== null && c.due <= 0;

const linkTargets = (body) => [...body.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map((m) => m[1]);
const linksOf = (c) => [...new Set([...linkTargets(c.body), ...c.prereqs])].filter((t) => t !== c.id);
const topicOf = (path) => path.split("/").pop();
const inFolder = (c, path) => c.type !== "journal" && (path === "" || c.folder === path || c.folder.startsWith(path + "/"));

/* ───────────────────────── 2 Grundlagen ───────────────────────── */

const LEER = "_Noch leer. Wenn du es dem Tutor erklären kannst, steht deine Erklärung hier._";

const concept = (o) => ({
  type: "concept", mastery: 0, due: null, last_seen: null, source: "", ef: 2.5, interval: 0, reps: 0,
  tags: [], prereqs: [], errors: [], ...o,
});

const LEVELS = { einfach: "Einfach", mittel: "Mittel", fach: "Fachlich" };
const makeProfile = (o) => ({
  level: "einfach", goal: "", minutes: 15, streak: 0, streakInfo: { current: 0, best: 0, joker: true }, ranking: [], age: "", rules: DEFAULT_RULES, chats: {}, collapsed: {}, events: [], plans: {}, tests: {}, unsent: {},
  panes: [{ tabs: [], active: null }], focus: 0, last: null, ...o,
  concepts: Object.fromEntries((o.concepts || []).map((c) => [c.id, c])),
});

/* ───────────────────────── 3 Lernplan und Kalender ───────────────────────── */

/* Lernplan: verteilt Lernen, Karten, Quiz und Test auf die Lerntage bis zum Ziel. */
const PLAN_KIND = { lernen: "Mit dem Tutor lernen", karten: "Karteikarten", quiz: "Quiz", test: "Abschlusstest" };
const weekday = (off) => (dayDate(off).getDay() + 6) % 7;
// belegt: Minuten je Tag, die andere Pläne schon brauchen
function buildPlan(cs, { end, minutes, days }, belegt = {}) {
  const learn = Array.from({ length: end + 1 }, (_, i) => i).filter((d) => days[weekday(d)]);
  if (!learn.length) return { items: [], missing: cs.length };
  const testDay = learn[learn.length - 1]; const before = learn.length > 1 ? learn.slice(0, -1) : learn;
  const free = Object.fromEntries(learn.map((d) => [d, Math.max(0, minutes - (belegt[d] || 0))])); const items = []; let missing = 0;
  const testMin = Math.min(minutes, 15);
  free[testDay] -= testMin;
  const put = (kind, cid, min, from) => {
    const d = before.find((x) => x >= from && free[x] >= min);
    if (d === undefined) { missing++; return null; }
    free[d] -= min; items.push({ id: uid(), kind, cid, min, day: d, done: false }); return d;
  };
  let from = 0;
  learningPath(cs).forEach((c) => {
    if (isSafe(c)) { put("karten", c.id, 5, Math.max(0, Math.min(c.due ?? 0, testDay - 1))); return; }
    const d = put("lernen", c.id, 10, from); if (d === null) return;
    from = d; const k = put("karten", c.id, 5, d + 1); if (k !== null) put("quiz", c.id, 5, k + 2);
  });
  items.push({ id: uid(), kind: "test", cid: null, min: testMin, day: testDay, done: false });
  return { items: items.sort((a, b) => a.day - b.day), missing };
}

/*
 * Kalender. Termin: { id, title, kind, day, path, cids, note, done }.
 * day ist der Abstand in Tagen zu heute, path ein Themenordner oder nur ein Fach, cids leer = ganzer Ordner.
 * Lernschritte werden nicht kopiert, sondern aus p.plans gelesen. Plan: { id, eventId, path, cids, end, minutes, days, items, missing }.
 */
const EVENT_KIND = {
  schularbeit: { label: "Schularbeit", color: "var(--k-schularbeit)", exam: true }, test: { label: "Test", color: "var(--k-test)", exam: true },
  hausuebung: { label: "Hausübung", color: "var(--k-hausuebung)" }, sonstiges: { label: "Sonstiges", color: "var(--k-sonstiges)" },
};
const offsetOf = (date) => { const d = new Date(date); d.setHours(12, 0, 0, 0); return Math.round((d - dayDate(0)) / 864e5); };
const isoDay = (o) => { const d = dayDate(o); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fromIso = (s) => { const [y, m, d] = s.split("-").map(Number); return offsetOf(new Date(y, m - 1, d, 12)); };
const longDay = (o) => dayDate(o).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
const scopeOf = (p, { path, cids }) => Object.values(p.concepts).filter((c) => c.type !== "journal" && (cids?.length ? cids.includes(c.id) : !!path && inFolder(c, path)));
const plansOf = (p) => Object.values(p.plans || {});
const stepsOf = (p) => plansOf(p).flatMap((pl) => pl.items.map((x) => ({ ...x, planId: pl.id })));
/** Baut einen Plan oder rechnet ihn neu. Erledigte Schritte bleiben stehen, andere Pläne zählen als belegte Zeit. */
const makePlan = (p, f, old) => {
  const belegt = {}; stepsOf(p).forEach((x) => { if (x.planId !== old?.id && !x.done) belegt[x.day] = (belegt[x.day] || 0) + x.min; });
  const done = old ? old.items.filter((x) => x.done) : [];
  const b = buildPlan(scopeOf(p, f), f, belegt);
  const items = [...done, ...b.items.filter((x) => !done.some((y) => y.kind === x.kind && y.cid === x.cid))].sort((a, c) => a.day - c.day);
  return { ...f, id: old?.id || uid(), items, missing: b.missing };
};
const savePlan = (p, plan) => ({ plans: { ...p.plans, [plan.id]: plan } });

/** Übernimmt Änderungen und merkt sich, welche Properties kurz hervorgehoben werden. */
const applyPatch = (c, patch) => {
  const next = { ...c, ...patch };
  if (patch.mastery !== undefined) next.mastery = round2(clamp(patch.mastery));
  const keys = ["mastery", "due", "last_seen", "source", "tags", "errors", "body", "ef", "interval", "reps"].filter((k) => next[k] !== c[k]);
  if (statusOf(next) !== statusOf(c)) keys.push("status");
  if (keys.length) next.flash = { at: Date.now(), id: uid(), keys, delta: round2(next.mastery - c.mastery) };
  return next;
};
const describeChange = (a, b) => {
  const out = [];
  if (a.mastery !== b.mastery) out.push(`Mastery ${num(a.mastery)} → ${num(b.mastery)}`);
  if (statusOf(a) !== statusOf(b)) out.push(`Status: ${statusOf(b)}`);
  if (a.due !== b.due) out.push(`fällig: ${relDay(b.due)}`);
  if (a.errors.length < b.errors.length) out.push("Fehler notiert");
  if (a.body !== b.body) out.push("Erklärung in der Notiz");
  return out.join(" · ");
};

const RUNGS = ["Denkfrage", "Hinweis", "Stärkerer Hinweis", "Teillösung", "Lösung"];

const startChat = (c) => ({ phase: "vorwissen", stage: 0, tries: 0, maxStage: 0, retry: 0, typing: false,
  msgs: [{ id: "m0", who: "t", text: `Was weißt du schon über „${c.id}“?` }] });
const chatOf = (p, c) => p.chats[c.id] || startChat(c);

/* ───────────────────────── 4 Reducer ───────────────────────── */

const withProfile = (s, pid, fn) => ({ ...s, profiles: { ...s.profiles, [pid]: fn(s.profiles[pid]) } });

function reducer(s, a) {
  const pid = a.pid || s.active;
  applyRules(s.profiles[pid]);
  switch (a.type) {
    case "set": return { ...s, ...a.patch };
    case "profile": return { ...s, active: a.id };
    case "addProfile": return { ...s, active: a.profile.id, profiles: { ...s.profiles, [a.profile.id]: a.profile } };
    case "patchProfile": return withProfile(s, pid, (p) => ({ ...p, ...a.patch }));
    case "folder": return withProfile(s, pid, (p) => ({ ...p, collapsed: { ...p.collapsed, [a.path]: a.value ?? !p.collapsed[a.path] } }));
    case "patchConcept": return withProfile(s, pid, (p) => ({ ...p, concepts: { ...p.concepts, [a.id]: applyPatch(p.concepts[a.id], a.patch) } }));
    case "userMsg": return withProfile(s, pid, (p) => {
      const chat = chatOf(p, p.concepts[a.id]);
      return { ...p, chats: { ...p.chats, [a.id]: { ...chat, typing: true, msgs: [...chat.msgs, { id: uid(), who: "u", text: a.text }] } } };
    });
    case "event": return withProfile(s, pid, (p) => { // anlegen oder ändern; ein verschobener Termin rechnet seinen Plan neu
      const old = p.events.find((e) => e.id === a.event.id), plans = { ...p.plans };
      if (old && old.day !== a.event.day && a.event.day > 0) plansOf(p).filter((x) => x.eventId === old.id).forEach((x) => { plans[x.id] = makePlan(p, { ...x, end: a.event.day - 1 }, x); });
      return { ...p, plans, events: [...p.events.filter((e) => e.id !== a.event.id), a.event] };
    });
    case "delEvent": return withProfile(s, pid, (p) => ({ ...p, events: p.events.filter((e) => e.id !== a.id), plans: Object.fromEntries(Object.entries(p.plans || {}).filter(([, x]) => x.eventId !== a.id)) }));
    case "resetChat": return withProfile(s, pid, (p) => { const chats = { ...p.chats }; delete chats[a.id]; return { ...p, chats }; });
    case "addConcepts": return withProfile(s, pid, (p) => {
      const concepts = { ...p.concepts };
      a.items.forEach((c) => { if (!concepts[c.id]) concepts[c.id] = c; });
      const collapsed = { ...p.collapsed };
      a.items.forEach((c) => c.folder.split("/").forEach((_, i, arr) => { collapsed[arr.slice(0, i + 1).join("/")] = false; }));
      return { ...p, concepts, collapsed, last: p.last || a.items.find((c) => c.type === "concept")?.id || null };
    });
    default: return s;
  }
}

const newConcept = (id, folder, source, extra) => concept({
  id, folder, source, tags: [topicOf(folder).toLowerCase().replace(/\s+/g, "-")],
  body: `## Eigene Erklärung\n${LEER}\n\n## Typische Fehler\n\n## Beispiele\n\n## Verbindungen\n`, ...extra,
});

/* ───────────────────────── 5 Bausteine ───────────────────────── */

const Ctx = createContext(null);
const useApp = () => useContext(Ctx);

const PATHS = {
  chat: "M5 5h14v11h-7.500L7 20v-4H5zM8.500 9h7M8.500 12h4.500",
  kalender: "M4.500 6h15v13.500h-15zM4.500 10.500h15M8.500 3.500v4M15.500 3.500v4", kamera: "M4 8h3.500L9 5.500h6L16.500 8H20v11H4zM12 10a3.300 3.300 0 1 0 0 6.600 3.300 3.300 0 0 0 0-6.600z", bild: "M4 5h16v14H4zM4 16l4.500-4.500L13 16l2.500-2.500L20 18M15.500 8.500h.01",
  zurueck: "M15 5l-7 7 7 7", person: "M12 4.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM5 20c.6-3.700 3.400-5.500 7-5.500s6.400 1.800 7 5.500",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4", plus: "M12 5v14M5 12h14", x: "M6 6l12 12M18 6L6 18",
  chevron: "M9 6l6 6-6 6", import: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14", graph: "M6 7a2 2 0 1 0 0-.1M18 6a2 2 0 1 0 0-.1M13 18a2 2 0 1 0 0-.1M7.5 8.5l4.5 8M16.5 7.5l-3 8.500M8 6.900l8-.6",
  left: "M4 5h16v14H4zM9.500 5v14", right: "M4 5h16v14H4zM14.500 5v14", split: "M4 5h16v14H4zM12 5v14", edit: "M5 19l1-4L16.500 4.500l3 3L9 18z", read: "M12 7c-2-1.500-5-2-8-1.500v12c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500v-12c-3-.5-6 0-8 1.500zM12 7v12",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.400 1.400M17.600 17.600L19 19M19 5l-1.400 1.400M6.400 17.600L5 19", moon: "M19 14.500A8 8 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z",
  cmd: "M5 7l5 5-5 5M12.500 17H19", play: "M8 5.500v13l10-6.500z", pause: "M8 5v14M16 5v14", reset: "M5 12a7 7 0 1 0 2.300-5.200M5 4v4h4", send: "M5 12h13M12.500 6l6 6-6 6",
  cards: "M8 4h11v12H8zM5 8v12h11", book: "M6 4h12v16H7.500A1.500 1.500 0 0 1 6 18.500zM6 17h12", quiz: "M5 6l1.500 1.500L9 5M5 12.500L6.500 14 9 11.500M12 7h7M12 13h7M12 19h7M5.500 19h2", check: "M5 12.500l4.500 4.500L19 7.500", file: "M7 3.500h7l4 4v13H7zM14 3.500v4h4", list: "M5 7h14M5 12h14M5 17h9", clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.500l3 1.500",
};
const Icon = ({ n, size = 18 }) => <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>;
const IconBtn = ({ n, label, ...rest }) => <button type="button" className="ibtn" aria-label={label} title={label} {...rest}><Icon n={n} /></button>;

/** Kleiner Kreis: Farbe = Status, Füllung = Mastery. */
const Dot = ({ c, size = 13 }) => {
  const st = STATUS[statusOf(c)];
  return <span className="dot" role="img" aria-label={`Status ${st.label}`} title={`${st.label}, Mastery ${num(c.mastery)}`}
    style={{ width: size, height: size, borderColor: st.color, background: `conic-gradient(${st.color} ${c.mastery * 360}deg, transparent 0)` }} />;
};
const Bar = ({ c, value }) => {
  const v = value ?? c.mastery;
  return <span className="bar"><i style={{ width: `${v * 100}%`, background: c ? STATUS[statusOf(c)].color : "var(--akzent)" }} /></span>;
};

/** Fenster mit Fokusfalle, Esc zum Schließen und Rückgabe des Fokus. */
function Modal({ title, onClose, children, className = "", bare = false }) {
  const ref = useRef(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement;
    const el = ref.current;
    (el.querySelector("[data-autofocus]") || el.querySelector("input,textarea,button:not(.close)") || el).focus();
    return () => prev && prev.focus && prev.focus();
  }, []);
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close.current(); }
    if (e.key !== "Tab") return;
    const f = [...ref.current.querySelectorAll("button:not(:disabled),input:not(:disabled),textarea,select,a[href]")];
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  };
  return <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onKeyDown={onKey}>
      {!bare && <header><h2>{title}</h2><button type="button" className="ibtn close" aria-label="Schließen" onClick={onClose}><Icon n="x" /></button></header>}
      {children}
    </div>
  </div>;
}

/* Mini-Markdown: Überschriften, Listen, fett, kursiv, Code, [[Wikilinks]] */
function Inline({ text }) {
  const { p, openNote, askCreate } = useApp();
  return text.split(/(\[\[[^\]]+\]\]|`[^`]+`|\*\*[^*]+\*\*|(?:^|(?<=\s))_[^_]+_(?=\s|$|[.,]))/g).map((s, i) => {
    if (/^\[\[/.test(s)) {
      const [target, alias] = s.slice(2, -2).split("|");
      const c = p.concepts[target];
      return <button type="button" key={i} className={c ? "wl" : "wl offen"} title={c ? `${target} öffnen` : `„${target}“ gibt es noch nicht. Klicken zum Anlegen.`}
        onClick={() => c ? openNote(target) : askCreate(target)}>{alias || target}</button>;
    }
    if (/^`/.test(s)) return <code key={i}>{s.slice(1, -1)}</code>;
    if (/^\*\*/.test(s)) return <strong key={i}>{s.slice(2, -2)}</strong>;
    if (/^_[^_]+_$/.test(s)) return <em key={i}>{s.slice(1, -1)}</em>;
    return s;
  });
}
function Markdown({ body, flash }) {
  const sections = body.split(/^(?=## )/m).filter((x) => x.trim());
  return sections.map((sec, k) => {
    const lines = sec.split("\n");
    const head = lines[0].startsWith("## ") ? lines.shift().slice(3) : null;
    const out = []; let list = null;
    lines.forEach((l) => {
      if (/^- /.test(l)) { if (!list) out.push(list = { list: [] }); list.list.push(l.slice(2)); }
      else { list = null; if (l.trim()) out.push({ text: l }); }
    });
    const lit = flash && head === "Eigene Erklärung";
    return <section key={k + (lit ? flash : "")} className={lit ? "flash" : ""}>
      {head && <h2>{head}</h2>}
      {out.map((o, i) => o.list ? <ul key={i}>{o.list.map((x, j) => <li key={j}><Inline text={x} /></li>)}</ul> : <p key={i}><Inline text={o.text} /></p>)}
      {!out.length && <p className="leer">Noch nichts notiert.</p>}
    </section>;
  });
}

/** Liefert für eine Property, ob sie gerade hervorgehoben werden soll. */
const flashOf = (c, key) => c.flash && Date.now() - c.flash.at < 4000 && c.flash.keys.includes(key) ? c.flash.id : null;

function Properties({ c, compact }) {
  const { openNote, p } = useApp();
  const row = (label, keys, value) => {
    const f = keys.map((k) => flashOf(c, k)).find(Boolean);
    return <div className={f ? "prop flash" : "prop"} key={label + (f || "")} data-prop={label}><dt>{label}</dt><dd>{value}</dd></div>;
  };
  const delta = flashOf(c, "mastery") ? c.flash.delta : 0;
  const st = STATUS[statusOf(c)];
  return <dl className={compact ? "props compact" : "props"} aria-label="Properties">
    {row("Mastery", ["mastery"], <><Bar c={c} /><b className="tn">{num(c.mastery)}</b>{delta !== 0 && <span className={delta > 0 ? "delta" : "delta minus"}>{delta > 0 ? "+" : "−"}{num(Math.abs(delta))}</span>}</>)}
    {row("Status", ["status"], <><Dot c={c} />{st.label}</>)}
    {row("Nächste Wiederholung", ["due"], c.due === null ? <span className="muted">noch offen</span> : <>{relDay(c.due)}<span className="muted tn">{fmtDate(c.due)}</span></>)}
    {row("Zuletzt geübt", ["last_seen"], c.last_seen === null ? <span className="muted">noch nie</span> : <>{relDay(c.last_seen)}<span className="muted tn">{fmtDate(c.last_seen)}</span></>)}
    {!compact && row("Quelle", ["source"], c.source || <span className="muted">keine</span>)}
    {!compact && c.tags.length > 0 && row("Tags", ["tags"], c.tags.map((t) => <span className="tag" key={t}>#{t}</span>))}
    {!compact && c.prereqs.length > 0 && row("Voraussetzungen", [], c.prereqs.map((x) => <button type="button" className="wl" key={x} disabled={!p.concepts[x]} onClick={() => openNote(x)}>{x}</button>))}
    {!compact && row("Rhythmus (SM-2)", ["ef", "interval", "reps"], <span className="muted tn">Faktor {num(c.ef)} · Abstand {c.interval} {c.interval === 1 ? "Tag" : "Tage"} · {c.reps} in Folge</span>)}
  </dl>;
}

/* ───────────────────────── 6 Ansichten ───────────────────────── */

/* 6.1 Tutor-Chat */
function Ladder({ chat }) {
  const on = chat.phase === "leiter";
  const label = on ? `${RUNGS[chat.stage]}, Versuch ${Math.min(chat.tries + 1, 2)} von 2`
    : chat.phase === "vorwissen" ? "Erst dein Vorwissen, dann Hilfe" : chat.phase === "fertig" ? "Geschafft" : "Hilfe zurückgenommen, du übernimmst";
  return <div className={on ? "leiter" : "leiter ruht"}>
    <ol aria-label="Hilfe-Leiter">{RUNGS.map((r, i) => <li key={r} title={r} className={on && i === chat.stage ? "jetzt" : i <= chat.maxStage && chat.phase !== "vorwissen" ? "war" : ""} aria-current={on && i === chat.stage ? "step" : undefined}><span className="vh">{r}</span></li>)}</ol>
    <p aria-live="polite">Hilfe-Leiter: <b>{label}</b></p>
  </div>;
}

function Chat({ id, embedded, onDone }) {
  const { p, dispatch, open } = useApp();
  const c = p.concepts[id];
  const chat = chatOf(p, c);
  const [text, setText] = useState("");
  // Kam eine Antwort nicht an, steht ihr Text wieder im Eingabefeld.
  const unsent = p.unsent[id];
  useEffect(() => { if (!unsent) return; setText((t) => t || unsent); const { [id]: _, ...rest } = p.unsent; dispatch({ type: "patchProfile", patch: { unsent: rest } }); }, [unsent]);
  const log = useRef(null);
  useLayoutEffect(() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, [chat.msgs.length, chat.typing, id]);
  const submit = (t) => { if (!t.trim() || chat.typing || chat.phase === "fertig") return; dispatch({ type: "userMsg", id, text: t.trim() }); setText(""); };
  const chips = chat.phase === "leiter" ? ["Gib mir einen Hinweis.", "Weiß ich nicht."] : chat.phase === "vorwissen" ? ["Keine Ahnung."] : [];
  const flash = flashOf(c, "mastery");
  return <section className={embedded ? "chat embed" : "chat"} aria-label={`Tutor zu ${id}`}>
    <div className="chatkopf">
      <details className="streifen"><summary className={flash ? "flash" : ""} key={flash || "x"}>{embedded && <b>{id}</b>}<Dot c={c} /><Bar c={c} /><span className="tn">{num(c.mastery)}</span>{flash && c.flash.delta > 0 && <span className="delta">+{num(c.flash.delta)}</span>}{!embedded && <span className="muted">{c.due === null ? STATUS[statusOf(c)].label : "fällig " + relDay(c.due)}</span>}<Icon n="chevron" size={14} /></summary><Properties c={c} compact /></details>
      {chat.msgs.length > 1 && !chat.typing && <div className="chatknopf"><button type="button" onClick={() => dispatch({ type: "resetChat", id })}><Icon n="reset" size={15} />Neu beginnen</button></div>}
    </div>
    <Ladder chat={chat} />
    <div className="log" ref={log} role="log" aria-live="polite" tabIndex={0} aria-label="Gesprächsverlauf">
      {chat.msgs.map((m) => m.who === "s" ? <p className="sys" key={m.id}>{m.text}</p> : <div className={"msg " + m.who} key={m.id}>
        {(m.rung !== undefined || m.tag) && <span className="stufe">{m.rung !== undefined ? RUNGS[m.rung] : m.tag}</span>}
        <p>{m.text}</p>
      </div>)}
      {chat.typing && <div className="msg t tippt" aria-label="Tutor schreibt"><i /><i /><i /></div>}
      {chat.phase === "fertig" && <div className="ende">
        {onDone ? <button type="button" className="btn" onClick={onDone}>Weiter zum Kurzquiz</button> : <button type="button" className="btn" onClick={() => open("quiz", "topic:" + c.folder)}>Quiz zu {topicOf(c.folder)}</button>}
      </div>}
    </div>
    {chat.phase !== "fertig" && !p.ai && <div className="eingabe"><p className="hinweis">Der Tutor braucht die KI, und sie ist gerade nicht verbunden. Quiz und Karteikarten gehen auch ohne sie.</p></div>}
    {chat.phase !== "fertig" && p.ai && <div className="eingabe">
      {chips.length > 0 && <div className="chips" role="group" aria-label="Schnelle Antworten">{chips.map((x) => <button type="button" key={x} disabled={chat.typing} onClick={() => submit(x)}>{x}</button>)}</div>}
      <form onSubmit={(e) => { e.preventDefault(); submit(text); }}>
        <textarea rows={2} value={text} placeholder="Deine Antwort" aria-label="Deine Antwort an den Tutor" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(text); } }} />
        <button type="submit" className="btn senden" aria-label="Senden" disabled={!text.trim() || chat.typing}><Icon n="send" /></button>
      </form>
    </div>}
  </section>;
}

/* 6.2 Graph */
function layoutGraph(ids, edges) {
  const pos = {};
  // Zusammenhängende Gruppen starten nebeneinander, damit sich ihre Kanten nicht kreuzen.
  const group = {}; let n = 0;
  ids.forEach((id) => { if (group[id] !== undefined) return; const todo = [id]; while (todo.length) { const x = todo.pop(); if (group[x] !== undefined) continue; group[x] = n; edges.forEach(([a, b]) => { if (a === x) todo.push(b); if (b === x) todo.push(a); }); } n++; });
  ids.forEach((id, i) => { const a = i * 2.399963, r = 30 + 14 * Math.sqrt(i); pos[id] = { x: (group[id] - (n - 1) / 2) * 300 + Math.cos(a) * r, y: Math.sin(a) * r }; });
  for (let k = 0; k < 420; k++) {
    const heat = 1 - k / 420; const f = Object.fromEntries(ids.map((i) => [i, { x: 0, y: 0 }]));
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = pos[ids[i]], b = pos[ids[j]]; const dx = a.x - b.x || 0.1, dy = a.y - b.y || 0.1; const d2 = dx * dx + dy * dy + 40; const F = 9000 / d2, d = Math.sqrt(d2);
      f[ids[i]].x += dx / d * F; f[ids[i]].y += dy / d * F; f[ids[j]].x -= dx / d * F; f[ids[j]].y -= dy / d * F;
    }
    edges.forEach(([u, v]) => { const a = pos[u], b = pos[v]; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, F = (d - 120) * 0.06; f[u].x += dx / d * F; f[u].y += dy / d * F; f[v].x -= dx / d * F; f[v].y -= dy / d * F; });
    ids.forEach((i) => { pos[i].x += clamp(f[i].x - pos[i].x * 0.018, -18, 18) * (0.3 + heat); pos[i].y += clamp(f[i].y - pos[i].y * 0.026, -18, 18) * (0.3 + heat); });
  }
  return pos;
}
function GraphView() {
  const { p, openNote, askCreate } = useApp();
  const [offen, setOffen] = useState(true);
  const [hover, setHover] = useState(null);
  const [size, setSize] = useState({ w: 700, h: 500 });
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const [moved, setMoved] = useState({});
  const box = useRef(null); const drag = useRef(null);
  const cs = Object.values(p.concepts).filter((c) => c.type !== "journal");
  const edges = []; const ids = new Set(cs.map((c) => c.id));
  cs.forEach((c) => linksOf(c).forEach((t) => {
    if (p.concepts[t]?.type === "journal" || (!p.concepts[t] && !offen)) return;
    ids.add(t); if (!edges.some(([a, b]) => (a === c.id && b === t) || (a === t && b === c.id))) edges.push([c.id, t]);
  }));
  const key = [...ids].join("|") + edges.join("|");
  const hoch = size.h > size.w; // im Hochformat liegt der Graph hochkant
  const base = useMemo(() => { const b = layoutGraph([...ids], edges); return hoch ? Object.fromEntries(Object.entries(b).map(([k, a]) => [k, { x: a.y, y: a.x }])) : b; }, [key, hoch]);
  const pos = { ...base }; Object.keys(moved).forEach((k) => { if (pos[k]) pos[k] = moved[k]; });
  useEffect(() => { const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width || 700, h: e.contentRect.height || 500 })); ro.observe(box.current); return () => ro.disconnect(); }, []);
  const xs = Object.values(base).map((a) => a.x), ys = Object.values(base).map((a) => a.y);
  const mm = xs.length ? { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } : { x0: 0, x1: 1, y0: 0, y1: 1 };
  const fit = Math.min(1.7, (size.w - 130) / (mm.x1 - mm.x0 + 1), (size.h - 130) / (mm.y1 - mm.y0 + 1));
  const z = Math.max(0.2, fit) * view.z;
  const X = (id) => size.w / 2 + view.x + (pos[id].x - (mm.x0 + mm.x1) / 2) * z, Y = (id) => size.h / 2 + view.y + (pos[id].y - (mm.y0 + mm.y1) / 2) * z;
  const near = hover ? new Set([hover, ...edges.filter((e) => e.includes(hover)).flat()]) : null;
  const down = (e, id) => { e.stopPropagation(); e.currentTarget.setPointerCapture?.(e.pointerId); drag.current = { id, x: e.clientX, y: e.clientY, far: false }; };
  const move = (e) => {
    const d = drag.current; if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.far && Math.hypot(dx, dy) < 4) return;
    d.far = true; d.x = e.clientX; d.y = e.clientY;
    if (d.id) setMoved((m) => ({ ...m, [d.id]: { x: pos[d.id].x + dx / z, y: pos[d.id].y + dy / z } })); else setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const go = (id) => p.concepts[id] ? openNote(id) : askCreate(id);
  const up = () => { const d = drag.current; drag.current = null; if (d && d.id && !d.far) go(d.id); };
  return <div className="graph">
    <div className="graphbar"><span className="legende">{Object.values(STATUS).map((x) => <span key={x.label}><i style={{ background: x.color }} />{x.label}</span>)}</span>
      <label className="haken"><input type="checkbox" checked={offen} onChange={(e) => setOffen(e.target.checked)} />Noch nicht angelegte zeigen</label>
      <span className="zoom"><button type="button" aria-label="Verkleinern" onClick={() => setView((v) => ({ ...v, z: Math.max(0.4, v.z / 1.25) }))}>−</button><button type="button" aria-label="Vergrößern" onClick={() => setView((v) => ({ ...v, z: Math.min(3, v.z * 1.25) }))}>+</button><button type="button" onClick={() => { setView({ x: 0, y: 0, z: 1 }); setMoved({}); }}>Einpassen</button></span></div>
    <div className="flaeche" ref={box}>
      {cs.length === 0 && <Empty />}
      <svg width={size.w} height={size.h} role="group" aria-label="Wissensgraph" onPointerDown={(e) => down(e, null)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}>
        {edges.map(([a, b]) => <line key={a + b} x1={X(a)} y1={Y(a)} x2={X(b)} y2={Y(b)} className={near ? (a === hover || b === hover ? "kante hell" : "kante fahl") : "kante"} />)}
        {[...ids].map((id) => {
          const c = p.concepts[id]; const deg = edges.filter((e) => e.includes(id)).length; const r = 8 + Math.min(deg, 6) * 1.8;
          return <g key={id} className={`knoten${near && !near.has(id) ? " fahl" : ""}`} transform={`translate(${X(id)},${Y(id)})`} role="button" tabIndex={0} aria-label={c ? `${id}, ${statusOf(c)}, Mastery ${num(c.mastery)}` : `${id}, noch nicht angelegt`}
            onPointerDown={(e) => down(e, id)} onPointerEnter={() => setHover(id)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(id)} onBlur={() => setHover(null)} onKeyDown={(e) => e.key === "Enter" && go(id)}>
            <circle r={22} fill="transparent" /><circle className="k" r={r} style={c ? { fill: STATUS[statusOf(c)].color } : undefined} data-offen={c ? undefined : 1} />
            <text y={r + 17}>{id}</text>{c && hover === id && <text y={r + 33} className="klein">Mastery {num(c.mastery)}</text>}
          </g>;
        })}
      </svg>
    </div>
  </div>;
}

/* 6.3 Themen-Übersicht und Lernstand */
function learningPath(cs) {
  const ids = new Set(cs.map((c) => c.id)); const done = new Set(); const out = []; let rest = [...cs];
  while (rest.length) {
    const next = rest.filter((c) => c.prereqs.every((x) => !ids.has(x) || done.has(x)));
    const take = next.length ? next : [rest[0]];
    take.forEach((c) => { out.push(c); done.add(c.id); });
    rest = rest.filter((c) => !done.has(c.id));
  }
  return out;
}
const avg = (cs) => cs.length ? cs.reduce((a, c) => a + c.mastery, 0) / cs.length : 0;
const isSafe = (c) => ["sicher", "gemeistert"].includes(statusOf(c));

function TopicView({ path }) {
  const { p, openNote, open, startSession, setDialog } = useApp();
  const cs = Object.values(p.concepts).filter((c) => inFolder(c, path));
  if (!cs.length) return <Empty />;
  const weak = [...cs].sort((a, b) => a.mastery - b.mastery).slice(0, 3);
  const folders = [...new Set(cs.map((c) => c.folder))];
  return <div className="blatt thema">
    <p className="pfad">{path ? path.replace(/\//g, " / ") : "Alle Themen"}</p>
    <h1>{path ? topicOf(path) : "Lernstand"}</h1>
    <div className="stand"><b className="tn">{Math.round(avg(cs) * 100)} %</b><p>{cs.filter(isSafe).length} von {cs.length} Konzepten sitzen. {cs.filter(isDue).length ? `${cs.filter(isDue).length} ${cs.filter(isDue).length === 1 ? "wartet" : "warten"} heute auf eine Wiederholung.` : "Heute ist nichts fällig."}</p></div>
    <div className="verteilung" role="img" aria-label={Object.keys(STATUS).map((k) => `${cs.filter((c) => statusOf(c) === k).length} ${k}`).join(", ")}>
      {Object.entries(STATUS).reverse().map(([k, v]) => { const n = cs.filter((c) => statusOf(c) === k).length; return n ? <span key={k} style={{ flex: n }}><i style={{ background: v.color }} />{n} {v.label}</span> : null; })}</div>
    <div className="aktionen"><button type="button" className="btn" onClick={() => startSession(weak[0].id)}>Lerneinheit starten</button>{path && <button type="button" className="btn still" onClick={() => open("quiz", "topic:" + path)}>Quiz zu {topicOf(path)}</button>}{path && <button type="button" className="btn still" onClick={() => open("cards", "topic:" + path)}>Karteikarten</button>}{path && <button type="button" className="btn still" onClick={() => setDialog({ kind: "test", path })}>Test erstellen</button>}{folders.includes(path) && <button type="button" className="btn still" onClick={() => open("plan", path)}>Lernplan</button>}</div>
    {folders.length > 1 && <section><h2>Teilgebiete</h2>{folders.map((f) => { const x = cs.filter((c) => c.folder === f); return <button type="button" className="zeile" key={f} onClick={() => open("topic", f)}><span className="name">{topicOf(f)}</span><Bar value={avg(x)} /><span className="tn">{num(avg(x))}</span></button>; })}</section>}
    {folders.map((f) => <section key={f}><h2>{folders.length > 1 ? `Lernpfad ${topicOf(f)}` : "Lernpfad"}</h2><ol className="lernpfad">{learningPath(cs.filter((c) => c.folder === f)).map((c) => <li key={c.id}><Dot c={c} size={18} /><button type="button" className="zeile" onClick={() => openNote(c.id)}><span className="name">{c.id}<small>{c.prereqs.length ? `braucht ${c.prereqs.join(", ")}` : "ohne Voraussetzung"}</small></span><Bar c={c} /><span className="tn">{num(c.mastery)}</span></button></li>)}</ol></section>)}
    <section><h2>Am schwächsten</h2>{weak.map((c) => <button type="button" className="zeile" key={c.id} onClick={() => openNote(c.id)}><Dot c={c} /><span className="name">{c.id}<small>{c.errors[0]?.text || (c.last_seen === null ? "Noch nie geübt" : "Keine Fehler notiert")}</small></span><span className="muted">{relDay(c.due)}</span></button>)}</section>
  </div>;
}

/* 6.4 Quiz, Test und Karteikarten: gemeinsam mit dem Computer, siehe uebungen.jsx */
const { Quiz, TestView, CardsView } = uebungen({ useApp, Bar, Dot, Icon, relDay, num });

/* Assistent: gemeinsam mit dem Computer, siehe assistent.jsx */
const { Assistant } = assistent({ useApp, Icon });

/* 6.5 Lerneinheit */
const STEPS = ["Rückblick", "Aufwärmen", "Vorwissen", "Lücken schließen", "Quiz und Erklären", "Abschluss"];
function Session({ target, tabId }) {
  const { p, dispatch, due, openNote, close } = useApp();
  const [id] = useState(target);
  const [step, setStep] = useState("rueck");
  const [recall, setRecall] = useState("");
  const [start] = useState(() => Object.fromEntries(Object.values(p.concepts).map((c) => [c.id, c])));
  const [title, setTitle] = useState(null);
  const c = p.concepts[id];
  useEffect(() => { if (p.chats[id]?.phase === "fertig") dispatch({ type: "resetChat", id }); }, []);
  if (!c) return <Empty />;
  const chat = chatOf(p, c);
  const at = { rueck: 0, frei: 1, warm: 1, quiz: 4, ende: 5 }[step] ?? (chat.phase === "vorwissen" ? 2 : chat.phase === "leiter" || chat.phase === "transfer" ? 3 : 4);
  const last = Object.values(start).filter((x) => x.type !== "journal" && x.last_seen !== null).sort((a, b) => b.last_seen - a.last_seen)[0];
  const changed = Object.values(p.concepts).filter((x) => start[x.id] && x.type !== "journal" && x !== start[x.id] && describeChange(start[x.id], x));
  const finish = () => {
    const baseT = `Lerneinheit ${fmtDate(0)}`; let t = baseT, n = 2; while (p.concepts[t]) t = `${baseT} (${n++})`;
    const lines = changed.map((x) => `- [[${x.id}]]: Mastery ${num(start[x.id].mastery)} → ${num(x.mastery)}, nächste Wiederholung ${relDay(x.due)}`);
    const weak = [...changed].sort((a, b) => a.mastery - b.mastery)[0];
    dispatch({ type: "addConcepts", items: [concept({ type: "journal", id: t, folder: "Lerntagebuch", body: `## Geübt\n${lines.join("\n") || "- Nichts verändert"}\n\n${recall.trim() ? `## Frei erinnert\n${recall.trim()}\n\n` : ""}## Beim nächsten Mal\n${weak ? `Mit [[${weak.id}]] beginnen.` : "Mit den fälligen Wiederholungen beginnen."}\n` })] });
    setTitle(t); setStep("ende");
  };
  return <div className="einheit">
    <div className="fortschritt" role="status">Schritt {at + 1} von {STEPS.length}: {STEPS[at]}<Bar value={(at + 1) / STEPS.length} /></div>
    {step === "rueck" && <div className="blatt"><h1>Lerneinheit: {id}</h1><p>Etwa {p.minutes} Minuten. {p.goal && `Dein Ziel: ${p.goal}.`}</p>
      <dl className="props"><div className="prop"><dt>Zuletzt</dt><dd>{last ? `${last.id}, ${relDay(last.last_seen)}` : "Das ist deine erste Einheit"}</dd></div><div className="prop"><dt>Fällig</dt><dd>{due.length ? due.map((x) => x.id).join(", ") : "nichts"}</dd></div><div className="prop"><dt>Heute dran</dt><dd><Dot c={c} />{id} ({statusOf(c)})</dd></div></dl>
      <button type="button" className="btn" onClick={() => setStep("frei")}>Los geht’s</button></div>}
    {step === "frei" && <div className="blatt"><h1>Frei erinnern</h1><p>{last ? `Was weißt du noch über „${last.id}“?` : `Was fällt dir zu „${id}“ ein?`} Schreib es auf, ohne nachzusehen. Lücken sind in Ordnung.</p>
      <textarea rows={5} aria-label="Freies Erinnern" value={recall} onChange={(e) => setRecall(e.target.value)} placeholder="Alles, was dir einfällt" />
      <div className="aktionen"><button type="button" className="btn" onClick={() => setStep(due.length ? "warm" : "chat")}>{due.length ? "Weiter zu den Wiederholungen" : "Weiter zum Tutor"}</button>{last && <button type="button" className="btn still" onClick={() => openNote(last.id)}>Mit der Notiz vergleichen</button>}</div></div>}
    {step === "warm" && <div className="blatt"><h1>Aufwärmen</h1><Quiz refId="due" embedded skipEstimate onDone={() => setStep("chat")} /></div>}
    {step === "chat" && <Chat id={id} embedded onDone={() => setStep("quiz")} />}
    {step === "quiz" && <div className="blatt"><h1>{id}</h1><Quiz refId={"note:" + id} embedded onDone={finish} /></div>}
    {step === "ende" && <div className="blatt"><h1>Geschafft für heute</h1><p>Diese Notizen haben sich verändert:</p>
      {changed.map((x) => <button type="button" className="zeile" key={x.id} onClick={() => openNote(x.id)}><Dot c={x} /><span className="name">{x.id}<small>{describeChange(start[x.id], x)}</small></span></button>)}
      <div className="aktionen"><button type="button" className="btn" onClick={() => openNote(title)}>Sitzungsnotiz öffnen</button><button type="button" className="btn still" onClick={() => close(tabId)}>Einheit schließen</button></div></div>}
  </div>;
}

/* 6.6 Lernplan */
const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
function PlanView({ refId }) {
  const { p, dispatch, open, openTutor, createTest, back } = useApp();
  // refId: "plan:ID" zeigt einen Plan, "event:ID" plant für einen Termin, sonst Themenordner oder leer
  const event = refId.startsWith("event:") ? p.events.find((e) => e.id === refId.slice(6)) : null;
  const pfad = !refId || /^(plan|event):/.test(refId) ? "" : refId;
  const topics = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder))];
  const [id, setId] = useState(() => refId.startsWith("plan:") ? refId.slice(5) : plansOf(p).find((x) => event ? x.eventId === event.id : pfad && x.path === pfad && !x.eventId)?.id || null);
  const plan = p.plans[id] || null;
  const termin = event || (plan?.eventId && p.events.find((e) => e.id === plan.eventId)) || null;
  const [edit, setEdit] = useState(!plan);
  const [f, setF] = useState(() => ({ path: termin?.path || plan?.path || pfad || topics[0] || "", cids: termin?.cids || plan?.cids || [], end: termin ? Math.max(0, termin.day - 1) : Math.max(1, plan?.end ?? 13), minutes: plan?.minutes || p.minutes, days: plan?.days || [true, true, true, true, true, false, true], eventId: termin?.id || null }));
  if (!topics.length) return <Empty />;
  const name = termin ? termin.title : topicOf((plan || f).path);
  if (edit || !plan) return <div className="blatt plan"><h1>{termin ? `Lernplan für ${termin.title}` : "Lernplan erstellen"}</h1><form onSubmit={(e) => { e.preventDefault(); const n = makePlan(p, termin ? { ...f, path: termin.path, cids: termin.cids, end: Math.max(0, termin.day - 1) } : f, plan); dispatch({ type: "patchProfile", patch: savePlan(p, n) }); setId(n.id); setEdit(false); }}>
    {termin ? <p>Der Plan endet am Tag vor dem Termin ({fmtDate(termin.day)}) mit einem Übungstest.</p> : <>
      <label>Thema<select value={f.path} onChange={(e) => setF({ ...f, path: e.target.value })}>{[...new Set([...topics, f.path])].map((x) => <option key={x} value={x}>{x.replace(/\//g, " / ")}</option>)}</select></label>
      <label>Fertig bis<input type="date" required min={isoDay(1)} max={isoDay(120)} value={isoDay(f.end)} onChange={(e) => e.target.value && setF({ ...f, end: clamp(fromIso(e.target.value), 1, 120) })} /></label></>}
    <div><p className="feld">Minuten am Lerntag</p><div className="wahl" role="group" aria-label="Minuten am Lerntag">{[10, 15, 30, 45].map((m) => <button type="button" key={m} aria-pressed={f.minutes === m} onClick={() => setF({ ...f, minutes: m })}>{m}</button>)}</div></div>
    <div><p className="feld">Lerntage</p><div className="wahl" role="group" aria-label="Lerntage">{DAYS.map((d, i) => <button type="button" key={d} aria-pressed={f.days[i]} onClick={() => setF({ ...f, days: f.days.map((x, k) => k === i ? !x : x) })}>{d}</button>)}</div></div>
    <div className="aktionen"><button type="submit" className="btn" disabled={!f.days.some(Boolean)}>{plan ? "Plan neu berechnen" : "Plan vorschlagen"}</button>{plan && <button type="button" className="btn still" onClick={() => setEdit(false)}>Abbrechen</button>}</div></form></div>;
  const by = {}; plan.items.forEach((x) => (by[x.day] ||= []).push(x)); const done = plan.items.filter((x) => x.done).length;
  return <div className="blatt plan"><p className="pfad">Lernplan bis {fmtDate(plan.end)}</p><h1>{name}</h1>
    {plan.items.length > 0 ? <div className="qkopf"><span>{done} von {plan.items.length} Schritten erledigt</span><Bar value={done / plan.items.length} /></div> : <p>Bis dahin liegt kein Lerntag. Wähle mehr Tage aus.</p>}
    {plan.missing > 0 && <p className="warnung">{plan.missing === 1 ? "Ein Schritt passt" : `${plan.missing} Schritte passen`} nicht mehr vor das Ziel. Plane mehr Minuten oder mehr Lerntage ein.</p>}
    {Object.entries(by).sort((a, b) => a[0] - b[0]).map(([d, xs]) => <section key={d} className={+d === 0 ? "heute" : ""}><h2>{+d === 0 ? "Heute" : `${DAYS[weekday(+d)]}, ${fmtDate(+d).slice(0, 6)}`}<span>{xs.reduce((a, x) => a + x.min, 0)} Min.</span></h2>{xs.map((x) => <Schritt key={x.id} x={{ ...x, planId: plan.id }} schieben />)}</section>)}
    <div className="aktionen"><button type="button" className="btn still" onClick={() => setEdit(true)}>Plan ändern</button><button type="button" className="btn still" onClick={() => { const { [plan.id]: _, ...rest } = p.plans; dispatch({ type: "patchProfile", patch: { plans: rest } }); back(); }}>Plan löschen</button></div></div>;
}

/** Ein Lernschritt aus einem Plan: abhaken, öffnen, auf den nächsten Lerntag schieben. */
function Schritt({ x, schieben }) {
  const { p, dispatch, open, openTutor, createTest } = useApp();
  const plan = p.plans[x.planId]; const termin = p.events.find((e) => e.id === plan.eventId);
  const change = (patch) => dispatch({ type: "patchProfile", patch: savePlan(p, { ...plan, items: plan.items.map((y) => y.id === x.id ? { ...y, ...patch } : y).sort((a, b) => a.day - b.day) }) });
  const next = () => { for (let k = Math.max(0, x.day + 1); k <= plan.end; k++) if (plan.days[weekday(k)]) return k; return null; };
  const nd = !schieben || x.done || x.kind === "test" ? null : next();
  const go = () => x.kind === "lernen" ? openTutor(x.cid) : x.kind === "karten" ? open("cards", "note:" + x.cid) : x.kind === "quiz" ? open("quiz", "note:" + x.cid) : createTest({ path: plan.path, cids: plan.cids, types: Object.keys(TYPES), n: 8, min: 10, feedback: "ende" });
  return <div className={x.done ? "schritt fertig" : "schritt"}><input type="checkbox" checked={x.done} aria-label={`${x.cid || "Übungstest"} erledigt`} onChange={(e) => change({ done: e.target.checked })} />
    <button type="button" className="name" onClick={go}>{x.cid || `Übungstest ${termin ? termin.title : topicOf(plan.path)}`}<small>{x.cid ? `${PLAN_KIND[x.kind]}, ` : ""}{x.min} Min.{x.day < 0 && !x.done ? `, offen seit ${fmtDate(x.day).slice(0, 6)}` : ""}</small></button>{nd !== null && <button type="button" className="spaeter" onClick={() => change({ day: nd })}>Verschieben</button>}</div>;
}

/* 6.7 Kalender */
function Termin({ e, datum }) {
  const { p, dispatch, open } = useApp(); const k = EVENT_KIND[e.kind];
  const check = () => dispatch({ type: "event", event: { ...e, done: !e.done } });
  return <div className={e.done || e.day < 0 ? "termin fertig" : "termin"} style={{ "--k": k.color }}>{e.kind === "hausuebung" && <input type="checkbox" checked={e.done} aria-label={`${e.title} erledigt`} onChange={check} />}
    <button type="button" className="name" onClick={() => open("termin", e.id)}>{e.title}<small>{k.label}{e.path && `, ${topicOf(e.path)}`}</small></button>{datum && <span className="muted">{e.day < 7 ? relDay(e.day) : fmtDate(e.day).slice(0, 6)}</span>}</div>;
}

function Kalender() {
  const { p, due, open, setDialog } = useApp();
  const [monat, setMonat] = useState(0);
  const [tag, setTag] = useState(0);
  const wisch = useRef(null);
  const heute = dayDate(0); const erster = new Date(heute.getFullYear(), heute.getMonth() + monat, 1, 12);
  const start = offsetOf(erster); const lead = weekday(start);
  const n = new Date(erster.getFullYear(), erster.getMonth() + 1, 0).getDate();
  const schritte = stepsOf(p);
  const blaettern = (d) => { const ziel = new Date(heute.getFullYear(), heute.getMonth() + monat + d, 1, 12); setMonat(monat + d); setTag(monat + d === 0 ? 0 : offsetOf(ziel)); };
  const am = p.events.filter((e) => e.day === tag); const lernen = schritte.filter((x) => x.day === tag);
  const faellig = tag === 0 ? due : konzepte(p).filter((c) => tag > 0 && c.due === tag);
  const bald = p.events.filter((e) => e.day >= 0 && e.day !== tag && !e.done).sort((a, b) => a.day - b.day).slice(0, 6);
  return <div className="seite"><Kopf titel="Kalender"><IconBtn n="plus" label="Termin eintragen" onClick={() => setDialog({ kind: "termin", day: Math.max(0, tag) })} /></Kopf><div className="rolle">
    <div className="monat"><h2>{erster.toLocaleDateString("de-DE", { month: "long", year: "numeric" })}</h2>{(monat !== 0 || tag !== 0) && <button type="button" className="ibtn" onClick={() => { setMonat(0); setTag(0); }}>Heute</button>}
      <button type="button" className="ibtn" aria-label="Voriger Monat" onClick={() => blaettern(-1)}><Icon n="zurueck" /></button><button type="button" className="ibtn" aria-label="Nächster Monat" onClick={() => blaettern(1)}><Icon n="chevron" /></button></div>
    <div className="tage" onTouchStart={(e) => { wisch.current = [e.touches[0].clientX, e.touches[0].clientY]; }} onTouchEnd={(e) => { if (!wisch.current) return; const dx = e.changedTouches[0].clientX - wisch.current[0], dy = e.changedTouches[0].clientY - wisch.current[1]; wisch.current = null; if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) blaettern(dx < 0 ? 1 : -1); }}>
      {DAYS.map((d) => <span key={d}>{d}</span>)}{Array.from({ length: lead }, (_, i) => <i key={"l" + i} />)}
      {Array.from({ length: n }, (_, i) => { const o = start + i; const ev = p.events.filter((e) => e.day === o); const st = schritte.filter((x) => x.day === o);
        const text = [longDay(o), ...ev.map((e) => e.title), st.length ? `${st.length} ${st.length === 1 ? "Lernschritt" : "Lernschritte"}` : ""].filter(Boolean).join(", ");
        return <button type="button" key={o} className={o === 0 ? "heute" : ""} aria-pressed={o === tag} aria-label={text} onClick={() => setTag(o)}><b className="tn">{i + 1}</b><span>{ev.slice(0, 2).map((e) => <i key={e.id} className={e.done ? "aus" : ""} style={{ background: EVENT_KIND[e.kind].color }} />)}{st.length > 0 && <i className={st.every((x) => x.done) ? "lern aus" : "lern"} />}</span></button>; })}</div>
    <p className="legende">{Object.values(EVENT_KIND).map((k) => <span key={k.label}><i style={{ background: k.color }} />{k.label}</span>)}<span><i className="lern" />Lernplan</span></p>
    <section><h2>{tag === 0 ? `Heute, ${dayDate(0).toLocaleDateString("de-DE", { day: "numeric", month: "long" })}` : longDay(tag)}</h2>
      {am.map((e) => <Termin e={e} key={e.id} />)}{lernen.map((x) => <Schritt x={x} schieben key={x.id} />)}
      {faellig.length > 0 && <p className="muted">{faellig.length === 1 ? "1 Wiederholung" : `${faellig.length} Wiederholungen`} fällig: {faellig.map((c) => c.id).join(", ")}</p>}
      {!am.length && !lernen.length && !faellig.length && <p className="muted">Nichts eingetragen.</p>}
      {tag >= 0 && <button type="button" className="btn still" onClick={() => setDialog({ kind: "termin", day: tag })}><Icon n="plus" />Termin an diesem Tag</button>}</section>
    {bald.length > 0 && <section><h2>Demnächst</h2>{bald.map((e) => <Termin e={e} datum key={e.id} />)}</section>}
    {plansOf(p).length > 0 && <section><h2>Lernpläne</h2><div className="liste">{plansOf(p).map((pl) => { const e = p.events.find((y) => y.id === pl.eventId); const d = pl.items.filter((x) => x.done).length; return <button type="button" className="zeile" key={pl.id} onClick={() => open("plan", "plan:" + pl.id)}><span className="name">{e ? e.title : topicOf(pl.path)}<small>{d} von {pl.items.length} Schritten erledigt</small></span><Icon n="chevron" size={16} /></button>; })}</div></section>}
  </div></div>;
}

function TerminSeite({ id }) {
  const { p, dispatch, back, open, openNote, createTest, setDialog } = useApp();
  const [weg, setWeg] = useState(false);
  const e = p.events.find((x) => x.id === id);
  if (!e) return <div className="seite"><Kopf titel="Termin gelöscht" zurueck={back} /></div>;
  const k = EVENT_KIND[e.kind]; const stoff = scopeOf(p, e); const plan = plansOf(p).find((x) => x.eventId === id); const aufgaben = stoff.reduce((n, c) => n + Object.keys(TYPES).reduce((m, k) => m + (c.counts?.[k] || 0), 0), 0);
  const kommt = e.day > 0;
  const loeschen = () => { dispatch({ type: "delEvent", id }); back(); };
  return <div className="seite"><Kopf titel={e.title} zurueck={back}><button type="button" className="ibtn" onClick={() => setDialog({ kind: "termin", id })}>Bearbeiten</button></Kopf><div className="rolle">
    <div className="wann" style={{ "--k": k.color }}><span>{k.label}</span><h2>{longDay(e.day)}</h2><p>{relDay(e.day)}</p></div>
    {e.note && <p>{e.note}</p>}
    {e.kind === "hausuebung" && <label className="haken gross"><input type="checkbox" checked={e.done} onChange={(x) => dispatch({ type: "event", event: { ...e, done: x.target.checked } })} />Erledigt</label>}
    <section><h2>{k.exam ? "Was kommt dran?" : "Passende Notizen"}</h2>{stoff.length ? <>{k.exam && <p className="muted">{stoff.filter(isSafe).length} von {stoff.length} sitzen schon.</p>}<div className="liste">{stoff.map((c) => <button type="button" className="zeile" key={c.id} onClick={() => openNote(c.id)}><Dot c={c} /><span className="name">{c.id}</span><Bar c={c} /><span className="tn muted">{num(c.mastery)}</span></button>)}</div></>
      : <p className="muted">Dazu gibt es noch keine Notizen. Fotografiere den Stoff, dann entstehen welche.</p>}
      <button type="button" className="btn still" onClick={() => open("foto", e.path.split("/")[0])}><Icon n="kamera" />Stoff fotografieren</button></section>
    {plan && <section><h2>Lernplan</h2><div className="qkopf"><span>{plan.items.filter((x) => x.done).length} von {plan.items.length} Schritten erledigt</span><Bar value={plan.items.length ? plan.items.filter((x) => x.done).length / plan.items.length : 0} /></div>{stepsOf(p).filter((x) => x.planId === plan.id && !x.done).slice(0, 2).map((x) => <p key={x.id}>{relDay(x.day)}: {x.cid || "Übungstest"} <span className="muted">({PLAN_KIND[x.kind]})</span></p>)}</section>}
    <section>{weg ? <><p>{plan ? "Der Termin und sein Lernplan werden gelöscht." : "Der Termin wird gelöscht."}</p><div className="aktionen"><button type="button" className="btn" onClick={loeschen}>Löschen</button><button type="button" className="btn still" onClick={() => setWeg(false)}>Behalten</button></div></> : <button type="button" className="btn still" onClick={() => setWeg(true)}>Termin löschen</button>}</section>
    </div>{k.exam && stoff.length > 0 && (plan || kommt) && <div className="unten paar"><button type="button" className="btn" onClick={() => open("plan", plan ? "plan:" + plan.id : "event:" + id)}>{plan ? "Lernplan ansehen" : "Lernplan erstellen"}</button><button type="button" className="btn still" disabled={!aufgaben} onClick={() => createTest({ path: e.path, cids: e.cids, types: Object.keys(TYPES), n: 8, min: 0, feedback: "sofort" })}>Üben als Test</button></div>}</div>;
}

function TerminDialog({ id, day, onClose }) {
  const { p, dispatch, open } = useApp();
  const alt = p.events.find((e) => e.id === id);
  const ordner = [...new Set(konzepte(p).map((c) => c.folder))]; const faecher = [...new Set(ordner.map((o) => o.split("/")[0]))];
  const orte = [...new Set([...faecher, ...ordner])].sort((a, b) => a.localeCompare(b, "de"));
  const [f, setF] = useState(alt || { title: "", kind: "schularbeit", day: day ?? 0, path: "", cids: [], note: "", done: false });
  const [frei, setFrei] = useState(!orte.length || (!!alt?.path && !orte.includes(alt.path)));
  const set = (x) => setF((o) => ({ ...o, ...x })); const k = EVENT_KIND[f.kind];
  const wahl = f.path && !frei ? konzepte(p).filter((c) => inFolder(c, f.path)) : [];
  const drin = (c) => !f.cids.length || f.cids.includes(c.id);
  const tippe = (c) => { const n = wahl.filter((x) => x.id === c.id ? !drin(x) : drin(x)).map((x) => x.id); if (n.length) set({ cids: n.length === wahl.length ? [] : n }); };
  const save = (ev) => { ev.preventDefault();
    const path = f.path.trim(); const e = { ...f, id: alt?.id || uid(), path, title: f.title.trim() || [k.label, path && topicOf(path)].filter(Boolean).join(" ") };
    dispatch({ type: "event", event: e });
    // Anderer Stoff: Der Lernplan rechnet sich neu, Erledigtes bleibt. Ein neues Datum berücksichtigt schon die Aktion "event".
    const plan = plansOf(p).find((x) => x.eventId === e.id);
    if (plan && e.day > 0 && (e.path !== alt.path || e.cids.join() !== alt.cids.join())) dispatch({ type: "patchProfile", patch: savePlan(p, makePlan(p, { path: e.path, cids: e.cids, end: e.day - 1, minutes: plan.minutes, days: plan.days, eventId: e.id }, plan)) });
    onClose(); if (!alt) open("termin", e.id); };
  return <Modal title={alt ? "Termin bearbeiten" : "Termin eintragen"} onClose={onClose}><form onSubmit={save}>
    <div className="wahl" role="group" aria-label="Art">{Object.entries(EVENT_KIND).map(([x, v]) => <button type="button" key={x} aria-pressed={f.kind === x} onClick={() => set({ kind: x })}>{v.label}</button>)}</div>
    <label>Datum<input id="termin-datum" type="date" required value={isoDay(f.day)} onChange={(e) => e.target.value && set({ day: fromIso(e.target.value) })} /></label>
    <label>Fach oder Thema<select id="termin-thema" value={frei ? "*" : f.path} onChange={(e) => { const v = e.target.value; setFrei(v === "*"); set({ path: v === "*" ? "" : v, cids: [] }); }}><option value="">Keines</option>{orte.map((o) => <option key={o} value={o}>{o.replace(/\//g, " / ")}</option>)}<option value="*">Anderes Fach</option></select></label>
    {frei && <label>Name des Fachs<input id="termin-fach" value={f.path} placeholder="Geschichte" onChange={(e) => set({ path: e.target.value })} /></label>}
    {wahl.length > 1 && <div><p className="feld">{k.exam ? "Was kommt dran?" : "Worum geht es?"}</p><div className="stoff">{wahl.map((c) => <label key={c.id} className="haken"><input type="checkbox" checked={drin(c)} onChange={() => tippe(c)} />{c.id}</label>)}</div></div>}
    <label>Titel (freiwillig)<input id="termin-titel" value={f.title} placeholder={[k.label, f.path && topicOf(f.path)].filter(Boolean).join(" ")} onChange={(e) => set({ title: e.target.value })} /></label>
    <label>Notiz (freiwillig)<textarea id="termin-notiz" rows={2} value={f.note} placeholder="Seiten, Material, Raum" onChange={(e) => set({ note: e.target.value })} /></label>
    <div className="aktionen"><button type="submit" className="btn gross">{alt ? "Speichern" : "Eintragen"}</button></div></form></Modal>;
}

/* ───────────────────────── 7 Fotos vom Schulstoff ───────────────────────── */

const MAX_FOTOS = 8;
const alsUrl = (b64) => "data:image/jpeg;base64," + b64;

/** Dreht ein Foto um grad Rechtsdrehung und misst die Helligkeit (0 bis 255). Gedreht wird immer vom Original. */
async function drehe(b64, grad) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = alsUrl(b64); });
  const w = img.naturalWidth, h = img.naturalHeight, quer = grad % 180 !== 0;
  const cv = document.createElement("canvas"); cv.width = quer ? h : w; cv.height = quer ? w : h;
  const g = cv.getContext("2d"); g.translate(cv.width / 2, cv.height / 2); g.rotate(grad * Math.PI / 180); g.drawImage(img, -w / 2, -h / 2);
  const kl = document.createElement("canvas"); kl.width = kl.height = 24;
  const k = kl.getContext("2d"); k.drawImage(cv, 0, 0, 24, 24);
  const d = k.getImageData(0, 0, 24, 24).data; let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  return { data: grad % 360 ? cv.toDataURL("image/jpeg", 0.85).split(",")[1] : b64, hell: sum / 576 };
}

/** Material lesen lassen. Wird die Ansicht vorher verlassen oder nichts übernommen, löscht der Server das Material wieder. */
function useLesen() {
  const { store } = useApp();
  const weg = useRef(false), offen = useRef(null);
  const verwerfen = () => { if (offen.current) store.deleteSource(offen.current).catch(() => {}); offen.current = null; };
  useEffect(() => { weg.current = false; return () => { weg.current = true; verwerfen(); }; }, []);
  /** Liefert das Ergebnis oder null, wenn die Ansicht inzwischen zu ist. */
  const lesen = async (x) => {
    let r; try { r = await store.readSource(x, () => weg.current); } catch (e) { if (weg.current) return null; throw e; }
    offen.current = r.id; if (weg.current) { verwerfen(); return null; }
    return r;
  };
  return { lesen, verwerfen, behalten: () => { offen.current = null; } };
}
const vorschlaege = (r) => r.proposals.map((x) => ({ id: uid(), name: x.title, note: x.note, unsure: x.unsure, page: x.page, on: true }));
const ausMaterial = (x, ordner, r, pages) => { const c = newConcept(x.name.trim(), ordner, r.name, { sourceId: r.id, pages }); return { ...c, body: `${c.body}\n## Aus dem Material\n${x.note}\n` }; };

function FotoImport({ start }) {
  const { p, dispatch, back, startSession, openNote, setDialog } = useApp();
  const faecher = [...new Set(konzepte(p).map((c) => c.folder.split("/")[0]))];
  const [step, setStep] = useState("fotos");
  const [fotos, setFotos] = useState([]);
  const [fach, setFach] = useState(start || "");
  const [neuesFach, setNeuesFach] = useState(start ? !faecher.includes(start) : !faecher.length);
  const [quelle, setQuelle] = useState("");
  const [fehler, setFehler] = useState("");
  const [laedt, setLaedt] = useState(false);
  const [seite, setSeite] = useState(0);
  const [ergebnis, setErgebnis] = useState(null);
  const [items, setItems] = useState([]);
  const [folder, setFolder] = useState("");
  const [made, setMade] = useState([]);
  const kamera = useRef(null), galerie = useRef(null);
  const { lesen, verwerfen, behalten } = useLesen();
  // Beim Lesen zeigt die Ansicht reihum alle Seiten.
  useEffect(() => { if (step !== "liest" || fotos.length < 2) return; const t = setInterval(() => setSeite((x) => (x + 1) % fotos.length), 2200); return () => clearInterval(t); }, [step, fotos.length]);

  const dazu = async (files) => {
    const platz = MAX_FOTOS - fotos.length, liste = [...files].slice(0, platz), zuViele = files.length > platz;
    if (!liste.length) return;
    setFehler(""); setLaedt(true); const neu = []; let kaputt = 0;
    for (const f of liste) { try { const roh = await shrink(f); neu.push({ id: uid(), roh, grad: 0, ...(await drehe(roh, 0)) }); } catch { kaputt++; } }
    setFotos((x) => [...x, ...neu].slice(0, MAX_FOTOS)); setLaedt(false);
    setFehler([kaputt === 1 ? "Ein Bild ließ sich nicht öffnen. Nimm es am besten noch einmal auf." : kaputt ? `${kaputt} Bilder ließen sich nicht öffnen. Nimm sie am besten noch einmal auf.` : "",
      zuViele ? `Mehr als ${MAX_FOTOS} Seiten auf einmal gehen nicht.` : ""].filter(Boolean).join(" "));
  };
  const drehen = async (f) => { const grad = (f.grad + 90) % 360, { data } = await drehe(f.roh, grad); setFotos((x) => x.map((y) => y.id === f.id ? { ...y, grad, data } : y)); };
  const suchen = async () => {
    setStep("liest"); setSeite(0); setFehler("");
    try {
      const r = await lesen({ images: fotos.map((x) => x.data), name: quelle.trim() || "Foto vom Schulstoff", hint: fach.trim() }); if (!r) return;
      setErgebnis(r); setItems(vorschlaege(r)); setFolder(r.path || fach.trim() || "Eingang"); setStep("vorschlag");
    } catch (e) { setFehler(e.message); setStep("fotos"); }
  };
  const zurueck = () => { verwerfen(); setStep("fotos"); };
  const ok = validItems(items, p);
  const anlegen = () => {
    const f = cleanFolder(folder); behalten();
    dispatch({ type: "addConcepts", items: ok.map((x) => ausMaterial(x, f, ergebnis, [x.page ?? 0])) });
    setFolder(f); setMade(ok.map((x) => x.name.trim())); setStep("fertig");
  };
  const set = (id, patch) => setItems(items.map((y) => y.id === id ? { ...y, ...patch } : y));

  if (!p.ai && step === "fotos") return <div className="seite"><Kopf titel="Schulstoff fotografieren" zurueck={back} /><div className="rolle">
    <p>Fotos liest die KI, und sie ist gerade nicht verbunden. Bis dahin kannst du ein Thema selbst anlegen.</p>
    <div className="aktionen"><button type="button" className="btn" onClick={() => setDialog({ kind: "topic" })}>Thema anlegen</button><button type="button" className="btn still" onClick={back}>Zurück</button></div></div></div>;

  return <div className="seite">
    <Kopf titel={{ fotos: "Schulstoff fotografieren", liest: "Der Tutor liest", vorschlag: "Das könntest du lernen", fertig: "Fertig" }[step]} zurueck={step === "vorschlag" ? zurueck : back} />
    <input ref={kamera} id="foto-kamera" type="file" accept="image/*" capture="environment" hidden aria-label="Foto aufnehmen" onChange={(e) => { dazu([...e.target.files]); e.target.value = ""; }} />
    <input ref={galerie} id="foto-galerie" type="file" accept="image/*" multiple hidden aria-label="Fotos auswählen" onChange={(e) => { dazu([...e.target.files]); e.target.value = ""; }} />

    {step === "fotos" && <><div className="rolle">
      {!fotos.length ? <>
        <div className="sucher" aria-hidden="true"><span /><span /><span /><span /><p>Eine ganze Seite, gerade von oben, bei gutem Licht</p></div>
        <div className="stapel">
          <button type="button" className="btn gross" disabled={laedt} onClick={() => kamera.current.click()}><Icon n="kamera" size={22} />Foto aufnehmen</button>
          <button type="button" className="btn still gross" disabled={laedt} onClick={() => galerie.current.click()}><Icon n="bild" size={22} />Aus der Galerie wählen</button>
        </div>
        <p className="tipp">Buchseite, Heft, Arbeitsblatt oder Tafelbild. Die Fotos gehen an die KI, die mit eurem Server verbunden ist. Achte darauf, dass keine Gesichter und keine vollen Namen zu sehen sind.</p>
        <div className="liste"><button type="button" className="zeile" onClick={() => setDialog({ kind: "import" })}><Icon n="edit" /><span className="name">Ohne Foto: Text einfügen</span><Icon n="chevron" size={16} /></button></div>
      </> : <>
        <ul className="fotos">{fotos.map((f, i) => <li key={f.id}>
          <button type="button" className="bild" aria-label={`Seite ${i + 1} groß ansehen`} onClick={() => setDialog({ kind: "foto", src: alsUrl(f.data), titel: `Seite ${i + 1}` })}><img src={alsUrl(f.data)} alt="" /></button>
          <div><b>Seite {i + 1}</b><IconBtn n="reset" label={`Seite ${i + 1} drehen`} onClick={() => drehen(f)} /><IconBtn n="x" label={`Seite ${i + 1} entfernen`} onClick={() => setFotos(fotos.filter((y) => y.id !== f.id))} /></div>
          {f.hell < 70 && <p className="warn">Ziemlich dunkel. Mit mehr Licht liest der Tutor besser.</p>}
        </li>)}
          {fotos.length < MAX_FOTOS && <li className="mehr"><button type="button" disabled={laedt} onClick={() => kamera.current.click()}><Icon n="kamera" size={24} />Noch eine Seite</button><button type="button" disabled={laedt} onClick={() => galerie.current.click()}><Icon n="bild" size={24} />Galerie</button></li>}
        </ul>
        {faecher.length > 0 && <><p className="feld">Welches Fach ist das? (freiwillig)</p>
          <div className="wahl" role="group" aria-label="Fach">{faecher.map((x) => <button type="button" key={x} aria-pressed={!neuesFach && fach === x} onClick={() => { setFach(!neuesFach && fach === x ? "" : x); setNeuesFach(false); }}>{x}</button>)}
            <button type="button" aria-pressed={neuesFach} onClick={() => { setNeuesFach(!neuesFach); setFach(""); }}>Anderes Fach</button></div></>}
        {neuesFach && <label>{faecher.length ? "Name des Fachs" : "Welches Fach ist das? (freiwillig)"}<input id="foto-fach" value={fach} maxLength={200} placeholder="Geschichte" onChange={(e) => setFach(e.target.value)} /></label>}
        <label>Woher ist die Seite? (freiwillig)<input id="foto-quelle" value={quelle} maxLength={300} placeholder="Biologiebuch, Seite 52" onChange={(e) => setQuelle(e.target.value)} /></label>
      </>}
      {laedt && <p className="tipp" role="status">Foto wird vorbereitet.</p>}
      </div>
      {(fotos.length > 0 || fehler) && <div className="unten">{fehler && <p className="warn" role="alert">{fehler}</p>}
        {fotos.length > 0 && <button type="button" className="btn gross" disabled={laedt} onClick={suchen}>{fotos.length === 1 ? "Konzepte im Foto suchen" : `Konzepte in ${fotos.length} Fotos suchen`}</button>}</div>}</>}

    {step === "liest" && <div className="rolle lesen"><div className="scan"><img src={alsUrl(fotos[seite].data)} alt={`Seite ${seite + 1}`} /><i /></div>
      <p role="status">Der Tutor sucht die wichtigsten Konzepte. Das kann eine Minute dauern.</p></div>}

    {step === "vorschlag" && <><div className="rolle">
      {ergebnis.pages.filter((x) => x.problem).map((x) => <p className="warnung" key={x.page}>Foto {x.page + 1}: {x.problem}</p>)}
      {items.length ? <><p>Nimm den Haken weg, was du nicht brauchst. Antippen zum Umbenennen.</p>
        <ul className="funde">{items.map((x, i) => { const dup = x.on && (p.concepts[x.name.trim()] || items.some((y, k) => k < i && y.on && y.name.trim() === x.name.trim()));
          return <li key={x.id} className={x.on ? "" : "aus"}><input type="checkbox" checked={x.on} aria-label={`${x.name} übernehmen`} onChange={(e) => set(x.id, { on: e.target.checked })} />
            <div><input value={x.name} aria-label="Name des Konzepts" maxLength={200} disabled={!x.on} onChange={(e) => set(x.id, { name: e.target.value })} />{x.note && <p>{x.note.length > 180 ? x.note.slice(0, 180) + "…" : x.note}</p>}{x.unsure && <p className="warn">Bitte prüfen: {x.unsure}</p>}{dup && <p className="warn">Gibt es schon</p>}
              {fotos.length > 1 && <small>Foto {(x.page ?? 0) + 1}</small>}</div></li>; })}</ul>
        <label>Ordner<input id="foto-ordner" value={folder} onChange={(e) => setFolder(e.target.value)} /></label></>
        : <p>Darin habe ich kein Konzept gefunden. Versuch es mit einem schärferen oder helleren Foto.</p>}
      </div><div className="unten">{items.length ? <button type="button" className="btn gross" disabled={!ok.length} onClick={anlegen}>{ok.length === 1 ? "1 Notiz anlegen" : `${ok.length} Notizen anlegen`}</button> : <button type="button" className="btn gross" onClick={zurueck}>Zurück zu den Fotos</button>}</div></>}

    {step === "fertig" && <><div className="rolle"><p className="gross">{made.length === 1 ? "1 neue Notiz liegt" : `${made.length} neue Notizen liegen`} in „{folder}“. {fotos.length === 1 ? "Dein Foto ist" : "Deine Fotos sind"} dort mit dabei.</p>
      <div className="liste">{made.map((n) => <button type="button" className="zeile" key={n} onClick={() => openNote(n)}>{p.concepts[n] && <Dot c={p.concepts[n]} />}<span className="name">{n}</span><Icon n="chevron" size={16} /></button>)}</div>
      <h2>Gleich damit lernen?</h2></div>
      <div className="unten"><button type="button" className="btn gross" onClick={() => startSession(made[0], true)}>Ja, mit {made[0]} beginnen</button><button type="button" className="btn still gross" onClick={back}>Später</button></div></>}
  </div>;
}

/* ───────────────────────── 8 Dialoge ───────────────────────── */

/** Vorschlagsliste: umbenennen, abwählen, Ordner festlegen. Genutzt von Import und Neues Thema. */
function Proposals({ items, setItems, folder, setFolder }) {
  const { p } = useApp();
  return <><label>Ordner<input value={folder} onChange={(e) => setFolder(e.target.value)} /></label>
    <ul className="vorschlaege">{items.map((x, i) => {
      const dup = x.on && (p.concepts[x.name.trim()] || items.some((y, k) => k < i && y.on && y.name.trim() === x.name.trim()));
      return <li key={x.id} className={x.on ? "" : "aus"}><input type="checkbox" checked={x.on} aria-label={`${x.name} übernehmen`} onChange={(e) => setItems(items.map((y) => y.id === x.id ? { ...y, on: e.target.checked } : y))} />
        <input value={x.name} aria-label="Name des Konzepts" maxLength={200} disabled={!x.on} onChange={(e) => setItems(items.map((y) => y.id === x.id ? { ...y, name: e.target.value } : y))} /><span className="muted">{dup ? "gibt es schon" : x.unsure ? "unsicher gelesen" : ".md"}</span>{(x.note || x.unsure) && <small>{x.note?.length > 180 ? x.note.slice(0, 180) + "…" : x.note}{x.unsure && ` Bitte prüfen: ${x.unsure}`}</small>}</li>;
    })}</ul></>;
}
const validItems = (items, p) => items.filter((x, i) => x.on && x.name.trim() && !p.concepts[x.name.trim()] && !items.some((y, k) => k < i && y.on && y.name.trim() === x.name.trim()));
const cleanFolder = (f) => f.split("/").map((x) => x.trim()).filter(Boolean).join("/") || "Eingang";

function Created({ ids, folder, onClose }) {
  const { startSession, openNote } = useApp();
  return <><p>{ids.length === 1 ? "1 Konzept liegt" : `${ids.length} Konzepte liegen`} jetzt in „{folder}“. Gleich damit lernen?</p>
    <div className="aktionen"><button type="button" className="btn" data-autofocus onClick={() => { onClose(); startSession(ids[0]); }}>Ja, mit {ids[0]} beginnen</button><button type="button" className="btn still" onClick={() => { onClose(); openNote(ids[0]); }}>Später, nur ansehen</button></div></>;
}

/** Ohne Foto: eingefügten Text lesen lassen. */
function ImportDialog({ onClose }) {
  const { p, dispatch } = useApp();
  const [text, setText] = useState(""), [name, setName] = useState(""), [hint, setHint] = useState("");
  const [step, setStep] = useState("quelle"), [msg, setMsg] = useState(""), [ergebnis, setErgebnis] = useState(null);
  const [items, setItems] = useState([]), [folder, setFolder] = useState(""), [made, setMade] = useState([]);
  const { lesen, verwerfen, behalten } = useLesen();
  const read = async () => { setStep("liest"); setMsg("");
    try { const r = await lesen({ text, name: name.trim(), hint: hint.trim() }); if (!r) return; setErgebnis(r); setItems(vorschlaege(r)); setFolder(r.path || hint.trim() || "Eingang"); setStep("vorschlag"); }
    catch (e) { setMsg(e.message); setStep("quelle"); } };
  const zurueck = () => { verwerfen(); setStep("quelle"); };
  const ok = validItems(items, p);
  const create = () => { const f = cleanFolder(folder); behalten(); dispatch({ type: "addConcepts", items: ok.map((x) => ausMaterial(x, f, ergebnis, [])) }); setFolder(f); setMade(ok.map((x) => x.name.trim())); setStep("fertig"); };
  return <Modal title="Text einfügen" onClose={onClose}>
    {msg && <p className="warnung" role="alert">{msg}</p>}
    {step === "quelle" && <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) read(); }}>
      <label>Text aus dem Unterricht<textarea rows={7} maxLength={40000} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <label>Fach oder Thema (freiwillig)<input value={hint} placeholder="Biologie" maxLength={200} onChange={(e) => setHint(e.target.value)} /></label>
      <label>Quelle (freiwillig)<input value={name} placeholder="Biologiebuch, Kapitel 4" maxLength={300} onChange={(e) => setName(e.target.value)} /></label>
      <p className="hinweis">Der Text geht an die KI, die mit eurem Server verbunden ist.</p>
      <div className="aktionen"><button type="submit" className="btn" disabled={!text.trim()}>Konzepte vorschlagen</button></div></form>}
    {step === "liest" && <p className="liest" role="status">Der Tutor sucht die wichtigsten Konzepte. Das kann eine Minute dauern.<span className="lauf" /></p>}
    {step === "vorschlag" && (items.length ? <><p>Diese Konzepte schlage ich vor. Benenne sie um oder nimm den Haken weg.</p><Proposals {...{ items, setItems, folder, setFolder }} />
      <div className="aktionen"><button type="button" className="btn" data-autofocus disabled={!ok.length} onClick={create}>{ok.length === 1 ? "1 Notiz anlegen" : `${ok.length} Notizen anlegen`}</button><button type="button" className="btn still" onClick={zurueck}>Zurück</button></div></>
      : <><p>Darin habe ich kein Konzept gefunden. Versuch es mit mehr Text.</p><button type="button" className="btn" onClick={zurueck}>Zurück</button></>)}
    {step === "fertig" && <Created ids={made} folder={folder} onClose={onClose} />}
  </Modal>;
}

function TopicDialog({ onClose }) {
  const { p, dispatch } = useApp();
  const tops = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder.split("/")[0]))];
  const [thema, setThema] = useState("");
  const [fach, setFach] = useState("");
  const [ziel, setZiel] = useState("");
  const [items, setItems] = useState(null);
  const [folder, setFolder] = useState("");
  const [made, setMade] = useState(null);
  const plan = (e) => { e.preventDefault(); if (!thema.trim()) return; const t = thema.trim();
    setFolder(cleanFolder(`${fach}/${t}`)); setItems([`${t}: Überblick`, `${t}: Grundbegriffe`, `${t}: Erstes Beispiel`, `${t}: Selbst anwenden`].map((name) => ({ id: uid(), name, on: true }))); };
  const ok = items ? validItems(items, p) : [];
  const create = () => { const f = cleanFolder(folder); const names = ok.map((x) => x.name.trim());
    dispatch({ type: "addConcepts", items: names.map((n, i) => newConcept(n, f, ziel ? `Ziel: ${ziel}` : "Eigenes Thema", { prereqs: i ? [names[i - 1]] : [] })) }); setFolder(f); setMade(names); };
  return <Modal title="Neues Thema planen" onClose={onClose}>
    {made ? <Created ids={made} folder={folder} onClose={onClose} /> : !items ? <form onSubmit={plan}>
      <label>Was möchtest du lernen?<input data-autofocus value={thema} placeholder="Italienisch" onChange={(e) => setThema(e.target.value)} /></label>
      <label>Fach oder Bereich<input list="faecher" value={fach} placeholder="Sprachen" onChange={(e) => setFach(e.target.value)} /><datalist id="faecher">{tops.map((t) => <option key={t} value={t} />)}</datalist></label>
      <label>Was willst du danach können?<input value={ziel} placeholder="Im Urlaub Essen bestellen" onChange={(e) => setZiel(e.target.value)} /></label>
      <div className="aktionen"><button type="submit" className="btn" disabled={!thema.trim()}>Lernpfad vorschlagen</button></div></form>
      : <><p>Ein kleiner Lernpfad für den Anfang. Jeder Schritt baut auf dem vorigen auf.</p><Proposals {...{ items, setItems, folder, setFolder }} />
        <div className="aktionen"><button type="button" className="btn" data-autofocus disabled={!ok.length} onClick={create}>Thema anlegen</button><button type="button" className="btn still" onClick={() => setItems(null)}>Zurück</button></div></>}
  </Modal>;
}

function CreateDialog({ name, onClose }) {
  const { p, dispatch, openNote } = useApp();
  const from = Object.values(p.concepts).find((c) => linksOf(c).includes(name));
  const folder = from && from.type !== "journal" ? from.folder : "Eingang";
  return <Modal title={`„${name}“ anlegen?`} onClose={onClose}><p>Dieses Konzept ist verlinkt, hat aber noch keine Notiz. Sie kommt in den Ordner „{folder}“.</p>
    <div className="aktionen"><button type="button" className="btn" data-autofocus onClick={() => { dispatch({ type: "addConcepts", items: [newConcept(name, folder, "Aus einem Link angelegt")] }); onClose(); openNote(name); }}>Notiz anlegen</button><button type="button" className="btn still" onClick={onClose}>Abbrechen</button></div></Modal>;
}

function Onboarding({ fresh, onClose }) {
  const { p, dispatch } = useApp();
  const [i, setI] = useState(0);
  const [f, setF] = useState(fresh ? { name: "", age: "", level: "mittel", goal: "", minutes: 15 } : { name: p.name, age: p.age, level: p.level, goal: p.goal, minutes: p.minutes });
  const set = (x) => setF({ ...f, ...x });
  const AGES = [["unter 10", "einfach"], ["10 bis 13", "einfach"], ["14 bis 17", "mittel"], ["18 oder älter", "fach"]];
  const PREVIEW = {
    einfach: "Pflanzen geben Sauerstoff ab. Woher könnte er kommen?",
    mittel: "Bei der Lichtreaktion entsteht Sauerstoff. Aus welchem Stoff stammt er, und woran machst du das fest?",
    fach: "Bei der Lichtreaktion wird Sauerstoff frei. Aus welchem Ausgangsstoff stammt er, und welche Rolle spielen dabei die Elektronen?",
  };
  const ready = [f.name.trim() && f.age, f.goal.trim(), true][i];
  const done = () => {
    if (fresh) dispatch({ type: "addProfile", profile: makeProfile({ ...f, name: f.name.trim(), id: uid() }) });
    else dispatch({ type: "patchProfile", patch: { ...f, name: f.name.trim() } });
    onClose();
  };
  return <Modal title={["Schön, dass du da bist", "Wofür lernst du?", "Wie viel Zeit hast du am Tag?"][i]} onClose={onClose} className="onb">
    <form onSubmit={(e) => { e.preventDefault(); if (!ready) return; if (i < 2) setI(i + 1); else done(); }}>
      {i === 0 && <><label>Wie heißt du?<input data-autofocus value={f.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <p className="feld">Wie alt bist du?</p><div className="wahl" role="group" aria-label="Alter">{AGES.map(([a, l]) => <button type="button" key={a} aria-pressed={f.age === a} onClick={() => set({ age: a, level: l })}>{a}</button>)}</div>
        <p className="feld">Sprache des Tutors</p><div className="wahl" role="group" aria-label="Niveau">{Object.entries(LEVELS).map(([k, v]) => <button type="button" key={k} aria-pressed={f.level === k} onClick={() => set({ level: k })}>{v}</button>)}</div>
        <div className="msg t"><span className="stufe">So würde der Tutor fragen</span><p>{PREVIEW[f.level]}</p></div></>}
      {i === 1 && <><label>Dein Ziel<input value={f.goal} placeholder="Die nächste Bio-Arbeit verstehen" onChange={(e) => set({ goal: e.target.value })} /></label><div className="wahl" role="group" aria-label="Vorschläge">{["In der Schule sicherer werden", "Im Beruf weiterkommen", "Aus Neugier"].map((g) => <button type="button" key={g} aria-pressed={f.goal === g} onClick={() => set({ goal: g })}>{g}</button>)}</div></>}
      {i === 2 && <><div className="wahl gross" role="group" aria-label="Minuten am Tag">{[10, 15, 30, 45].map((m) => <button type="button" key={m} aria-pressed={f.minutes === m} onClick={() => set({ minutes: m })}>{m} Min.</button>)}</div><p>Lieber kurz und regelmäßig. Du kannst das jederzeit ändern.</p></>}
      <div className="aktionen"><button type="submit" className="btn" disabled={!ready}>{i < 2 ? "Weiter" : fresh ? "Profil anlegen" : "Speichern"}</button>{i > 0 && <button type="button" className="btn still" onClick={() => setI(i - 1)}>Zurück</button>}<span className="muted rechts">Schritt {i + 1} von 3</span></div>
    </form></Modal>;
}

function TestDialog({ path, onClose }) {
  const { p, createTest } = useApp();
  const topics = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder))];
  const [f, setF] = useState({ path: path ?? topics[0] ?? "", types: Object.keys(TYPES), n: 8, min: 10, feedback: "ende" });
  const all = Object.values(p.concepts).filter((c) => inFolder(c, f.path));
  const count = (k) => all.reduce((n, c) => n + (c.counts?.[k] || 0), 0);
  const total = Object.keys(TYPES).reduce((n, k) => n + count(k), 0), avail = f.types.reduce((n, k) => n + count(k), 0); const n = Math.min(f.n, avail);
  const seg = (label, key, opts) => <div><p className="feld">{label}</p><div className="wahl" role="group" aria-label={label}>{opts.map(([v, l]) => <button type="button" key={l} aria-pressed={f[key] === v} onClick={() => setF({ ...f, [key]: v })}>{l}</button>)}</div></div>;
  return <Modal title="Test erstellen" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!n) return; onClose(); createTest({ ...f, types: f.types.filter(count), n }); }}>
    <label>Thema<select value={f.path} onChange={(e) => setF({ ...f, path: e.target.value })}>{topics.map((t) => <option key={t} value={t}>{t.replace(/\//g, " / ")}</option>)}{!topics.includes(f.path) && f.path && <option value={f.path}>{f.path.replace(/\//g, " / ")}</option>}<option value="">Alle Themen</option></select></label>
    <div><p className="feld">Aufgabentypen</p><div className="typen">{Object.entries(TYPES).map(([k, t]) => <label key={k} className="haken"><input type="checkbox" disabled={!count(k)} checked={f.types.includes(k) && count(k) > 0} onChange={(e) => setF({ ...f, types: e.target.checked ? [...f.types, k] : f.types.filter((x) => x !== k) })} />{t.label}<small className="tn">{count(k)}</small></label>)}</div></div>
    {seg("Anzahl", "n", [[5, "5"], [8, "8"], [12, "12"]])}
    {seg("Zeit", "min", [[0, "Ohne Limit"], [5, "5 Min."], [10, "10 Min."], [20, "20 Min."]])}
    {seg("Feedback", "feedback", [["ende", "Am Ende"], ["sofort", "Nach jeder Aufgabe"]])}
    <p className="hinweis" aria-live="polite">{total === 0 ? (p.ai ? "Zu diesem Thema gibt es noch keine Aufgaben. Öffne ein Konzept und starte das Quiz, dann kannst du welche erstellen lassen." : "Zu diesem Thema gibt es noch keine Aufgaben. Sie entstehen, sobald die KI verbunden ist.") : avail < f.n ? `Mit dieser Auswahl gibt es ${avail} Aufgaben.` : "Schwache Konzepte kommen zuerst dran."}</p>
    <div className="aktionen"><button type="submit" className="btn" disabled={!n}>{n === 1 ? "Test mit 1 Aufgabe erstellen" : `Test mit ${n} Aufgaben erstellen`}</button></div></form></Modal>;
}

function RulesDialog({ onClose }) {
  const { p, dispatch } = useApp();
  const [f, setF] = useState({ ...DEFAULT_RULES, ...p.rules });
  // „gemeistert“ liegt immer mindestens 0,05 über „sicher“.
  const set = (k, v) => setF((o) => { const n = { ...o, [k]: v };
    if (k === "safe") n.master = round2(Math.max(n.master, v + 0.05)); if (k === "master") n.safe = round2(Math.min(n.safe, v - 0.05)); return n; });
  const slider = (k, label, hint, min, max, step, sign = "") => <label className="regler" key={k}><span>{label}<b className="tn">{sign}{k === "newPerDay" ? f[k] : num(f[k])}</b></span>
    <input id={"regel-" + k} type="range" min={min} max={max} step={step} value={f[k]} aria-valuetext={sign + (k === "newPerDay" ? f[k] : num(f[k]))} onChange={(e) => set(k, round2(+e.target.value))} /><small>{hint}</small></label>;
  const cs = Object.values(p.concepts).filter((c) => c.type !== "journal" && c.last_seen !== null);
  const count = { unsicher: 0, sicher: 0, gemeistert: 0 };
  cs.forEach((c) => { count[c.mastery >= f.master ? "gemeistert" : c.mastery >= f.safe ? "sicher" : "unsicher"]++; });
  const same = Object.keys(DEFAULT_RULES).every((k) => f[k] === DEFAULT_RULES[k]);
  return <Modal title="Lernregeln einstellen" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); dispatch({ type: "patchProfile", patch: { rules: f } }); onClose(); }}>
    <p>Gilt nur für das Profil „{p.name}“.</p>
    {slider("safe", "Sicher ab", "Ab dieser Mastery zählt ein Konzept als sicher.", 0.2, 0.9, 0.05)}
    {slider("master", "Gemeistert ab", "Ab hier gilt es als gemeistert.", 0.3, 1, 0.05)}
    {slider("gain", "Richtige Antwort", "Teilweise richtig zählt die Hälfte.", 0.02, 0.3, 0.01, "+")}
    {slider("loss", "Falsche Antwort im Quiz", "Im Tutor-Chat kostet ein Fehler nie etwas.", 0, 0.2, 0.01, f.loss ? "−" : "")}
    {slider("newPerDay", "Neue Aufgaben pro Tag", "So viele noch nie geübte Aufgaben kommen höchstens dazu, wenn du die fälligen wiederholst.", 0, 100, 5)}
    <p className="hinweis" aria-live="polite">Mit diesen Werten: {count.unsicher} unsicher, {count.sicher} sicher, {count.gemeistert} gemeistert.</p>
    <div className="aktionen"><button type="submit" className="btn">Speichern</button><button type="button" className="btn still" disabled={same} onClick={() => setF(DEFAULT_RULES)}>Standardwerte</button></div>
  </form></Modal>;
}

/* ───────────────────────── 9 App ───────────────────────── */

/** Oben auf jeder Seite. Auf den Hauptseiten öffnet der Knopf links den Assistenten, sonst geht es zurück. */
function Kopf({ titel, zurueck, children }) {
  const { setDialog } = useApp();
  return <header className="kopfzeile">
    {!zurueck && <button type="button" className="ibtn chatknopf-links" aria-label="Assistent öffnen" onClick={() => setDialog({ kind: "assistent" })}><Icon n="chat" size={24} /></button>}
    {zurueck && <button type="button" className="ibtn" aria-label="Zurück" onClick={zurueck}><Icon n="zurueck" size={24} /></button>}<h1>{titel}</h1>{children}</header>;
}

const konzepte = (p) => Object.values(p.concepts).filter((c) => c.type !== "journal");

/* 9.1 Heute */
function Heute() {
  const { p, due, open, openNote, openTutor, startSession, goTab, setDialog } = useApp();
  const schritte = stepsOf(p).filter((x) => x.day === 0 || (x.day < 0 && !x.done)); const bald = p.events.filter((e) => e.day >= 0 && e.day <= 14 && !e.done).sort((a, b) => a.day - b.day).slice(0, 3);
  const cs = konzepte(p);
  const neu = cs.filter((c) => c.last_seen === null).length;
  const next = p.concepts[p.last]?.type === "concept" && !isSafe(p.concepts[p.last]) ? p.concepts[p.last] : cs.find((c) => c.last_seen === null) || [...cs].sort((a, b) => a.mastery - b.mastery)[0];
  const ordner = [...new Set(cs.map((c) => c.folder))];
  return <div className="seite"><Kopf titel="Heute"><button type="button" className="ava knopf" aria-label={`Profil von ${p.name}`} onClick={() => goTab("profil")}>{p.name.slice(0, 1)}</button></Kopf>
    <div className="rolle">
      <p className="lage">{due.length} fällig · {neu} neu · Streak {p.streak} {p.streak === 1 ? "Tag" : "Tage"}{p.streakInfo.joker ? "" : " (Joker verbraucht)"}{!p.ai && " · KI nicht verbunden"}</p>
      {next ? <section className="weiter"><small>{next.last_seen === null ? "Neu für dich" : "Weiter mit"}</small><h2>{next.id}</h2>
        <div className="mini"><Dot c={next} /><span>{STATUS[statusOf(next)].label}</span><Bar c={next} /><span className="tn">{num(next.mastery)}</span></div>
        <button type="button" className="btn gross" onClick={() => startSession(next.id)}>Lerneinheit starten, {p.minutes} Min.</button>
        <button type="button" className="btn still gross" onClick={() => openTutor(next.id)}>Nur mit dem Tutor üben</button></section>
        : <section className="weiter"><h2>Womit möchtest du anfangen?</h2><p>Fotografiere eine Seite aus deinem Buch. Der Tutor macht daraus Lernstoff.</p></section>}
      <button type="button" className="fotozeile" onClick={() => open("foto")}><Icon n="kamera" size={26} /><span><b>Schulstoff fotografieren</b><small>Buch, Heft oder Arbeitsblatt</small></span><Icon n="chevron" size={18} /></button>
      {p.ranking.length > 1 && <section><h2>Streak-Rangliste</h2><div className="liste">{p.ranking.map((r, i) => <div className="zeile" key={r.id} aria-current={r.id === p.id || undefined}><span className="tn">{i + 1}.</span><span className="name">{r.name}<small>Rekord {r.best} · {r.joker ? "Joker frei" : "Joker verbraucht"}</small></span><b className="tn">{r.current} {r.current === 1 ? "Tag" : "Tage"}</b></div>)}</div></section>}
      {bald.length > 0 && <section><h2>Demnächst</h2>{bald.map((e) => <Termin e={e} datum key={e.id} />)}</section>}
      {schritte.length > 0 && <section><h2>Lernplan für heute</h2>{schritte.map((x) => <Schritt x={x} key={x.id} />)}</section>}
      <section><h2>Heute fällig</h2>{due.length ? <><div className="liste">{due.map((c) => <button type="button" className="zeile" key={c.id} onClick={() => openNote(c.id)}><Dot c={c} /><span className="name">{c.id}<small>{topicOf(c.folder)}</small></span><span className="muted">{relDay(c.due)}</span></button>)}</div>
        <div className="paar"><button type="button" className="btn still" onClick={() => open("quiz", "due")}>Als Quiz</button><button type="button" className="btn still" onClick={() => open("cards", "due")}>Als Karten</button></div></> : <p className="muted">Nichts fällig. Du bist auf dem Stand.</p>}</section>
      {cs.length > 0 && <section><h2>Vorbereiten</h2><div className="liste">
        <button type="button" className="zeile" onClick={() => open("plan")}><Icon n="clock" /><span className="name">Lernplan erstellen<small>Ein Thema auf mehrere Tage verteilen</small></span><Icon n="chevron" size={16} /></button>
        <button type="button" className="zeile" onClick={() => setDialog({ kind: "test" })}><Icon n="quiz" /><span className="name">Test erstellen<small>Lückentext, Multiple Choice und mehr</small></span><Icon n="chevron" size={16} /></button></div></section>}
      {ordner.length > 0 && <section><h2>Deine Themen</h2><div className="liste">{ordner.map((f) => { const x = cs.filter((c) => c.folder === f); return <button type="button" className="zeile" key={f} onClick={() => open("topic", f)}><span className="name">{topicOf(f)}<small>{x.filter(isSafe).length} von {x.length} sitzen</small></span><Bar value={avg(x)} /><Icon n="chevron" size={16} /></button>; })}</div></section>}
    </div></div>;
}

/* 9.2 Notizen: Ordner und Dateien wie am Computer */
function Notizen() {
  const { p, dispatch, openNote, open, setDialog } = useApp();
  const [q, setQ] = useState("");
  const alle = Object.values(p.concepts);
  const hit = alle.filter((c) => !q || (c.id + " " + c.body + " " + c.tags.join(" ")).toLowerCase().includes(q.toLowerCase()));
  const ordner = [...new Set(hit.map((c) => c.folder))].sort((a, b) => (a === "Lerntagebuch") - (b === "Lerntagebuch") || a.localeCompare(b, "de"));
  return <div className="seite"><Kopf titel="Notizen"><IconBtn n="graph" label="Graph öffnen" onClick={() => open("graph")} /><IconBtn n="plus" label="Neues Thema planen" onClick={() => setDialog({ kind: "topic" })} /></Kopf>
    <label className="suche"><Icon n="search" /><input id="suche" type="search" placeholder="Suchen" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Notizen durchsuchen" /></label>
    <div className="rolle">
      {ordner.map((f) => { const zu = !q && p.collapsed[f]; const teile = f.split("/"); const cs = hit.filter((c) => c.folder === f); const buch = f === "Lerntagebuch";
        return <section className="ordner" key={f}><div><button type="button" className={zu ? "tw" : "tw auf"} aria-expanded={!zu} onClick={() => dispatch({ type: "folder", path: f })}><Icon n="chevron" size={18} /><span>{teile.length > 1 && <small>{teile.slice(0, -1).join(" / ")}</small>}<b>{teile[teile.length - 1]}</b></span></button>
          {!buch && <button type="button" className="ibtn" onClick={() => open("topic", f)}>Übersicht</button>}</div>
          {!zu && <div className="liste">{cs.map((c) => <button type="button" className="zeile" key={c.id} onClick={() => openNote(c.id)}>{c.type === "journal" ? <Icon n="book" size={16} /> : <Dot c={c} />}<span className="name">{c.id}</span>{c.photos?.length > 0 && <span className="muted" title="Mit Foto"><Icon n="bild" size={16} /></span>}{c.type !== "journal" && <span className="tn muted">{num(c.mastery)}</span>}</button>)}</div>}</section>; })}
      {!ordner.length && <p className="muted">{q ? `Nichts gefunden zu „${q}“.` : "Noch keine Notizen. Fotografiere eine Seite oder plane mit dem Plus ein Thema."}</p>}
    </div></div>;
}

/* 9.3 Konzept mit Tutor, Notiz und Verknüpfungen */
function Konzept({ id, teil, setTeil }) {
  const { p, dispatch, back, open, openNote, openTutor, setDialog } = useApp();
  const [edit, setEdit] = useState(false);
  const c = p.concepts[id];
  if (!c) return <div className="seite"><Kopf titel="Nicht gefunden" zurueck={back} /></div>;
  const buch = c.type === "journal";
  const patch = (x) => dispatch({ type: "patchConcept", id, patch: x });
  const zurueckLinks = Object.values(p.concepts).filter((x) => x.id !== id && linksOf(x).includes(id));
  const link = (x) => <button type="button" className="zeile" key={x} disabled={!p.concepts[x]} onClick={() => openNote(x)}>{p.concepts[x] && p.concepts[x].type !== "journal" ? <Dot c={p.concepts[x]} /> : <Icon n="file" size={16} />}<span className="name">{x}</span></button>;
  const fotos = c.photos || [];
  return <div className="seite"><Kopf titel={id} zurueck={back}>{teil === "notiz" && <button type="button" className="ibtn" onClick={() => setEdit(!edit)}>{edit ? "Fertig" : "Bearbeiten"}</button>}</Kopf>
    {!buch && <div className="teile" role="tablist">{[["tutor", "Tutor"], ["notiz", "Notiz"], ["mehr", "Links und Fehler"]].map(([k, l]) => <button type="button" role="tab" key={k} aria-selected={teil === k} onClick={() => { setTeil(k); setEdit(false); }}>{l}</button>)}</div>}
    {teil === "tutor" && !buch && <Chat id={id} key={id} />}
    {(teil === "notiz" || buch) && <><div className="rolle blatt">
      <p className="pfad">{c.folder.replace(/\//g, " / ")}</p>
      {!buch && <Properties c={c} />}
      {c.working && <p className="muted" role="status">Neue Aufgaben dazu entstehen gerade.</p>}
      {fotos.length > 0 && <div className="fotoleiste">{fotos.map((f, i) => <button type="button" key={f} aria-label="Foto vom Schulstoff ansehen" onClick={() => setDialog({ kind: "foto", src: f, titel: c.source })}><img src={f} alt="" /></button>)}<span className="muted">{fotos.length === 1 ? "Dein Foto" : "Deine Fotos"} zum Nachsehen</span></div>}
      {edit ? <div className="editor"><label>Quelle<input value={c.source} maxLength={300} onChange={(e) => patch({ source: e.target.value })} /></label><label>Notiz, [[Name]] verlinkt ein Konzept<textarea value={c.body} rows={Math.max(12, c.body.split("\n").length + 2)} onChange={(e) => patch({ body: e.target.value })} /></label></div>
        : <Markdown body={c.body} flash={flashOf(c, "body")} />}
      </div>{!buch && !edit && <div className="unten drei"><button type="button" className="btn" onClick={() => openTutor(id)}>Tutor</button><button type="button" className="btn still" onClick={() => open("quiz", "note:" + id)}>Quiz</button><button type="button" className="btn still" onClick={() => open("cards", "note:" + id)}>Karten</button></div>}</>}
    {teil === "mehr" && !buch && <div className="rolle">
      <section><h2>Voraussetzungen</h2>{c.prereqs.length ? <div className="liste">{c.prereqs.map(link)}</div> : <p className="muted">Keine. Du kannst direkt anfangen.</p>}</section>
      <section><h2>Verlinkt von</h2>{zurueckLinks.length ? <div className="liste">{zurueckLinks.map((x) => link(x.id))}</div> : <p className="muted">Noch verweist keine Notiz hierher.</p>}</section>
      <section><h2>Fehlerprotokoll</h2>{c.errors.length ? c.errors.map((e, i) => <div className="fehler" key={i}><p>{e.text}<small>{relDay(e.when)}</small></p><IconBtn n="x" label="Eintrag entfernen" onClick={() => patch({ errors: c.errors.filter((_, k) => k !== i) })} /></div>) : <p className="muted">Noch keine Fehler notiert.</p>}</section>
    </div>}
  </div>;
}

/* 9.4 Profil und Einstellungen */
function Profil() {
  const { s, p, dispatch, open, setDialog, goTab, onLogout } = useApp();
  const punkt = (icon, text, run) => <button type="button" className="zeile" onClick={run}><Icon n={icon} /><span className="name">{text}</span><Icon n="chevron" size={16} /></button>;
  return <div className="seite"><Kopf titel="Profil" /><div className="rolle">
    <div className="wer"><span className="ava">{p.name.slice(0, 1)}</span><div><h2>{p.name}</h2><p className="muted">{LEVELS[p.level]}, {p.minutes} Min. am Tag{p.goal && <><br />{p.goal}</>}</p></div></div>
    <section><h2>Wer lernt gerade?</h2><div className="liste">{Object.values(s.profiles).map((x) => <button type="button" className="zeile" key={x.id} aria-pressed={x.id === p.id} onClick={() => { if (x.id !== p.id) { dispatch({ type: "profile", id: x.id }); goTab("heute"); } }}><span className="ava">{x.name.slice(0, 1)}</span><span className="name">{x.name}</span>{x.id === p.id && <Icon n="check" />}</button>)}{punkt("plus", "Neues Profil", () => setDialog({ kind: "onboarding", fresh: true }))}</div></section>
    <section><h2>Einstellungen</h2><div className="liste">
      {punkt("list", "Lernstand ansehen", () => open("topic", ""))}{punkt("edit", "Niveau, Ziel und Zeit", () => setDialog({ kind: "onboarding" }))}{punkt("check", "Lernregeln", () => setDialog({ kind: "rules" }))}
      {punkt(s.theme === "dark" ? "sun" : "moon", s.theme === "dark" ? "Helles Design" : "Dunkles Design", () => dispatch({ type: "set", patch: { theme: s.theme === "dark" ? "light" : "dark" } }))}</div></section>
    <section><h2>Dieses Handy</h2><div className="liste">{punkt("x", "Abmelden", onLogout)}</div>
      <p className="muted">{p.ai ? "Der Tutor ist verbunden." : "Der Tutor ist gerade nicht verbunden. Quiz und Karteikarten gehen auch ohne ihn."}</p></section>
  </div></div>;
}

function Empty() {
  const { open, setDialog } = useApp();
  return <div className="blatt leerseite"><h2>Noch keine Konzepte</h2><p>Fotografiere eine Seite oder plane ein Thema.</p><div className="aktionen"><button type="button" className="btn" onClick={() => open("foto")}>Foto aufnehmen</button><button type="button" className="btn still" onClick={() => setDialog({ kind: "topic" })}>Neues Thema</button></div></div>;
}

/* 9.5 Rahmen, Navigation und Fenster */
const LEISTE = [["heute", "Heute", "sun"], ["kalender", "Kalender", "kalender"], ["foto", "Foto", "kamera"], ["notizen", "Notizen", "file"], ["profil", "Profil", "person"]];

/** `start` kommt aus load(). `onError` zeigt eine Meldung, `onLogout` meldet ab. */
export default function Handy({ start, onError, onLogout }) {
  const [s, dispatch, store] = useServer(reducer, start, onError);
  const [nav, setNav] = useState({ tab: "heute", stack: [] });
  const [dialog, setDialog] = useState(null);
  const p = s.profiles[s.active];
  applyRules(p);
  const due = Object.values(p.concepts).filter(isDue).sort((a, b) => a.due - b.due);

  // Seitenstapel, gekoppelt an die Zurück-Taste des Handys.
  const tiefe = useRef(0); const dlg = useRef(null); dlg.current = dialog;
  useEffect(() => {
    const n = nav.stack.length, alt = tiefe.current; tiefe.current = n;
    try { if (n > alt) window.history.pushState({ lb: n }, ""); else if (n < alt && window.history.state?.lb === alt) window.history.go(n - alt); else if (n && n === alt) window.history.replaceState({ lb: n }, ""); } catch { /* im eingebetteten Fenster evtl. gesperrt */ }
  }, [nav.stack.length]);
  useEffect(() => {
    const f = (e) => {
      if (dlg.current) { setDialog(null); try { window.history.pushState({ lb: tiefe.current }, ""); } catch { /* s. o. */ } return; }
      const n = e.state?.lb || 0;
      if (n < tiefe.current) { tiefe.current = n; setNav((x) => ({ ...x, stack: x.stack.slice(0, n) })); }
    };
    window.addEventListener("popstate", f); return () => window.removeEventListener("popstate", f);
  }, []);

  const push = (kind, ref = "", extra = {}, statt = false) => { setDialog(null); setNav((n) => {
    const top = n.stack[n.stack.length - 1];
    if (top && top.kind === kind && top.ref === ref && kind === "note") return { ...n, stack: [...n.stack.slice(0, -1), { ...top, ...extra }] };
    return { ...n, stack: [...(statt ? n.stack.slice(0, -1) : n.stack), { key: uid(), kind, ref, ...extra }] };
  }); };
  const back = () => setNav((n) => ({ ...n, stack: n.stack.slice(0, -1) }));
  const goTab = (tab) => { setDialog(null); setNav({ tab, stack: [] }); };
  const merke = (id) => p.concepts[id]?.type === "concept" && dispatch({ type: "patchProfile", patch: { last: id } });
  const openNote = (id) => { merke(id); push("note", id, { teil: "notiz" }); };
  const openTutor = (id) => { if (p.chats[id]?.phase === "fertig") dispatch({ type: "resetChat", id }); merke(id); push("note", id, { teil: "tutor" }); };
  const open = (kind, ref = "") => push(kind, ref);
  const startSession = (id, statt) => { merke(id); push("session", id, {}, statt); };
  const createTest = (cfg) => { const id = uid(); dispatch({ type: "patchProfile", patch: { tests: { ...p.tests, [id]: cfg } } }); push("test", id); };

  // Die Bildschirmtastatur verdeckt sonst auf manchen Handys das Eingabefeld.
  const [sicht, setSicht] = useState(null);
  useEffect(() => { const v = window.visualViewport; if (!v) return;
    const f = () => setSicht(v.scale === 1 && window.innerHeight - v.height > 120 ? { top: v.offsetTop, height: v.height, bottom: "auto" } : null);
    v.addEventListener("resize", f); v.addEventListener("scroll", f); return () => { v.removeEventListener("resize", f); v.removeEventListener("scroll", f); }; }, []);

  // Ziel aus einem Vorschlag des Assistenten öffnen
  const openTarget = (x) => {
    const c = Object.values(p.concepts).find((y) => y.sid === x.cid), ref = c ? "note:" + c.id : "topic:" + x.path;
    if (x.target === "quiz") open("quiz", ref); else if (x.target === "karten") open("cards", ref);
    else if (x.target === "test") createTest({ path: x.path || c?.folder || "", cids: c ? [c.id] : [], types: Object.keys(TYPES), n: x.n, min: x.minutes, feedback: "ende" });
    else if (x.target === "tutor" && c) openTutor(c.id); else if (x.target === "notiz" && c) openNote(c.id);
    else if (x.target === "kalender") goTab("kalender"); else if (x.target === "lernplan") open("plan"); else if (x.target === "import") open("foto");
  };

  const app = { s, p, store, dispatch, due, open, openNote, openTutor, startSession, createTest, openTarget, setDialog, back, goTab, onLogout, close: back, askCreate: (name) => setDialog({ kind: "create", name }) };
  const zu = () => setDialog(null);
  const top = nav.stack[nav.stack.length - 1];
  const leiste = !sicht && (!top || ["topic", "plan", "graph", "termin"].includes(top.kind) || (top.kind === "note" && top.teil !== "tutor"));
  const setTeil = (key, teil) => setNav((n) => ({ ...n, stack: n.stack.map((x) => x.key === key ? { ...x, teil } : x) }));
  const rahmen = (titel, inhalt) => <div className="seite"><Kopf titel={titel} zurueck={back} /><div className="rolle voll">{inhalt}</div></div>;

  return <Ctx.Provider value={app}><style>{CSS}</style>
    <div className="lb" data-lb-theme={s.theme} data-niveau={p.level} style={sicht || undefined}>
      <main className="buehne" key={p.id}>
        <div className="ebene" hidden={!!top}>{nav.tab === "heute" ? <Heute /> : nav.tab === "notizen" ? <Notizen /> : nav.tab === "kalender" ? <Kalender /> : <Profil />}</div>
        {/* Alle Seiten im Stapel bleiben eingehängt, damit Quiz und Lerneinheit ihren Stand behalten. */}
        {nav.stack.map((x) => <div className="ebene" key={x.key} hidden={x !== top}>
          {x.kind === "note" ? <Konzept id={x.ref} teil={x.teil} setTeil={(t) => setTeil(x.key, t)} /> : x.kind === "foto" ? <FotoImport start={x.ref} /> : x.kind === "termin" ? <TerminSeite id={x.ref} /> : x.kind === "graph" ? <div className="seite"><Kopf titel="Graph" zurueck={back} /><GraphView /></div>
            : x.kind === "quiz" ? rahmen(x.ref === "due" ? "Wiederholung" : "Quiz", <Quiz refId={x.ref} />)
            : x.kind === "test" ? rahmen("Test", <TestView id={x.ref} />) : x.kind === "cards" ? rahmen("Karteikarten", <CardsView refId={x.ref} />) : x.kind === "plan" ? rahmen("Lernplan", <PlanView refId={x.ref} />)
            : x.kind === "session" ? <div className="seite"><Kopf titel="Lerneinheit" zurueck={back} /><Session target={x.ref} /></div>
            : rahmen("Übersicht", <TopicView path={x.ref} />)}</div>)}
      </main>
      {leiste && <nav className="leiste" aria-label="Hauptmenü">{LEISTE.map(([k, l, icon]) => <button type="button" key={k} className={k === "foto" ? "foto" : ""} aria-current={!top && nav.tab === k ? "page" : undefined} onClick={() => k === "foto" ? open("foto") : goTab(k)}><Icon n={icon} size={24} /><span>{l}</span></button>)}</nav>}
      {dialog?.kind === "assistent" && <Modal title="Assistent" onClose={zu} className="lade"><Assistant /></Modal>}
      {dialog?.kind === "import" && <ImportDialog onClose={zu} />}
      {dialog?.kind === "topic" && <TopicDialog onClose={zu} />}
      {dialog?.kind === "create" && <CreateDialog name={dialog.name} onClose={zu} />}
      {dialog?.kind === "termin" && <TerminDialog id={dialog.id} day={dialog.day} onClose={zu} />}
      {dialog?.kind === "test" && <TestDialog path={dialog.path} onClose={zu} />}
      {dialog?.kind === "rules" && <RulesDialog onClose={zu} />}
      {dialog?.kind === "onboarding" && <Onboarding fresh={dialog.fresh} onClose={zu} />}
      {dialog?.kind === "foto" && <Modal title={dialog.titel || "Foto"} onClose={zu} className="gross"><img src={dialog.src} alt="Foto vom Schulstoff" /></Modal>}
    </div></Ctx.Provider>;
}

/* ───────────────────────── 10 CSS ───────────────────────── */

const CSS = `
.lb{--bg:#1e1e1e;--seite:#262626;--leiste:#303030;--feld:#1a1a1a;--linie:#3b3b3b;--hover:#333;--text:#dcdcdc;--stark:#f2f2f2;--leise:#a3a3a3;--akzent:#a68af9;--knopf:#7a5cf0;--aufknopf:#fff;--blitz:#a68af94d;--neu:#8f8f8f;--unsicher:#e9973f;--sicher:#5fa8f5;--gemeistert:#4cc97a;--schatten:0 12px 40px #0009;
 --fs:16px;position:fixed;inset:0;display:flex;flex-direction:column;background:var(--bg);color:var(--text);color-scheme:dark;font:15px/1.5 "Inter Variable",Inter,ui-sans-serif,system-ui,"Segoe UI",sans-serif}
.lb[data-lb-theme=light]{--bg:#fff;--seite:#f5f5f5;--leiste:#e9e9e9;--feld:#fff;--linie:#d6d6d6;--hover:#e4e4e4;--text:#2a2a2a;--stark:#111;--leise:#646464;--akzent:#6a48d7;--knopf:#6a48d7;--blitz:#6a48d733;--neu:#808080;--unsicher:#c06a10;--sicher:#2272c9;--gemeistert:#1f8a4c;--schatten:0 12px 40px #0003;color-scheme:light}
.lb[data-niveau=einfach]{--fs:17px}
.lb *{box-sizing:border-box;min-width:0}
.lb button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;text-align:left}
.lb button:disabled{cursor:default;opacity:.5}
.lb :focus-visible{outline:2px solid var(--akzent);outline-offset:1px;border-radius:4px}
.lb .modal:focus{outline:0}
.lb input:not([type=checkbox]),.lb textarea{font:inherit;font-size:16px;color:var(--stark);background:var(--feld);border:1px solid var(--linie);border-radius:6px;padding:8px 10px;width:100%}
.lb input[type=checkbox]{accent-color:var(--knopf);width:18px;height:18px;flex:none}
.lb textarea{resize:vertical;display:block}
.lb h1,.lb h2,.lb h3,.lb p,.lb ul,.lb ol,.lb dl,.lb dd{margin:0;padding:0}
.lb ol,.lb .vorschlaege,.lb .antworten,.lb .palette ul{list-style:none}
.lb .tn{font-variant-numeric:tabular-nums}.lb .muted{color:var(--leise)}.lb .pad{padding:12px}.lb .rechts{margin-left:auto}
.lb .vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.lb .ico{flex:none}
.lb kbd{font:inherit;font-size:13px;color:var(--leise);border:1px solid var(--linie);border-radius:4px;padding:0 5px;margin-left:auto;white-space:nowrap}
@keyframes lb-blitz{0%,35%{background-color:var(--blitz)}100%{background-color:transparent}}
.lb .flash{animation:lb-blitz 3s ease-out;border-radius:5px}

.lb .ibtn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border-radius:6px;color:var(--leise);min-width:32px;min-height:32px;padding:0 7px}
.lb .ibtn[aria-pressed=true]{color:var(--stark)}
.lb button:not(:disabled):hover{color:var(--stark)}
.lb h3{font-size:14px;font-weight:600;color:var(--leise);display:flex;gap:8px}

.lb small{font-size:13px;color:var(--leise)}
.lb .ava{display:grid;place-items:center;width:30px;height:30px;flex:none;border-radius:50%;background:var(--knopf);color:var(--aufknopf);font-weight:600}
.lb hr{border:0;border-top:1px solid var(--linie);margin:5px 0}
.lb .suche{position:relative;display:block;padding:4px 12px}.lb .suche .ico{position:absolute;left:21px;top:15px;color:var(--leise)}.lb .suche input{padding:6px 8px 6px 32px;font-size:15px}
.lb .dot{display:inline-block;flex:none;border-radius:50%;border:2px solid}
.lb .bar{display:inline-block;height:6px;border-radius:3px;background:var(--linie);overflow:hidden;flex:1;min-width:36px;max-width:140px}
.lb .bar i{display:block;height:100%;border-radius:3px;transition:width .6s}
.lb .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:var(--knopf);color:var(--aufknopf)!important;font-weight:500;border-radius:6px;padding:8px 14px;min-height:38px;text-align:center}
.lb .btn:not(:disabled):hover{filter:brightness(1.12)}
.lb .btn.still{background:var(--leiste);color:var(--text)!important;border:1px solid var(--linie)}
.lb .btn.klein{margin:8px 6px 0;min-height:32px;padding:4px 12px}
.lb .aktionen{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:16px}

.lb .pfad{color:var(--leise);font-size:14px}
.lb .blatt{max-width:740px;margin:0 auto;padding:20px 28px 56px;font-size:var(--fs);line-height:1.6}
.lb .blatt h1{font-size:30px;line-height:1.15;font-weight:650;color:var(--stark);margin-bottom:16px;letter-spacing:-.01em;overflow-wrap:break-word}
.lb .blatt h2{font-size:20px;line-height:1.3;font-weight:600;color:var(--stark);margin:0 0 6px}
.lb .blatt section{margin-top:26px}.lb .blatt section p+p{margin-top:8px}.lb .blatt section ul{padding-left:22px}.lb li::marker{color:var(--leise)}
.lb .leer,.lb .blatt em{color:var(--leise);font-style:normal}
.lb code{font:14px ui-monospace,Menlo,Consolas,monospace;background:var(--leiste);border-radius:4px;padding:2px 5px;overflow-wrap:anywhere}
.lb .wl{color:var(--akzent);display:inline;padding:0;text-decoration:underline;text-decoration-color:transparent;text-underline-offset:3px}.lb .wl:hover{text-decoration-color:currentColor;color:var(--akzent)!important}
.lb .wl.offen{opacity:.8;text-decoration:underline dashed 1px;text-decoration-color:currentColor}
.lb .props{border-block:1px solid var(--linie);padding:8px 0;font-size:15px}
.lb .prop{display:grid;grid-template-columns:minmax(120px,190px) minmax(0,1fr);gap:10px;padding:4px 6px;align-items:center;min-height:31px}
.lb .prop dt{color:var(--leise)}.lb .prop dd{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;color:var(--stark)}.lb .prop dd .muted{color:var(--leise)}
.lb .compact .prop{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.lb .delta{font-weight:600;color:var(--gemeistert);animation:lb-weg 4s forwards}.lb .delta.minus{color:var(--unsicher)}
@keyframes lb-weg{0%,75%{opacity:1}100%{opacity:0}}
.lb .tag{background:var(--blitz);color:var(--stark);border-radius:12px;padding:1px 10px;font-size:14px}
.lb .editor{margin-top:18px}.lb .editor textarea{font:15px/1.6 ui-monospace,Menlo,Consolas,monospace}
.lb label{display:block;color:var(--leise);font-size:15px}.lb label input:not([type=checkbox]),.lb label textarea{margin-top:4px}
.lb .felder{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:12px}

.lb .chat{display:flex;flex-direction:column;flex:1;min-height:0}
.lb .chatkopf{padding:10px 12px 6px;display:grid;gap:4px}
.lb .mini{display:flex;align-items:center;gap:10px;padding:2px 4px}.lb .mini b{color:var(--stark);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lb .mini .bar{margin-left:auto;max-width:90px}
.lb .chatknopf{display:flex;gap:4px;flex-wrap:wrap}.lb .chatknopf button{display:flex;align-items:center;gap:6px;color:var(--leise);padding:3px 8px 3px 4px;border-radius:5px;font-size:14px}.lb .chatknopf button:hover{background:var(--hover)}
.lb .leiter{padding:4px 16px 10px;border-bottom:1px solid var(--linie);font-size:14px;color:var(--leise)}
.lb .leiter ol{display:flex;align-items:flex-end;gap:4px;height:26px;margin-bottom:5px}
.lb .leiter li{flex:1;border-radius:3px;background:var(--linie);height:6px;transition:background .3s}
.lb .leiter li:nth-child(2){height:11px}.lb .leiter li:nth-child(3){height:16px}.lb .leiter li:nth-child(4){height:21px}.lb .leiter li:nth-child(5){height:26px}
.lb .leiter li.war{background:color-mix(in srgb,var(--akzent) 40%,var(--linie))}.lb .leiter li.jetzt{background:var(--akzent)}.lb .leiter.ruht li.war{background:color-mix(in srgb,var(--akzent) 22%,var(--linie))}
.lb .leiter b{color:var(--stark);font-weight:500}
.lb .log{flex:1;overflow-y:auto;padding:14px 12px;display:flex;flex-direction:column;gap:8px;min-height:90px}
.lb .log>:first-child{margin-top:auto}
.lb .msg{max-width:90%;padding:8px 12px;border-radius:10px;font-size:calc(var(--fs) - 1px);line-height:1.5;overflow-wrap:break-word}
.lb .msg.t{background:var(--leiste);align-self:flex-start;border-bottom-left-radius:3px}.lb .msg.u{background:var(--knopf);color:var(--aufknopf);align-self:flex-end;border-bottom-right-radius:3px}
.lb .stufe{display:block;font-size:13px;font-weight:600;color:var(--akzent)}
.lb .sys{font-size:14px;color:var(--leise);padding:2px 6px;align-self:flex-start}
.lb .tippt{display:flex;gap:4px;padding:14px}.lb .tippt i{width:6px;height:6px;border-radius:50%;background:var(--leise);animation:lb-tip 1s infinite}.lb .tippt i:nth-child(2){animation-delay:.15s}.lb .tippt i:nth-child(3){animation-delay:.3s}
@keyframes lb-tip{50%{transform:translateY(-4px)}}
.lb .eingabe{padding:8px 12px 12px;border-top:1px solid var(--linie)}
.lb .eingabe form{display:flex;gap:8px;align-items:stretch}.lb .eingabe textarea{resize:none}.lb .senden{padding:0 12px}
.lb .chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:9px}.lb .chips small{width:100%}
.lb .chips button{border:1px solid var(--linie);border-radius:14px;padding:4px 11px;font-size:14px;line-height:1.4}.lb .chips button:hover{border-color:var(--akzent)}
.lb summary{display:flex;gap:8px;padding:7px 14px;cursor:pointer;color:var(--leise);list-style:none}.lb summary::before{content:"›";transition:transform .15s}.lb details[open] summary::before{transform:rotate(90deg)}.lb summary:hover{color:var(--stark)}
.lb details>:not(summary){margin:0 10px 6px;width:auto}.lb details .row{width:calc(100% - 20px)}.lb details p.muted{padding-left:14px}
.lb .fehler{display:grid;grid-template-columns:1fr auto;padding:4px 4px 4px 14px;align-items:center}.lb .fehler small{grid-row:2}.lb .fehler .ibtn{grid-row:1/3;grid-column:2}
.lb .ruhe{display:grid;gap:10px;flex:1;align-content:start}.lb .ruhe h3{color:var(--stark);font-size:16px}

.lb .graph{height:100%;display:flex;flex-direction:column}
.lb .graphbar{display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;padding:8px 16px;font-size:14px;color:var(--leise)}
.lb .legende{display:flex;flex-wrap:wrap;gap:4px 12px}.lb .legende span{display:flex;align-items:center;gap:6px}.lb .legende i{width:10px;height:10px;border-radius:50%}
.lb .haken{display:flex;align-items:center;gap:7px;font-size:14px}.lb .zoom{display:flex;gap:4px;margin-left:auto}.lb .zoom button{border:1px solid var(--linie);border-radius:5px;padding:2px 10px}
.lb .flaeche{flex:1;min-height:260px;overflow:hidden;position:relative}.lb .flaeche svg{position:absolute;inset:0;touch-action:none;cursor:grab;user-select:none}
.lb .kante{stroke:var(--leise);stroke-opacity:.5;stroke-width:1.3}.lb .kante.hell{stroke:var(--akzent);stroke-opacity:1;stroke-width:2}.lb .fahl{opacity:.25}
.lb .knoten{cursor:pointer;transition:opacity .15s}.lb .knoten [data-offen]{fill:var(--bg);stroke:var(--leise);stroke-width:1.5;stroke-dasharray:3 3}
.lb .knoten:hover .k,.lb .knoten:focus-visible .k{stroke:var(--stark);stroke-width:2.5}.lb .knoten:focus{outline:0}
.lb .knoten text{fill:var(--text);font-size:14px;text-anchor:middle;paint-order:stroke;stroke:var(--bg);stroke-width:4px}.lb .knoten .klein{font-size:13px;fill:var(--leise)}

.lb .stand{display:flex;align-items:center;gap:18px}.lb .stand b{font-size:44px;line-height:1;font-weight:600;color:var(--stark);white-space:nowrap}
.lb .verteilung{display:flex;gap:4px;margin-top:18px;font-size:14px;color:var(--leise)}.lb .verteilung span{min-width:78px}.lb .verteilung i{display:block;height:10px;border-radius:3px;margin-bottom:4px}
.lb .zeile{display:flex;align-items:center;gap:12px;width:100%;padding:8px;border-radius:6px;margin-inline:-8px;width:calc(100% + 16px)!important}.lb .zeile:hover{background:var(--hover)}.lb .zeile .name{flex:1}.lb .zeile small{display:block;line-height:1.4}.lb .zeile .bar{flex:0 1 120px}.lb .zeile>.muted{font-size:14px;white-space:nowrap}
.lb .lernpfad li{display:flex;gap:16px;align-items:center;position:relative}.lb .lernpfad li:not(:last-child)::after{content:"";position:absolute;left:8px;width:2px;top:calc(50% + 11px);height:calc(100% - 22px);background:var(--linie)}

.lb .quiz .frage{font-size:23px;margin:4px 0 16px}.lb .qkopf{display:flex;align-items:center;gap:14px;color:var(--leise);margin-bottom:18px;font-size:15px}.lb .qkopf .bar{max-width:none}
.lb .quiz .chips{margin-top:18px}
.lb .skala{display:flex;gap:8px;margin:16px 0}.lb .skala button{flex:1;max-width:64px;height:48px;text-align:center;border:1px solid var(--linie);border-radius:8px;font-size:18px}.lb .skala button:hover{background:var(--hover)}
.lb .skala [aria-checked=true],.lb .wahl [aria-pressed=true]{background:var(--knopf)!important;border-color:var(--knopf)!important;color:var(--aufknopf)!important}
.lb .rueck{margin-top:18px;background:var(--seite);border-radius:10px;padding:16px 18px}.lb .rueck h3{font-size:18px;color:var(--unsicher);margin-bottom:4px}.lb .rueck.r2 h3{color:var(--gemeistert)}.lb .rueck .sys{margin-top:10px;display:inline-block}
.lb .fazit{font-size:22px;line-height:1.35;color:var(--stark);margin-bottom:18px}
.lb .vergleich{display:grid;grid-template-columns:auto 1fr auto;gap:6px 14px;align-items:center;margin-bottom:12px}.lb .vergleich .bar{max-width:none;height:12px}
.lb .antworten{margin-top:20px}.lb .antworten li{display:grid;grid-template-columns:92px 1fr;gap:10px;padding:9px 0;border-top:1px solid var(--linie);font-size:15px}.lb .antworten small{display:block}
.lb .urteil{font-weight:600;color:var(--unsicher)}.lb .u2{color:var(--gemeistert)}
.lb .einheit{height:100%}.lb .schritte{display:flex;height:45px;overflow-x:auto;scrollbar-width:none;padding:0 16px;gap:18px;border-bottom:1px solid var(--linie);font-size:14px;color:var(--leise)}
.lb .einheit .blatt p{margin-bottom:14px}.lb .einheit .props{margin-bottom:18px}

.lb .veil{position:fixed;inset:0;z-index:50;background:#0008;display:flex;align-items:flex-start;justify-content:center;padding:min(12vh,90px) 16px 16px}
.lb .modal{width:100%;max-width:540px;max-height:100%;overflow-y:auto;background:var(--seite);border:1px solid var(--linie);border-radius:12px;box-shadow:var(--schatten);padding:18px 22px 22px;font-size:16px}
.lb .modal header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}.lb .modal h2{font-size:21px;font-weight:600;color:var(--stark);line-height:1.25}
.lb .modal form{display:grid;gap:14px}.lb .modal .aktionen{margin-top:14px}.lb .modal form .aktionen{margin-top:4px}
.lb .wahl{display:flex;flex-wrap:wrap;gap:7px}.lb .wahl button{border:1px solid var(--linie);background:var(--bg);border-radius:7px;padding:7px 13px}.lb .wahl button:hover{border-color:var(--akzent)}.lb .gross button{flex:1 1 100px;text-align:center;padding:16px 8px;font-size:18px}
.lb .hinweis,.lb .feld{font-size:15px;color:var(--leise)}.lb .feld{margin-bottom:-8px!important}
.lb .vorschlaege{margin-top:12px;display:grid;gap:6px}.lb .vorschlaege li{display:flex;align-items:center;gap:10px}.lb .vorschlaege li .muted{flex:none;font-size:14px}.lb .aus input:not([type=checkbox]){opacity:.45;text-decoration:line-through}
.lb input[type=radio]{width:18px;height:18px;padding:0;margin:0;accent-color:var(--knopf);flex:none}
.lb select{font:inherit;font-size:16px;color:var(--stark);background:var(--feld);border:1px solid var(--linie);border-radius:6px;padding:8px 10px;width:100%;margin-top:4px}
.lb .luecke{font-size:21px;line-height:2.1;color:var(--stark)}.lb .luecke input{display:inline-block;width:auto;max-width:100%;padding:2px 8px;margin:0 3px;text-align:center;font-size:19px;border-width:0 0 2px;border-color:var(--akzent);border-radius:4px 4px 0 0}
.lb .optionen{display:grid;gap:8px}.lb .optionen label{display:flex;gap:12px;align-items:center;border:1px solid var(--linie);border-radius:8px;padding:11px 14px;color:var(--text);font-size:16px;cursor:pointer}.lb .optionen label:hover,.lb .optionen .an{border-color:var(--akzent)}.lb .optionen .ok{border-color:var(--gemeistert)}.lb .optionen .nein{border-color:var(--unsicher)}
.lb .paare{display:grid;gap:10px}.lb .paare label{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:14px;align-items:center}.lb .paare b{color:var(--stark);font-weight:500}.lb .paare select{margin:0}
.lb .reihe{display:grid;gap:7px}.lb .reihe li{display:flex;align-items:center;gap:12px;background:var(--seite);border-radius:8px;padding:7px 10px 7px 14px;min-height:46px}.lb .reihe li>span:nth-child(2){flex:1}.lb .reihe .tn{color:var(--leise)}.lb .hoch .ico{transform:rotate(-90deg)}.lb .runter .ico{transform:rotate(90deg)}
.lb .punkte{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:22px}.lb .punkte button{width:34px;height:34px;text-align:center;border:1px solid var(--linie);border-radius:7px;font-size:15px}.lb .punkte .voll{background:var(--leiste)}.lb .punkte [aria-current]{border-color:var(--akzent);color:var(--stark);box-shadow:inset 0 0 0 1px var(--akzent)}
.lb .zeit{margin-left:auto;color:var(--stark)}.lb .zeit.knapp{color:var(--unsicher)}.lb .mischung{list-style:none;display:flex;flex-wrap:wrap;gap:4px 20px;margin:12px 0 20px!important}
.lb .je{display:grid;gap:8px}.lb .je div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr) 52px;gap:14px;align-items:center}.lb .je .bar{max-width:none;height:10px}.lb .je b{text-align:right}
.lb .auswertung{border-top:1px solid var(--linie)}.lb .auswertung summary{padding:9px 0;color:var(--text)}.lb .auswertung summary .urteil{margin:0;flex:0 0 84px;font-weight:600;color:var(--unsicher)}.lb .auswertung summary .u2{color:var(--gemeistert)}.lb .auswertung>div{margin:0 0 12px 18px!important;font-size:15px}
.lb .karte{display:flex;flex-direction:column;justify-content:space-between;align-items:center;gap:16px;width:100%;min-height:270px;padding:22px 26px!important;border-radius:14px;background:var(--seite)!important;border:1px solid var(--linie)!important;text-align:center!important}.lb .karte>span{font-size:25px;line-height:1.35;color:var(--stark);margin:auto}.lb .karte.um{border-color:var(--akzent)!important}
.lb .raten{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:12px}.lb .raten.eins{grid-template-columns:1fr}.lb .raten button{display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;border-radius:8px;background:var(--leiste);border:1px solid var(--linie)}.lb .raten button:hover{border-color:var(--akzent)}.lb .raten kbd{margin:0}
.lb .neu{display:grid;gap:10px;width:100%}.lb .plan form{display:grid;gap:18px}.lb .plan form .feld{margin-bottom:6px!important}
.lb .plan section h2{display:flex;align-items:baseline;font-size:17px;border-bottom:1px solid var(--linie);padding-bottom:4px}.lb .plan h2 span{margin-left:auto;font-size:14px;font-weight:400;color:var(--leise)}.lb .heute h2{color:var(--akzent)}
.lb .schritt{display:flex;align-items:center;gap:12px;padding:5px 0}.lb .schritt .name{flex:1;padding:4px 0}.lb .schritt small{display:block}.lb .schritt.fertig .name{opacity:.6;text-decoration:line-through}.lb .spaeter{color:var(--leise);font-size:14px;padding:6px 8px;border-radius:5px}.lb .spaeter:hover{background:var(--hover)}
.lb .warnung{background:var(--seite);border-radius:8px;padding:10px 14px;color:var(--unsicher)}
.lb .modal div>.feld{margin-bottom:6px!important}.lb .auswertung summary{align-items:baseline}.lb .auswertung .urteil{white-space:nowrap}
.lb .typen{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px}.lb .typen .haken{color:var(--text);font-size:15px}.lb .typen small{margin-left:auto;padding-right:16px}
.lb .regler span{display:flex;justify-content:space-between;color:var(--text)}.lb .regler b{color:var(--stark)}.lb .regler input[type=range]{padding:0;border:0;background:none;height:28px;margin:0;accent-color:var(--knopf);display:block}
.lb .lauf{display:block;height:4px;border-radius:2px;margin-top:16px;background:linear-gradient(90deg,var(--linie) 30%,var(--akzent) 50%,var(--linie) 70%) 0/200% 100%;animation:lb-lauf 1.2s linear infinite}@keyframes lb-lauf{from{background-position:100% 0}to{background-position:-100% 0}}
/* Handy */
.lb button{-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.lb .buehne{flex:1;min-height:0;position:relative}
.lb .ebene,.lb .seite{height:100%}.lb .ebene[hidden]{display:none}
.lb .seite{display:flex;flex-direction:column}
.lb .kopfzeile{display:flex;align-items:center;gap:4px;min-height:56px;flex:none;padding:4px 8px 4px 16px}
.lb .kopfzeile h1{flex:1;font-size:26px;line-height:1.15;font-weight:650;color:var(--stark);letter-spacing:-.01em}
.lb .kopfzeile .ibtn:first-child{margin-left:-12px}.lb .kopfzeile .ibtn:first-child:not(.chatknopf-links)+h1{font-size:19px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lb .ibtn{min-width:44px;min-height:44px}
.lb .knopf{width:36px;height:36px;margin:4px;text-align:center}
.lb .rolle{flex:1;overflow-y:auto;padding:4px 16px 28px;font-size:var(--fs);overscroll-behavior:contain}
.lb .rolle.voll{padding:0}
.lb .rolle>section{margin-top:28px}.lb .rolle h2{font-size:20px;line-height:1.3;font-weight:600;color:var(--stark);margin-bottom:8px}
.lb .rolle>label{margin-top:16px}.lb .rolle .feld{margin:22px 0 8px!important}
.lb .btn{min-height:46px}.lb .btn.gross{width:100%;min-height:50px;font-size:17px;border-radius:9px}
.lb .liste{margin-inline:-4px}.lb .liste+.btn{margin-top:12px}
.lb .zeile{width:100%;min-height:50px}.lb .rolle small{display:block;line-height:1.35}
.lb .lage{color:var(--leise);margin-bottom:14px}
.lb .weiter{margin:0!important;background:var(--seite);border-radius:14px;padding:16px;display:grid;gap:10px}
.lb .weiter h2{font-size:28px;line-height:1.1;margin:-8px 0 0}.lb .weiter .mini{padding:0 0 4px}.lb .mini .bar{max-width:none;margin:0}
.lb .fotozeile{display:flex;align-items:center;gap:14px;width:100%;margin-top:14px;padding:14px 16px;border-radius:14px;background:color-mix(in srgb,var(--akzent) 20%,var(--bg));color:var(--stark)}
.lb .fotozeile span{flex:1}.lb .fotozeile b{font-weight:600}
.lb .leiste{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));flex:none;background:var(--leiste);border-top:1px solid var(--linie);padding:4px 4px 6px}
.lb .leiste button{display:grid;justify-items:center;align-content:center;gap:1px;min-height:52px;font-size:13px;color:var(--leise);border-radius:8px}
.lb .leiste [aria-current]{color:var(--akzent)!important;font-weight:600}
.lb .leiste .foto{color:var(--stark)}.lb .leiste .foto .ico{box-sizing:content-box;padding:4px 14px;margin-top:-2px;background:var(--knopf);color:var(--aufknopf);border-radius:16px}
.lb .rolle::-webkit-scrollbar{width:0}

.lb .suche{padding:0 16px 8px;flex:none}.lb .suche .ico{left:27px;top:17px}.lb .suche input{min-height:44px;padding-left:38px;margin:0;font-size:16px}
.lb .ordner{margin-top:14px!important}.lb .ordner>div:first-child{display:flex;align-items:center}
.lb .tw{display:flex;flex:1;align-items:center;gap:8px;min-height:46px;color:var(--stark)!important}.lb .tw b{font-weight:600}

.lb .tw.auf .ico{transform:rotate(90deg)}.lb .tw .ico{transition:transform .15s}.lb .ordner .liste{padding-left:22px}

.lb .teile{display:grid;grid-template-columns:repeat(3,minmax(0,auto));flex:none;border-bottom:1px solid var(--linie);padding:0 8px}
.lb .teile button{min-height:44px;text-align:center;color:var(--leise);border-bottom:2px solid transparent;font-size:15px}
.lb .teile [aria-selected=true]{color:var(--stark);border-color:var(--akzent);font-weight:600}
.lb .blatt{padding:8px 16px 28px;max-width:none;margin:0;width:100%}.lb .blatt h1{font-size:26px}
.lb .rolle.blatt{padding-top:12px}.lb .rolle.blatt>.pfad{margin-bottom:6px}
.lb .prop{grid-template-columns:minmax(0,132px) minmax(0,1fr)}
.lb .unten{flex:none;display:grid;gap:8px;padding:10px 16px 12px;border-top:1px solid var(--linie);background:var(--bg)}
.lb .unten.drei{grid-template-columns:1.3fr 1fr 1fr}.lb .paar{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}
.lb .fehler{display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--linie)}.lb .fehler p{flex:1}.lb .fehler small{display:block}
.lb .wl{padding:2px 0}

.lb .chat{height:auto;flex:1;width:100%;max-width:none}.lb .chatkopf{padding:8px 12px 2px}
.lb .streifen summary{display:flex;align-items:center;gap:9px;min-height:40px;padding:2px 6px;list-style:none;cursor:pointer;font-size:15px;color:var(--text)}.lb .streifen summary::-webkit-details-marker{display:none}
.lb .streifen summary::before{content:none}.lb .streifen summary span{white-space:nowrap;margin:0;color:inherit}.lb .streifen .bar{max-width:none}.lb .streifen .delta{color:var(--gemeistert)}.lb .streifen summary>.ico{transform:rotate(90deg);color:var(--leise)}.lb .streifen[open] summary>.ico{transform:rotate(-90deg)}
.lb .chatknopf{justify-content:space-between}.lb .chatknopf button{min-height:40px}
.lb .leiter{padding-bottom:8px}.lb .leiter ol{height:18px}.lb .leiter li{height:5px}.lb .leiter li:nth-child(2){height:8px}.lb .leiter li:nth-child(3){height:11px}.lb .leiter li:nth-child(4){height:14px}.lb .leiter li:nth-child(5){height:18px}
.lb .log{overscroll-behavior:contain}
.lb .eingabe{padding:8px 12px 10px}.lb .senden{min-width:50px}
.lb .chat .chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin-inline:-12px;padding-inline:12px}
.lb .chips button{min-height:40px;border-radius:20px;padding:6px 14px;font-size:15px}.lb .chat .chips button{flex:none;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lb .einheit{flex:1;min-height:0;display:flex;flex-direction:column}.lb .einheit>.blatt{flex:1;overflow-y:auto}
.lb .fortschritt{flex:none;padding:0 16px 10px;font-size:14px;color:var(--leise)}.lb .fortschritt .bar{display:block;max-width:none;margin-top:6px}
.lb .skala button{min-height:46px;min-width:46px}
.lb .graph{flex:1;height:auto;min-height:0}
.lb .wahl button{min-height:44px}.lb .wahl [aria-pressed=true]{background:var(--knopf);color:var(--aufknopf);border-color:var(--knopf)}
.lb .wer{display:flex;gap:14px;align-items:center}.lb .wer .ava{width:56px;height:56px;font-size:24px}.lb .wer h2{margin:0}

.lb .sucher{position:relative;aspect-ratio:4/3;max-height:36vh;width:100%;margin-bottom:18px;display:grid;place-items:center;background:var(--seite);border-radius:14px}
.lb .sucher p{max-width:210px;text-align:center;color:var(--leise)}
.lb .sucher span{position:absolute;width:34px;height:34px;border:3px solid var(--akzent);border-width:3px 0 0 3px;border-radius:8px 0 0 0;inset:18px auto auto 18px}
.lb .sucher span:nth-child(2){inset:18px 18px auto auto;transform:rotate(90deg)}.lb .sucher span:nth-child(3){inset:auto 18px 18px auto;transform:rotate(180deg)}.lb .sucher span:nth-child(4){inset:auto auto 18px 18px;transform:rotate(270deg)}
.lb .stapel{display:grid;gap:10px}.lb .tipp{color:var(--leise);font-size:15px;margin:14px 0}
.lb .warn{color:var(--unsicher);font-size:15px;margin-top:6px}
.lb .fotos{list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:14px 12px}
.lb .fotos .bild{display:block;width:100%;aspect-ratio:3/4;border-radius:10px;overflow:hidden;background:var(--seite)}.lb .fotos img{width:100%;height:100%;object-fit:contain;display:block}
.lb .fotos div{display:flex;align-items:center}.lb .fotos b{flex:1;font-weight:500;font-size:15px}.lb .fotos .ibtn{min-width:40px}
.lb .mehr{display:grid;gap:10px;grid-template-rows:2fr 1fr;aspect-ratio:3/4}.lb .mehr button{display:grid;place-items:center;align-content:center;gap:6px;border:2px dashed var(--linie);border-radius:10px;text-align:center;font-size:15px}
.lb .lesen{display:grid;align-content:center;justify-items:center;gap:20px;text-align:center}
.lb .scan{position:relative;width:min(68%,280px);overflow:hidden;border-radius:10px}.lb .scan img{width:100%;display:block}
.lb .scan i{position:absolute;inset:0 0 auto;height:26%;background:linear-gradient(transparent,color-mix(in srgb,var(--akzent) 55%,transparent));border-bottom:3px solid var(--akzent);animation:lb-scan 1.5s ease-in-out infinite alternate}@keyframes lb-scan{from{transform:translateY(-90%)}to{transform:translateY(285%)}}
.lb .funde{list-style:none;margin-top:10px}.lb .funde li{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid var(--linie)}.lb .funde li>div{flex:1}.lb .funde li>input{width:24px;height:24px;margin:8px 0 0}
.lb .funde div input{font-weight:600;padding:6px 8px!important;margin-left:-9px;width:calc(100% + 9px);background:none!important;border-color:transparent!important}.lb .funde div input:focus{border-color:var(--akzent)!important}
.lb .funde p{font-size:15px;color:var(--leise)}.lb .funde .warn{color:var(--unsicher)}.lb .funde .aus{opacity:.5}
.lb p.gross{font-size:19px;margin-bottom:10px}
.lb .fotoleiste{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid var(--linie);font-size:15px}.lb .fotoleiste button{flex:none;width:64px;height:84px;border-radius:7px;overflow:hidden}.lb .fotoleiste img{width:100%;height:100%;object-fit:cover}

.lb .stand b{flex:none}.lb .je>div{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) 58px}.lb .je b{white-space:nowrap;text-align:right}.lb [aria-label=Lerntage]{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}.lb [aria-label=Lerntage] button{padding:4px 0;text-align:center}.lb .verteilung{font-size:13px}.lb .rolle>.liste+h2{margin-top:24px}.lb .graph text{font-size:12px}
.lb .lernpfad .zeile .bar{max-width:60px}.lb select{min-height:46px}.lb .raten button{min-height:54px}

.lb{--k-schularbeit:#ee6f68;--k-test:#e9a23f;--k-hausuebung:#5fa8f5;--k-sonstiges:#9a9a9a}.lb[data-lb-theme=light]{--k-schularbeit:#c93c35;--k-test:#b8700c;--k-hausuebung:#2272c9;--k-sonstiges:#777}
.lb .monat{display:flex;align-items:center}.lb .monat h2{flex:1;margin:0;font-size:19px}
.lb .tage{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px;text-align:center;touch-action:pan-y}.lb .tage>span{font-size:13px;color:var(--leise);padding:4px 0}
.lb .tage button{min-height:48px;display:grid;justify-items:center;align-content:start;gap:3px;padding:4px 0;border-radius:9px;text-align:center}
.lb .tage b{font-weight:500;width:28px;line-height:28px;border-radius:50%}.lb .tage .heute b{background:var(--knopf);color:var(--aufknopf);font-weight:600}
.lb .tage [aria-pressed=true]{background:var(--leiste);box-shadow:inset 0 0 0 1.5px var(--akzent);color:var(--stark)}
.lb .tage button span{display:flex;gap:3px;height:7px}.lb .tage button i{width:12px;height:6px;border-radius:3px}.lb .tage button .lern,.lb .legende .lern{width:6px;height:6px;border-radius:50%;background:var(--akzent)}.lb .tage .aus{opacity:.35}
.lb .rolle>.legende{display:flex;flex-wrap:wrap;gap:3px 14px;font-size:13px;color:var(--leise);margin-top:10px}.lb .rolle>.legende span{display:flex;align-items:center;gap:6px}.lb .rolle>.legende i{width:12px;height:6px;border-radius:3px}.lb .rolle>.legende .lern{width:6px;border-radius:50%}
.lb .termin{display:flex;align-items:center;gap:12px;min-height:52px;padding:4px 0}.lb .termin::before{content:"";flex:none;width:6px;height:34px;border-radius:3px;background:var(--k)}.lb .termin .name{flex:1;min-height:44px}.lb .termin.fertig{opacity:.55}
.lb .termin input,.lb .schritt input{width:24px!important;height:24px!important}.lb .rolle section>.btn{margin-top:12px}
.lb .wann{border-radius:14px;padding:14px 16px;margin-bottom:14px;background:color-mix(in srgb,var(--k) 20%,var(--bg))}.lb .wann h2{font-size:24px;line-height:1.15;margin:2px 0}.lb .wann span{font-weight:600;color:var(--stark)}
.lb .haken.gross{display:flex;align-items:center;gap:12px;min-height:48px;color:var(--stark)}.lb .haken.gross input{width:24px;height:24px}
.lb .stoff{margin-top:12px}.lb .stoff label{display:flex;align-items:center;gap:12px;min-height:42px;color:var(--text)}
.lb .unten.paar{margin:0}.lb .modal form{grid-template-columns:minmax(0,1fr)}

.lb .veil{align-items:flex-end;padding:40px 0 0}.lb .modal{border-radius:18px 18px 0 0;border-width:1px 0 0;max-width:none;padding:14px 18px 20px}
.lb .modal img{width:100%;display:block;border-radius:8px}
.lb .chatknopf-links{color:var(--akzent)}
/* Assistent: Leiste, die von links aufgeht */
.lb .veil:has(.lade){align-items:stretch;justify-content:flex-start;padding:0 44px 0 0}
.lb .lade{display:flex;flex-direction:column;max-width:420px;height:100%;max-height:none;overflow:hidden;border-width:0 1px 0 0;border-radius:0 18px 18px 0;padding:calc(10px + env(safe-area-inset-top)) 0 0;animation:lb-lade .2s ease-out}.lb .lade header{padding:0 8px 0 18px;margin-bottom:4px}
.lb .assistent{flex:1;display:flex;flex-direction:column;min-height:0}.lb .assistent .msg p{white-space:pre-wrap}.lb .assistent .eingabe{padding-inline:14px}.lb .assistent .eingabe form{display:flex;gap:8px}.lb .assistent .chips button{max-width:100%}.lb .assistent .eingabe .warnung{margin-bottom:8px}
.lb .vorschlag{align-self:stretch;border:1px solid var(--linie);border-radius:10px;padding:12px 14px;background:var(--bg);overflow-wrap:break-word}.lb .vorschlag b{color:var(--stark);font-weight:600}.lb .vorschlag ul{list-style:none;color:var(--leise);font-size:15px;margin-top:2px}
.lb .vorschlag .aktionen{margin-top:10px}.lb .vorschlag .btn.klein,.lb .btn.alle{margin:0;min-height:44px}.lb .btn.alle{align-self:flex-start;flex:none}.lb .vorschlag.verworfen{opacity:.6}
.lb .neu-chat{color:var(--leise);font-size:15px;min-height:44px;padding:0 4px}
@media(max-height:560px){.lb .assistent .chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}.lb .assistent .chips button{flex:none;max-width:none}}
@keyframes lb-lade{from{transform:translateX(-100%)}}
@media(min-width:600px){.lb .rolle,.lb .unten,.lb .blatt,.lb .chat>*{padding-inline:max(16px,calc(50% - 320px))}.lb .rolle.voll{padding:0}}
.lb .kopfzeile{padding-top:calc(4px + env(safe-area-inset-top))}.lb .leiste{padding-bottom:calc(6px + env(safe-area-inset-bottom))}.lb .unten{padding-bottom:calc(12px + env(safe-area-inset-bottom))}.lb .eingabe{padding-bottom:calc(10px + env(safe-area-inset-bottom))}.lb .modal{padding-bottom:calc(20px + env(safe-area-inset-bottom))}
.lb .vorschlaege li{flex-wrap:wrap}.lb .vorschlaege li>input:not([type=checkbox]){flex:1}.lb .vorschlaege li>small{flex-basis:100%;padding-left:28px}.lb .funde small{display:block}
.lb .fotoleiste{flex-wrap:wrap}
.meldung{bottom:calc(86px + env(safe-area-inset-bottom))!important;z-index:60!important;width:max-content}
.lb .raten kbd{display:none}.lb .raten button{padding:0 2px;font-size:clamp(14px,4.2vw,16px)}.lb .qkopf .tn{white-space:nowrap}.lb .rolle>.warnung{margin-bottom:12px}.lb .rolle.blatt>.muted{margin-top:12px}
@media(prefers-reduced-motion:reduce){.lb .tippt i,.lb .lauf,.lb .scan i,.lb .lade{animation:none}.lb *{transition:none!important}}
`;
