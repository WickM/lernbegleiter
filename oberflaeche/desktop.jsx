/*
 * Oberfläche für den Computer.
 *
 * Aufbau: Grundlagen · Lernplan · Reducer · Ansichten · Dialoge · App · CSS
 *
 * Was Handy und Computer gleich brauchen, steht in gemeinsam.jsx.
 */
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, createContext, useContext } from "react";
import { planId, shrink, uid, useServer } from "./verbindung.js";
import { assistent } from "./assistent.jsx";
import { useAnhang, anhangText } from "./anhang.jsx";
import { requestPlan, clamp, num, dayDate, fmtDate, relDay, STATUS, rules, applyRules, statusOf, isDue, linksOf, topicOf, inFolder, concept, LEVELS, PLAN_KIND, weekday, isoDay, applyPatch, describeChange, RUNGS, chatOf, withProfile, newConcept, Ctx, useApp, Icon, IconBtn, Dot, Bar, Modal, Markdown, flashOf, Properties, Ladder, layoutGraph, avg, nextUp, Themenplan, Weiter, Lernweg, Lernpfad, Lektion, Nachlesen, atStart, useBottom, OrdnenDialog, toItems, fromItems, isSafe, STEPS, DAYS, Proposals, validItems, cleanFolder, Created, TopicDialog, CreateDialog, Onboarding, TestDialog, RulesDialog, Entwuerfe, Stoff } from "./gemeinsam.jsx";
import { TYPES, uebungen } from "./uebungen.jsx";

/* ───────────────────────── 2 Grundlagen ───────────────────────── */

// view: "lernen" zeigt den Lern-Chat, "notiz" die Notiz. Ohne Angabe gilt der Lern-Chat.
const note = (ref, view = "notiz") => ({ id: "note:" + ref, kind: "note", ref, view });

/* ───────────────────────── 3 Lernplan ───────────────────────── */

// Leere cids bedeuten: alles aus dem Ordner oder Fach.
const scopeOf = (p, x) => Object.values(p.concepts).filter((c) => c.type !== "journal" && (x.cids?.length ? x.cids.includes(c.id) : x.path && inFolder(c, x.path)));
const planSteps = (p) => Object.values(p.plans || {}).flatMap((pl) => pl.items.map((x) => ({ ...x, pid: pl.id, path: pl.path, cids: pl.cids })));
/* ───────────────────────── 4 Reducer ───────────────────────── */

const openTab = (p, tab, paneIndex = p.focus) => {
  const panes = p.panes.map((pane, i) => i !== paneIndex ? pane
    : { tabs: pane.tabs.some((t) => t.id === tab.id) ? pane.tabs.map((t) => (t.id === tab.id ? { ...t, ...tab } : t)) : [...pane.tabs, tab], active: tab.id });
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
      // Rechts öffnet sich ein verwandtes Konzept, sonst eine leere Hälfte. Dorthin geht der nächste geöffnete Tab, oder man zieht einen hinüber.
      const c = cur.kind === "note" ? p.concepts[cur.ref] : null;
      const rel = c && linksOf(c).find((x) => p.concepts[x] && x !== cur.ref);
      const right = rel ? { tabs: [note(rel)], active: note(rel).id } : { tabs: [], active: null };
      return { ...p, panes: [p.panes[0], right], focus: 1 };
    });
    // Tab verschieben: innerhalb der Leiste umsortieren oder in die andere Hälfte ziehen
    case "moveTab": return withProfile(s, pid, (p) => {
      const tab = p.panes[a.from]?.tabs.find((t) => t.id === a.id); if (!tab || !p.panes[a.to]) return p;
      let panes = p.panes.map((pane, i) => {
        let tabs = pane.tabs.filter((t) => !(t.id === a.id && (i === a.from || i === a.to)));
        if (i === a.to) { const k = a.before ? tabs.findIndex((t) => t.id === a.before) : -1; tabs = k < 0 ? [...tabs, tab] : [...tabs.slice(0, k), tab, ...tabs.slice(k)]; }
        const active = i === a.to ? tab.id : (tabs.some((t) => t.id === pane.active) ? pane.active : tabs[0]?.id ?? null);
        return { tabs, active };
      });
      let focus = a.to;
      if (panes.length > 1 && panes.some((x) => !x.tabs.length)) { panes = panes.filter((x) => x.tabs.length); focus = 0; }
      return { ...p, panes, focus };
    });
    case "patchConcept": return withProfile(s, pid, (p) => ({ ...p, concepts: { ...p.concepts, [a.id]: applyPatch(p.concepts[a.id], a.patch) } }));
    case "userMsg": return withProfile(s, pid, (p) => {
      const chat = chatOf(p, p.concepts[a.id]);
      return { ...p, chats: { ...p.chats, [a.id]: { ...chat, typing: true, msgs: [...chat.msgs, { id: uid(), who: "u", text: a.text, fotos: a.images?.length || 0, dateien: a.dokumente?.map((d) => d.name) }] } } };
    });
    // anlegen oder ändern; Datum oder Stoff neu: Den Lernplan dazu rechnet der Server neu, er kommt mit dem nächsten Laden
    case "event": return withProfile(s, pid, (p) => ({ ...p, events: [...(p.events || []).filter((e) => e.id !== a.event.id), a.event] }));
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

/* ───────────────────────── 6 Ansichten ───────────────────────── */

/** Griff zwischen Seitenleiste und Mitte. Ziehen ändert die Breite, Doppelklick stellt die Vorgabe wieder her. */
function Griff({ seite, breite, setBreite }) {
  const setze = (w) => setBreite((b) => ({ ...b, [seite]: w && Math.round(Math.max(220, Math.min(w, window.innerWidth * 0.4))) }));
  const aktuell = (el) => (seite === "links" ? el.previousElementSibling : el.nextElementSibling).getBoundingClientRect().width;
  const start = (e) => {
    if (e.button !== 0) return; e.preventDefault();
    const x0 = e.clientX, w0 = aktuell(e.currentTarget), dir = seite === "links" ? 1 : -1, root = e.currentTarget.closest(".lb");
    const zieh = (m) => setze(w0 + dir * (m.clientX - x0));
    const ende = () => { removeEventListener("pointermove", zieh); removeEventListener("pointerup", ende); removeEventListener("pointercancel", ende); root.classList.remove("zieht"); };
    root.classList.add("zieht"); addEventListener("pointermove", zieh); addEventListener("pointerup", ende); addEventListener("pointercancel", ende);
  };
  return <div className={"griff " + seite} role="separator" aria-orientation="vertical" aria-label={`Breite der Seitenleiste ${seite}`} aria-valuenow={breite[seite] || undefined} tabIndex={0} title="Ziehen ändert die Breite, Doppelklick setzt zurück"
    onPointerDown={start} onDoubleClick={() => setze(null)} onKeyDown={(e) => { const n = { ArrowLeft: -20, ArrowRight: 20 }[e.key]; if (n) { e.preventDefault(); setze(aktuell(e.currentTarget) + (seite === "links" ? n : -n)); } }} />;
}

