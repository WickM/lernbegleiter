/*
 * Oberfläche für den Computer.
 *
 * Aufbau: 1 Hilfsfunktionen · 2 Grundlagen · 3 Lernplan · 4 Reducer · 5 Bausteine
 *         6 Ansichten · 7 Dialoge · 8 App · 9 CSS
 */
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, createContext, useContext } from "react";
import { shrink, uid, useServer } from "./verbindung.js";
import { assistent } from "./assistent.jsx";
import { TYPES, uebungen } from "./uebungen.jsx";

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
const note = (ref) => ({ id: "note:" + ref, kind: "note", ref });

/* ───────────────────────── 3 Lernplan ───────────────────────── */

/* Lernplan: verteilt Lernen, Karten, Quiz und Test auf die Lerntage bis zum Ziel. */
const PLAN_KIND = { lernen: "Mit dem Tutor lernen", karten: "Karteikarten", quiz: "Quiz", test: "Abschlusstest" };
const weekday = (off) => (dayDate(off).getDay() + 6) % 7;
// busy: Minuten, die andere Pläne an einem Tag schon belegen.
function buildPlan(cs, { end, minutes, days, busy = {} }) {
  const learn = Array.from({ length: end + 1 }, (_, i) => i).filter((d) => days[weekday(d)]);
  if (!learn.length) return { items: [], missing: cs.length };
  const testDay = learn[learn.length - 1]; const before = learn.length > 1 ? learn.slice(0, -1) : learn;
  const free = Object.fromEntries(learn.map((d) => [d, Math.max(0, minutes - (busy[d] || 0))])); const items = []; let missing = 0;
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

// Leere cids bedeuten: alles aus dem Ordner oder Fach.
const scopeOf = (p, x) => Object.values(p.concepts).filter((c) => c.type !== "journal" && (x.cids?.length ? x.cids.includes(c.id) : x.path && inFolder(c, x.path)));
const planSteps = (p) => Object.values(p.plans || {}).flatMap((pl) => pl.items.map((x) => ({ ...x, pid: pl.id, path: pl.path, cids: pl.cids })));
/** Berechnet einen Plan (neu). Erledigte Schritte bleiben, andere Pläne belegen ihre Minuten. */
const makePlan = (p, o) => {
  const f = { id: uid(), eventId: null, cids: [], ...o }; const busy = {};
  planSteps(p).forEach((x) => { if (x.pid !== f.id && !x.done) busy[x.day] = (busy[x.day] || 0) + x.min; });
  const kept = (o.items || []).filter((x) => x.done); const b = buildPlan(scopeOf(p, f), { ...f, busy });
  const items = [...kept, ...b.items.filter((x) => !kept.some((k) => k.kind === x.kind && k.cid === x.cid))].sort((x, y) => x.day - y.day);
  return { ...f, items, missing: b.missing };
};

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

const openTab = (p, tab, paneIndex = p.focus) => {
  const panes = p.panes.map((pane, i) => i !== paneIndex ? pane
    : { tabs: pane.tabs.some((t) => t.id === tab.id) ? pane.tabs : [...pane.tabs, tab], active: tab.id });
  return { ...p, panes, focus: paneIndex, last: tab.kind === "note" && p.concepts[tab.ref]?.type === "concept" ? tab.ref : p.last };
};

function reducer(s, a) {
  const pid = a.pid || s.active;
  applyRules(s.profiles[pid]);
  switch (a.type) {
    case "set": return { ...s, ...a.patch };
    case "profile": return { ...s, active: a.id };
    case "addProfile": return { ...s, active: a.profile.id, profiles: { ...s.profiles, [a.profile.id]: a.profile } };
    case "patchProfile": return withProfile(s, pid, (p) => ({ ...p, ...a.patch }));
    case "folder": return withProfile(s, pid, (p) => ({ ...p, collapsed: { ...p.collapsed, [a.path]: a.value ?? !p.collapsed[a.path] } }));
    case "open": return withProfile(s, pid, (p) => openTab(p, a.tab));
    case "activate": return withProfile(s, pid, (p) => {
      const tab = p.panes[a.pane].tabs.find((t) => t.id === a.id);
      return tab ? openTab(p, tab, a.pane) : p;
    });
    case "focusPane": return s.profiles[pid].focus === a.pane ? s : withProfile(s, pid, (p) => {
      const tab = p.panes[a.pane].tabs.find((t) => t.id === p.panes[a.pane].active);
      return tab ? openTab(p, tab, a.pane) : { ...p, focus: a.pane };
    });
    case "close": return withProfile(s, pid, (p) => {
      let panes = p.panes.map((pane, i) => {
        if (i !== a.pane) return pane;
        const k = pane.tabs.findIndex((t) => t.id === a.id);
        const tabs = pane.tabs.filter((t) => t.id !== a.id);
        return { tabs, active: pane.active === a.id ? (tabs[Math.min(k, tabs.length - 1)]?.id ?? null) : pane.active };
      });
      if (panes.length > 1) panes = panes.filter((x) => x.tabs.length);
      if (!panes.length) panes = [{ tabs: [], active: null }];
      return { ...p, panes, focus: Math.min(p.focus, panes.length - 1) };
    });
    case "split": return withProfile(s, pid, (p) => {
      if (p.panes.length > 1) {
        const all = [...p.panes[0].tabs, ...p.panes[1].tabs.filter((t) => !p.panes[0].tabs.some((x) => x.id === t.id))];
        return { ...p, panes: [{ tabs: all, active: p.panes[p.focus].active || all[0]?.id || null }], focus: 0 };
      }
      const cur = p.panes[0].tabs.find((t) => t.id === p.panes[0].active);
      if (!cur) return p;
      // Rechts öffnet sich ein verwandtes Konzept, sonst der Graph.
      const c = cur.kind === "note" ? p.concepts[cur.ref] : null;
      const rel = c && linksOf(c).find((x) => p.concepts[x]);
      const right = rel ? note(rel) : cur.kind === "graph" && p.last ? note(p.last) : { id: "graph:", kind: "graph", ref: "" };
      return { ...p, panes: [p.panes[0], { tabs: [right], active: right.id }] };
    });
    case "patchConcept": return withProfile(s, pid, (p) => ({ ...p, concepts: { ...p.concepts, [a.id]: applyPatch(p.concepts[a.id], a.patch) } }));
    case "userMsg": return withProfile(s, pid, (p) => {
      const chat = chatOf(p, p.concepts[a.id]);
      return { ...p, chats: { ...p.chats, [a.id]: { ...chat, typing: true, msgs: [...chat.msgs, { id: uid(), who: "u", text: a.text }] } } };
    });
    case "event": return withProfile(s, pid, (p) => { // anlegen oder ändern; ändern sich Datum oder Stoff, rechnet der Plan neu
      const old = (p.events || []).find((e) => e.id === a.event.id); const plans = { ...p.plans };
      const scope = old && (old.path !== a.event.path || old.cids.join("|") !== a.event.cids.join("|"));
      if (old && (scope || old.day !== a.event.day)) Object.values(plans).forEach((x) => { if (x.eventId === old.id) plans[x.id] = makePlan(p, { ...x, end: Math.max(1, a.event.day - 1), ...(scope ? { path: a.event.path, cids: a.event.cids } : {}) }); });
      return { ...p, plans, events: [...(p.events || []).filter((e) => e.id !== a.event.id), a.event] };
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
  chat: "M5 5h14v11h-8l-4 4v-4H5z",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4", plus: "M12 5v14M5 12h14", x: "M6 6l12 12M18 6L6 18",
  chevron: "M9 6l6 6-6 6", import: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14", graph: "M6 7a2 2 0 1 0 0-.1M18 6a2 2 0 1 0 0-.1M13 18a2 2 0 1 0 0-.1M7.5 8.5l4.5 8M16.5 7.5l-3 8.500M8 6.900l8-.6",
  left: "M4 5h16v14H4zM9.500 5v14", right: "M4 5h16v14H4zM14.500 5v14", split: "M4 5h16v14H4zM12 5v14", edit: "M5 19l1-4L16.500 4.500l3 3L9 18z", read: "M12 7c-2-1.500-5-2-8-1.500v12c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500v-12c-3-.5-6 0-8 1.500zM12 7v12",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.400 1.400M17.600 17.600L19 19M19 5l-1.400 1.400M6.400 17.600L5 19", moon: "M19 14.500A8 8 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z",
  cmd: "M5 7l5 5-5 5M12.500 17H19", play: "M8 5.500v13l10-6.500z", pause: "M8 5v14M16 5v14", reset: "M5 12a7 7 0 1 0 2.300-5.200M5 4v4h4", send: "M5 12h13M12.500 6l6 6-6 6",
  kal: "M5 6h14v14H5zM5 10.500h14M9 4v4M15 4v4", cards: "M8 4h11v12H8zM5 8v12h11", book: "M6 4h12v16H7.500A1.500 1.500 0 0 1 6 18.500zM6 17h12", quiz: "M5 6l1.500 1.500L9 5M5 12.500L6.500 14 9 11.500M12 7h7M12 13h7M12 19h7M5.500 19h2", check: "M5 12.500l4.500 4.500L19 7.500", file: "M7 3.500h7l4 4v13H7zM14 3.500v4h4", list: "M5 7h14M5 12h14M5 17h9", clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.500l3 1.500",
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

/* 6.1 Linke Seite: Assistent und Dateibaum */
const { Assistant } = assistent({ useApp, Icon });
function Sidebar() {
  const { s, p, dispatch, openNote, open, setDialog, due, onLogout, side, setSide } = useApp();
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState(false);
  const all = Object.values(p.concepts);
  const planToday = planSteps(p).filter((x) => x.day === 0 && !x.done).length;
  const exam = nextExam(p);
  const hit = (c) => !q || (c.id + " " + c.body + " " + c.tags.join(" ")).toLowerCase().includes(q.toLowerCase());
  const tree = {};
  all.filter(hit).forEach((c) => {
    let node = tree; const path = [];
    c.folder.split("/").forEach((f) => { path.push(f); node = (node[f] ||= { path: path.join("/"), dirs: {}, files: [] }); if (path.length < c.folder.split("/").length) node = node.dirs; });
    node.files.push(c);
  });
  const active = p.panes[p.focus].active;
  const onKey = (e) => {
    if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key) || !e.target.dataset.tree) return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll("[data-tree]")];
    const i = items.indexOf(e.target);
    if (e.key === "ArrowDown") items[i + 1]?.focus();
    else if (e.key === "ArrowUp") items[i - 1]?.focus();
    else if (e.target.dataset.path) dispatch({ type: "folder", path: e.target.dataset.path, value: e.key === "ArrowLeft" });
  };
  const File = (c, depth) => <button type="button" key={c.id} data-tree="1" className={active === "note:" + c.id ? "row on" : "row"} style={{ paddingLeft: 12 + depth * 16 }} onClick={() => openNote(c.id)}>
    {c.type === "journal" ? <Icon n="book" size={14} /> : <Dot c={c} />}<span className="name">{c.id}<i>.md</i></span>
    {c.type !== "journal" && <span className="tn val">{num(c.mastery)}</span>}
  </button>;
  const Dir = (name, node, depth) => {
    const closed = !q && p.collapsed[node.path];
    const inside = all.filter((c) => inFolder(c, node.path));
    return <div key={node.path}>
      <div className={active === "topic:" + node.path ? "row dir on" : "row dir"} style={{ paddingLeft: 2 + depth * 16 }}>
        <button type="button" className={closed ? "tw" : "tw auf"} tabIndex={-1} aria-label={closed ? `${name} aufklappen` : `${name} zuklappen`} onClick={() => dispatch({ type: "folder", path: node.path })}><Icon n="chevron" size={14} /></button>
        <button type="button" className="name" data-tree="1" data-path={node.path} aria-expanded={!closed} title="Themen-Übersicht öffnen" onClick={() => { if (inside.length) open("topic", node.path); else dispatch({ type: "folder", path: node.path }); }}>{name}</button>
        {inside.length > 0 && <span className="tn val">{inside.length}</span>}
      </div>
      {!closed && <>{Object.entries(node.dirs).map(([n, d]) => Dir(n, d, depth + 1))}{node.files.map((c) => File(c, depth + 1))}</>}
    </div>;
  };
  return <aside className={side === "chat" ? "side left breit" : "side left"} aria-label="Übersicht und Assistent">
    <div className="profil">
      <button type="button" className="pbtn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
        <span className="ava">{p.name.slice(0, 1)}</span><span><b>{p.name}</b><small>{LEVELS[p.level]} · {p.minutes} Min. am Tag</small></span><Icon n="chevron" size={14} />
      </button>
      {menu && <><div className="fang" onClick={() => setMenu(false)} /><div className="menu" role="menu" onKeyDown={(e) => e.key === "Escape" && setMenu(false)}>
        {Object.values(s.profiles).map((x) => <button type="button" role="menuitem" key={x.id} onClick={() => { dispatch({ type: "profile", id: x.id }); setMenu(false); setQ(""); }}><span className="ava">{x.name.slice(0, 1)}</span>{x.name}{x.id === p.id && <Icon n="check" size={16} />}</button>)}
        <hr />
        <button type="button" role="menuitem" onClick={() => { setMenu(false); setDialog({ kind: "onboarding", fresh: true }); }}><Icon n="plus" />Neues Profil</button>
        <button type="button" role="menuitem" onClick={() => { setMenu(false); setDialog({ kind: "onboarding" }); }}><Icon n="edit" />Niveau, Ziel und Zeit ändern</button>
        <button type="button" role="menuitem" onClick={() => { setMenu(false); setDialog({ kind: "rules" }); }}><Icon n="list" />Lernregeln einstellen</button>
        <button type="button" role="menuitem" onClick={onLogout}><Icon n="x" />Abmelden</button>
      </div></>}
    </div>
    <div className="seitenwahl" role="group" aria-label="Linke Seite"><button type="button" aria-pressed={side !== "chat"} onClick={() => setSide("dateien")}><Icon n="file" size={16} />Übersicht</button><button type="button" aria-pressed={side === "chat"} onClick={() => setSide("chat")}><Icon n="chat" size={16} />Assistent</button></div>
    {side === "chat" ? <Assistant /> : <><label className="suche"><Icon n="search" size={16} /><input id="suche" type="search" placeholder="Suchen" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Notizen durchsuchen" /></label>
    <div className="zwei"><button type="button" onClick={() => setDialog({ kind: "topic" })}><Icon n="plus" size={16} />Neues Thema</button><button type="button" onClick={() => setDialog({ kind: "import" })}><Icon n="import" size={16} />Material importieren</button>
      <button type="button" onClick={() => open("calendar")}><Icon n="kal" size={16} />Kalender{exam && <span className="val rechts">{EVENT_KIND[exam.kind].label} {relDay(exam.day)}</span>}</button><button type="button" onClick={() => open("plan")}><Icon n="clock" size={16} />Lernplan{planToday > 0 && <span className="val rechts">heute {planToday}</span>}</button><button type="button" onClick={() => setDialog({ kind: "test" })}><Icon n="quiz" size={16} />Test erstellen</button></div>
    <div className="scroll" onKeyDown={onKey}>
      {!q && <div className="faellig">
        <h3>Heute fällig<span>{due.length}</span></h3>
        {due.length ? <>{due.map((c) => <button type="button" data-tree="1" className="row" key={c.id} onClick={() => openNote(c.id)}><Dot c={c} /><span className="name">{c.id}</span><span className="val">{relDay(c.due)}</span></button>)}
          <div className="paarbtn"><button type="button" className="btn klein" onClick={() => open("quiz", "due")}>Wiederholen</button><button type="button" className="btn still klein" onClick={() => open("cards", "due")}>Karten</button></div></> : <p className="muted">Nichts fällig. Du bist auf dem Stand.</p>}
      </div>}
      <h3>Dateien</h3>
      {Object.entries(tree).map(([n, d]) => Dir(n, d, 0))}
      {!Object.keys(tree).length && <p className="muted pad">{q ? `Nichts gefunden zu „${q}“.` : "Noch keine Notizen. Lege ein Thema an oder importiere Material."}</p>}
    </div></>}
  </aside>;
}

/* 6.2 Notiz */
function NoteView({ id }) {
  const { p, dispatch, open, openTutor } = useApp();
  const c = p.concepts[id];
  const [edit, setEdit] = useState(false);
  useEffect(() => {
    const h = (e) => { if (e.detail === id) setEdit((x) => !x); };
    window.addEventListener("lb-edit", h); return () => window.removeEventListener("lb-edit", h);
  }, [id]);
  if (!c) return <Empty />;
  const journal = c.type === "journal";
  const patch = (x) => dispatch({ type: "patchConcept", id, patch: x });
  return <div className="note">
    <div className="notebar"><span className="pfad">{c.folder.replace(/\//g, " / ")}</span>
      <button type="button" className="umschalt" aria-pressed={edit} title="Strg/Cmd + E" onClick={() => setEdit(!edit)}><Icon n={edit ? "read" : "edit"} size={16} />{edit ? "Lesen" : "Bearbeiten"}</button></div>
    <article className="blatt">
      <h1>{c.id}</h1>
      {!journal && <Properties c={c} />}
      {!journal && !edit && <div className="aktionen">
        <button type="button" className="btn" onClick={() => openTutor(id)}>Mit dem Tutor lernen</button>
        <button type="button" className="btn still" onClick={() => open("quiz", "note:" + id)}>Quiz dazu</button>
        <button type="button" className="btn still" onClick={() => open("cards", "note:" + id)}>Karteikarten</button>
      </div>}
      {c.working && <p className="muted" role="status">Neue Aufgaben dazu entstehen gerade.</p>}
      {edit ? <div className="editor">
        {!journal && <div className="felder"><label>Quelle<input value={c.source} onChange={(e) => patch({ source: e.target.value })} /></label>
          <label>Tags, mit Komma getrennt<input defaultValue={c.tags.join(", ")} onBlur={(e) => patch({ tags: e.target.value.split(",").map((x) => x.trim().replace(/^#/, "")).filter(Boolean) })} /></label></div>}
        <label>Notiz in Markdown, [[Name]] verlinkt ein Konzept<textarea value={c.body} rows={Math.max(14, c.body.split("\n").length + 3)} onChange={(e) => patch({ body: e.target.value })} spellCheck={false} /></label>
      </div> : <Markdown body={c.body} flash={flashOf(c, "body")} />}
      {!edit && c.photos?.length > 0 && <section><h2>Fotos</h2><div className="fotos">{c.photos.map((x, i) => <a key={x} href={x} target="_blank" rel="noreferrer"><img src={x} alt={`Foto ${i + 1} zu ${id}`} loading="lazy" /></a>)}</div></section>}
    </article>
  </div>;
}

/* 6.3 Tutor-Chat */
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
      <div className={flash ? "mini flash" : "mini"} key={flash || "x"}><b>{id}</b><Bar c={c} /><span className="tn">{num(c.mastery)}</span></div>
      <div className="chatknopf">
        {chat.msgs.length > 1 && !chat.typing && <button type="button" onClick={() => dispatch({ type: "resetChat", id })}><Icon n="reset" size={15} />Neu beginnen</button>}
      </div>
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

function RightPanel() {
  const { p, tab, openNote, dispatch } = useApp();
  const id = tab?.kind === "note" && p.concepts[tab.ref]?.type === "concept" ? tab.ref : tab?.kind === "session" ? tab.ref || p.last : p.last;
  const c = p.concepts[id];
  if (!c) return <aside className="side right" aria-label="Tutor"><div className="pad"><h3>Tutor</h3><p className="muted">Sobald du ein Konzept öffnest, beginnt hier das Gespräch.</p></div></aside>;
  const back = Object.values(p.concepts).filter((x) => x.id !== c.id && linksOf(x).includes(c.id));
  const link = (x) => <button type="button" className="row" key={x} onClick={() => p.concepts[x] && openNote(x)}>{p.concepts[x] && p.concepts[x].type !== "journal" ? <Dot c={p.concepts[x]} /> : <Icon n="file" size={14} />}<span className="name">{x}</span></button>;
  const quiet = ["quiz", "test", "cards"].includes(tab?.kind);
  return <aside className="side right" aria-label="Tutor und Kontext">
    {quiet ? <div className="pad ruhe"><h3>Tutor</h3><p>{tab.kind === "quiz" ? "Im Quiz hält sich der Tutor zurück. Eine Rückmeldung bekommst du direkt nach jeder Antwort." : tab.kind === "test" ? "Im Test hilft der Tutor nicht. Danach kannst du schwache Konzepte mit ihm üben." : "Bei den Karten hält sich der Tutor zurück. Versuch dich erst selbst zu erinnern."}</p></div>
      : tab?.kind === "session" ? <div className="pad ruhe"><h3>{c.id}</h3><p className="muted">Der Tutor ist gerade in der Lerneinheit. Hier siehst du, wie sich das Konzept verändert.</p><Properties c={c} compact /></div>
      : <Chat id={c.id} key={p.id + c.id} />}
    {!quiet && <div className="kontext">
      <details><summary>Backlinks<span>{back.length}</span></summary>{back.map((x) => link(x.id))}{!back.length && <p className="muted">Noch verweist keine Notiz hierher.</p>}</details>
      <details><summary>Voraussetzungen<span>{c.prereqs.length}</span></summary>{c.prereqs.map(link)}{!c.prereqs.length && <p className="muted">Keine. Du kannst direkt anfangen.</p>}</details>
      <details><summary>Fehlerprotokoll<span>{c.errors.length}</span></summary>{c.errors.map((e, i) => <div className="fehler" key={i}><p>{e.text}</p><small>{relDay(e.when)}</small><button type="button" className="ibtn" aria-label="Eintrag entfernen" title="Eintrag entfernen" onClick={() => dispatch({ type: "patchConcept", id: c.id, patch: { errors: c.errors.filter((_, k) => k !== i) } })}><Icon n="x" size={14} /></button></div>)}{!c.errors.length && <p className="muted">Noch keine Fehler notiert.</p>}</details>
    </div>}
  </aside>;
}

/* 6.4 Graph */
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
  const base = useMemo(() => layoutGraph([...ids], edges), [key]);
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

/* 6.5 Themen-Übersicht und Lernstand */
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

/* 6.6 Quiz, Test und Karteikarten: gemeinsam mit dem Handy, siehe uebungen.jsx */
const { Quiz, TestView, CardsView } = uebungen({ useApp, Bar, Dot, Icon, relDay, num });

/* 6.7 Lerneinheit */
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
    <ol className="schritte">{STEPS.map((x, i) => <li key={x} className={i === at ? "jetzt" : i < at ? "war" : ""} aria-current={i === at ? "step" : undefined}>{x}</li>)}</ol>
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

/* 6.8 Lernplan */
const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
function PlanView({ preset }) {
  const { p, dispatch, open, planGo: go, setDialog } = useApp();
  const plans = p.plans || {};
  const ev = preset?.startsWith("neu:") ? (p.events || []).find((e) => e.id === preset.slice(4)) : null;
  const [cur, setCur] = useState(ev ? Object.values(plans).find((x) => x.eventId === ev.id)?.id : plans[preset] ? preset : Object.values(plans).find((x) => !preset || x.path === preset)?.id);
  const plan = plans[cur];
  const topics = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder))];
  const [edit, setEdit] = useState(!plan);
  const blank = { path: topics[0] || "", cids: [], eventId: null, end: 13, minutes: p.minutes, days: [true, true, true, true, true, false, true] };
  const [f, setF] = useState(() => ev ? { ...blank, path: ev.path, cids: ev.cids, eventId: ev.id, end: Math.max(1, ev.day - 1) } : { ...blank, ...(preset && !plans[preset] ? { path: preset } : {}) });
  if (!topics.length) return <Empty />;
  const nameOf = (x) => (p.events || []).find((e) => e.id === x.eventId)?.title || topicOf(x.path);
  const save = (x) => dispatch({ type: "patchProfile", patch: { plans: { ...plans, [x.id]: x } } });
  if (edit) return <div className="blatt plan"><h1>Lernplan erstellen</h1><form onSubmit={(e) => { e.preventDefault(); const x = makePlan(p, f); save(x); setCur(x.id); setEdit(false); }}>
    <label>Thema<select value={f.path} onChange={(e) => setF({ ...f, path: e.target.value, cids: [] })}>{[...new Set([f.path, ...topics])].map((t) => <option key={t} value={t}>{t.replace(/\//g, " / ")}</option>)}</select></label>
    {f.cids.length > 0 && <p>Nur diese Konzepte: {f.cids.join(", ")}. <button type="button" className="wl" onClick={() => setF({ ...f, cids: [] })}>Ganzes Thema nehmen</button></p>}
    <label>Ziel oder Prüfung am<input type="date" required min={isoDay(1)} max={isoDay(120)} value={isoDay(f.end)} onChange={(e) => e.target.value && setF({ ...f, end: clamp(dayOffset(e.target.value), 1, 120) })} /></label>
    <div><p className="feld">Minuten am Lerntag</p><div className="wahl" role="group" aria-label="Minuten am Lerntag">{[10, 15, 30, 45].map((m) => <button type="button" key={m} aria-pressed={f.minutes === m} onClick={() => setF({ ...f, minutes: m })}>{m}</button>)}</div></div>
    <div><p className="feld">Lerntage</p><div className="wahl" role="group" aria-label="Lerntage">{DAYS.map((d, i) => <button type="button" key={d} aria-pressed={f.days[i]} onClick={() => setF({ ...f, days: f.days.map((x, k) => k === i ? !x : x) })}>{d}</button>)}</div></div>
    <div className="aktionen"><button type="submit" className="btn" disabled={!f.days.some(Boolean) || !scopeOf(p, f).length}>Plan vorschlagen</button>{plan && <button type="button" className="btn still" onClick={() => setEdit(false)}>Abbrechen</button>}</div></form></div>;
  const by = {}; plan.items.forEach((x) => (by[x.day] ||= []).push(x)); const done = plan.items.filter((x) => x.done).length;
  const change = (id, x) => save({ ...plan, items: plan.items.map((y) => y.id === id ? { ...y, ...x } : y).sort((a, b) => a.day - b.day) });
  const nextDay = (d) => { for (let k = d + 1; k <= plan.end; k++) if (plan.days[weekday(k)]) return k; return null; };
  const others = Object.keys(plans);
  return <div className="blatt plan">{others.length > 1 && <div className="wahl" role="group" aria-label="Lernpläne">{others.map((k) => <button type="button" key={k} aria-pressed={k === cur} onClick={() => setCur(k)}>{nameOf(plans[k])}</button>)}</div>}
    <p className="pfad">Lernplan bis {fmtDate(plan.end)}</p><h1>{nameOf(plan)}</h1>
    {plan.items.length > 0 && <div className="qkopf"><span>{done} von {plan.items.length} Schritten erledigt</span><Bar value={done / plan.items.length} /></div>}
    {plan.missing > 0 && <p className="warnung">{plan.missing === 1 ? "Ein Schritt passt" : `${plan.missing} Schritte passen`} nicht mehr vor das Ziel. Plane mehr Minuten, mehr Lerntage oder ein späteres Datum ein.</p>}
    {Object.entries(by).map(([d, xs]) => <section key={d} className={+d === 0 ? "heute" : ""}><h2>{+d === 0 ? "Heute" : `${DAYS[weekday(+d)]}, ${fmtDate(+d).slice(0, 6)}`}<span>{xs.reduce((a, x) => a + x.min, 0)} Min.</span></h2>
      {xs.map((x) => { const nd = x.kind === "test" ? null : nextDay(x.day); return <div className={x.done ? "schritt fertig" : "schritt"} key={x.id}><input type="checkbox" checked={x.done} aria-label="Erledigt" onChange={(e) => change(x.id, { done: e.target.checked })} />
        <button type="button" className="name" onClick={() => go({ ...x, path: plan.path, cids: plan.cids })}>{x.cid || topicOf(plan.path)}<small>{PLAN_KIND[x.kind]}, {x.min} Min.</small></button>{nd !== null && !x.done && <button type="button" className="spaeter" onClick={() => change(x.id, { day: nd })}>Verschieben</button>}</div>; })}</section>)}
    <div className="aktionen"><button type="button" className="btn still" onClick={() => { setF({ ...plan, end: Math.max(1, plan.end) }); setEdit(true); }}>Plan ändern</button><button type="button" className="btn still" onClick={() => { setF({ ...blank, path: topics.find((t) => !Object.values(plans).some((x) => x.path === t)) || topics[0] }); setEdit(true); }}>Weiteren Plan erstellen</button><button type="button" className="btn still" onClick={() => open("calendar")}>Im Kalender ansehen</button><button type="button" className="btn still" onClick={() => setDialog({ kind: "test", path: plan.path })}>Test erstellen</button><button type="button" className="btn still" onClick={() => { const rest = others.find((k) => k !== cur); const n = { ...plans }; delete n[cur]; dispatch({ type: "patchProfile", patch: { plans: n } }); setCur(rest); if (!rest) { setF(blank); setEdit(true); } }}>Plan löschen</button></div></div>;
}

/* 6.9 Kalender: eigene Einträge, dazu die Schritte aus den Lernplänen und fällige Wiederholungen */
const EVENT_KIND = {
  schularbeit: { label: "Schularbeit", color: "var(--rot)", exam: true }, test: { label: "Test", color: "var(--unsicher)", exam: true },
  hausuebung: { label: "Hausübung", color: "var(--sicher)" }, sonstiges: { label: "Sonstiges", color: "var(--neu)" },
};
const isoDay = (o) => { const d = dayDate(o); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dayOffset = (s) => { const [y, m, d] = s.split("-").map(Number); return Math.round((new Date(y, m - 1, d, 12) - dayDate(0)) / 864e5); };
const nextExam = (p) => (p.events || []).filter((e) => EVENT_KIND[e.kind].exam && !e.done && e.day >= 0).sort((a, b) => a.day - b.day)[0];

function CalendarView() {
  const { p, dispatch, open, openNote, setDialog, planGo } = useApp();
  const [month, setMonth] = useState(() => { const d = dayDate(0); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [sel, setSel] = useState(0);
  const grid = useRef(null);
  const events = p.events || [], steps = planSteps(p);
  const first = dayOffset(`${month.y}-${month.m + 1}-1`);
  const count = new Date(month.y, month.m + 1, 0).getDate();
  const from = first - weekday(first);
  const cells = Array.from({ length: Math.ceil((weekday(first) + count) / 7) * 7 }, (_, i) => from + i);
  const show = (d) => { const x = dayDate(d); setMonth({ y: x.getFullYear(), m: x.getMonth() }); setSel(d); };
  const shift = (n) => { const x = new Date(month.y, month.m + n, 1, 12); setMonth({ y: x.getFullYear(), m: x.getMonth() }); setSel(dayOffset(`${x.getFullYear()}-${x.getMonth() + 1}-1`)); };
  const move = (id, day) => dispatch({ type: "event", event: { ...events.find((e) => e.id === id), day } });
  const tick = (id, done) => dispatch({ type: "event", event: { ...events.find((e) => e.id === id), done } });
  const planOf = (e) => Object.values(p.plans || {}).find((x) => x.eventId === e.id);
  const chips = (d) => [
    ...events.filter((e) => e.day === d).map((e) => ({ key: e.id, id: e.id, text: e.title, color: EVENT_KIND[e.kind].color, done: e.done })),
    ...Object.values(p.plans || {}).map((pl) => { const xs = steps.filter((x) => x.pid === pl.id && x.day === d); return xs.length ? { key: pl.id, text: `${topicOf(pl.path)}: ${xs.length === 1 ? "1 Schritt" : xs.length + " Schritte"}`, color: "var(--akzent)", done: xs.every((x) => x.done) } : null; }).filter(Boolean),
  ];
  const onKey = (e) => {
    const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!n) return; e.preventDefault(); show(sel + n); setTimeout(() => grid.current?.querySelector("[tabindex='0']")?.focus(), 0);
  };
  const mine = events.filter((e) => e.day === sel), planned = steps.filter((x) => x.day === sel);
  const due = Object.values(p.concepts).filter((c) => c.type !== "journal" && c.due !== null && (sel === 0 ? c.due <= 0 : c.due === sel));
  const long = dayDate(sel).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
  return <div className="kalender">
    <div className="kalkopf"><h1>{new Date(month.y, month.m, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" })}</h1>
      <button type="button" className="ibtn hoch links" aria-label="Voriger Monat" onClick={() => shift(-1)}><Icon n="chevron" /></button><button type="button" className="btn still" onClick={() => show(0)}>Heute</button><button type="button" className="ibtn" aria-label="Nächster Monat" onClick={() => shift(1)}><Icon n="chevron" /></button>
      <button type="button" className="btn" onClick={() => setDialog({ kind: "event", day: sel })}><Icon n="plus" size={16} />Eintrag</button></div>
    <div className="monat" ref={grid} onKeyDown={onKey}>
      {DAYS.map((d) => <span className="wt" key={d}>{d}</span>)}
      {cells.map((d) => { const xs = chips(d), out = d < first || d >= first + count;
        return <button type="button" key={d} tabIndex={d === sel ? 0 : -1} aria-pressed={d === sel} aria-current={d === 0 ? "date" : undefined} className={`tag-z${out ? " fern" : ""}${d === sel ? " an" : ""}${d === 0 ? " jetzt" : ""}`} aria-label={`${fmtDate(d)}, ${xs.length ? xs.map((x) => x.text).join(", ") : "keine Einträge"}`}
          onClick={() => setSel(d)} onDoubleClick={() => setDialog({ kind: "event", day: d })} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const id = e.dataTransfer.getData("text/plain"); if (events.some((x) => x.id === id)) { e.preventDefault(); move(id, d); setSel(d); } }}>
          <b className="tn">{dayDate(d).getDate()}</b>
          {xs.slice(0, 3).map((x) => <span key={x.key} className={x.done ? "chip fertig" : "chip"} style={{ "--f": x.color }} draggable={!!x.id} onDragStart={(e) => e.dataTransfer.setData("text/plain", x.id)}>{x.text}</span>)}
          {xs.length > 3 && <span className="mehr">+{xs.length - 3}</span>}
        </button>; })}
    </div>
    <section className="tagesliste" aria-live="polite"><h2>{long}<span>{relDay(sel)}</span></h2>
      {mine.map((e) => <div className={e.done ? "schritt fertig" : "schritt"} key={e.id}><input type="checkbox" checked={e.done} aria-label={`${e.title} erledigt`} onChange={(x) => tick(e.id, x.target.checked)} /><i className="punkt" style={{ background: EVENT_KIND[e.kind].color }} />
        <button type="button" className="name" onClick={() => setDialog({ kind: "event", id: e.id })}>{e.title}<small>{[EVENT_KIND[e.kind].label, e.path && topicOf(e.path), e.note].filter(Boolean).join(", ")}</small></button>
        {EVENT_KIND[e.kind].exam && !e.done && e.day > 0 && scopeOf(p, e).length > 0 && <button type="button" className="spaeter" onClick={() => open("plan", planOf(e)?.id || "neu:" + e.id)}>{planOf(e) ? "Lernplan ansehen" : "Lernplan erstellen"}</button>}</div>)}
      {planned.map((x) => <div className={x.done ? "schritt fertig" : "schritt"} key={x.id}><input type="checkbox" checked={x.done} aria-label="Schritt erledigt" onChange={(e) => dispatch({ type: "patchProfile", patch: { plans: { ...p.plans, [x.pid]: { ...p.plans[x.pid], items: p.plans[x.pid].items.map((y) => y.id === x.id ? { ...y, done: e.target.checked } : y) } } } })} /><i className="punkt" style={{ background: "var(--akzent)" }} />
        <button type="button" className="name" onClick={() => planGo(x)}>{x.cid || topicOf(x.path)}<small>{PLAN_KIND[x.kind]}, {x.min} Min., aus dem Lernplan</small></button></div>)}
      {due.length > 0 && <p className="muted">Wiederholung fällig: {due.map((c, i) => <React.Fragment key={c.id}>{i > 0 && ", "}<button type="button" className="wl" onClick={() => openNote(c.id)}>{c.id}</button></React.Fragment>)}</p>}
      {!mine.length && !planned.length && !due.length && <p className="muted">Nichts eingetragen.</p>}
    </section></div>;
}

function Empty() {
  const { setDialog, setPalette } = useApp();
  return <div className="blatt leerseite"><h1>Womit möchtest du anfangen?</h1><p>Lege ein Thema an oder gib dem Tutor Material. Er schlägt dir daraus Konzepte vor.</p>
    <div className="aktionen"><button type="button" className="btn" onClick={() => setDialog({ kind: "topic" })}>Neues Thema planen</button><button type="button" className="btn still" onClick={() => setDialog({ kind: "import" })}>Material importieren</button><button type="button" className="btn still" onClick={() => setPalette(true)}>Befehle anzeigen</button></div></div>;
}

/* ───────────────────────── 7 Dialoge ───────────────────────── */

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

/** Material lesen: Fotos oder Text. Der Server liest, die Vorschläge lassen sich vor dem Anlegen ändern. */
function ImportDialog({ onClose }) {
  const { p, dispatch, store } = useApp();
  const topics = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder))];
  const [kind, setKind] = useState("foto"), [photos, setPhotos] = useState([]), [text, setText] = useState(""), [name, setName] = useState(""), [hint, setHint] = useState("");
  const [step, setStep] = useState("quelle"), [msg, setMsg] = useState(""), [result, setResult] = useState(null);
  const [items, setItems] = useState([]), [folder, setFolder] = useState(""), [made, setMade] = useState([]);
  const gone = useRef(false), unused = useRef(null); // unused: gelesenes Material, zu dem noch nichts angelegt ist
  const drop = () => { if (unused.current) store.deleteSource(unused.current).catch(() => {}); unused.current = null; };
  useEffect(() => { gone.current = false; return () => { gone.current = true; drop(); }; }, []);
  const add = async (files) => { setMsg("");
    const list = [...files], room = 8 - photos.length; if (list.length > room) setMsg("Höchstens acht Fotos auf einmal.");
    try { const x = await Promise.all(list.slice(0, room).map(async (f) => ({ id: uid(), data: await shrink(f) }))); setPhotos((o) => [...o, ...x].slice(0, 8)); } catch (e) { setMsg(e.message); } };
  const ready = kind === "foto" ? photos.length > 0 : text.trim().length > 0;
  const read = async () => { setStep("liest"); setMsg("");
    try {
      const r = await store.readSource({ images: kind === "foto" ? photos.map((x) => x.data) : [], text: kind === "text" ? text : "", name: name.trim(), hint: hint.trim() }, () => gone.current);
      unused.current = r.id; if (gone.current) return drop();
      setResult(r); setItems(r.proposals.map((x) => ({ id: uid(), name: x.title, note: x.note, unsure: x.unsure, page: x.page, on: true }))); setFolder(r.path || hint.trim() || "Eingang"); setStep("vorschlag");
    } catch (e) { if (!gone.current) { setMsg(e.message); setStep("quelle"); } } };
  const ok = validItems(items, p);
  const create = () => { const f = cleanFolder(folder); unused.current = null;
    dispatch({ type: "addConcepts", items: ok.map((x) => { const c = newConcept(x.name.trim(), f, result.name, { sourceId: result.id, pages: kind === "foto" ? [x.page ?? 0] : [] }); return { ...c, body: `${c.body}\n## Aus dem Material\n${x.note}\n` }; }) });
    setFolder(f); setMade(ok.map((x) => x.name.trim())); setStep("fertig"); };
  return <Modal title="Material importieren" onClose={onClose}>
    {msg && <p className="warnung" role="alert">{msg}</p>}
    {step === "quelle" && !p.ai && <><p>Material liest die KI, und sie ist gerade nicht verbunden. Du kannst Konzepte inzwischen von Hand anlegen.</p><button type="button" className="btn" onClick={onClose}>Schließen</button></>}
    {step === "quelle" && p.ai && <form onSubmit={(e) => { e.preventDefault(); if (ready) read(); }} onPaste={(e) => { const f = [...e.clipboardData.files].filter((x) => x.type.startsWith("image/")); if (f.length) { e.preventDefault(); setKind("foto"); add(f); } }}>
      <div className="wahl" role="group" aria-label="Art des Materials">{[["foto", "Fotos"], ["text", "Text"]].map(([k, l]) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>
      {kind === "foto" ? <><label>Fotos vom Schulstoff, höchstens acht<input type="file" accept="image/*" multiple onChange={(e) => { add(e.target.files); e.target.value = ""; }} /></label>
        {photos.length > 0 && <div className="fotos">{photos.map((x, i) => <div key={x.id}><img src={"data:image/jpeg;base64," + x.data} alt={`Foto ${i + 1}`} /><button type="button" className="ibtn" aria-label={`Foto ${i + 1} entfernen`} onClick={() => setPhotos(photos.filter((y) => y.id !== x.id))}><Icon n="x" size={16} /></button></div>)}</div>}</>
        : <label>Text einfügen<textarea rows={7} maxLength={40000} value={text} onChange={(e) => setText(e.target.value)} /></label>}
      <div className="felder"><label>Fach oder Thema<input list="fach-import" value={hint} placeholder="Biologie" maxLength={200} onChange={(e) => setHint(e.target.value)} /><datalist id="fach-import">{topics.map((t) => <option key={t} value={t} />)}</datalist></label>
        <label>Quelle<input value={name} placeholder="Biologiebuch, Kapitel 4" maxLength={300} onChange={(e) => setName(e.target.value)} /></label></div>
      <p className="hinweis">Das Material geht an die KI, die mit deinem Server verbunden ist.</p>
      <div className="aktionen"><button type="submit" className="btn" disabled={!ready}>Konzepte vorschlagen</button></div></form>}
    {step === "liest" && <p className="liest" role="status">Die KI liest dein Material und sucht die wichtigsten Konzepte. Das kann eine Minute dauern.<span className="lauf" /></p>}
    {step === "vorschlag" && <>{result.pages.filter((x) => x.problem).map((x) => <p className="warnung" key={x.page}>Foto {x.page + 1}: {x.problem}</p>)}
      {items.length ? <><p>Diese Konzepte schlage ich vor. Benenne sie um oder nimm den Haken weg.</p><Proposals {...{ items, setItems, folder, setFolder }} />
        <div className="aktionen"><button type="button" className="btn" data-autofocus disabled={!ok.length} onClick={create}>{ok.length === 1 ? "1 Konzept anlegen" : `${ok.length} Konzepte anlegen`}</button><button type="button" className="btn still" onClick={() => { drop(); setStep("quelle"); }}>Zurück</button></div></>
        : <><p>Darin habe ich kein Konzept gefunden. Versuch es mit einem schärferen Foto oder mehr Text.</p><button type="button" className="btn" onClick={() => { drop(); setStep("quelle"); }}>Zurück</button></>}</>}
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

function EventDialog({ id, day, onClose }) {
  const { p, dispatch, open } = useApp();
  const old = (p.events || []).find((e) => e.id === id);
  const topics = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder))];
  const [f, setF] = useState(old || { id: uid(), title: "", kind: "schularbeit", day: day ?? 0, path: "", cids: [], note: "", done: false });
  const [plan, setPlan] = useState(false);
  const exam = EVENT_KIND[f.kind].exam, canPlan = exam && f.day > 0 && scopeOf(p, f).length > 0 && !Object.values(p.plans || {}).some((x) => x.eventId === f.id);
  const title = f.title.trim() || (f.path ? `${EVENT_KIND[f.kind].label} ${topicOf(f.path)}` : "");
  const cs = Object.values(p.concepts).filter((c) => f.path && inFolder(c, f.path));
  return <Modal title={old ? "Eintrag bearbeiten" : "Neuer Eintrag"} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!title) return; const n = { ...f, title, path: f.path.trim() };
    dispatch({ type: "event", event: n }); onClose(); if (plan && canPlan) open("plan", "neu:" + f.id); }}>
    <div className="wahl" role="group" aria-label="Art">{Object.entries(EVENT_KIND).map(([k, v]) => <button type="button" key={k} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{v.label}</button>)}</div>
    <label>Titel<input data-autofocus value={f.title} placeholder={title || "Schularbeit Mathematik"} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
    <div className="felder"><label>Datum<input type="date" required value={isoDay(f.day)} onChange={(e) => e.target.value && setF({ ...f, day: dayOffset(e.target.value) })} /></label>
      <label>Fach oder Thema<input list="themen" value={f.path} placeholder="Geschichte" onChange={(e) => setF({ ...f, path: e.target.value, cids: [] })} /><datalist id="themen">{[...new Set(topics.flatMap((t) => [t, t.split("/")[0]]))].map((t) => <option key={t} value={t} />)}</datalist></label></div>
    {cs.length > 0 && <div><p className="feld">Was kommt vor?</p><div className="wahl" role="group" aria-label="Konzepte">{cs.map((c) => <button type="button" key={c.id} aria-pressed={f.cids.includes(c.id)} onClick={() => setF({ ...f, cids: f.cids.includes(c.id) ? f.cids.filter((x) => x !== c.id) : [...f.cids, c.id] })}>{c.id}</button>)}</div></div>}
    <label>Notiz<input value={f.note} placeholder="Buch Seite 40 bis 46" onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
    {canPlan && <label className="haken"><input type="checkbox" checked={plan} onChange={(e) => setPlan(e.target.checked)} />Danach einen Lernplan bis zum Tag davor erstellen</label>}
    <div className="aktionen"><button type="submit" className="btn" disabled={!title}>Speichern</button>{old && <button type="button" className="btn still" onClick={() => { dispatch({ type: "delEvent", id: f.id }); onClose(); }}>Löschen</button>}</div></form></Modal>;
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

function Palette({ commands, onClose }) {
  const [q, setQ] = useState(""); const [i, setI] = useState(0); const list = useRef(null);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = commands.filter((c) => words.every((w) => (c.label + " " + (c.alt || "")).toLowerCase().includes(w)));
  useEffect(() => { list.current?.children[i]?.scrollIntoView({ block: "nearest" }); }, [i]);
  const run = (c) => { onClose(); setTimeout(c.run, 0); };
  return <Modal title="Befehlspalette" onClose={onClose} className="palette" bare>
    <input data-autofocus role="combobox" aria-expanded="true" aria-controls="befehle" aria-activedescendant={hits[i] ? "befehl-" + i : undefined} aria-label="Befehl oder Notiz suchen" placeholder="Befehl oder Notiz" value={q} onChange={(e) => { setQ(e.target.value); setI(0); }}
      onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setI(Math.min(i + 1, hits.length - 1)); } if (e.key === "ArrowUp") { e.preventDefault(); setI(Math.max(i - 1, 0)); } if (e.key === "Enter" && hits[i]) { e.preventDefault(); run(hits[i]); } }} />
    <ul id="befehle" role="listbox" ref={list}>{hits.map((c, k) => <li key={c.label} id={"befehl-" + k} role="option" aria-selected={k === i} onMouseMove={() => k !== i && setI(k)} onClick={() => run(c)}><Icon n={c.icon} size={16} /><span>{c.label}</span>{c.key && <kbd>{c.key}</kbd>}</li>)}{!hits.length && <li className="muted">Kein Befehl passt zu „{q}“.</li>}</ul>
  </Modal>;
}

/* ───────────────────────── 8 App ───────────────────────── */

const tabTitle = (t) => t.kind === "note" ? t.ref : t.kind === "graph" ? "Graph" : t.kind === "topic" ? (t.ref ? topicOf(t.ref) : "Lernstand")
  : t.kind === "session" ? "Lerneinheit" : t.ref === "due" ? (t.kind === "cards" ? "Karten: fällig" : "Wiederholung") : t.kind === "test" ? `Test: ${topicOf(t.ref.split("|")[1]) || "Alle Themen"}` : t.kind === "plan" ? "Lernplan" : t.kind === "calendar" ? "Kalender"
  : `${t.kind === "cards" ? "Karten" : "Quiz"}: ${topicOf(t.ref.replace(/^(note|topic):/, ""))}`;
const TAB_ICON = { note: "file", graph: "graph", topic: "list", session: "book", quiz: "quiz", test: "quiz", cards: "cards", plan: "clock", calendar: "kal" };

function Pane({ index }) {
  const { p, dispatch } = useApp();
  const pane = p.panes[index];
  const strip = useRef(null);
  useEffect(() => { strip.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [pane.active, p.panes.length]);
  const onKey = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const k = pane.tabs.findIndex((t) => t.id === pane.active); const t = pane.tabs[k + (e.key === "ArrowRight" ? 1 : -1)];
    if (t) { dispatch({ type: "activate", pane: index, id: t.id }); setTimeout(() => strip.current?.querySelector("[aria-selected=true]")?.focus(), 0); }
  };
  return <section className={p.panes.length > 1 && p.focus === index ? "pane fokus" : "pane"} onPointerDownCapture={() => dispatch({ type: "focusPane", pane: index })}>
    <div className="tabs" role="tablist" aria-label="Offene Tabs" ref={strip} onKeyDown={onKey}>
      {pane.tabs.map((t) => <div key={t.id} className={t.id === pane.active ? "tab on" : "tab"} onAuxClick={(e) => e.button === 1 && dispatch({ type: "close", pane: index, id: t.id })}>
        <button type="button" role="tab" aria-selected={t.id === pane.active} tabIndex={t.id === pane.active ? 0 : -1} onClick={() => dispatch({ type: "activate", pane: index, id: t.id })}><Icon n={TAB_ICON[t.kind]} size={15} /><span>{tabTitle(t)}</span></button>
        <button type="button" className="zu" aria-label={`${tabTitle(t)} schließen`} onClick={() => dispatch({ type: "close", pane: index, id: t.id })}><Icon n="x" size={14} /></button></div>)}
    </div>
    {/* Alle Tabs bleiben eingehängt, damit Quiz und Lerneinheit ihren Stand behalten. */}
    {pane.tabs.map((t) => <div className="inhalt" role="tabpanel" aria-label={tabTitle(t)} key={p.id + t.id} hidden={t.id !== pane.active}>
      {t.kind === "note" ? <NoteView id={t.ref} /> : t.kind === "graph" ? <GraphView /> : t.kind === "topic" ? <TopicView path={t.ref} /> : t.kind === "session" ? <Session target={t.ref} tabId={t.id} /> : t.kind === "test" ? <TestView id={t.ref} /> : t.kind === "cards" ? <CardsView refId={t.ref} /> : t.kind === "plan" ? <PlanView key={t.ref} preset={t.ref} /> : t.kind === "calendar" ? <CalendarView /> : <Quiz refId={t.ref} />}
    </div>)}
    {!pane.tabs.length && <div className="inhalt"><Empty /></div>}
  </section>;
}

/** `start` kommt aus load(). `onError` zeigt eine Meldung, `onLogout` meldet ab. */
export default function Desktop({ start, onError, onLogout }) {
  const [s, dispatch, store] = useServer(reducer, start, onError);
  const [dialog, setDialog] = useState(null);
  const [palette, setPalette] = useState(false);
  const [side, setSide] = useState("dateien");
  const [left, setLeft] = useState(() => window.innerWidth >= 1100);
  const [right, setRight] = useState(() => window.innerWidth >= 700);
  const p = s.profiles[s.active];
  applyRules(p);
  const due = Object.values(p.concepts).filter(isDue).sort((a, b) => a.due - b.due);
  const fresh = Object.values(p.concepts).filter((c) => c.type !== "journal" && c.last_seen === null);
  const pane = p.panes[p.focus];
  const tab = pane.tabs.find((t) => t.id === pane.active) || null;

  useEffect(() => {
    const a = window.matchMedia("(min-width:1100px)"), b = window.matchMedia("(min-width:700px)");
    const f = () => { setLeft(a.matches); setRight(b.matches); };
    a.addEventListener("change", f); b.addEventListener("change", f);
    return () => { a.removeEventListener("change", f); b.removeEventListener("change", f); };
  }, []);

  const drawer = () => { if (window.innerWidth < 1100) setLeft(false); if (window.innerWidth < 700) setRight(false); };
  const open = (kind, ref = "") => { drawer(); dispatch({ type: "open", tab: { id: `${kind}:${ref}`, kind, ref } }); };
  const openNote = (id) => open("note", id);
  const openTutor = (id) => { if (p.chats[id]?.phase === "fertig") dispatch({ type: "resetChat", id }); openNote(id); setRight(true); setTimeout(() => document.querySelector(".side.right .eingabe textarea")?.focus({ preventScroll: true }), 60); };
  const startSession = (id) => {
    const cs = Object.values(p.concepts).filter((c) => c.type !== "journal");
    const target = id || fresh[0]?.id || [...cs].sort((a, b) => a.mastery - b.mastery)[0]?.id;
    if (target) open("session", target); else setDialog({ kind: "topic" });
  };
  const createTest = (cfg) => { const id = `${uid()}|${cfg.path}`; dispatch({ type: "patchProfile", patch: { tests: { ...p.tests, [id]: cfg } } }); open("test", id); };
  // Schritt aus einem Lernplan öffnen
  const planGo = (x) => { const path = x.path || p.concepts[x.cid]?.folder; if (x.kind === "lernen") openTutor(x.cid); else if (x.kind === "karten") open("cards", "note:" + x.cid); else if (x.kind === "quiz") open("quiz", "note:" + x.cid); else createTest({ path, cids: x.cids, types: Object.keys(TYPES), n: 8, min: 10, feedback: "ende" }); };
  // Ziel aus einem Vorschlag des Assistenten öffnen
  const openTarget = (x) => {
    const c = Object.values(p.concepts).find((y) => y.sid === x.cid), ref = c ? "note:" + c.id : "topic:" + x.path;
    if (x.target === "quiz") open("quiz", ref); else if (x.target === "karten") open("cards", ref);
    else if (x.target === "test") createTest({ path: x.path || c?.folder || "", cids: c ? [c.id] : [], types: Object.keys(TYPES), n: x.n, min: x.minutes, feedback: "ende" });
    else if (x.target === "tutor" && c) openTutor(c.id); else if (x.target === "notiz" && c) openNote(c.id);
    else if (x.target === "kalender") open("calendar"); else if (x.target === "lernplan") open("plan"); else if (x.target === "import") setDialog({ kind: "import" });
  };
  const topics = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder))];
  const toggleTheme = () => dispatch({ type: "set", patch: { theme: s.theme === "dark" ? "light" : "dark" } });
  const editNote = () => tab?.kind === "note" && window.dispatchEvent(new CustomEvent("lb-edit", { detail: tab.ref }));
  const commands = [
    { label: "Lernen: Lerneinheit starten", icon: "book", run: () => startSession() },
    { label: "Wiederholen: heute fällige Konzepte", icon: "clock", run: () => open("quiz", "due") },
    ...topics.map((t) => ({ label: `Quiz zu ${topicOf(t)}`, icon: "quiz", run: () => open("quiz", "topic:" + t) })),
    ...topics.map((t) => ({ label: `Karteikarten zu ${topicOf(t)}`, icon: "cards", run: () => open("cards", "topic:" + t) })),
    { label: "Test erstellen", alt: "prüfung lückentext multiple choice", icon: "quiz", run: () => setDialog({ kind: "test" }) },
    { label: "Assistent fragen", alt: "chat aufgaben anlegen", icon: "chat", run: () => { setLeft(true); setSide("chat"); setTimeout(() => document.querySelector(".assistent textarea")?.focus(), 60); } },
    { label: "Kalender öffnen", alt: "termine schularbeit", icon: "kal", run: () => open("calendar") },
    { label: "Schularbeit oder Termin eintragen", alt: "kalender hausübung test", icon: "plus", run: () => setDialog({ kind: "event" }) },
    { label: "Lernplan öffnen", alt: "lernplan erstellen prüfung termin", icon: "clock", run: () => open("plan") },
    { label: "Status: Lernstand anzeigen", icon: "list", run: () => open("topic", "") },
    { label: "Material importieren", icon: "import", run: () => setDialog({ kind: "import" }) },
    { label: "Neues Thema planen", icon: "plus", run: () => setDialog({ kind: "topic" }) },
    { label: "Graph öffnen", icon: "graph", run: () => open("graph") },
    { label: "Lesen und Bearbeiten wechseln", icon: "edit", key: "Strg E", run: editNote },
    { label: p.panes.length > 1 ? "Geteilte Ansicht schließen" : "Ansicht teilen", alt: "split view", icon: "split", key: "Strg #", run: () => dispatch({ type: "split" }) },
    { label: s.theme === "dark" ? "Helles Design" : "Dunkles Design", alt: "theme light dark", icon: s.theme === "dark" ? "sun" : "moon", run: toggleTheme },
    ...Object.values(s.profiles).filter((x) => x.id !== p.id).map((x) => ({ label: `Profil wechseln: ${x.name}`, icon: "right", run: () => dispatch({ type: "profile", id: x.id }) })),
    { label: "Einführung für ein neues Profil", alt: "onboarding", icon: "plus", run: () => setDialog({ kind: "onboarding", fresh: true }) },
    { label: "Lernregeln einstellen", alt: "mastery schwellen punkte einstellungen", icon: "list", run: () => setDialog({ kind: "rules" }) },
    { label: "Abmelden", icon: "x", run: onLogout },
    ...Object.values(p.concepts).map((c) => ({ label: `${c.id}.md`, alt: c.folder, icon: "file", run: () => openNote(c.id) })),
  ];

  const keys = useRef(null);
  keys.current = (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "p") { e.preventDefault(); if (!dialog) setPalette((x) => !x); }
      else if (dialog || palette) return;
      else if (k === "e") { e.preventDefault(); editNote(); }
      else if (k === "#" || k === "\\") { e.preventDefault(); dispatch({ type: "split" }); }
    } else if (e.key === "Escape" && !dialog && !palette) drawer();
  };
  useEffect(() => { const f = (e) => keys.current(e); window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []);

  const app = { s, p, store, dispatch, due, tab, open, openNote, openTutor, startSession, createTest, planGo, openTarget, onLogout, side, setSide, setDialog, setPalette,
    askCreate: (name) => setDialog({ kind: "create", name }),
    close: (id) => { const k = p.panes.findIndex((x) => x.tabs.some((t) => t.id === (id || pane.active))); if (k >= 0) dispatch({ type: "close", pane: k, id: id || pane.active }); } };
  const endDialog = () => setDialog(null);

  return <Ctx.Provider value={app}><style>{CSS}</style>
    <div className="lb" data-lb-theme={s.theme} data-niveau={p.level}>
      <header className="kopf">
        <IconBtn n="left" label="Dateibaum ein- und ausblenden" aria-pressed={left} onClick={() => { setLeft(!left); if (window.innerWidth < 700) setRight(false); }} />
        <strong>Lernbegleiter</strong>
        <button type="button" className="palbtn" onClick={() => setPalette(true)}><Icon n="cmd" size={16} /><span>Befehle</span><kbd>Strg P</kbd></button>
        <button type="button" className="lernen" onClick={() => startSession()}><Icon n="book" size={16} /><span>Lernen</span></button>
        <IconBtn n="graph" label="Graph öffnen" onClick={() => open("graph")} />
        <IconBtn n="split" label={p.panes.length > 1 ? "Geteilte Ansicht schließen" : "Ansicht teilen"} aria-pressed={p.panes.length > 1} onClick={() => dispatch({ type: "split" })} />
        <IconBtn n={s.theme === "dark" ? "sun" : "moon"} label={s.theme === "dark" ? "Helles Design" : "Dunkles Design"} onClick={toggleTheme} />
        <button type="button" className="ibtn tutorbtn" aria-pressed={right} title="Tutor ein- und ausblenden" onClick={() => { setRight(!right); if (window.innerWidth < 1100) setLeft(false); }}><Icon n="right" /><span>Tutor</span></button>
      </header>
      <main className="koerper">
        {left && <><div className="decke links" onClick={() => setLeft(false)} /><Sidebar key={p.id} /></>}
        <div className={p.panes.length > 1 ? "mitte geteilt" : "mitte"}>{p.panes.map((_, i) => <Pane index={i} key={p.id + i} />)}</div>
        {right && <><div className="decke rechts" onClick={() => setRight(false)} /><RightPanel /></>}
      </main>
      <footer className="fuss"><button type="button" onClick={() => open("quiz", "due")}>{due.length} fällig</button><span aria-hidden="true">·</span><button type="button" onClick={() => fresh.length ? openNote(fresh[0].id) : open("topic", "")}>{fresh.length} neu heute</button><span aria-hidden="true">·</span><span title={p.ranking.map((r, i) => `${i + 1}. ${r.name}: ${r.current} (Rekord ${r.best}${r.joker ? "" : ", Joker verbraucht"})`).join("\n")}>Streak {p.streak} {p.streak === 1 ? "Tag" : "Tage"} · Rekord {p.streakInfo.best}{p.ranking.length > 1 && ` · Platz ${p.ranking.findIndex((r) => r.id === p.id) + 1} von ${p.ranking.length}`}</span><span className="rechts">{p.ai ? "" : "KI nicht verbunden"}</span><span>{p.name}</span></footer>
      {palette && <Palette commands={commands} onClose={() => setPalette(false)} />}
      {dialog?.kind === "import" && <ImportDialog onClose={endDialog} />}
      {dialog?.kind === "topic" && <TopicDialog onClose={endDialog} />}
      {dialog?.kind === "create" && <CreateDialog name={dialog.name} onClose={endDialog} />}
      {dialog?.kind === "event" && <EventDialog id={dialog.id} day={dialog.day} onClose={endDialog} />}
      {dialog?.kind === "test" && <TestDialog path={dialog.path} onClose={endDialog} />}
      {dialog?.kind === "rules" && <RulesDialog onClose={endDialog} />}
      {dialog?.kind === "onboarding" && <Onboarding fresh={dialog.fresh} onClose={endDialog} />}
    </div></Ctx.Provider>;
}

/* ───────────────────────── 9 CSS ───────────────────────── */

const CSS = `
.lb{--bg:#1e1e1e;--seite:#262626;--leiste:#303030;--feld:#1a1a1a;--linie:#3b3b3b;--hover:#333;--text:#dcdcdc;--stark:#f2f2f2;--leise:#a3a3a3;--akzent:#a68af9;--knopf:#7a5cf0;--aufknopf:#fff;--blitz:#a68af94d;--neu:#8f8f8f;--unsicher:#e9973f;--sicher:#5fa8f5;--gemeistert:#4cc97a;--rot:#f27d8c;--schatten:0 12px 40px #0009;
 --fs:16px;position:fixed;inset:0;display:flex;flex-direction:column;background:var(--bg);color:var(--text);color-scheme:dark;font:15px/1.5 "Inter Variable",Inter,ui-sans-serif,system-ui,"Segoe UI",sans-serif}
.lb[data-lb-theme=light]{--bg:#fff;--seite:#f5f5f5;--leiste:#e9e9e9;--feld:#fff;--linie:#d6d6d6;--hover:#e4e4e4;--text:#2a2a2a;--stark:#111;--leise:#646464;--akzent:#6a48d7;--knopf:#6a48d7;--blitz:#6a48d733;--neu:#808080;--unsicher:#c06a10;--sicher:#2272c9;--gemeistert:#1f8a4c;--rot:#c23a50;--schatten:0 12px 40px #0003;color-scheme:light}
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

.lb .kopf{display:flex;align-items:center;gap:4px;height:44px;flex:none;padding:0 8px;background:var(--leiste);border-bottom:1px solid var(--linie)}
.lb .kopf strong{color:var(--stark);font-weight:600;margin:0 auto 0 6px;white-space:nowrap}
.lb .kopf button{display:flex;align-items:center;gap:7px;height:34px;border-radius:6px;padding:0 9px}
.lb .ibtn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border-radius:6px;color:var(--leise);min-width:32px;min-height:32px;padding:0 7px}
.lb .ibtn[aria-pressed=true]{color:var(--stark)}
.lb .palbtn{border:1px solid var(--linie)!important;background:var(--bg)!important;margin-right:6px}
.lb button:not(:disabled):hover{color:var(--stark)}
.lb .kopf button:hover,.lb .ibtn:hover{background:var(--hover)}
.lb .koerper{flex:1;display:flex;min-height:0;position:relative}
.lb .decke{display:none}
.lb .side{display:flex;flex-direction:column;background:var(--seite);flex:none;min-height:0}
.lb .left{width:272px;border-right:1px solid var(--linie)}
.lb .right{width:372px;border-left:1px solid var(--linie)}
.lb h3{font-size:14px;font-weight:600;color:var(--leise);display:flex;gap:8px}
.lb .fuss{display:flex;gap:7px;align-items:center;height:30px;flex:none;padding:0 12px;background:var(--leiste);border-top:1px solid var(--linie);font-size:13px;color:var(--leise);white-space:nowrap}

.lb .profil{position:relative;padding:8px 8px 4px}
.lb .pbtn{display:flex;align-items:center;gap:10px;width:100%;padding:6px;border-radius:6px}
.lb .pbtn:hover{background:var(--hover)}.lb .pbtn .ico{margin-left:auto;transform:rotate(90deg)}
.lb .pbtn b,.lb .pbtn small{display:block;line-height:1.3}.lb .pbtn b{color:var(--stark);font-weight:600}
.lb small{font-size:13px;color:var(--leise)}
.lb .ava{display:grid;place-items:center;width:30px;height:30px;flex:none;border-radius:50%;background:var(--knopf);color:var(--aufknopf);font-weight:600}
.lb .fang{position:fixed;inset:0;z-index:20}
.lb .menu{position:absolute;z-index:21;left:8px;right:8px;top:100%;background:var(--leiste);border:1px solid var(--linie);border-radius:8px;box-shadow:var(--schatten);padding:5px}
.lb .menu button{display:flex;align-items:center;gap:10px;width:100%;padding:8px;border-radius:5px}.lb .menu button:hover{background:var(--hover)}.lb .menu .ico:last-child:not(:first-child){margin-left:auto}
.lb hr{border:0;border-top:1px solid var(--linie);margin:5px 0}
.lb .suche{position:relative;display:block;padding:4px 12px}.lb .suche .ico{position:absolute;left:21px;top:15px;color:var(--leise)}.lb .suche input{padding:6px 8px 6px 32px;font-size:15px}
.lb .zwei{padding:4px 8px 8px;display:grid}
.lb .zwei button{display:flex;gap:9px;align-items:center;padding:6px 8px;border-radius:6px;color:var(--leise)}.lb .zwei button:hover{background:var(--hover)}
.lb .side .scroll{overflow-y:auto;flex:1;padding:0 8px 16px}
.lb .side .scroll>h3{padding:14px 6px 4px}
.lb .faellig{background:var(--bg);border-radius:8px;padding:10px 6px}
.lb .faellig h3{padding:0 6px 4px;color:var(--stark)}.lb h3 span,.lb summary span{margin-left:auto;color:var(--leise);font-weight:400}
.lb .faellig p{padding:0 6px}
.lb .row{display:flex;align-items:center;gap:8px;width:100%;padding:4px 8px;min-height:30px;border-radius:5px}
.lb .row:hover{background:var(--hover)}.lb .row.on{background:var(--hover);color:var(--stark)}
.lb .row .name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0}.lb .row .name i{color:var(--leise);font-style:normal;opacity:.75}
.lb .row .val{font-size:13px;color:var(--leise)}
.lb .dir{gap:2px}.lb .tw{display:flex;padding:3px!important;color:var(--leise)!important}.lb .tw.auf .ico{transform:rotate(90deg)}
.lb .dot{display:inline-block;flex:none;border-radius:50%;border:2px solid}
.lb .bar{display:inline-block;height:6px;border-radius:3px;background:var(--linie);overflow:hidden;flex:1;min-width:36px;max-width:140px}
.lb .bar i{display:block;height:100%;border-radius:3px;transition:width .6s}
.lb .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:var(--knopf);color:var(--aufknopf)!important;font-weight:500;border-radius:6px;padding:8px 14px;min-height:38px;text-align:center}
.lb .btn:not(:disabled):hover{filter:brightness(1.12)}
.lb .btn.still{background:var(--leiste);color:var(--text)!important;border:1px solid var(--linie)}
.lb .btn.klein{margin:8px 6px 0;min-height:32px;padding:4px 12px}
.lb .aktionen{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:16px}

.lb .mitte{flex:1;display:flex;min-height:0}.lb .pane{flex:1;display:flex;flex-direction:column;min-height:0}
.lb .pane+.pane{border-left:1px solid var(--linie)}
.lb .tabs{display:flex;flex:none;background:var(--leiste);overflow-x:auto;scrollbar-width:none;height:38px;padding:5px 6px 0;gap:2px}
.lb .tab{display:flex;align-items:center;border-radius:7px 7px 0 0;flex:0 1 auto;min-width:92px;max-width:210px;color:var(--leise)}
.lb .tab.on{background:var(--bg);color:var(--stark)}.lb .geteilt .pane:not(.fokus) .tab.on{color:var(--leise)}
.lb .tab [role=tab]{display:flex;align-items:center;gap:7px;padding:5px 4px 5px 10px;flex:1;height:100%}.lb .tab [role=tab] span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lb .zu{display:flex;padding:5px;border-radius:4px;margin-right:4px}.lb .zu:hover{background:var(--hover)}
.lb .inhalt{flex:1;min-height:0;overflow-y:auto}.lb .inhalt[hidden]{display:none}
.lb .notebar{display:flex;align-items:center;gap:12px;justify-content:space-between;padding:8px 16px 0;color:var(--leise)}
.lb .pfad{color:var(--leise);font-size:14px}
.lb .umschalt{display:flex;align-items:center;gap:7px;padding:4px 9px;border-radius:6px;flex:none}.lb .umschalt:hover{background:var(--hover)}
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
.lb .embed{height:calc(100% - 45px);max-width:740px;margin:0 auto}
.lb .kontext{border-top:1px solid var(--linie);overflow-y:auto;flex:0 1 auto;max-height:38%}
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
.lb .schritte li{white-space:nowrap;line-height:44px;flex:none;border-bottom:2px solid transparent}.lb .schritte .jetzt{color:var(--stark);border-color:var(--akzent);font-weight:500}.lb .schritte .war{color:var(--gemeistert)}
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
.lb .paarbtn{display:flex;gap:6px;padding:8px 6px 0}.lb .paarbtn .btn{margin:0}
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
.lb .kalender{padding:16px 20px 40px;max-width:1080px;margin:0 auto}
.lb .kalkopf{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:12px}.lb .kalkopf h1{font-size:25px;font-weight:650;color:var(--stark);margin-right:auto}.lb .hoch.links .ico{transform:rotate(180deg)}.lb .kalkopf .btn{min-height:34px;padding:5px 12px}
.lb .monat{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:1px;background:var(--linie);border:1px solid var(--linie);border-radius:8px;overflow:hidden}
.lb .wt{background:var(--seite);color:var(--leise);font-size:14px;text-align:center;padding:4px}
.lb .tag-z{display:flex!important;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:3px;min-height:88px;padding:5px!important;background:var(--bg)!important;overflow:hidden}.lb .tag-z:hover{background:var(--seite)!important}.lb .tag-z.fern b,.lb .tag-z.fern .chip{opacity:.5}
.lb .tag-z b{font-weight:500;font-size:14px;width:25px;height:25px;line-height:25px;text-align:center;border-radius:50%}.lb .tag-z.jetzt b{background:var(--knopf);color:var(--aufknopf)}.lb .tag-z.an{box-shadow:inset 0 0 0 2px var(--akzent)}.lb .tag-z:focus-visible{outline-offset:-4px}
.lb .chip{display:block;font-size:13px;line-height:1.35;padding:1px 6px;border-radius:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--stark);background:color-mix(in srgb,var(--f) 30%,var(--bg))}.lb .chip[draggable=true]{cursor:grab}.lb .chip.fertig{opacity:.55;text-decoration:line-through}.lb .mehr{font-size:13px;color:var(--leise);padding-left:6px}
.lb .tagesliste{margin-top:20px;font-size:var(--fs)}.lb .tagesliste h2{font-size:18px;font-weight:600;color:var(--stark);display:flex;gap:10px;align-items:baseline;margin-bottom:6px}.lb .tagesliste h2 span{font-size:14px;font-weight:400;color:var(--leise)}.lb .punkt{width:10px;height:10px;border-radius:50%;flex:none}
.lb .regler span{display:flex;justify-content:space-between;color:var(--text)}.lb .regler b{color:var(--stark)}.lb .regler input[type=range]{padding:0;border:0;background:none;height:28px;margin:0;accent-color:var(--knopf);display:block}
.lb .lauf{display:block;height:4px;border-radius:2px;margin-top:16px;background:linear-gradient(90deg,var(--linie) 30%,var(--akzent) 50%,var(--linie) 70%) 0/200% 100%;animation:lb-lauf 1.2s linear infinite}@keyframes lb-lauf{from{background-position:100% 0}to{background-position:-100% 0}}
.lb .palette{padding:8px}.lb .palette input{border:0;background:none;font-size:18px;padding:8px 12px}.lb .palette input:focus-visible{outline:0}.lb .palette ul{border-top:1px solid var(--linie);margin-top:6px;padding-top:6px;max-height:52vh;overflow-y:auto}
.lb .palette li{display:flex;align-items:center;gap:11px;padding:8px 12px;border-radius:6px;cursor:pointer}.lb .palette [aria-selected=true]{background:var(--hover);color:var(--stark)}

@media(max-width:1239px){.lb .right{width:340px}}
@media(max-width:1099px){.lb .left{position:absolute;z-index:31;inset:0 auto 0 0;width:min(300px,86vw);box-shadow:var(--schatten)}.lb .decke.links{display:block;position:absolute;inset:0;z-index:30;background:#0007}.lb .geteilt{flex-direction:column}.lb .pane+.pane{border-left:0;border-top:1px solid var(--linie)}}
@media(max-width:899px){.lb .palbtn kbd,.lb .palbtn span,.lb .tutorbtn span{display:none}.lb .right{width:320px}.lb .blatt{padding-inline:18px}}
@media(max-width:699px){.lb .tag-z{min-height:58px}.lb .chip{font-size:0;height:7px;padding:0}.lb .mehr{font-size:12px;padding:0}.lb .kalender{padding-inline:12px}.lb .right{position:absolute;z-index:31;inset:0 0 0 auto;width:min(420px,94vw);box-shadow:var(--schatten)}.lb .decke.rechts{display:block;position:absolute;inset:0;z-index:30;background:#0007}.lb .tutorbtn span{display:inline}.lb .prop{grid-template-columns:minmax(0,130px) minmax(0,1fr)}.lb .fuss .rechts{display:none}.lb .fuss span:last-child{margin-left:auto}.lb .lernen span{display:none}.lb .kopf .ibtn[aria-label*=teil]{display:none}}
@media(max-width:479px){.lb .raten kbd{display:none}.lb .raten{gap:5px}.lb .raten button{font-size:14px}.lb .kopf strong{display:none}.lb .palbtn{margin-left:auto}}
@media(pointer:coarse){.lb .row,.lb .chips button,.lb .umschalt,.lb .chatknopf button,.lb summary,.lb .zwei button{min-height:44px}.lb .kopf{height:52px}.lb .kopf button{height:44px;min-width:40px}.lb .tabs{height:46px}.lb .zu{padding:12px 8px}.lb .btn{min-height:44px}}
@media(prefers-reduced-motion:reduce){.lb .tippt i,.lb .lauf{animation:none}.lb *{transition:none!important}}
.lb .left{transition:width .15s}.lb .left.breit{width:348px}
.lb .seitenwahl{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px 12px 6px}.lb .seitenwahl button{display:flex;align-items:center;justify-content:center;gap:7px;padding:6px;border-radius:6px;color:var(--leise)}.lb .seitenwahl button:hover{background:var(--hover)}.lb .seitenwahl [aria-pressed=true]{background:var(--hover);color:var(--stark);font-weight:500}
.lb .assistent{flex:1;display:flex;flex-direction:column;min-height:0}.lb .assistent .log{flex:1;overflow-y:auto}.lb .assistent .msg p{white-space:pre-wrap}
.lb .vorschlag{align-self:stretch;border:1px solid var(--linie);border-radius:8px;padding:10px 12px;background:var(--bg);overflow-wrap:break-word}.lb .vorschlag b{color:var(--stark);font-weight:600}.lb .vorschlag ul{list-style:none;color:var(--leise);font-size:14px;margin-top:2px}
.lb .vorschlag .aktionen{margin-top:8px}.lb .vorschlag .btn.klein,.lb .btn.alle{margin:0}.lb .btn.alle{align-self:flex-start}.lb .vorschlag.verworfen{opacity:.6}
.lb .neu-chat{color:var(--leise);font-size:14px;padding:6px 0 0}
.lb .fotos{display:flex;flex-wrap:wrap;gap:10px;margin-top:8px}.lb .fotos>*{position:relative;display:block}.lb .fotos img{display:block;height:130px;max-width:100%;border-radius:6px;border:1px solid var(--linie)}.lb .fotos .ibtn{position:absolute;top:4px;right:4px;background:var(--leiste)}
.lb .vorschlaege li{flex-wrap:wrap}.lb .vorschlaege li>input:not([type=checkbox]){flex:1}.lb .vorschlaege li>small{flex-basis:100%;padding-left:28px}
.lb input[type=file]{padding:7px}
`;
