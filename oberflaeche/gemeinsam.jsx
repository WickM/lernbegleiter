/*
 * Bausteine und Hilfsfunktionen, die Handy und Computer gleich nutzen.
 * Was hier steht, gibt es nur einmal. Unterschiedliche Layouts bleiben in handy.jsx und desktop.jsx.
 */
import React, { useState, useEffect, useRef, createContext, useContext } from "react";
import { uid } from "./verbindung.js";
import { TYPES } from "./uebungen.jsx";

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const round2 = (x) => Math.round(x * 100) / 100;
export const num = (x) => x.toFixed(2).replace(".", ",");
// Termine werden als Abstand in Tagen zu heute gehalten (0 = heute, -2 = vorgestern).
export const dayDate = (off) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + off); return d; };
export const fmtDate = (off) => dayDate(off).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

export const relDay = (off) => off === null || off === undefined ? "noch offen"
  : off === 0 ? "heute" : off === 1 ? "morgen" : off === -1 ? "gestern"
  : off > 0 ? `in ${off} Tagen` : `vor ${-off} Tagen`;

export const STATUS = {
  neu: { label: "neu", color: "var(--neu)" },
  unsicher: { label: "unsicher", color: "var(--unsicher)" },
  sicher: { label: "sicher", color: "var(--sicher)" },
  gemeistert: { label: "gemeistert", color: "var(--gemeistert)" },
};