/* 6.1 Linke Seite: Assistent und Dateibaum */
const { Assistant } = assistent({ useApp, Icon });
function Sidebar() {
  const { s, p, dispatch, openLearn, open, setDialog, due, onLogout, side, setSide } = useApp();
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
  const File = (c, depth) => <button type="button" key={c.id} data-tree="1" className={active === "note:" + c.id ? "row on" : "row"} style={{ paddingLeft: 12 + depth * 16 }} onClick={() => openLearn(c.id)}>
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
    <div className="zwei"><button type="button" onClick={() => open("lernweg")}><Icon n="book" size={16} />Lernweg</button><button type="button" onClick={() => setDialog({ kind: "topic" })}><Icon n="plus" size={16} />Neues Thema lernen</button><button type="button" onClick={() => setDialog({ kind: "import" })}><Icon n="import" size={16} />Material importieren</button>
      <button type="button" onClick={() => open("calendar")}><Icon n="kal" size={16} />Kalender{exam && <span className="val rechts">{EVENT_KIND[exam.kind].label} {relDay(exam.day)}</span>}</button><button type="button" onClick={() => open("plan")}><Icon n="clock" size={16} />Lernplan{planToday > 0 && <span className="val rechts">heute {planToday}</span>}</button><button type="button" onClick={() => setDialog({ kind: "test" })}><Icon n="quiz" size={16} />Test erstellen</button></div>
    <div className="scroll" onKeyDown={onKey}>
      {!q && <div className="faellig">
        <h3>Heute fällig<span>{due.length}</span></h3>
        {due.length ? <>{due.map((c) => <button type="button" data-tree="1" className="row" key={c.id} onClick={() => openLearn(c.id)}><Dot c={c} /><span className="name">{c.id}</span><span className="val">{relDay(c.due)}</span></button>)}
          <div className="paarbtn"><button type="button" className="btn klein" onClick={() => open("quiz", "due")}>Wiederholen</button><button type="button" className="btn still klein" onClick={() => open("cards", "due")}>Karten</button></div></> : <p className="muted">Nichts fällig. Du bist auf dem Stand.</p>}
      </div>}
      <h3>Dateien</h3>
      {Object.entries(tree).map(([n, d]) => Dir(n, d, 0))}
      {!Object.keys(tree).length && <p className="muted pad">{q ? `Nichts gefunden zu „${q}“.` : "Noch keine Notizen. Lege ein Thema an oder importiere Material."}</p>}
    </div></>}
  </aside>;
}

/* 6.2 Notiz */
function NoteView({ id, view = "lernen" }) {
  const { p, dispatch, open, openNote, openLearn } = useApp();
  const c = p.concepts[id];
  const [edit, setEdit] = useState(false);
  useEffect(() => {
    const h = (e) => { if (e.detail === id) setEdit((x) => !x); };
    window.addEventListener("lb-edit", h); return () => window.removeEventListener("lb-edit", h);
  }, [id]);
  if (!c) return <Empty />;
  const journal = c.type === "journal", learn = !journal && view === "lernen";
  const patch = (x) => dispatch({ type: "patchConcept", id, patch: x });
  const bar = <div className="notebar"><span className="pfad">{c.folder.replace(/\//g, " / ")}</span>
      {!journal && <div className="ansicht" role="group" aria-label="Ansicht"><button type="button" aria-pressed={learn} onClick={() => openLearn(id)}>Lernen</button><button type="button" aria-pressed={!learn} onClick={() => openNote(id)}>Notiz</button></div>}
      {!learn &&       <button type="button" className="umschalt" aria-pressed={edit} title="Strg/Cmd + E" onClick={() => setEdit(!edit)}><Icon n={edit ? "read" : "edit"} size={16} />{edit ? "Lesen" : "Bearbeiten"}</button>}</div>;
  if (learn) return <div className="lernen-mitte">{bar}<Chat id={id} key={id} /></div>;
  return <div className="note">{bar}
    <article className="blatt">
      <h1>{c.id}</h1>
      {!journal && <Properties c={c} />}
      {!journal && !edit && <div className="aktionen">
        <button type="button" className="btn" onClick={() => openLearn(id)}>Lernen</button>
        <button type="button" className="btn still" onClick={() => open("quiz", "note:" + id)}>Quiz dazu</button>
        <button type="button" className="btn still" onClick={() => open("cards", "note:" + id)}>Karteikarten</button>
      </div>}
      {c.working && <p className="muted" role="status">Neue Aufgaben dazu entstehen gerade.</p>}<Entwuerfe c={c} />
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
function Chat({ id, embedded, onDone, onQuiz }) {
  const { p, dispatch, open, openTutor } = useApp();
  const c = p.concepts[id];
  const chat = chatOf(p, c);
  const [text, setText] = useState(""), anhang = useAnhang();
  // Kam eine Antwort nicht an, steht ihr Text wieder im Eingabefeld.
  const unsent = p.unsent[id];
  useEffect(() => { if (!unsent) return; setText((t) => t || unsent.text); anhang.zurueck(unsent.anhang); const { [id]: _, ...rest } = p.unsent; dispatch({ type: "patchProfile", patch: { unsent: rest } }); }, [unsent]);
  const log = useRef(null);
  const [lesson, setLesson] = useState(false), begin = atStart(p, chat);
  useBottom(log, !lesson);
  useLayoutEffect(() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, [chat.msgs.length, chat.typing, id]);
  const submit = (t, x) => { if ((!t.trim() && !x?.liste.length) || chat.typing) return; dispatch({ type: "userMsg", id, text: t.trim(), images: x?.images, dokumente: x?.dokumente, anhang: x }); };
  const senden = () => { if (chat.typing || anhang.laedt || (!text.trim() && !anhang.da)) return; submit(text, anhang.daten); setText(""); anhang.leeren(); };
  const chips = chat.phase === "leiter" ? ["Gib mir einen Hinweis.", "Weiß ich nicht."] : chat.phase === "verknuepfen" ? ["Mir fällt nichts ein."] : [];
  const flash = flashOf(c, "mastery");
  return <section className={embedded ? "chat embed" : "chat"} aria-label={`Tutor zu ${id}`}>
    <div className="chatkopf">
      <div className={flash ? "mini flash" : "mini"} key={flash || "x"}><b>{id}</b><Bar c={c} /><span className="tn">{num(c.mastery)}</span></div>
      <div className="chatknopf">
        {chat.msgs.length > 1 && !chat.typing && <button type="button" onClick={() => dispatch({ type: "resetChat", id })}><Icon n="reset" size={15} />Neu beginnen</button>}
      </div>
    </div>
    {!begin && <Ladder chat={chat} />}
    <div className={begin ? "log anfang" : "log"} ref={log} role="log" aria-live="polite" tabIndex={0} aria-label="Gesprächsverlauf">
      {chat.msgs[0]?.tag === "Selbst probieren" && <Nachlesen id={id} />}
      {chat.msgs.map((m) => m.who === "s" ? <p className="sys" key={m.id}>{m.text}</p> : <div className={"msg " + m.who} key={m.id}>
        {(m.rung !== undefined || m.tag) && <span className="stufe">{m.rung !== undefined ? RUNGS[m.rung] : m.tag}</span>}
        {anhangText(m) && <span className="stufe">{anhangText(m)}</span>}
        {m.text && <p>{m.text}</p>}
      </div>)}
      {begin && lesson && <Lektion id={id} onDone={() => setLesson(false)} />}
      {begin && !lesson && <div className="beibringen"><button type="button" className="btn gross" onClick={() => setLesson(true)}>Bring es mir bei</button><p className="muted">Oder schreib unten, was du schon weißt.</p></div>}
      {chat.typing && <div className="msg t tippt" aria-label="Tutor schreibt"><i /><i /><i /></div>}
      {chat.phase === "fertig" && <div className="ende">
        {onDone ? <><button type="button" className="btn" onClick={onDone}>Einheit abschließen</button><button type="button" className="btn still" onClick={onQuiz}>Noch ein Kurzquiz</button></>
          : <Weiter id={id} ask={submit} typing={chat.typing} />}
      </div>}
    </div>
    {!p.ai && <div className="eingabe"><p className="hinweis">Der Tutor braucht die KI, und sie ist gerade nicht verbunden. Quiz und Karteikarten gehen auch ohne sie.</p></div>}
    {p.ai && !(begin && lesson) && <div className="eingabe">
      {chips.length > 0 && <div className="chips" role="group" aria-label="Schnelle Antworten">{chips.map((x) => <button type="button" key={x} disabled={chat.typing} onClick={() => submit(x)}>{x}</button>)}</div>}
      {anhang.vorschau}
      <form onSubmit={(e) => { e.preventDefault(); senden(); }}>
        {anhang.knopf}
        <textarea rows={2} value={text} placeholder="Antworte oder frag nach" aria-label="Deine Antwort an den Tutor" onChange={(e) => setText(e.target.value)} onPaste={anhang.einfuegen} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); senden(); } }} />
        <button type="submit" className="btn senden" aria-label="Senden" disabled={(!text.trim() && !anhang.da) || anhang.laedt || chat.typing}><Icon n="send" /></button>
      </form>
    </div>}
  </section>;
}

