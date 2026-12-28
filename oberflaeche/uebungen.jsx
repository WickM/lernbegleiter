/*
 * Quiz, Test und Karteikarten für Computer und Handy. Aufgaben und Bewertung kommen vom Server.
 * `uebungen(teile)` bekommt die Bausteine der jeweiligen Oberfläche und liefert die Ansichten.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { emptyAnswer, isAnswered, showAnswer, uid } from "./verbindung.js";

export const TYPES = { offen: { label: "Offene Frage" }, rechnen: { label: "Rechnen" }, luecke: { label: "Lückentext" }, zuordnen: { label: "Zuordnen" }, reihe: { label: "Reihenfolge" }, mc: { label: "Multiple Choice" } };
const RATE = [["Nochmal", "nochmal"], ["Schwer", "schwer"], ["Gut", "gut"], ["Leicht", "leicht"]];
const verdict = (n) => (n === 1 ? "Richtig" : n ? "Teilweise richtig" : "Noch nicht");
const points = (n) => String(n).replace(".", ",");
const titleOf = (ref) => (ref === "due" ? "Wiederholung" : ref.replace(/^(note|topic):/, "").split("/").pop() || "Alle Themen");

export function uebungen({ useApp, Bar, Dot, Icon, relDay, num }) {
  /** Lädt einen Durchlauf. Mit `again` beginnt ein neuer. */
  function useRun(cfg) {
    const { store } = useApp(), [x, setX] = useState({ status: "laden" }), [n, setN] = useState(0);
    useEffect(() => { let on = true; setX({ status: "laden" });
      store.startRun(cfg).then((r) => on && setX({ status: "da", ...r, ids: r.tasks.map(uid) }), (e) => on && setX({ status: e.status === 404 ? "leer" : "fehler", text: e.message }));
      return () => { on = false; }; }, [n]);
    return [x, () => setN(n + 1)];
  }

  /** Keine Aufgaben da: erklären, warum, und anbieten, was möglich ist. */
  function Nothing({ run, title, refId, again, onDone, children }) {
    const { p, store } = useApp(), [msg, setMsg] = useState("");
    const c = typeof refId === "string" && refId.startsWith("note:") ? p.concepts[refId.slice(5)] : null;
    const working = useRef(false);
    useEffect(() => { if (working.current && !c?.working) again(); working.current = !!c?.working; }, [c?.working]);
    if (run.status === "laden") return <div className="blatt quiz"><p className="muted" role="status">Aufgaben werden geladen.</p></div>;
    return <div className="blatt quiz"><h1>{title}</h1>
      <p role="status">{run.status === "fehler" ? run.text : c?.working ? "Die Aufgaben dazu entstehen gerade. Das dauert meist ein paar Minuten." : refId === "due" ? "Gerade ist nichts fällig, oder es gibt dazu noch keine Aufgaben." : run.text}</p>
      {!c?.working && c && !p.ai && run.status === "leer" && <p className="muted">Neue Aufgaben erstellt die KI. Sie ist gerade nicht verbunden.</p>}
      {msg && <p className="warnung" role="alert">{msg}</p>}
      <div className="aktionen">
        {run.status === "leer" && c && p.ai && !c.working && <button type="button" className="btn" onClick={() => store.createTasks(c.id).catch((e) => setMsg(e.message))}>Aufgaben erstellen lassen</button>}
        {run.status === "fehler" && <button type="button" className="btn" onClick={again}>Noch einmal versuchen</button>}
        {onDone && <button type="button" className="btn still" onClick={onDone}>Weiter</button>}{children}</div></div>;
  }

  /** Eine Aufgabe. sol ist nach der Bewertung die Lösung. */
  function Task({ x, v, set, locked, sol }) {
    const name = useMemo(uid, []);
    const put = (i, y) => set(v.map((z, k) => (k === i ? y : z)));
    if (x.t === "luecke") { const parts = x.q.split("____");
      return <p className="luecke">{parts.map((s, i) => <React.Fragment key={i}>{s}{i < parts.length - 1 && <input value={v[i]} readOnly={locked} aria-label={`Lücke ${i + 1}`} autoComplete="off" autoCapitalize="off" spellCheck={false} style={{ width: "12ch" }} onChange={(e) => put(i, e.target.value)} />}</React.Fragment>)}</p>; }
    return <><h2 className="frage">{x.q}</h2>
      {x.t === "mc" && <div className="optionen" role="radiogroup" aria-label="Antworten">{x.opts.map((o, i) => <label key={o} className={sol === o ? "ok" : sol !== undefined && i === v ? "nein" : v === i ? "an" : ""}><input type="radio" name={name} checked={v === i} disabled={locked} onChange={() => set(i)} />{o}</label>)}</div>}
      {x.t === "zuordnen" && <div className="paare">{x.left.map((l, i) => <label key={l}><b>{l}</b><select value={v[i]} disabled={locked} onChange={(e) => put(i, e.target.value)}><option value="">Auswählen</option>{x.right.map((r) => <option key={r}>{r}</option>)}</select></label>)}</div>}
      {x.t === "reihe" && <ol className="reihe">{v.map((s, i) => { const go = (d) => { const n = [...v]; [n[i], n[i + d]] = [n[i + d], n[i]]; set(n); };
        return <li key={s}><span className="tn">{i + 1}</span><span>{x.steps[s]}</span>{!locked && <><button type="button" className="ibtn hoch" disabled={i === 0} aria-label={`${x.steps[s]} nach oben`} onClick={() => go(-1)}><Icon n="chevron" /></button><button type="button" className="ibtn runter" disabled={i === v.length - 1} aria-label={`${x.steps[s]} nach unten`} onClick={() => go(1)}><Icon n="chevron" /></button></>}</li>; })}</ol>}
      {(x.t === "offen" || x.t === "rechnen") && <textarea rows={x.t === "offen" ? 3 : 1} value={v} readOnly={locked} aria-label="Deine Antwort" placeholder={x.t === "offen" ? "Antworte in eigenen Worten" : "Ergebnis, zum Beispiel 3/4"} onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.target.closest("form")?.requestSubmit(); } }} />}</>;
  }

  function Feedback({ x, r, change, children }) {
    const { store } = useApp(), [msg, setMsg] = useState(""), [said, setSaid] = useState(false);
    return <div className={"rueck r" + r.score * 2} role="status"><h3>{verdict(r.score)}</h3>
      {r.score < 1 && <p><b>Lösung:</b> {showAnswer(x, r.solution)}</p>}{r.comment && <p>{r.comment}</p>}{r.why && <p>{r.why}</p>}
      {change && <p className="sys">Mastery {num(r.before)} → {num(r.after)}</p>}{msg && <p className="muted">{msg}</p>}
      <div className="aktionen">{children}
        {r.score < 1 && ["offen", "luecke", "rechnen"].includes(x.t) && <button type="button" className="btn still" onClick={() => store.acceptAnswer(r.id).then(r.replace, (e) => setMsg(e.message))}>Meine Antwort war richtig</button>}
        {!said && <button type="button" className="btn still" onClick={() => store.reportTask(x.id).then(() => { setSaid(true); setMsg("Danke. Diese Aufgabe kommt nicht mehr vor."); }, (e) => setMsg(e.message))}>Aufgabe melden</button>}</div></div>;
  }

  /** Kurzes Quiz mit Rückmeldung nach jeder Frage. */
  function Quiz({ refId, embedded, onDone, skipEstimate }) {
    const { p, store, openTutor, close } = useApp();
    const [count, setCount] = useState(refId === "due" ? 10 : 6), [run, load] = useRun({ mode: "quiz", ref: refId, n: count });
    const [phase, setPhase] = useState(skipEstimate ? "frage" : "schaetzen"), [est, setEst] = useState(null), [i, setI] = useState(0), [v, setV] = useState(null), [res, setRes] = useState([]), [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
    const again = () => { setPhase(skipEstimate ? "frage" : "schaetzen"); setEst(null); setI(0); setV(null); setRes([]); load(); };
    const title = titleOf(refId), qs = run.tasks || [];
    if (run.status !== "da") return <Nothing {...{ run, title, refId, onDone }} again={again} />;
    const wrap = (x) => <div className={embedded ? "quiz" : "blatt quiz"}>{x}</div>, H = embedded ? "h2" : "h1";
    if (phase === "schaetzen") return wrap(<><H>Quiz: {title}</H>
      <p>Wie viele Aufgaben?</p>
      <div className="skala" role="radiogroup" aria-label="Anzahl der Aufgaben">{[6, 10, 15, 20].map((k) => <button type="button" role="radio" aria-checked={count === k} key={k} onClick={() => { if (k === count) return; setCount(k); setEst(null); load(); }}>{k}</button>)}</div>
      {qs.length < count && <p className="muted">Zu diesem Thema gibt es gerade nur {qs.length === 1 ? "eine Aufgabe" : `${qs.length} Aufgaben`}.</p>}
      <p>{qs.length === 1 ? "Eine Aufgabe." : `${qs.length} Aufgaben.`} Schätz dich zuerst ein: Wie viele beantwortest du sicher?</p>
      <div className="skala" role="radiogroup" aria-label="Selbsteinschätzung">{Array.from({ length: qs.length + 1 }, (_, n) => <button type="button" role="radio" aria-checked={est === n} key={n} onClick={() => setEst(n)}>{n}</button>)}</div>
      <button type="button" className="btn" disabled={est === null} onClick={() => setPhase("frage")}>Quiz beginnen</button></>);
    if (phase === "fertig") {
      const ok = res.filter((r) => r.score === 1).length, by = {}; qs.forEach((q, k) => (by[q.cid] ||= []).push(res[k].score));
      const weak = Object.entries(by).map(([id, x]) => ({ id, s: x.reduce((a, b) => a + b, 0) / x.length })).sort((a, b) => a.s - b.s)[0], diff = est === null ? 0 : ok - est;
      return wrap(<><H>Ergebnis</H><p className="fazit">{title}: {ok} von {qs.length} sicher. {ok === qs.length ? "Alles gewusst." : `Am schwächsten: ${weak.id}.`}</p>
        {est !== null && <><div className="vergleich"><span>Geschätzt</span><Bar value={est / qs.length} /><b className="tn">{est}</b><span>Erreicht</span><Bar value={ok / qs.length} /><b className="tn">{ok}</b></div>
          <p>{diff === 0 ? "Deine Einschätzung hat genau gepasst." : diff > 0 ? "Du kannst mehr, als du gedacht hast." : "Da war etwas noch nicht so sicher, wie es sich angefühlt hat. Das ist normal und gut zu wissen."}</p></>}
        <ul className="antworten">{qs.map((q, k) => <li key={q.key}><span className={"urteil u" + res[k].score * 2}>{res[k].score === 1 ? "sicher" : res[k].score ? "teilweise" : "noch nicht"}</span><span>{q.q.replace(/____/g, "…")}<small>{q.cid}, nächste Wiederholung {relDay(p.concepts[q.cid]?.due)}</small></span></li>)}</ul>
        <div className="aktionen">{onDone ? <button type="button" className="btn" onClick={onDone}>Weiter</button> : <><button type="button" className="btn" onClick={() => openTutor(weak.id)}>{weak.id} mit dem Tutor üben</button><button type="button" className="btn still" onClick={again}>Noch einmal</button>{close && <button type="button" className="btn still" onClick={() => close()}>Schließen</button>}</>}</div></>);
    }
    const x = qs[i], r = res[i], value = v ?? emptyAnswer(x);
    const put = (y) => setRes((o) => { const n = [...o]; n[i] = { ...y, replace: put }; return n; });
    const check = async (y) => { if (busy || r) return; setBusy(true); setMsg(""); try { put(await store.answer(run.id, x, y, run.ids[i])); } catch (e) { setMsg(e.message); } setBusy(false); };
    return wrap(<><div className="qkopf"><span>Aufgabe {i + 1} von {qs.length}</span><span className="muted">{TYPES[x.t].label}</span><Bar value={(i + (r ? 1 : 0)) / qs.length} /></div>
      <p className="muted">{x.cid}</p>
      <form key={x.key} onSubmit={(e) => { e.preventDefault(); if (x.t === "reihe" || isAnswered(x, value)) check(value); }}>
        <Task x={x} v={value} set={setV} locked={!!r || busy} sol={r?.solution} />
        {!r && <div className="aktionen"><button type="submit" className="btn" disabled={busy || !isAnswered(x, value)}>{busy ? "Wird geprüft" : "Antwort prüfen"}</button><button type="button" className="btn still" disabled={busy} onClick={() => check(x.t === "reihe" ? [] : emptyAnswer(x))}>Weiß ich nicht</button></div>}</form>
      {msg && <p className="warnung" role="alert">{msg}</p>}
      {r && <Feedback key={r.id + r.score} x={x} r={r} change><button type="button" className="btn" autoFocus onClick={() => { setV(null); setMsg(""); if (i + 1 < qs.length) setI(i + 1); else setPhase("fertig"); }}>{i + 1 < qs.length ? "Nächste Aufgabe" : "Zum Ergebnis"}</button></Feedback>}</>);
  }

  /** Test mit Zeit. Rückmeldung am Ende oder nach jeder Aufgabe. */
  function TestView({ id }) {
    const { p } = useApp(), cfg = p.tests?.[id];
    return cfg ? <TestRun cfg={cfg} /> : <div className="blatt quiz"><h1>Test</h1><p>Dieser Test ist nicht mehr da. Erstelle einfach einen neuen.</p></div>;
  }
  function TestRun({ cfg }) {
    const { store, openTutor, setDialog } = useApp(), now = cfg.feedback === "sofort", name = titleOf("topic:" + cfg.path);
    const [run, again] = useRun({ mode: now ? "quiz" : "test", ref: cfg, types: cfg.types, n: cfg.n });
    const [vs, setVs] = useState({}), [res, setRes] = useState({}), [phase, setPhase] = useState("start"), [i, setI] = useState(0), [end, setEnd] = useState(null), [left, setLeft] = useState(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
    const submit = useRef(null), xs = run.tasks || [];
    useEffect(() => { if (phase !== "lauf" || !end) return; let once = false; const t = setInterval(() => { const l = Math.max(0, Math.round((end - Date.now()) / 1000)); setLeft(l); if (l === 0 && !once) { once = true; submit.current(); } }, 500); return () => clearInterval(t); }, [phase, end]);
    if (run.status !== "da") return <Nothing {...{ run, again }} title={"Test: " + name} />;
    const has = (k) => vs[k] !== undefined && isAnswered(xs[k], vs[k]), value = (k) => vs[k] ?? emptyAnswer(xs[k]);
    const sendOne = (k) => store.answer(run.id, xs[k], vs[k] !== undefined ? vs[k] : xs[k].t === "reihe" ? [] : emptyAnswer(xs[k]), run.ids[k]);
    const put = (k) => (r) => setRes((o) => ({ ...o, [k]: { ...r, replace: put(k) } }));
    const check = async () => { setBusy(true); setMsg(""); try { put(i)(await sendOne(i)); } catch (e) { setMsg(e.message); } setBusy(false); };
    // Dieselbe Antwort-Id: Ein zweiter Versuch nach einem Abbruch zählt nichts doppelt.
    submit.current = async () => { if (busy || phase !== "lauf") return; setBusy(true); setMsg("");
      try { await Promise.all(xs.map((_, k) => (res[k] ? null : sendOne(k)))); const r = await store.finishRun(run.id); setRes(Object.fromEntries(xs.map((x, k) => [k, r.answers.find((a) => a.task === x.id)]))); setPhase("ende"); }
      catch (e) { setMsg(`${e.message} Deine Antworten sind noch da. Gib den Test noch einmal ab.`); } setBusy(false); };
    if (phase === "start") return <div className="blatt quiz"><h1>Test: {name}</h1><p>{xs.length} Aufgaben, {cfg.min ? `${cfg.min} Minuten` : "ohne Zeitlimit"}. Feedback {now ? "bekommst du nach jeder Aufgabe" : "gibt es am Ende"}.</p>
      <ul className="mischung">{Object.entries(TYPES).map(([k, t]) => { const n = xs.filter((y) => y.t === k).length; return n ? <li key={k}><b className="tn">{n}</b> {t.label}</li> : null; })}</ul>
      <button type="button" className="btn" onClick={() => { if (cfg.min) { setEnd(Date.now() + cfg.min * 60000); setLeft(cfg.min * 60); } setPhase("lauf"); }}>Test beginnen</button></div>;
    if (phase === "ende") {
      const sum = Object.values(res).reduce((a, r) => a + r.score, 0), by = {}; xs.forEach((y, k) => (by[y.cid] ||= []).push(res[k].score));
      const rank = Object.entries(by).map(([c, s]) => ({ c, s: s.reduce((a, b) => a + b, 0) / s.length })).sort((a, b) => a.s - b.s);
      return <div className="blatt quiz"><h1>Ergebnis</h1><p className="fazit">{name}: {points(sum)} von {xs.length} Punkten. {rank[0].s < 1 ? `Am schwächsten: ${rank[0].c}.` : "Alles gewusst."}</p>
        <div className="je">{rank.map((r) => <div key={r.c}><span>{r.c}</span><Bar value={r.s} /><b className="tn">{Math.round(r.s * 100)} %</b></div>)}</div>
        <div className="aktionen">{rank[0].s < 1 && <button type="button" className="btn" onClick={() => openTutor(rank[0].c)}>{rank[0].c} mit dem Tutor üben</button>}<button type="button" className="btn still" onClick={() => setDialog({ kind: "test", path: cfg.path })}>Neuen Test erstellen</button></div>
        <section><h2>Aufgaben im Einzelnen</h2>{xs.map((y, k) => <details className="auswertung" key={y.key} open={res[k].score < 1}><summary><span className={"urteil u" + res[k].score * 2}>{res[k].score === 1 ? "richtig" : res[k].score ? "teilweise" : "noch nicht"}</span>{y.q.replace(/____/g, "…")}</summary><div><p><b>Deine Antwort:</b> {showAnswer(y, res[k].answer)}</p>{res[k].score < 1 && <p><b>Lösung:</b> {showAnswer(y, res[k].solution)}</p>}{res[k].comment && <p>{res[k].comment}</p>}<p>{res[k].why}</p></div></details>)}</section></div>;
    }
    const x = xs[i], r = res[i], open = xs.filter((_, k) => !has(k) && !res[k]).length;
    return <div className="blatt quiz">
      <div className="qkopf"><span>Aufgabe {i + 1} von {xs.length}</span><span className="muted">{TYPES[x.t].label}</span>{end && <b className={left <= 60 ? "zeit knapp tn" : "zeit tn"} role="timer">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</b>}</div>
      <div className="punkte" role="group" aria-label="Zu Aufgabe springen">{xs.map((y, k) => <button type="button" key={y.key} aria-current={k === i ? "step" : undefined} className={has(k) || res[k] ? "voll" : ""} aria-label={`Aufgabe ${k + 1}${has(k) || res[k] ? ", beantwortet" : ""}`} onClick={() => { setMsg(""); setI(k); }}>{k + 1}</button>)}</div>
      <Task key={x.key} x={x} v={value(i)} locked={!!r || busy} sol={r?.solution} set={(v) => setVs((o) => ({ ...o, [i]: v }))} />
      {x.t === "reihe" && vs[i] === undefined && !r && <p><button type="button" className="wl" onClick={() => setVs((o) => ({ ...o, [i]: value(i) }))}>Diese Reihenfolge stimmt schon</button></p>}
      {r && <Feedback key={r.id + r.score} x={x} r={r} change />}{msg && <p className="warnung" role="alert">{msg}</p>}
      <div className="aktionen"><button type="button" className="btn still" disabled={i === 0} onClick={() => setI(i - 1)}>Zurück</button>
        {now && !r ? <button type="button" className="btn" disabled={busy || !isAnswered(x, value(i))} onClick={() => { if (vs[i] === undefined) vs[i] = value(i); check(); }}>{busy ? "Wird geprüft" : "Antwort prüfen"}</button> : i < xs.length - 1 ? <button type="button" className="btn" onClick={() => setI(i + 1)}>Weiter</button> : null}
        {(i === xs.length - 1 || open === 0) && !(now && !r) && <button type="button" className="btn" disabled={busy} onClick={() => submit.current()}>{busy ? "Wird ausgewertet" : now ? "Zum Ergebnis" : "Test abgeben"}</button>}
        {!now && open > 0 && i === xs.length - 1 && <span className="muted">{open === 1 ? "1 Aufgabe ist" : `${open} Aufgaben sind`} noch offen</span>}</div></div>;
  }

  /** Karteikarten mit Selbsteinschätzung. Nicht gewusste Karten kommen am Ende noch einmal. */
  function CardsView({ refId }) {
    const { p, dispatch, store, open } = useApp();
    const [run, load] = useRun({ mode: "karten", ref: refId, n: 20 });
    const [extra, setExtra] = useState([]), [i, setI] = useState(0), [flip, setFlip] = useState(false), [log, setLog] = useState([]), [form, setForm] = useState(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
    const box = useRef(null), moved = useRef(false), aid = useRef(uid());
    useEffect(() => { if (moved.current) box.current?.querySelector(flip ? "[data-gut]" : ".karte")?.focus(); }, [i, flip]);
    const start = () => { setExtra([]); setI(0); setLog([]); setFlip(false); load(); };
    const concepts = Object.values(p.concepts).filter((x) => x.type !== "journal"), deck = [...(run.tasks || []), ...extra], c = deck[i];
    const add = (e) => { e.preventDefault(); if (!form.front.trim() || !form.back.trim()) return;
      dispatch({ type: "patchProfile", patch: { cards: [...(p.cards || []), { id: uid(), cid: form.cid, front: form.front.trim(), back: form.back.trim() }] } }); setForm(null); setMsg("Karte gespeichert. Sie kommt im nächsten Stapel dran."); if (run.status !== "da") store.flush().then(start); };
    const adder = form ? <form className="neu" onSubmit={add}><label>Vorderseite<input autoFocus value={form.front} onChange={(e) => setForm({ ...form, front: e.target.value })} /></label><label>Rückseite<input value={form.back} onChange={(e) => setForm({ ...form, back: e.target.value })} /></label>
      <label>Gehört zu<select value={form.cid} onChange={(e) => setForm({ ...form, cid: e.target.value })}>{concepts.map((x) => <option key={x.id}>{x.id}</option>)}</select></label><div className="aktionen"><button type="submit" className="btn" disabled={!form.front.trim() || !form.back.trim()}>Karte hinzufügen</button><button type="button" className="btn still" onClick={() => setForm(null)}>Abbrechen</button></div></form>
      : concepts.length > 0 && <button type="button" className="btn still" onClick={() => setForm({ front: "", back: "", cid: c?.cid || (refId.startsWith("note:") ? refId.slice(5) : log[0]?.cid || concepts[0].id) })}>Eigene Karte schreiben</button>;
    if (run.status !== "da") return <Nothing {...{ run, refId }} title="Karteikarten" again={start}>{run.status === "leer" && adder}</Nothing>;
    const note = msg && <p className="muted" role="status">{msg}</p>;
    if (!c) return <div className="blatt"><h1>Stapel geschafft</h1><p>{run.tasks.length === 1 ? "1 Karte" : `${run.tasks.length} Karten`} durchgegangen. Beim ersten Mal gewusst: {run.tasks.length - new Set(extra.map((k) => k.key)).size}.</p>
      {[...new Set(log.map((l) => l.cid))].filter((x) => p.concepts[x]).map((x) => <div className="zeile" key={x}><Dot c={p.concepts[x]} /><span className="name">{x}</span><span className="muted">wieder {relDay(p.concepts[x].due)}</span></div>)}{note}
      <div className="aktionen"><button type="button" className="btn" onClick={start}>Noch einmal</button>{!refId.startsWith("note:") && refId !== "due" && <button type="button" className="btn still" onClick={() => open("quiz", refId)}>Weiter mit dem Quiz</button>}{adder}</div></div>;
    const rate = async (r) => { if (busy) return; setBusy(true); setMsg(""); moved.current = true;
      try { await store.answer(run.id, c, r, aid.current); aid.current = uid(); setLog([...log, c]); if (r === "nochmal") setExtra([...extra, c]); setFlip(false); setI(i + 1); } catch (e) { setMsg(e.message); } setBusy(false); };
    return <div className="blatt karten" ref={box} onKeyDown={(e) => { if (/INPUT|SELECT/.test(e.target.tagName)) return; const n = +e.key; if (flip && n >= 1 && n <= 4) { e.preventDefault(); rate(RATE[n - 1][1]); } }}>
      <div className="qkopf"><span>Karteikarten: {refId === "due" ? "heute fällig" : titleOf(refId)}</span><Bar value={i / deck.length} /><span className="tn">{i + 1} / {deck.length}</span></div>
      <button type="button" className={flip ? "karte um" : "karte"} aria-live="polite" onClick={() => { moved.current = true; setFlip(!flip); }}><small>{flip ? "Antwort" : c.cid}</small><span>{flip ? c.back : c.front}</span>{!flip && <small>Überlege erst, dann umdrehen</small>}</button>
      {flip ? <div className="raten" role="group" aria-label="Wie gut wusstest du es?">{RATE.map(([l, r], k) => <button type="button" key={r} disabled={busy} data-gut={k === 2 ? 1 : undefined} onClick={() => rate(r)}>{l}<kbd>{k + 1}</kbd></button>)}</div>
        : <div className="raten eins"><button type="button" onClick={() => { moved.current = true; setFlip(true); }}>Antwort zeigen</button></div>}{note}
      <div className="aktionen">{adder}</div></div>;
  }
  return { Quiz, TestView, CardsView };
}