// Lernregeln: Vorgaben, je Profil einstellbar (Dialog „Lernregeln einstellen“).
export const DEFAULT_RULES = { safe: 0.5, master: 0.85, gain: 0.1, loss: 0.05, newPerDay: 20 };
// Regeln des Profils, das gerade gezeigt oder verändert wird. Gesetzt in `reducer` und in der App.
export let rules = DEFAULT_RULES;
export const applyRules = (p) => { rules = p?.rules || DEFAULT_RULES; };
// „Neu“ heißt: noch nie geübt.
export const statusOf = (c) => c.last_seen === null ? "neu" : c.mastery >= rules.master ? "gemeistert" : c.mastery >= rules.safe ? "sicher" : "unsicher";
export const isDue = (c) => c.type !== "journal" && c.due !== null && c.due <= 0;
export const linkTargets = (body) => [...body.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map((m) => m[1]);
export const linksOf = (c) => [...new Set([...linkTargets(c.body), ...c.prereqs])].filter((t) => t !== c.id);
export const topicOf = (path) => path.split("/").pop();
export const inFolder = (c, path) => c.type !== "journal" && (path === "" || c.folder === path || c.folder.startsWith(path + "/"));
export const LEER = "_Noch leer. Wenn du es dem Tutor erklären kannst, steht deine Erklärung hier._";

export const concept = (o) => ({
  type: "concept", mastery: 0, due: null, last_seen: null, source: "", ef: 2.5, interval: 0, reps: 0,
  tags: [], prereqs: [], errors: [], tier: "", waits: [], ...o,
});

export const LEVELS = { einfach: "Einfach", mittel: "Mittel", fach: "Fachlich" };

export const makeProfile = (o) => ({
  level: "einfach", goal: "", minutes: 15, streak: 0, streakInfo: { current: 0, best: 0, joker: true }, ranking: [], age: "", school: "", grade: 0, rules: DEFAULT_RULES, chats: {}, next: [], collapsed: {}, events: [], plans: {}, tests: {}, unsent: {}, topics: [], topicBy: "",
  panes: [{ tabs: [], active: null }], focus: 0, last: null, ...o,
  concepts: Object.fromEntries((o.concepts || []).map((c) => [c.id, c])),
});

/** Wissensbaum: Der Stamm trägt das Thema, Äste sind die großen Teile, Blätter die Einzelheiten. */
export const TIER = { stamm: { label: "Stamm", many: "Stamm", why: "Die Grundidee. Darauf baut der Rest auf." }, ast: { label: "Ast", many: "Äste", why: "Ein großer Teil des Themas." }, blatt: { label: "Blatt", many: "Blätter", why: "Eine Einzelheit, die das Bild ergänzt." } };
const tierRank = (c) => (c.tier === "stamm" ? 0 : c.tier === "blatt" ? 2 : 1);

export const PLAN_KIND = { lernen: "Lernen", karten: "Karteikarten", quiz: "Quiz", test: "Abschlusstest" };
export const weekday = (off) => (dayDate(off).getDay() + 6) % 7;
export const isoDay = (o) => { const d = dayDate(o); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Übernimmt Änderungen und merkt sich, welche Properties kurz hervorgehoben werden. */
export const applyPatch = (c, patch) => {
  const next = { ...c, ...patch };
  if (patch.mastery !== undefined) next.mastery = round2(clamp(patch.mastery));
  const keys = ["mastery", "due", "last_seen", "source", "tags", "errors", "body", "tier", "ef", "interval", "reps"].filter((k) => next[k] !== c[k]);
  if (statusOf(next) !== statusOf(c)) keys.push("status");
  if (keys.length) next.flash = { at: Date.now(), id: uid(), keys, delta: round2(next.mastery - c.mastery) };
  return next;
};

export const describeChange = (a, b) => {
  const out = [];
  if (a.mastery !== b.mastery) out.push(`Mastery ${num(a.mastery)} → ${num(b.mastery)}`);
  if (statusOf(a) !== statusOf(b)) out.push(`Status: ${statusOf(b)}`);
  if (a.due !== b.due) out.push(`fällig: ${relDay(b.due)}`);
  if (a.errors.length < b.errors.length) out.push("Fehler notiert");
  if (a.body !== b.body) out.push("Erklärung in der Notiz");
  return out.join(" · ");
};

export const RUNGS = ["Denkfrage", "Hinweis", "Stärkerer Hinweis", "Teillösung", "Lösung"];

export const startChat = (c) => ({ phase: "vorwissen", stage: 0, tries: 0, maxStage: 0, retry: 0, typing: false,
  msgs: [{ id: "m0", who: "t", text: `Was weißt du schon über „${c.id}“?` }] });

export const chatOf = (p, c) => p.chats[c.id] || startChat(c);
export const withProfile = (s, pid, fn) => ({ ...s, profiles: { ...s.profiles, [pid]: fn(s.profiles[pid]) } });

export const newConcept = (id, folder, source, extra) => concept({
  id, folder, source, tags: [topicOf(folder).toLowerCase().replace(/\s+/g, "-")],
  body: `## Eigene Erklärung\n${LEER}\n\n## Typische Fehler\n\n## Beispiele\n\n## Verbindungen\n`, ...extra,
});

export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
// Icon-Pfade für beide Oberflächen.
export const PATHS = {
  anhang: "M8 12.5l6-6a3 3 0 0 1 4.2 4.2l-7.5 7.5a5 5 0 0 1-7-7l7.5-7.5",
  chat: "M5 5h14v11h-7.500L7 20v-4H5zM8.500 9h7M8.500 12h4.500",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  plus: "M12 5v14M5 12h14",
  x: "M6 6l12 12M18 6L6 18",
  chevron: "M9 6l6 6-6 6",
  import: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14",
  graph: "M6 7a2 2 0 1 0 0-.1M18 6a2 2 0 1 0 0-.1M13 18a2 2 0 1 0 0-.1M7.5 8.5l4.5 8M16.5 7.5l-3 8.500M8 6.900l8-.6",
  left: "M4 5h16v14H4zM9.500 5v14",
  right: "M4 5h16v14H4zM14.500 5v14",
  split: "M4 5h16v14H4zM12 5v14",
  edit: "M5 19l1-4L16.500 4.500l3 3L9 18z",
  read: "M12 7c-2-1.500-5-2-8-1.500v12c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500v-12c-3-.5-6 0-8 1.500zM12 7v12",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.400 1.400M17.600 17.600L19 19M19 5l-1.400 1.400M6.400 17.600L5 19",
  moon: "M19 14.500A8 8 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z",
  cmd: "M5 7l5 5-5 5M12.500 17H19",
  play: "M8 5.500v13l10-6.500z",
  pause: "M8 5v14M16 5v14",
  reset: "M5 12a7 7 0 1 0 2.300-5.200M5 4v4h4",
  send: "M5 12h13M12.500 6l6 6-6 6",
  kal: "M5 6h14v14H5zM5 10.500h14M9 4v4M15 4v4",
  cards: "M8 4h11v12H8zM5 8v12h11",
  book: "M6 4h12v16H7.500A1.500 1.500 0 0 1 6 18.500zM6 17h12",
  quiz: "M5 6l1.500 1.500L9 5M5 12.500L6.500 14 9 11.500M12 7h7M12 13h7M12 19h7M5.500 19h2",
  check: "M5 12.500l4.500 4.500L19 7.500",
  file: "M7 3.500h7l4 4v13H7zM14 3.500v4h4",
  list: "M5 7h14M5 12h14M5 17h9",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.500l3 1.500",
  kalender: "M4.500 6h15v13.500h-15zM4.500 10.500h15M8.500 3.500v4M15.500 3.500v4",
  kamera: "M4 8h3.500L9 5.500h6L16.500 8H20v11H4zM12 10a3.300 3.300 0 1 0 0 6.600 3.300 3.300 0 0 0 0-6.600z",
  bild: "M4 5h16v14H4zM4 16l4.500-4.500L13 16l2.500-2.500L20 18M15.500 8.500h.01",
  zurueck: "M15 5l-7 7 7 7",
  person: "M12 4.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM5 20c.6-3.700 3.400-5.500 7-5.500s6.400 1.800 7 5.500",
};

export const Icon = ({ n, size = 18 }) => <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>;
export const IconBtn = ({ n, label, ...rest }) => <button type="button" className="ibtn" aria-label={label} title={label} {...rest}><Icon n={n} /></button>;

/** Kleiner Kreis: Farbe = Status, Füllung = Mastery. */
export const Dot = ({ c, size = 13 }) => {
  const st = STATUS[statusOf(c)];
  return <span className="dot" role="img" aria-label={`Status ${st.label}`} title={`${st.label}, Mastery ${num(c.mastery)}`}
    style={{ width: size, height: size, borderColor: st.color, background: `conic-gradient(${st.color} ${c.mastery * 360}deg, transparent 0)` }} />;
};

export const Bar = ({ c, value }) => {
  const v = value ?? c.mastery;
  return <span className="bar"><i style={{ width: `${v * 100}%`, background: c ? STATUS[statusOf(c)].color : "var(--akzent)" }} /></span>;
};

/** Fenster mit Fokusfalle, Esc zum Schließen und Rückgabe des Fokus. */
/** Aufgaben von KI oder MCP, die noch auf Freigabe warten (Einstellung aufgaben_freigeben). */
export function Entwuerfe({ c }) {
  const { store } = useApp(), [msg, setMsg] = React.useState("");
  if (!c.drafts) return msg ? <p className="muted" role="status">{msg}</p> : null;
  return <p className="muted" role="status">{c.drafts === 1 ? "1 neue Aufgabe wartet" : `${c.drafts} neue Aufgaben warten`} auf Freigabe. <button type="button" className="btn still" onClick={() => store.releaseDrafts(c.id).then((r) => setMsg(`${r.released} freigegeben.`), (e) => setMsg(e.message))}>Freigeben</button></p>;
}

export function Modal({ title, onClose, children, className = "", bare = false }) {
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

export function Inline({ text }) {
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

export function Markdown({ body, flash }) {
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
export const flashOf = (c, key) => c.flash && Date.now() - c.flash.at < 4000 && c.flash.keys.includes(key) ? c.flash.id : null;

export function Properties({ c, compact }) {
  const { openNote, p, dispatch } = useApp();
  const row = (label, keys, value) => {
    const f = keys.map((k) => flashOf(c, k)).find(Boolean);
    return <div className={f ? "prop flash" : "prop"} key={label + (f || "")} data-prop={label}><dt>{label}</dt><dd>{value}</dd></div>;
  };
  const delta = flashOf(c, "mastery") ? c.flash.delta : 0;
  const st = STATUS[statusOf(c)];
  return <dl className={compact ? "props compact" : "props"} aria-label="Properties">
    {row("Mastery", ["mastery"], <><Bar c={c} /><b className="tn">{num(c.mastery)}</b>{delta !== 0 && <span className={delta > 0 ? "delta" : "delta minus"}>{delta > 0 ? "+" : "−"}{num(Math.abs(delta))}</span>}</>)}
    {!compact && row("Stufe", ["tier"], <TierSelect value={c.tier} label={`Stufe von ${c.id}`} onChange={(tier) => dispatch({ type: "patchConcept", id: c.id, patch: { tier } })} />)}
    {row("Status", ["status"], <><Dot c={c} />{st.label}</>)}
    {row("Nächste Wiederholung", ["due"], c.due === null ? <span className="muted">noch offen</span> : <>{relDay(c.due)}<span className="muted tn">{fmtDate(c.due)}</span></>)}
    {row("Zuletzt geübt", ["last_seen"], c.last_seen === null ? <span className="muted">noch nie</span> : <>{relDay(c.last_seen)}<span className="muted tn">{fmtDate(c.last_seen)}</span></>)}
    {!compact && row("Quelle", ["source"], c.source || <span className="muted">keine</span>)}
    {!compact && c.tags.length > 0 && row("Tags", ["tags"], c.tags.map((t) => <span className="tag" key={t}>#{t}</span>))}
    {!compact && c.prereqs.length > 0 && row("Voraussetzungen", [], c.prereqs.map((x) => <button type="button" className="wl" key={x} disabled={!p.concepts[x]} onClick={() => openNote(x)}>{x}</button>))}
    {!compact && row("Rhythmus (SM-2)", ["ef", "interval", "reps"], <span className="muted tn">Faktor {num(c.ef)} · Abstand {c.interval} {c.interval === 1 ? "Tag" : "Tage"} · {c.reps} in Folge</span>)}
  </dl>;
}

export function Ladder({ chat }) {
  if (chat.auftrag) return <p className="muted auftrag">Du bestimmst: {chat.auftrag}</p>;
  const on = chat.phase === "leiter";
  const label = on ? `${RUNGS[chat.stage]}, Versuch ${Math.min(chat.tries + 1, 2)} von 2`
    : chat.phase === "vorwissen" ? "Erst dein Vorwissen, dann Hilfe" : chat.phase === "fertig" ? "Geschafft" : chat.phase === "verknuepfen" ? "Jetzt mit Bekanntem verbinden" : "Hilfe zurückgenommen, du übernimmst";
  return <div className={on ? "leiter" : "leiter ruht"}>
    <ol aria-label="Hilfe-Leiter">{RUNGS.map((r, i) => <li key={r} title={r} className={on && i === chat.stage ? "jetzt" : i <= chat.maxStage && chat.phase !== "vorwissen" ? "war" : ""} aria-current={on && i === chat.stage ? "step" : undefined}><span className="vh">{r}</span></li>)}</ol>
    <p aria-live="polite">Hilfe-Leiter: <b>{label}</b></p>
  </div>;
}

export function layoutGraph(ids, edges) {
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

/** Stamm, Äste, Blätter, und Voraussetzungen immer zuerst. */
export function learningPath(cs) {
  const ids = new Set(cs.map((c) => c.id)); const done = new Set(); const out = []; let rest = [...cs].sort((a, b) => tierRank(a) - tierRank(b));
  while (rest.length) {
    const next = rest.filter((c) => c.prereqs.every((x) => !ids.has(x) || done.has(x)));
    const take = next.length ? next : [rest[0]];
    if (next.length) take.length = 1; // eins nach dem anderen, damit ein freier Ast vor einem Blatt bleibt
    take.forEach((c) => { out.push(c); done.add(c.id); });
    rest = rest.filter((c) => !done.has(c.id));
  }
  return out;
}

export const avg = (cs) => cs.length ? cs.reduce((a, c) => a + c.mastery, 0) / cs.length : 0;
export const isSafe = (c) => ["sicher", "gemeistert"].includes(statusOf(c));
export const STEPS = ["Rückblick", "Aufwärmen", "Lektion", "Selbst probieren", "Erklären und verknüpfen", "Abschluss"];
export const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export const TierSelect = ({ value, onChange, label, disabled }) => <select className="stufenwahl" value={value || ""} aria-label={label} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
  <option value="">Ohne Stufe</option>{Object.entries(TIER).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select>;

/** Vorschläge des Servers als bearbeitbare Liste. title bleibt der ursprüngliche Name, damit Voraussetzungen ein Umbenennen überstehen. */
export const toItems = (r) => r.proposals.map((x) => ({ id: uid(), title: x.title, name: x.title, note: x.note, unsure: x.unsure, page: x.page, tier: x.tier || "", needs: x.needs || [], on: true }));
/** Worauf ein Vorschlag aufbaut, mit den aktuellen Namen. Abgewählte fallen weg. */
const needsOf = (x, items, p) => (x.needs || []).map((t) => { const y = items.find((z) => z.title === t); return y ? (y.on ? y.name.trim() : null) : p.concepts[t] ? t : null; }).filter(Boolean);
export function Needs({ x, items }) { const { p } = useApp(), n = needsOf(x, items, p); return x.on && n.length > 0 ? <small>Baut auf: {n.join(", ")}</small> : null; }
/** Macht aus den gewählten Vorschlägen Konzepte, in der Reihenfolge zum Lernen. make(x) liefert das Konzept. */
export const fromItems = (ok, items, p, make) => { const names = new Set([...ok.map((x) => x.name.trim()), ...Object.keys(p.concepts)]);
  return learningPath(ok.map((x) => ({ ...make(x), tier: x.tier, prereqs: needsOf(x, items, p).filter((n) => names.has(n) && n !== x.name.trim()) }))); };

/** Was als Nächstes dran ist. Der Server rechnet die Reihenfolge, hier zählt nur noch, was es wirklich gibt. */
export const nextUp = (p, path = "") => p.next.map((t) => p.concepts[t]).filter((c) => c && inFolder(c, path));

/** Der Lernweg: ein Konzept im Mittelpunkt, dann was danach kommt und was noch wartet. */
export function Lernweg() {
  const { p, startSession, openTutor, openLearn, open, setDialog } = useApp();
  const [thema, setThema] = useState("");
  const cs = Object.values(p.concepts).filter((c) => c.type !== "journal"), list = nextUp(p), [c, ...rest] = list;
  const waiting = cs.filter((x) => x.waits.length && !list.includes(x)).slice(0, 3);
  const row = (x, text) => <button type="button" className="zeile" key={x.id} onClick={() => openLearn(x.id)}><Dot c={x} /><span className="name">{x.id}<small>{text}</small></span><Icon n="chevron" size={16} /></button>;
  const kind = (x) => [TIER[x.tier]?.label, topicOf(x.folder)].filter(Boolean).join(" · ");
  return <>
    {c ? <section className="lernweg"><small>{c.last_seen === null ? "Als Nächstes lernen" : "Hier geht es weiter"} · {kind(c)}</small><h2>{c.id}</h2>
      {TIER[c.tier] && <p>{TIER[c.tier].why}</p>}
      <div className="lwstand"><Dot c={c} /><span>{STATUS[statusOf(c)].label}</span><Bar c={c} /></div>
      <button type="button" className="btn gross" onClick={() => openTutor(c.id)}>Lernen</button>
      <button type="button" className="btn still gross" onClick={() => startSession(c.id)}>Lerneinheit mit Rückblick, {p.minutes} Min.</button></section>
      : <section className="lernweg"><h2>{cs.length ? "Alles sitzt" : "Was möchtest du lernen?"}</h2><p>{cs.length ? "Wiederhole, was fällig ist, oder nimm dir ein neues Thema vor." : "Nenne ein Thema. Die App bereitet es in Stufen auf und bringt es dir Schritt für Schritt bei."}</p></section>}
    <form className="neuesthema" onSubmit={(e) => { e.preventDefault(); setDialog({ kind: "topic", thema: thema.trim() }); setThema(""); }}><label>Etwas Neues lernen<input value={thema} maxLength={200} placeholder="Zum Beispiel: Wie entsteht ein Gewitter?" onChange={(e) => setThema(e.target.value)} /></label><button type="submit" className="btn" aria-label="Neues Thema lernen"><Icon n="plus" /></button></form>
    <Auftraege />
    {rest.length > 0 && <section><h2>Danach</h2><div className="liste">{rest.slice(0, 3).map((x) => row(x, kind(x)))}</div></section>}
    {waiting.length > 0 && <section><h2>Kommt später</h2><div className="liste">{waiting.map((x) => row(x, `Zuerst: ${x.waits.join(", ")}`))}</div></section>}
    {cs.length > 0 && <button type="button" className="wl" onClick={() => open("topic", "")}>Alle Themen ansehen</button>}
  </>;
}

/** Lernpfad eines Ordners, nach Stamm, Ästen und Blättern gegliedert. */
export function Lernpfad({ cs }) {
  const { openLearn } = useApp(), path = learningPath(cs);
  return ["stamm", "ast", "blatt", ""].map((t) => { const xs = path.filter((c) => (c.tier || "") === t); if (!xs.length) return null;
    return <div className="pfadstufe" key={t}>{(t || xs.length < path.length) && <h3>{t ? TIER[t].many : "Noch nicht eingeordnet"}</h3>}<ol className="lernpfad">{xs.map((c) => <li key={c.id}><Dot c={c} size={18} /><button type="button" className="zeile" onClick={() => openLearn(c.id)}><span className="name">{c.id}<small>{c.waits.length ? `zuerst ${c.waits.join(", ")}` : c.prereqs.length ? `baut auf ${c.prereqs.join(", ")}` : "du kannst direkt anfangen"}</small></span><Bar c={c} /><span className="tn">{num(c.mastery)}</span></button></li>)}</ol></div>; });
}

/** Stufen eines vorhandenen Themas festlegen, von Hand oder mit einem Vorschlag der KI. */
export function OrdnenDialog({ path, onClose }) {
  const { p, store } = useApp();
  const [rows, setRows] = useState(() => learningPath(Object.values(p.concepts).filter((c) => inFolder(c, path))).map((c) => ({ id: c.id, tier: c.tier, prereqs: c.prereqs })));
  const [busy, setBusy] = useState(""), [msg, setMsg] = useState("");
  const act = async (what, f) => { setBusy(what); setMsg(""); try { await f(); } catch (e) { setMsg(e.message); } setBusy(""); };
  const suggest = () => act("Die KI ordnet das Thema. Das kann eine Minute dauern.", async () => { const r = await store.suggestTree(path); setRows((old) => old.map((x) => r.find((y) => y.id === x.id) || x)); });
  const save = () => act("Wird gespeichert.", async () => { await store.saveTree(rows.filter((x) => { const c = p.concepts[x.id]; return c && (c.tier !== x.tier || c.prereqs.join("|") !== x.prereqs.join("|")); })); onClose(); });
  return <Modal title={`„${topicOf(path)}“ ordnen`} onClose={onClose}>
    <p>Der Stamm ist die Grundidee, Äste sind die großen Teile, Blätter die Einzelheiten. Gelernt wird vom Stamm zu den Blättern.</p>
    {msg && <p className="warnung" role="alert">{msg}</p>}
    <ul className="ordnen">{rows.map((x) => <li key={x.id}><span>{x.id}{x.prereqs.length > 0 && <small>Baut auf: {x.prereqs.join(", ")}</small>}</span><TierSelect value={x.tier} label={`Stufe von ${x.id}`} disabled={!!busy} onChange={(tier) => setRows(rows.map((y) => y.id === x.id ? { ...y, tier } : y))} /></li>)}</ul>
    {busy && <p className="liest" role="status">{busy}<span className="lauf" /></p>}
    <div className="aktionen"><button type="button" className="btn" disabled={!!busy} onClick={save}>Speichern</button>{p.ai && <button type="button" className="btn still" disabled={!!busy} onClick={suggest}>KI vorschlagen lassen</button>}</div>
  </Modal>;
}

const LESSON = [["anknuepfen", "Das kennst du schon"], ["erklaerung", "Die Idee"], ["beispiel", "Ein Beispiel"], ["merksatz", "Zum Merken"]];
/** Eine kurze Lektion, Abschnitt für Abschnitt. onDone folgt, sobald der Tutor mit der Frage daraus bereit ist. Mit read nur zum Nachlesen. */
export function Lektion({ id, onDone, onSkip, read }) {
  const { p, store } = useApp();
  const [x, setX] = useState({ status: "wartet" }), [n, setN] = useState(read ? LESSON.length : 1), [run, setRun] = useState(0), [msg, setMsg] = useState("");
  const neu = useRef(false), end = useRef(null);
  useEffect(() => { let on = true, t; setX({ status: "wartet" }); setMsg("");
    const go = async (fresh) => { try { const r = await store.lesson(id, fresh); if (!on) return; setX(r); if (r.status === "wartet") t = setTimeout(() => go(false), 2000); }
      catch (e) { if (!on) return; if (e.status === 0) t = setTimeout(() => go(false), 4000); else setX({ status: "fehler", message: e.message }); } };
    go(neu.current); neu.current = false; return () => { on = false; clearTimeout(t); }; }, [id, run]);
  useEffect(() => { if (n > 1) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [n]);
  const again = () => { neu.current = x.status === "fertig"; setN(1); setRun(run + 1); };
  const practice = async (frage) => { setMsg(""); try { await store.practice(id, frage); onDone(); } catch (e) { setMsg(e.message); } };
  const skip = onSkip && <button type="button" className="btn still" onClick={onSkip}>Ohne Lektion zum Tutor</button>;
  if (x.status === "wartet") return <div className="blatt lektion"><h1>{id}</h1><p className="liest" role="status">Deine Lektion wird geschrieben und geprüft. Das kann ein, zwei Minuten dauern.<span className="lauf" /></p><div className="aktionen">{skip}</div></div>;
  if (x.status === "fehler") return <div className="blatt lektion"><h1>{id}</h1><p className="warnung" role="alert">{x.message}</p><div className="aktionen">{p.ai && <button type="button" className="btn" onClick={again}>Noch einmal versuchen</button>}{skip}</div></div>;
  const l = x.lesson, all = n >= LESSON.length;
  return <div className="blatt lektion">{!read && <h1>{id}</h1>}
    {LESSON.slice(0, n).map(([k, title]) => <section key={k} className={k}><h2>{title}</h2>{l[k].split(/\n\s*\n/).map((s, i) => <p key={i}>{s}</p>)}</section>)}
    {all && l.unsicher && <p className="warnung">Bitte im Schulbuch nachsehen: {l.unsicher}</p>}
    {msg && <p className="warnung" role="alert">{msg}</p>}
    {!read && <div className="aktionen" ref={end}>{all ? <button type="button" className="btn" onClick={() => practice(false)}>Jetzt selbst probieren</button> : <button type="button" className="btn" onClick={() => setN(n + 1)}>Weiter</button>}
      <button type="button" className="btn still" onClick={() => practice(true)}>Ich habe eine Frage</button>
      {all && <button type="button" className="btn still" onClick={again}>Anders erklären</button>}</div>}
    {all && <p className="muted">Die KI hat diese Lektion geschrieben und einmal gegengeprüft. Steht im Schulbuch etwas anderes, gilt das Buch.</p>}
  </div>;
}

/** Ob das Gespräch noch ganz am Anfang steht. Dann bietet der Chat an, das Konzept zuerst beizubringen. */
export const atStart = (p, chat) => p.ai && chat.phase === "vorwissen" && chat.msgs.length === 1 && !chat.typing;
/** Die Lektion bleibt im Gespräch aufklappbar. Geladen wird sie erst beim Öffnen. */
export function Nachlesen({ id }) {
  const [on, setOn] = useState(false);
  return <details className="nachlesen" onToggle={(e) => setOn(e.currentTarget.open)}><summary>Lektion nachlesen</summary>{on && <Lektion id={id} read />}</details>;
}
/** Hält das Gespräch unten, auch wenn die Ansicht verdeckt war oder die Tastatur aufgeht. */
export function useBottom(ref, on) {
  useEffect(() => { const el = ref.current; if (!el || !on) return; const o = new ResizeObserver(() => { el.scrollTop = el.scrollHeight; }); o.observe(el); return () => o.disconnect(); }, [on]);
}

/** Vorschlagsliste: umbenennen, abwählen, Ordner festlegen. Genutzt von Import und Neues Thema. */
export function Proposals({ items, setItems, folder, setFolder }) {
  const { p } = useApp();
  return <><label>Ordner<input value={folder} onChange={(e) => setFolder(e.target.value)} /></label>
    <ul className="vorschlaege">{items.map((x, i) => {
      const dup = x.on && (p.concepts[x.name.trim()] || items.some((y, k) => k < i && y.on && y.name.trim() === x.name.trim()));
      return <li key={x.id} className={x.on ? "" : "aus"}><input type="checkbox" checked={x.on} aria-label={`${x.name} übernehmen`} onChange={(e) => setItems(items.map((y) => y.id === x.id ? { ...y, on: e.target.checked } : y))} />
        <input value={x.name} aria-label="Name des Konzepts" maxLength={200} disabled={!x.on} onChange={(e) => setItems(items.map((y) => y.id === x.id ? { ...y, name: e.target.value } : y))} /><span className="muted">{dup ? "gibt es schon" : x.unsure ? "unsicher gelesen" : ""}</span><TierSelect value={x.tier} label={`Stufe von ${x.name}`} disabled={!x.on} onChange={(tier) => setItems(items.map((y) => y.id === x.id ? { ...y, tier } : y))} />{(x.note || x.unsure) && <small>{x.note?.length > 180 ? x.note.slice(0, 180) + "…" : x.note}{x.unsure && ` Bitte prüfen: ${x.unsure}`}</small>}<Needs x={x} items={items} /></li>;
    })}</ul></>;
}

export const validItems = (items, p) => items.filter((x, i) => x.on && x.name.trim() && !p.concepts[x.name.trim()] && !items.some((y, k) => k < i && y.on && y.name.trim() === x.name.trim()));
export const cleanFolder = (f) => f.split("/").map((x) => x.trim()).filter(Boolean).join("/") || "Eingang";

export function Created({ ids, folder, onClose }) {
  const { openTutor, openNote } = useApp();
  return <><p>{ids.length === 1 ? "1 Konzept liegt" : `${ids.length} Konzepte liegen`} jetzt in „{folder}“. Gleich damit lernen?</p>
    <div className="aktionen"><button type="button" className="btn" data-autofocus onClick={() => { onClose(); openTutor(ids[0]); }}>Ja, mit {ids[0]} beginnen</button><button type="button" className="btn still" onClick={() => { onClose(); openNote(ids[0]); }}>Später, nur ansehen</button></div></>;
}

/** Wer das Lernkonzept erstellt, in Worten für die Anzeige. */
const TOPIC_BY = { lernagent: "Der Lernagent sucht in Notizen, Gedächtnis und Web und erstellt das Lernkonzept.", windmill: "Windmill erstellt das Lernkonzept.", ki: "Die KI erstellt das Lernkonzept.", mcp: "Das Lernkonzept wird erstellt." };
const SOURCE = { notiz: "Notiz", gedaechtnis: "Gedächtnis", web: "Web", schulstoff: "Schulstoff" };
function Quellen({ list }) {
  return list.length > 0 && <details className="quellen"><summary>{list.length === 1 ? "1 Quelle" : `${list.length} Quellen`}</summary><ul>{list.map((x, i) => <li key={i}>{/^https?:/i.test(x.url) ? <a href={x.url} target="_blank" rel="noreferrer noopener">{x.titel}</a> : x.titel} <small>{SOURCE[x.art]}</small></li>)}</ul></details>;
}

/** Teilt offene Konzepte in Sitzungen. Ein neues Konzept braucht etwa zehn Minuten, wie im Lernplan des Servers. */
export const sessions = (cs, minutes) => { const n = Math.max(1, Math.floor(minutes / 10)), out = []; cs.forEach((c, i) => { if (i % n === 0) out.push([]); out.at(-1).push(c); }); return out; };

/** Der Plan zu einem Thema: Ziel, die nächsten Sitzungen und worauf das Konzept sich stützt. */
export function Themenplan({ path, cs }) {
  const { p, openTutor } = useApp(), t = p.topics.find((x) => x.status === "angelegt" && x.path === path);
  const open = learningPath(cs).filter((c) => statusOf(c) !== "sicher" && statusOf(c) !== "gemeistert"), plan = sessions(open, p.minutes);
  if (!t && !plan.length) return null;
  return <section className="themenplan"><h2>Dein Plan</h2>
    {t?.ziel && <p>Ziel: {t.ziel}</p>}
    {plan.length ? <><p>Noch {plan.length === 1 ? "eine Sitzung" : `${plan.length} Sitzungen`} zu {p.minutes} Minuten.</p>
      <ol>{plan.map((xs, i) => <li key={xs[0].id}><span>{i ? `Sitzung ${i + 1}` : "Nächste Sitzung"}<small>{xs.map((c) => c.id).join(", ")}</small></span>{i === 0 && <button type="button" className="btn" onClick={() => openTutor(xs[0].id)}>Starten</button>}</li>)}</ol></>
      : <p>Du hast alle Konzepte durchgearbeitet. Sie kommen zur Wiederholung, wenn sie fällig sind.</p>}
    {t && <Quellen list={t.sources} />}</section>;
}

/** Lernkonzepte, die gerade entstehen oder auf eine Bestätigung warten. Steht auf der Startseite. */
function Auftraege() {
  const { p, store, setDialog } = useApp(), [msg, setMsg] = useState(""), xs = p.topics.filter((t) => t.status !== "angelegt");
  const drop = (t) => store.deleteTopic(t.id).catch((e) => setMsg(e.message));
  return xs.length > 0 && <section><h2>Neue Lernkonzepte</h2>{msg && <p className="warnung" role="alert">{msg}</p>}
    {xs.map((t) => <div className="auftrag" key={t.id}><b>{t.thema}</b>
      {t.status === "wartet" ? <p className="liest" role="status">{TOPIC_BY[t.origin]} Du kannst inzwischen weiterlernen.<span className="lauf" /></p>
        : t.status === "fehler" ? <><p>{t.message}</p><div className="aktionen"><button type="button" className="btn" onClick={() => { drop(t); setDialog({ kind: "topic", old: t }); }}>Noch einmal</button><button type="button" className="btn still" onClick={() => drop(t)}>Verwerfen</button></div></>
        : <><p>{t.proposals.length === 1 ? "Ein Konzept ist" : `${t.proposals.length} Konzepte sind`} vorbereitet.</p><div className="aktionen"><button type="button" className="btn" onClick={() => setDialog({ kind: "topic", tid: t.id })}>Ansehen und beginnen</button><button type="button" className="btn still" onClick={() => drop(t)}>Verwerfen</button></div></>}
    </div>)}</section>;
}

/** Neues Thema: Auftrag geben (tid leer) oder ein fertiges Lernkonzept prüfen und anlegen. */
export function TopicDialog({ onClose, start = "", tid: first = "", old }) {
  const { p, dispatch, store } = useApp();
  const tops = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder.split("/")[0]))];
  const [thema, setThema] = useState(old?.thema || start);
  const [fach, setFach] = useState(old?.fach || "");
  const [ziel, setZiel] = useState(old?.ziel || ""), [vorwissen, setVorwissen] = useState(old?.vorwissen || "");
  const [msg, setMsg] = useState(""), [busy, setBusy] = useState(false), [tid, setTid] = useState(first);
  const [items, setItems] = useState(null);
  const [folder, setFolder] = useState("");
  const [made, setMade] = useState(null);
  const t = p.topics.find((x) => x.id === tid);
  useEffect(() => { if (t?.status === "fertig" && !items && !made) { setItems(toItems(t)); setFolder(t.path || cleanFolder(`${t.fach}/${t.thema}`)); } }, [t?.status]);
  const order = async (e) => { e.preventDefault(); if (!thema.trim() || busy) return;
    if (!p.topicBy) return simple();
    setBusy(true); setMsg("");
    try { setTid((await store.orderTopic({ thema: thema.trim(), fach: fach.trim(), ziel: ziel.trim(), vorwissen: vorwissen.trim() })).id); } catch (x) { setMsg(x.message); }
    setBusy(false); };
  /** Ohne KI: ein fester Weg in vier Schritten. */
  const simple = () => { const y = thema.trim(), names = [`${y}: Überblick`, `${y}: Grundbegriffe`, `${y}: Erstes Beispiel`, `${y}: Selbst anwenden`]; setTid("");
    setFolder(cleanFolder(`${fach}/${y}`)); setItems(toItems({ proposals: names.map((title, i) => ({ title, note: "", tier: ["stamm", "ast", "blatt", "blatt"][i], needs: i ? [names[i - 1]] : [] })) })); };
  const ok = items ? validItems(items, p) : [], goal = t ? t.ziel : ziel;
  const create = () => { const f = cleanFolder(folder), src = (t ? "Aus einem Lernkonzept" : "Eigenes Thema") + (goal ? `, Ziel: ${goal}` : "");
    const cs = fromItems(ok, items, p, (x) => { const c = newConcept(x.name.trim(), f, src.slice(0, 300)); return x.note ? { ...c, body: `${c.body}\n## Worum es geht\n${x.note}\n` } : c; });
    dispatch({ type: "addConcepts", items: cs }); if (t) store.topicDone(t.id, f).catch((e) => setMsg(e.message)); setFolder(f); setMade(cs.map((c) => c.id)); };
  const n = sessions(ok, p.minutes).length;
  return <Modal title={items && !made ? "Dein Lernkonzept" : "Neues Thema lernen"} onClose={onClose}>
    {msg && <p className="warnung" role="alert">{msg}</p>}
    {made ? <Created ids={made} folder={folder} onClose={onClose} />
      : items ? <><p>{t ? `„${t.thema}“ in ${n === 1 ? "einer Sitzung" : `${n} Sitzungen`} zu ${p.minutes} Minuten: zuerst der Stamm, dann die Äste, dann die Blätter. Du kannst alles ändern.` : "Ein kleiner Lernpfad für den Anfang. Jeder Schritt baut auf dem vorigen auf."}</p>{t && <Quellen list={t.sources} />}<Proposals {...{ items, setItems, folder, setFolder }} />
        <div className="aktionen"><button type="button" className="btn" data-autofocus disabled={!ok.length} onClick={create}>Thema anlegen</button><button type="button" className="btn still" onClick={() => { if (t) onClose(); else setItems(null); }}>{t ? "Später" : "Zurück"}</button></div></>
      : tid && t?.status !== "fehler" ? <><p className="liest" role="status">{TOPIC_BY[t?.origin || p.topicBy]} Das kann ein paar Minuten dauern. Du findest es dann auf der Startseite.<span className="lauf" /></p><div className="aktionen"><button type="button" className="btn still" onClick={onClose}>Inzwischen weiterlernen</button></div></>
      : <form onSubmit={order}>
      {t?.status === "fehler" && <p className="warnung" role="alert">{t.message}</p>}
      <label>Was möchtest du lernen?<input data-autofocus value={thema} maxLength={200} placeholder="Photosynthese" onChange={(e) => setThema(e.target.value)} /></label>
      <label>Fach oder Bereich<input list="faecher" value={fach} maxLength={120} placeholder="Biologie" onChange={(e) => setFach(e.target.value)} /><datalist id="faecher">{tops.map((x) => <option key={x} value={x} />)}</datalist></label>
      <label>Was willst du danach können?<input value={ziel} maxLength={300} placeholder="Erklären, wie Pflanzen Energie gewinnen" onChange={(e) => setZiel(e.target.value)} /></label>
      {p.topicBy && <label>Was weißt du schon? (freiwillig)<textarea rows={2} value={vorwissen} maxLength={1000} placeholder="Pflanzen brauchen Licht und Wasser" onChange={(e) => setVorwissen(e.target.value)} /></label>}
      <div className="aktionen"><button type="submit" className="btn" disabled={!thema.trim() || busy}>{p.topicBy ? "Lernkonzept erstellen" : "Lernpfad vorschlagen"}</button>{(msg || t) && <button type="button" className="btn still" disabled={!thema.trim()} onClick={simple}>Ohne KI beginnen</button>}</div></form>}
  </Modal>;
}

/** Am Ende eines Konzepts: Wo machen wir weiter? Der Tutor bleibt für Fragen da. */
export function Weiter({ id, ask, typing }) {
  const { p, open, openTutor } = useApp(), c = p.concepts[id];
  const all = Object.values(p.concepts).filter((x) => x.folder === c.folder && x.type !== "journal"), through = all.every((x) => p.chats[x.id]?.phase === "fertig" || ["sicher", "gemeistert"].includes(statusOf(x))), done = all.length > 1 && through;
  // Das Thema wechselt erst, wenn hier alles durchgearbeitet ist.
  const next = nextUp(p, through ? "" : c.folder).filter((x) => x.id !== id).slice(0, 2);
  const q = (label, text) => <button type="button" className="btn still" disabled={typing} onClick={() => ask(text)}>{label}</button>;
  return <div className="weiter"><b>{done ? `Du hast „${topicOf(c.folder)}“ durchgearbeitet. Wo machen wir weiter?` : "Wo machen wir weiter?"}</b><div className="ende">
    {done && p.ai && q("Verständnisfragen zum ganzen Thema", "Stell mir Verständnisfragen zum ganzen Thema.")}
    {next.map((x, i) => <button type="button" key={x.id} className={i || done ? "btn still" : "btn"} onClick={() => openTutor(x.id)}>Weiter mit {x.id}</button>)}
    {!done && p.ai && q("Noch Verständnisfragen", "Stell mir noch Verständnisfragen dazu.")}
    <button type="button" className="btn still" onClick={() => open("quiz", "note:" + id)}>Kurzquiz dazu</button></div>
    {p.ai && <p className="muted">Oder frag unten weiter, was dich noch interessiert.</p>}</div>;
}

export function CreateDialog({ name, onClose }) {
  const { p, dispatch, openNote } = useApp();
  const from = Object.values(p.concepts).find((c) => linksOf(c).includes(name));
  const folder = from && from.type !== "journal" ? from.folder : "Eingang";
  return <Modal title={`„${name}“ anlegen?`} onClose={onClose}><p>Dieses Konzept ist verlinkt, hat aber noch keine Notiz. Sie kommt in den Ordner „{folder}“.</p>
    <div className="aktionen"><button type="button" className="btn" data-autofocus onClick={() => { dispatch({ type: "addConcepts", items: [newConcept(name, folder, "Aus einem Link angelegt")] }); onClose(); openNote(name); }}>Notiz anlegen</button><button type="button" className="btn still" onClick={onClose}>Abbrechen</button></div></Modal>;
}

/** Klasse zur Schulstufe, damit niemand umrechnen muss: AHS 7. Klasse = 11. Schulstufe. */
const GRADE_HINT = (school, g) => school === "Volksschule" ? (g <= 4 ? ` (${g}. Klasse)` : "") : ["Mittelschule", "AHS"].includes(school) && g >= 5 && g <= (school === "AHS" ? 12 : 8) ? ` (${g - 4}. Klasse)` : school === "BHS" && g >= 9 ? ` (${g - 8}. Jahrgang)` : "";
export function Onboarding({ fresh, onClose }) {
  const { p, dispatch } = useApp();
  const [i, setI] = useState(0);
  const [f, setF] = useState(fresh ? { name: "", age: "", school: "", grade: 0, level: "mittel", goal: "", minutes: 15 } : { name: p.name, age: p.age, school: p.school ?? "", grade: p.grade ?? 0, level: p.level, goal: p.goal, minutes: p.minutes });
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
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}><label>Schulart<select value={f.school} onChange={(e) => set({ school: e.target.value, grade: e.target.value ? f.grade : 0 })}><option value="">Keine Angabe</option>{["Volksschule", "Mittelschule", "AHS", "BHS", "andere"].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Schulstufe<select value={f.grade} disabled={!f.school} onChange={(e) => set({ grade: Number(e.target.value) })}><option value={0}>Keine Angabe</option>{Array.from({ length: 13 }, (_, k) => k + 1).map((g) => <option key={g} value={g}>{g}. Schulstufe{GRADE_HINT(f.school, g)}</option>)}</select></label></div>
        <p className="feld">Sprache des Tutors</p><div className="wahl" role="group" aria-label="Niveau">{Object.entries(LEVELS).map(([k, v]) => <button type="button" key={k} aria-pressed={f.level === k} onClick={() => set({ level: k })}>{v}</button>)}</div>
        <div className="msg t"><span className="stufe">So würde der Tutor fragen</span><p>{PREVIEW[f.level]}</p></div></>}
      {i === 1 && <><label>Dein Ziel<input value={f.goal} placeholder="Die nächste Bio-Arbeit verstehen" onChange={(e) => set({ goal: e.target.value })} /></label><div className="wahl" role="group" aria-label="Vorschläge">{["In der Schule sicherer werden", "Im Beruf weiterkommen", "Aus Neugier"].map((g) => <button type="button" key={g} aria-pressed={f.goal === g} onClick={() => set({ goal: g })}>{g}</button>)}</div></>}
      {i === 2 && <><Minuten gross value={f.minutes} onChange={(m) => set({ minutes: m })} /><p>Lieber kurz und regelmäßig. Du kannst das jederzeit ändern.</p></>}
      <div className="aktionen"><button type="submit" className="btn" disabled={!ready}>{i < 2 ? "Weiter" : fresh ? "Profil anlegen" : "Speichern"}</button>{i > 0 && <button type="button" className="btn still" onClick={() => setI(i - 1)}>Zurück</button>}<span className="muted rechts">Schritt {i + 1} von 3</span></div>
    </form></Modal>;
}

export function TestDialog({ path, onClose }) {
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

export function RulesDialog({ onClose }) {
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

/** Lernplan anfordern: Der Server rechnet ihn (learn.ts), die Oberfläche zeigt bis dahin einen Platzhalter.
 *  Erledigte Schritte bleiben sichtbar. Nach dem Senden lädt die Verbindung die Fassung des Servers. */
export const requestPlan = (f, old) => ({ eventId: null, cids: [], ...old, ...f, id: old?.id || f.id || uid(), items: (old?.items || []).filter((x) => x.done), missing: 0, pending: true });

/** Stoff eines Termins: Konzepte aus allen Themen. Leere cids heißt weiterhin alles aus path, dann zählen später angelegte Konzepte mit. */
export function Stoff({ value, onChange, titel }) {
  const { p } = useApp();
  const alle = Object.values(p.concepts).filter((c) => c.type !== "journal");
  const imPfad = (path) => alle.filter((c) => path && inFolder(c, path)).map((c) => c.id);
  const drin = new Set(value.cids.length ? value.cids : imPfad(value.path));
  const ordner = [...new Set(alle.map((c) => c.folder))].sort((a, b) => a.localeCompare(b, "de"));
  const [start] = useState(() => new Set(alle.filter((c) => drin.has(c.id)).map((c) => c.folder)));
  const setze = (ids, an) => {
    const neu = new Set(drin); ids.forEach((i) => (an ? neu.add(i) : neu.delete(i)));
    const liste = alle.filter((c) => neu.has(c.id)); if (!liste.length && value.path) return; // leer hieße wieder: alles
    const path = value.path || liste[0]?.folder || "", ganz = imPfad(path);
    onChange({ path, cids: ganz.length === liste.length && ganz.every((i) => neu.has(i)) ? [] : liste.map((c) => c.id) });
  };
  if (!ordner.length) return null;
  return <div><p className="feld">{titel}</p><div className="stoffwahl">{ordner.map((o) => { const cs = alle.filter((c) => c.folder === o), n = cs.filter((c) => drin.has(c.id)).length;
    return <details key={o} open={start.has(o)}><summary>{o.replace(/\//g, " / ")}<small>{n} von {cs.length}</small></summary>
      <label className="haken"><input type="checkbox" checked={n === cs.length} ref={(el) => { if (el) el.indeterminate = n > 0 && n < cs.length; }} onChange={(e) => setze(cs.map((c) => c.id), e.target.checked)} /><b>Ganzes Thema</b></label>
      {cs.map((c) => <label key={c.id} className="haken"><input type="checkbox" checked={drin.has(c.id)} onChange={(e) => setze([c.id], e.target.checked)} />{c.id}</label>)}</details>; })}</div></div>;
}

const MINUTEN = [10, 15, 30, 45];
/** Lernzeit am Tag: Vorgaben oder „Andere“ mit freier Eingabe ab 5 Minuten. */
export function Minuten({ value, onChange, gross }) {
  const [andere, setAndere] = useState(!MINUTEN.includes(value)), [text, setText] = useState(String(value));
  return <><div className={gross ? "wahl gross" : "wahl"} role="group" aria-label="Minuten am Tag">
    {MINUTEN.map((m) => <button type="button" key={m} aria-pressed={!andere && value === m} onClick={() => { setAndere(false); setText(String(m)); onChange(m); }}>{gross ? `${m} Min.` : m}</button>)}
    <button type="button" aria-pressed={andere} onClick={() => setAndere(true)}>Andere</button></div>
    {andere && <label>Minuten, ab 5<input type="number" inputMode="numeric" min={5} max={1440} required value={text} onChange={(e) => { setText(e.target.value); const n = Math.round(+e.target.value); if (n >= 5 && n <= 1440) onChange(n); }} />
      {value >= 60 && <small className="muted">{Math.floor(value / 60)} h{value % 60 ? ` ${value % 60} min` : ""}</small>}</label>}</>;
}