/** Rechts: Lernstand und Verknüpfungen. Die Notiz ist zugeklappt, damit sie beim Lernen nichts verrät. */
function RightPanel() {
  const { p, tab, openNote, openLearn, dispatch } = useApp();
  const id = tab?.kind === "note" && p.concepts[tab.ref]?.type === "concept" ? tab.ref : tab?.kind === "session" ? tab.ref || p.last : p.last;
  const c = p.concepts[id];
  const quiet = ["quiz", "test", "cards"].includes(tab?.kind);
  if (quiet) return <aside className="side right" aria-label="Details"><div className="pad ruhe"><h3>Tutor</h3><p>{tab.kind === "quiz" ? "Im Quiz hält sich der Tutor zurück. Eine Rückmeldung bekommst du direkt nach jeder Antwort." : tab.kind === "test" ? "Im Test hilft der Tutor nicht. Danach kannst du schwache Konzepte mit ihm üben." : "Bei den Karten hält sich der Tutor zurück. Versuch dich erst selbst zu erinnern."}</p></div></aside>;
  if (!c) return <aside className="side right" aria-label="Details"><div className="pad"><h3>Details</h3><p className="muted">Sobald du ein Konzept lernst, siehst du hier deinen Stand und die Verknüpfungen.</p></div></aside>;
  const back = Object.values(p.concepts).filter((x) => x.id !== c.id && linksOf(x).includes(c.id));
  const link = (x) => <button type="button" className="row" key={x} onClick={() => p.concepts[x] && openNote(x)}>{p.concepts[x] && p.concepts[x].type !== "journal" ? <Dot c={p.concepts[x]} /> : <Icon n="file" size={14} />}<span className="name">{x}</span></button>;
  const reading = tab?.kind === "note" && tab.ref === id && tab.view === "notiz";
  return <aside className="side right" aria-label="Details">
    <div className="pad ruhe details"><h3>{c.id}</h3>{reading ? <button type="button" className="btn" onClick={() => openLearn(id)}>Dazu lernen</button> : <Properties c={c} compact />}</div>
    <div className="kontext ganz" key={p.id + c.id}>
      {!reading && <details><summary>Notiz</summary><div className="notizrechts"><Markdown body={c.body} flash={flashOf(c, "body")} /></div></details>}
      <details open={c.prereqs.length > 0}><summary>Voraussetzungen<span>{c.prereqs.length}</span></summary>{c.prereqs.map(link)}{!c.prereqs.length && <p className="muted">Keine. Du kannst direkt anfangen.</p>}</details>
      <details><summary>Backlinks<span>{back.length}</span></summary>{back.map((x) => link(x.id))}{!back.length && <p className="muted">Noch verweist keine Notiz hierher.</p>}</details>
      <details><summary>Fehlerprotokoll<span>{c.errors.length}</span></summary>{c.errors.map((e, i) => <div className="fehler" key={i}><p>{e.text}</p><small>{relDay(e.when)}</small><button type="button" className="ibtn" aria-label="Eintrag entfernen" title="Eintrag entfernen" onClick={() => dispatch({ type: "patchConcept", id: c.id, patch: { errors: c.errors.filter((_, k) => k !== i) } })}><Icon n="x" size={14} /></button></div>)}{!c.errors.length && <p className="muted">Noch keine Fehler notiert.</p>}</details>
    </div>
  </aside>;
}

/* 6.4 Graph */
function GraphView() {
  const { p, openLearn, askCreate } = useApp();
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
  const go = (id) => p.concepts[id] ? openLearn(id) : askCreate(id);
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
function TopicView({ path }) {
  const { p, openLearn, open, openTutor, setDialog } = useApp();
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
    <div className="aktionen"><button type="button" className="btn" onClick={() => openTutor((nextUp(p, path)[0] || weak[0]).id)}>Weiterlernen: {(nextUp(p, path)[0] || weak[0]).id}</button>{path && cs.length > 1 && <button type="button" className="btn still" onClick={() => setDialog({ kind: "ordnen", path })}>Thema ordnen</button>}{path && <button type="button" className="btn still" onClick={() => open("quiz", "topic:" + path)}>Quiz zu {topicOf(path)}</button>}{path && <button type="button" className="btn still" onClick={() => open("cards", "topic:" + path)}>Karteikarten</button>}{path && <button type="button" className="btn still" onClick={() => setDialog({ kind: "test", path })}>Test erstellen</button>}{folders.includes(path) && <button type="button" className="btn still" onClick={() => open("plan", path)}>Lernplan</button>}</div>
    {folders.includes(path) && <Themenplan path={path} cs={cs.filter((c) => c.folder === path)} />}
    {folders.length > 1 && <section><h2>Teilgebiete</h2>{folders.map((f) => { const x = cs.filter((c) => c.folder === f); return <button type="button" className="zeile" key={f} onClick={() => open("topic", f)}><span className="name">{topicOf(f)}</span><Bar value={avg(x)} /><span className="tn">{num(avg(x))}</span></button>; })}</section>}
    {folders.map((f) => <section key={f}><h2>{folders.length > 1 ? `Lernpfad ${topicOf(f)}` : "Lernpfad"}</h2><Lernpfad cs={cs.filter((c) => c.folder === f)} /></section>)}
    <section><h2>Am schwächsten</h2>{weak.map((c) => <button type="button" className="zeile" key={c.id} onClick={() => openLearn(c.id)}><Dot c={c} /><span className="name">{c.id}<small>{c.errors[0]?.text || (c.last_seen === null ? "Noch nie geübt" : "Keine Fehler notiert")}</small></span><span className="muted">{relDay(c.due)}</span></button>)}</section>
  </div>;
}

/* 6.6 Quiz, Test und Karteikarten: gemeinsam mit dem Handy, siehe uebungen.jsx */
const { Quiz, TestView, CardsView } = uebungen({ useApp, Bar, Dot, Icon, relDay, num });

/* 6.7 Lerneinheit */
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
  const at = { rueck: 0, frei: 1, warm: 1, lektion: 2, quiz: 4, ende: 5 }[step] ?? (["vorwissen", "leiter", "transfer"].includes(chat.phase) ? 3 : 4);
  // Was schon sitzt, braucht keine Lektion mehr. Ohne KI gibt es keine.
  const [learn] = useState(() => (p.ai && c && !isSafe(c) ? "lektion" : "chat"));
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
      <div className="aktionen"><button type="button" className="btn" onClick={() => setStep(learn)}>{learn === "lektion" ? "Weiter zur Lektion" : "Weiter zum Tutor"}</button>{due.length > 0 && <button type="button" className="btn still" onClick={() => setStep("warm")}>Vorher kurz wiederholen</button>}{last && <button type="button" className="btn still" onClick={() => openNote(last.id)}>Mit der Notiz vergleichen</button>}</div></div>}
    {step === "warm" && <div className="blatt"><h1>Aufwärmen</h1><Quiz refId="due" embedded skipEstimate onDone={() => setStep(learn)} /></div>}
    {step === "lektion" && <Lektion id={id} onDone={() => setStep("chat")} onSkip={() => setStep("chat")} />}
    {step === "chat" && <Chat id={id} embedded onDone={finish} onQuiz={() => setStep("quiz")} />}
    {step === "quiz" && <div className="blatt"><h1>{id}</h1><Quiz refId={"note:" + id} embedded onDone={finish} /></div>}
    {step === "ende" && <div className="blatt"><h1>Geschafft für heute</h1><p>Diese Notizen haben sich verändert:</p>
      {changed.map((x) => <button type="button" className="zeile" key={x.id} onClick={() => openNote(x.id)}><Dot c={x} /><span className="name">{x.id}<small>{describeChange(start[x.id], x)}</small></span></button>)}
      <div className="aktionen"><button type="button" className="btn" onClick={() => openNote(title)}>Sitzungsnotiz öffnen</button><button type="button" className="btn still" onClick={() => close(tabId)}>Einheit schließen</button></div></div>}
  </div>;
}

/* 6.8 Lernplan */
function PlanView({ preset }) {
  const { p, dispatch, open, planGo: go, setDialog } = useApp();
  const plans = p.plans || {};
  const ev = preset?.startsWith("neu:") ? (p.events || []).find((e) => e.id === preset.slice(4)) : null;
  const [cur, setCur] = useState(ev ? Object.values(plans).find((x) => x.eventId === ev.id)?.id : plans[preset] ? preset : Object.values(plans).find((x) => !preset || x.path === preset)?.id);
  const plan = plans[planId(cur)];
  const topics = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder))];
  const [edit, setEdit] = useState(!plan);
  const [am, setAm] = useState(null); // neues Datum des Termins, zu dem der Plan gehört
  const blank = { path: topics[0] || "", cids: [], eventId: null, end: 13, minutes: p.minutes, days: [true, true, true, true, true, false, true] };
  const [f, setF] = useState(() => ev ? { ...blank, path: ev.path, cids: ev.cids, eventId: ev.id, end: Math.max(1, ev.day - 1) } : { ...blank, ...(preset && !plans[preset] ? { path: preset } : {}) });
  if (!topics.length) return <Empty />;
  const nameOf = (x) => (p.events || []).find((e) => e.id === x.eventId)?.title || topicOf(x.path);
  const save = (x) => dispatch({ type: "patchProfile", patch: { plans: { ...plans, [x.id]: x } } });
  const termin = f.eventId ? (p.events || []).find((e) => e.id === f.eventId) : null, tag = termin ? am ?? termin.day : 0;
  if (edit) return <div className="blatt plan"><h1>{termin ? `Lernplan für ${termin.title}` : "Lernplan erstellen"}</h1><form onSubmit={(e) => { e.preventDefault();
    // Ein anderes Datum verschiebt den Termin selbst, sonst stünde er im Kalender noch am alten Tag.
    if (termin && tag !== termin.day) dispatch({ type: "event", event: { ...termin, day: tag } });
    const x = requestPlan(termin ? { ...f, path: termin.path, cids: termin.cids, end: Math.max(0, tag - 1) } : f, f.eventId ? Object.values(plans).find((y) => y.eventId === f.eventId) : undefined); save(x); setCur(x.id); setAm(null); setEdit(false); }}>
    {termin ? <><label>{termin.title} am<input type="date" required min={isoDay(1)} max={isoDay(120)} value={isoDay(tag)} onChange={(e) => e.target.value && setAm(clamp(dayOffset(e.target.value), 1, 120))} /></label>
      <p className="muted">Der Plan endet am Tag davor. <button type="button" className="wl" onClick={() => setDialog({ kind: "event", id: termin.id })}>Stoff am Termin ändern</button></p></> : <>
    <label>Thema<select value={f.path} onChange={(e) => setF({ ...f, path: e.target.value, cids: [] })}>{[...new Set([f.path, ...topics])].map((t) => <option key={t} value={t}>{t.replace(/\//g, " / ")}</option>)}</select></label>
    {f.cids.length > 0 && <p>Nur diese Konzepte: {f.cids.join(", ")}. <button type="button" className="wl" onClick={() => setF({ ...f, cids: [] })}>Ganzes Thema nehmen</button></p>}
    <label>Ziel oder Prüfung am<input type="date" required min={isoDay(1)} max={isoDay(120)} value={isoDay(f.end)} onChange={(e) => e.target.value && setF({ ...f, end: clamp(dayOffset(e.target.value), 1, 120) })} /></label></>}
    <div><p className="feld">Minuten am Lerntag</p><div className="wahl" role="group" aria-label="Minuten am Lerntag">{[10, 15, 30, 45].map((m) => <button type="button" key={m} aria-pressed={f.minutes === m} onClick={() => setF({ ...f, minutes: m })}>{m}</button>)}</div></div>
    <div><p className="feld">Lerntage</p><div className="wahl" role="group" aria-label="Lerntage">{DAYS.map((d, i) => <button type="button" key={d} aria-pressed={f.days[i]} onClick={() => setF({ ...f, days: f.days.map((x, k) => k === i ? !x : x) })}>{d}</button>)}</div></div>
    <div className="aktionen"><button type="submit" className="btn" disabled={!f.days.some(Boolean) || !scopeOf(p, termin || f).length}>Plan vorschlagen</button>{plan && <button type="button" className="btn still" onClick={() => setEdit(false)}>Abbrechen</button>}</div></form></div>;
  const by = {}; plan.items.forEach((x) => (by[x.day] ||= []).push(x)); const done = plan.items.filter((x) => x.done).length;
  const change = (id, x) => save({ ...plan, items: plan.items.map((y) => y.id === id ? { ...y, ...x } : y).sort((a, b) => a.day - b.day) });
  const nextDay = (d) => { for (let k = d + 1; k <= plan.end; k++) if (plan.days[weekday(k)]) return k; return null; };
  const others = Object.keys(plans);
  return <div className="blatt plan">{others.length > 1 && <div className="wahl" role="group" aria-label="Lernpläne">{others.map((k) => <button type="button" key={k} aria-pressed={k === cur} onClick={() => setCur(k)}>{nameOf(plans[k])}</button>)}</div>}
    <p className="pfad">Lernplan bis {fmtDate(plan.end)}</p><h1>{nameOf(plan)}</h1>
    {plan.pending && <p role="status">Der Plan wird berechnet.</p>}
    {plan.items.length > 0 && <div className="qkopf"><span>{done} von {plan.items.length} Schritten erledigt</span><Bar value={done / plan.items.length} /></div>}
    {plan.missing > 0 && <p className="warnung">{plan.missing === 1 ? "Ein Schritt passt" : `${plan.missing} Schritte passen`} nicht mehr vor das Ziel. Plane mehr Minuten, mehr Lerntage oder ein späteres Datum ein.</p>}
    {Object.entries(by).map(([d, xs]) => <section key={d} className={+d === 0 ? "heute" : ""}><h2>{+d === 0 ? "Heute" : `${DAYS[weekday(+d)]}, ${fmtDate(+d).slice(0, 6)}`}<span>{xs.reduce((a, x) => a + x.min, 0)} Min.</span></h2>
      {xs.map((x) => { const nd = x.kind === "test" ? null : nextDay(x.day); return <div className={x.done ? "schritt fertig" : "schritt"} key={x.id}><input type="checkbox" checked={x.done} aria-label="Erledigt" onChange={(e) => change(x.id, { done: e.target.checked })} />
        <button type="button" className="name" onClick={() => go({ ...x, path: plan.path, cids: plan.cids })}>{x.cid || topicOf(plan.path)}<small>{PLAN_KIND[x.kind]}, {x.min} Min.</small></button>{nd !== null && !x.done && <button type="button" className="spaeter" onClick={() => change(x.id, { day: nd })}>Verschieben</button>}</div>; })}</section>)}
    <div className="aktionen"><button type="button" className="btn still" onClick={() => { setF({ ...plan, end: Math.max(1, plan.end) }); setAm(null); setEdit(true); }}>Plan ändern</button><button type="button" className="btn still" onClick={() => { setF({ ...blank, path: topics.find((t) => !Object.values(plans).some((x) => x.path === t)) || topics[0] }); setEdit(true); }}>Weiteren Plan erstellen</button><button type="button" className="btn still" onClick={() => open("calendar")}>Im Kalender ansehen</button><button type="button" className="btn still" onClick={() => setDialog({ kind: "test", path: plan.path })}>Test erstellen</button><button type="button" className="btn still" onClick={() => { const rest = others.find((k) => k !== cur); const n = { ...plans }; delete n[cur]; dispatch({ type: "patchProfile", patch: { plans: n } }); setCur(rest); if (!rest) { setF(blank); setEdit(true); } }}>Plan löschen</button></div></div>;
}

/* 6.9 Kalender: eigene Einträge, dazu die Schritte aus den Lernplänen und fällige Wiederholungen */
const EVENT_KIND = {
  schularbeit: { label: "Schularbeit", color: "var(--rot)", exam: true }, test: { label: "Test", color: "var(--unsicher)", exam: true },
  hausuebung: { label: "Hausübung", color: "var(--sicher)" }, sonstiges: { label: "Sonstiges", color: "var(--neu)" },
};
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
  return <div className="blatt leerseite"><h1>Womit möchtest du anfangen?</h1><p>Nenne ein Thema oder gib dem Tutor Material. Er bereitet es in Stufen für dich auf.</p>
    <div className="aktionen"><button type="button" className="btn" onClick={() => setDialog({ kind: "topic" })}>Neues Thema lernen</button><button type="button" className="btn still" onClick={() => setDialog({ kind: "import" })}>Material importieren</button><button type="button" className="btn still" onClick={() => setPalette(true)}>Befehle anzeigen</button></div></div>;
}

/* ───────────────────────── 7 Dialoge ───────────────────────── */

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
      setResult(r); setItems(toItems(r)); setFolder(r.path || hint.trim() || "Eingang"); setStep("vorschlag");
    } catch (e) { if (!gone.current) { setMsg(e.message); setStep("quelle"); } } };
  const ok = validItems(items, p);
  const create = () => { const f = cleanFolder(folder); unused.current = null;
    const cs = fromItems(ok, items, p, (x) => { const c = newConcept(x.name.trim(), f, result.name, { sourceId: result.id, pages: kind === "foto" ? [x.page ?? 0] : [] }); return { ...c, body: `${c.body}\n## Aus dem Material\n${x.note}\n` }; });
    dispatch({ type: "addConcepts", items: cs }); setFolder(f); setMade(cs.map((c) => c.id)); setStep("fertig"); };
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

function EventDialog({ id, day, onClose }) {
  const { p, dispatch, open } = useApp();
  const old = (p.events || []).find((e) => e.id === id);
  const topics = [...new Set(Object.values(p.concepts).filter((c) => c.type !== "journal").map((c) => c.folder))];
  const [f, setF] = useState(old || { id: uid(), title: "", kind: "schularbeit", day: day ?? 0, path: "", cids: [], note: "", done: false });
  const [plan, setPlan] = useState(false);
  const exam = EVENT_KIND[f.kind].exam, canPlan = exam && f.day > 0 && scopeOf(p, f).length > 0 && !Object.values(p.plans || {}).some((x) => x.eventId === f.id);
  const title = f.title.trim() || (f.path ? `${EVENT_KIND[f.kind].label} ${topicOf(f.path)}` : "");
  return <Modal title={old ? "Eintrag bearbeiten" : "Neuer Eintrag"} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!title) return; const n = { ...f, title, path: f.path.trim() };
    dispatch({ type: "event", event: n }); onClose(); if (plan && canPlan) open("plan", "neu:" + f.id); }}>
    <div className="wahl" role="group" aria-label="Art">{Object.entries(EVENT_KIND).map(([k, v]) => <button type="button" key={k} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{v.label}</button>)}</div>
    <label>Titel<input data-autofocus value={f.title} placeholder={title || "Schularbeit Mathematik"} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
    <div className="felder"><label>Datum<input type="date" required value={isoDay(f.day)} onChange={(e) => e.target.value && setF({ ...f, day: dayOffset(e.target.value) })} /></label>
      <label>Fach oder Thema<input list="themen" value={f.path} placeholder="Geschichte" onChange={(e) => setF({ ...f, path: e.target.value, cids: [] })} /><datalist id="themen">{[...new Set(topics.flatMap((t) => [t, t.split("/")[0]]))].map((t) => <option key={t} value={t} />)}</datalist></label></div>
    <Stoff titel="Was kommt vor?" value={f} onChange={(x) => setF((o) => ({ ...o, ...x }))} />
    <label>Notiz<input value={f.note} placeholder="Buch Seite 40 bis 46" onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
    {canPlan && <label className="haken"><input type="checkbox" checked={plan} onChange={(e) => setPlan(e.target.checked)} />Danach einen Lernplan bis zum Tag davor erstellen</label>}
    <div className="aktionen"><button type="submit" className="btn" disabled={!title}>Speichern</button>{old && <button type="button" className="btn still" onClick={() => { dispatch({ type: "delEvent", id: f.id }); onClose(); }}>Löschen</button>}</div></form></Modal>;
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

const tabTitle = (t) => t.kind === "lernweg" ? "Lernweg" : t.kind === "note" ? t.ref : t.kind === "graph" ? "Graph" : t.kind === "topic" ? (t.ref ? topicOf(t.ref) : "Lernstand")
  : t.kind === "session" ? "Lerneinheit" : t.ref === "due" ? (t.kind === "cards" ? "Karten: fällig" : "Wiederholung") : t.kind === "test" ? `Test: ${topicOf(t.ref.split("|")[1]) || "Alle Themen"}` : t.kind === "plan" ? "Lernplan" : t.kind === "calendar" ? "Kalender"
  : `${t.kind === "cards" ? "Karten" : "Quiz"}: ${topicOf(t.ref.replace(/^(note|topic):/, ""))}`;
const TAB_ICON = { lernweg: "book", note: "file", graph: "graph", topic: "list", session: "book", quiz: "quiz", test: "quiz", cards: "cards", plan: "clock", calendar: "kal" };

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
    <div className="tabs" role="tablist" aria-label="Offene Tabs" ref={strip} onKeyDown={onKey}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-lb-tab")) e.preventDefault(); }}
      onDrop={(e) => { const d = e.dataTransfer.getData("application/x-lb-tab"); if (!d) return; e.preventDefault(); const x = JSON.parse(d); dispatch({ type: "moveTab", from: x.from, id: x.id, to: index }); }}>
      {pane.tabs.map((t) => <div key={t.id} className={t.id === pane.active ? "tab on" : "tab"} draggable
        onDragStart={(e) => { e.dataTransfer.setData("application/x-lb-tab", JSON.stringify({ from: index, id: t.id })); e.dataTransfer.effectAllowed = "move"; }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-lb-tab")) { e.preventDefault(); e.stopPropagation(); } }}
        onDrop={(e) => { const d = e.dataTransfer.getData("application/x-lb-tab"); if (!d) return; e.preventDefault(); e.stopPropagation(); const x = JSON.parse(d); if (x.id !== t.id) dispatch({ type: "moveTab", from: x.from, id: x.id, to: index, before: t.id }); }}
        onAuxClick={(e) => e.button === 1 && dispatch({ type: "close", pane: index, id: t.id })}>
        <button type="button" role="tab" aria-selected={t.id === pane.active} tabIndex={t.id === pane.active ? 0 : -1} onClick={() => dispatch({ type: "activate", pane: index, id: t.id })}><Icon n={TAB_ICON[t.kind]} size={15} /><span>{tabTitle(t)}</span></button>
        <button type="button" className="zu" aria-label={`${tabTitle(t)} schließen`} onClick={() => dispatch({ type: "close", pane: index, id: t.id })}><Icon n="x" size={14} /></button></div>)}
    </div>
    {/* Alle Tabs bleiben eingehängt, damit Quiz und Lerneinheit ihren Stand behalten. */}
    {pane.tabs.map((t) => <div className="inhalt" role="tabpanel" aria-label={tabTitle(t)} key={p.id + t.id} hidden={t.id !== pane.active}>
      {t.kind === "note" ? <NoteView id={t.ref} view={t.view} /> : t.kind === "lernweg" ? <div className="blatt"><Lernweg /></div> : t.kind === "graph" ? <GraphView /> : t.kind === "topic" ? <TopicView path={t.ref} /> : t.kind === "session" ? <Session target={t.ref} tabId={t.id} /> : t.kind === "test" ? <TestView id={t.ref} /> : t.kind === "cards" ? <CardsView refId={t.ref} /> : t.kind === "plan" ? <PlanView key={t.ref} preset={t.ref} /> : t.kind === "calendar" ? <CalendarView /> : <Quiz refId={t.ref} />}
    </div>)}
    {!pane.tabs.length && <div className="inhalt" onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-lb-tab")) e.preventDefault(); }}
      onDrop={(e) => { const d = e.dataTransfer.getData("application/x-lb-tab"); if (!d) return; e.preventDefault(); const x = JSON.parse(d); dispatch({ type: "moveTab", from: x.from, id: x.id, to: index }); }}><div className="blatt"><Lernweg /></div></div>}
  </section>;
}

/** `start` kommt aus load(). `onError` zeigt eine Meldung, `onLogout` meldet ab. */
export default function Desktop({ start, onError, onLogout }) {
  const [s, dispatch, store] = useServer(reducer, start, onError);
  const [dialog, setDialog] = useState(null);
  const [palette, setPalette] = useState(false);
  const [side, setSide] = useState("dateien");
  const [left, setLeft] = useState(() => window.innerWidth >= 1100);
  const [right, setRight] = useState(() => window.innerWidth >= 1100);
  const [breite, setBreite] = useState(() => { try { return JSON.parse(localStorage.getItem("lb-breite")) || {}; } catch { return {}; } });
  useEffect(() => { try { localStorage.setItem("lb-breite", JSON.stringify(breite)); } catch { /* privater Modus */ } }, [breite]);
  const p = s.profiles[s.active];
  applyRules(p);
  const due = Object.values(p.concepts).filter(isDue).sort((a, b) => a.due - b.due);
  const fresh = Object.values(p.concepts).filter((c) => c.type !== "journal" && c.last_seen === null);
  const pane = p.panes[p.focus];
  const tab = pane.tabs.find((t) => t.id === pane.active) || null;

  useEffect(() => {
    const a = window.matchMedia("(min-width:1100px)"), b = window.matchMedia("(min-width:700px)");
    const f = () => { setLeft(a.matches); setRight(a.matches && b.matches); };
    a.addEventListener("change", f); b.addEventListener("change", f);
    return () => { a.removeEventListener("change", f); b.removeEventListener("change", f); };
  }, []);

  const drawer = () => { if (window.innerWidth < 1100) setLeft(false); if (window.innerWidth < 700) setRight(false); };
  const open = (kind, ref = "") => { drawer(); dispatch({ type: "open", tab: { id: `${kind}:${ref}`, kind, ref } }); };
  const show = (id, view) => { drawer(); dispatch({ type: "open", tab: note(id, view) }); };
  const openNote = (id) => show(id, "notiz");
  /** Öffnet den Lern-Chat in der Mitte und lässt das Gespräch, wie es ist. */
  const openLearn = (id) => { show(id, "lernen"); if (matchMedia("(pointer:fine)").matches) setTimeout(() => document.querySelector(".pane.fokus .inhalt:not([hidden]) .eingabe textarea, .mitte:not(.geteilt) .inhalt:not([hidden]) .eingabe textarea")?.focus({ preventScroll: true }), 60); };
  const openTutor = (id) => { if (p.chats[id]?.phase === "fertig") dispatch({ type: "resetChat", id }); openLearn(id); };
  /** Weiter im Lernweg, ohne Ziel mit dem, was als Nächstes dran ist. */
  const learnNext = () => { const c = nextUp(p)[0]; if (c) openTutor(c.id); else setDialog({ kind: "topic" }); };
  const startSession = (id) => {
    const cs = Object.values(p.concepts).filter((c) => c.type !== "journal");
    const target = id || nextUp(p)[0]?.id || [...cs].sort((a, b) => a.mastery - b.mastery)[0]?.id;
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
    { label: "Lernen: weiter im Lernweg", icon: "book", run: learnNext },
    { label: "Lerneinheit mit Rückblick starten", icon: "book", run: () => startSession() },
    { label: "Lernweg öffnen", alt: "start stamm ast blatt", icon: "book", run: () => open("lernweg") },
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
    { label: "Neues Thema lernen", icon: "plus", run: () => setDialog({ kind: "topic" }) },
    { label: "Graph öffnen", icon: "graph", run: () => open("graph") },
    { label: "Lesen und Bearbeiten wechseln", icon: "edit", key: "Strg E", run: editNote },
    { label: p.panes.length > 1 ? "Geteilte Ansicht schließen" : "Ansicht teilen", alt: "split view", icon: "split", key: "Strg #", run: () => dispatch({ type: "split" }) },
    { label: s.theme === "dark" ? "Helles Design" : "Dunkles Design", alt: "theme light dark", icon: s.theme === "dark" ? "sun" : "moon", run: toggleTheme },
    ...Object.values(s.profiles).filter((x) => x.id !== p.id).map((x) => ({ label: `Profil wechseln: ${x.name}`, icon: "right", run: () => dispatch({ type: "profile", id: x.id }) })),
    { label: "Einführung für ein neues Profil", alt: "onboarding", icon: "plus", run: () => setDialog({ kind: "onboarding", fresh: true }) },
    { label: "Lernregeln einstellen", alt: "mastery schwellen punkte einstellungen", icon: "list", run: () => setDialog({ kind: "rules" }) },
    { label: "Abmelden", icon: "x", run: onLogout },
    ...Object.values(p.concepts).map((c) => ({ label: `${c.id}.md`, alt: c.folder, icon: "file", run: () => (c.type === "journal" ? openNote : openLearn)(c.id) })),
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

  const app = { s, p, store, dispatch, due, tab, open, openNote, openTutor, openLearn, startSession, createTest, planGo, openTarget, onLogout, side, setSide, setDialog, setPalette,
    askCreate: (name) => setDialog({ kind: "create", name }),
    close: (id) => { const k = p.panes.findIndex((x) => x.tabs.some((t) => t.id === (id || pane.active))); if (k >= 0) dispatch({ type: "close", pane: k, id: id || pane.active }); } };
  const endDialog = () => setDialog(null);

  return <Ctx.Provider value={app}><style>{CSS}</style>
    <div className="lb" data-lb-theme={s.theme} data-niveau={p.level} style={{ "--bl": breite.links ? breite.links + "px" : undefined, "--br": breite.rechts ? breite.rechts + "px" : undefined }}>
      <header className="kopf">
        <IconBtn n="left" label="Dateibaum ein- und ausblenden" aria-pressed={left} onClick={() => { setLeft(!left); if (window.innerWidth < 700) setRight(false); }} />
        <strong>Lernbegleiter</strong>
        <button type="button" className="palbtn" onClick={() => setPalette(true)}><Icon n="cmd" size={16} /><span>Befehle</span><kbd>Strg P</kbd></button>
        <button type="button" className="lernen" onClick={learnNext}><Icon n="book" size={16} /><span>Lernen</span></button>
        <IconBtn n="graph" label="Graph öffnen" onClick={() => open("graph")} />
        <IconBtn n="split" label={p.panes.length > 1 ? "Geteilte Ansicht schließen" : "Ansicht teilen"} aria-pressed={p.panes.length > 1} onClick={() => dispatch({ type: "split" })} />
        <IconBtn n={s.theme === "dark" ? "sun" : "moon"} label={s.theme === "dark" ? "Helles Design" : "Dunkles Design"} onClick={toggleTheme} />
        <button type="button" className="ibtn tutorbtn" aria-pressed={right} title="Lernstand und Verknüpfungen ein- und ausblenden" onClick={() => { setRight(!right); if (window.innerWidth < 1100) setLeft(false); }}><Icon n="right" /><span>Details</span></button>
      </header>
      <main className="koerper">
        {left && <><div className="decke links" onClick={() => setLeft(false)} /><Sidebar key={p.id} /><Griff seite="links" breite={breite} setBreite={setBreite} /></>}
        <div className={p.panes.length > 1 ? "mitte geteilt" : "mitte"}>{p.panes.map((_, i) => <Pane index={i} key={p.id + i} />)}</div>
        {right && <><div className="decke rechts" onClick={() => setRight(false)} /><Griff seite="rechts" breite={breite} setBreite={setBreite} /><RightPanel /></>}
      </main>
      <footer className="fuss"><button type="button" onClick={() => open("quiz", "due")}>{due.length} fällig</button><span aria-hidden="true">·</span><button type="button" onClick={() => fresh.length ? openNote(fresh[0].id) : open("topic", "")}>{fresh.length} neu heute</button><span aria-hidden="true">·</span><span title={p.ranking.map((r, i) => `${i + 1}. ${r.name}: ${r.current} (Rekord ${r.best}${r.joker ? "" : ", Joker verbraucht"})`).join("\n")}>Streak {p.streak} {p.streak === 1 ? "Tag" : "Tage"} · Rekord {p.streakInfo.best}{p.ranking.length > 1 && ` · Platz ${p.ranking.findIndex((r) => r.id === p.id) + 1} von ${p.ranking.length}`}</span><span className="rechts">{p.ai ? "" : "KI nicht verbunden"}</span><span>{p.name}</span></footer>
      {palette && <Palette commands={commands} onClose={() => setPalette(false)} />}
      {dialog?.kind === "import" && <ImportDialog onClose={endDialog} />}
      {dialog?.kind === "ordnen" && <OrdnenDialog path={dialog.path} onClose={endDialog} />}
      {dialog?.kind === "topic" && <TopicDialog start={dialog.thema} tid={dialog.tid} old={dialog.old} onClose={endDialog} />}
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
.lb .eingabe form{display:flex;gap:8px;align-items:stretch}.lb .eingabe textarea{resize:none}.lb .senden{padding:0 12px}.lb .anhang{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px}.lb .anhang>div{position:relative}.lb .msg.u .stufe{color:inherit}.lb .anhang img{display:block;height:80px;min-width:80px;max-width:130px;object-fit:cover;border-radius:8px;border:1px solid var(--linie)}.lb .anhang .dok{display:flex;align-items:center;height:80px;max-width:180px;padding:0 36px 0 10px;border-radius:8px;border:1px solid var(--linie);font-size:13px;overflow:hidden;overflow-wrap:anywhere}.lb .anhang button{position:absolute;top:2px;right:2px;width:28px;height:28px;min-width:0;min-height:0;padding:0;display:grid;place-items:center;background:var(--leiste);border-radius:50%}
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
@media(max-width:759px){.lb .geteilt{flex-direction:column}.lb .pane+.pane{border-left:0;border-top:1px solid var(--linie)}}
@media(max-width:1099px){.lb .left{position:absolute;z-index:31;inset:0 auto 0 0;width:min(300px,86vw);box-shadow:var(--schatten)}.lb .decke.links{display:block;position:absolute;inset:0;z-index:30;background:#0007}}
@media(max-width:899px){.lb .palbtn kbd,.lb .palbtn span,.lb .tutorbtn span{display:none}.lb .right{width:320px}.lb .blatt{padding-inline:18px}}
@media(max-width:699px){.lb .tag-z{min-height:58px}.lb .chip{font-size:0;height:7px;padding:0}.lb .mehr{font-size:12px;padding:0}.lb .kalender{padding-inline:12px}.lb .right{position:absolute;z-index:31;inset:0 0 0 auto;width:min(420px,94vw);box-shadow:var(--schatten)}.lb .decke.rechts{display:block;position:absolute;inset:0;z-index:30;background:#0007}.lb .tutorbtn span{display:inline}.lb .prop{grid-template-columns:minmax(0,130px) minmax(0,1fr)}.lb .fuss .rechts{display:none}.lb .fuss span:last-child{margin-left:auto}.lb .lernen span{display:none}.lb .kopf .ibtn[aria-label*=teil]{display:none}}
@media(max-width:479px){.lb .raten kbd{display:none}.lb .raten{gap:5px}.lb .raten button{font-size:14px}.lb .kopf strong{display:none}.lb .palbtn{margin-left:auto}}
@media(pointer:coarse){.lb .row,.lb .chips button,.lb .umschalt,.lb .chatknopf button,.lb summary,.lb .zwei button{min-height:44px}.lb .kopf{height:52px}.lb .kopf button{height:44px;min-width:40px}.lb .tabs{height:46px}.lb .zu{padding:12px 8px}.lb .btn{min-height:44px}}
@media(prefers-reduced-motion:reduce){.lb .tippt i,.lb .lauf{animation:none}.lb *{transition:none!important}}
.lb .left{transition:width .15s}.lb .left.breit{width:348px}
.lb .griff{flex:none;width:7px;margin:0 -3px;z-index:20;cursor:col-resize;touch-action:none}.lb .griff:hover,.lb .griff:focus-visible,.lb.zieht .griff:active{background:var(--akzent);opacity:.5}.lb.zieht{cursor:col-resize;user-select:none}.lb.zieht .left{transition:none}
@media(min-width:1100px){.lb .left,.lb .left.breit{width:var(--bl,272px)}.lb .left.breit{width:var(--bl,348px)}.lb .right{width:var(--br,372px)}}
@media(min-width:1100px) and (max-width:1239px){.lb .right{width:var(--br,340px)}}
@media(max-width:1099px){.lb .griff{display:none}}
.lb .stoffwahl{max-height:240px;overflow-y:auto;border:1px solid var(--linie);border-radius:8px;padding:4px 10px;margin-bottom:12px}.lb .stoffwahl summary{padding:7px 0;cursor:pointer}.lb .stoffwahl summary small{margin-left:8px;color:var(--leise)}.lb .stoffwahl .haken{padding-left:18px}
.lb .seitenwahl{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px 12px 6px}.lb .seitenwahl button{display:flex;align-items:center;justify-content:center;gap:7px;padding:6px;border-radius:6px;color:var(--leise)}.lb .seitenwahl button:hover{background:var(--hover)}.lb .seitenwahl [aria-pressed=true]{background:var(--hover);color:var(--stark);font-weight:500}
.lb .assistent{flex:1;display:flex;flex-direction:column;min-height:0}.lb .assistent .log{flex:1;overflow-y:auto}.lb .assistent .msg p{white-space:pre-wrap}
.lb .vorschlag{align-self:stretch;border:1px solid var(--linie);border-radius:8px;padding:10px 12px;background:var(--bg);overflow-wrap:break-word}.lb .vorschlag b{color:var(--stark);font-weight:600}.lb .vorschlag ul{list-style:none;color:var(--leise);font-size:14px;margin-top:2px}
.lb .vorschlag .aktionen{margin-top:8px}.lb .vorschlag .btn.klein,.lb .btn.alle{margin:0}.lb .btn.alle{align-self:flex-start}.lb .vorschlag.verworfen{opacity:.6}
.lb .neu-chat{color:var(--leise);font-size:14px;padding:6px 0 0}
.lb .fotos{display:flex;flex-wrap:wrap;gap:10px;margin-top:8px}.lb .fotos>*{position:relative;display:block}.lb .fotos img{display:block;height:130px;max-width:100%;border-radius:6px;border:1px solid var(--linie)}.lb .fotos .ibtn{position:absolute;top:4px;right:4px;background:var(--leiste)}
.lb .vorschlaege li{flex-wrap:wrap}.lb .vorschlaege li>input:not([type=checkbox]){flex:1}.lb .vorschlaege li>small{flex-basis:100%;padding-left:28px}
.lb input[type=file]{padding:7px}
`;
