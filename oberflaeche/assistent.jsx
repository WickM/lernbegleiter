/*
 * Der Assistent: ein Chat, der etwas anlegt. Für Computer und Handy.
 * Jeder Vorschlag ist eine Karte. Gespeichert wird erst, wenn jemand sie bestätigt.
 * useApp() liefert { p, store, openTarget }. openTarget öffnet ein Ziel aus suggestion.open.
 */
import React, { useLayoutEffect, useRef, useState } from "react";
import { useAnhang, anhangText } from "./anhang.jsx";

const START = ["Trag eine Schularbeit ein", "Mach mir Übungsaufgaben", "Schreib Karteikarten mit Vokabeln", "Was ist heute dran?"];
const DONE = { erledigt: "Erledigt", verworfen: "Verworfen" };

export function assistent({ useApp, Icon }) {
  function Suggestion({ x, busy, act }) {
    const { openTarget } = useApp();
    return <div className={"vorschlag " + x.state}><b>{x.title}</b>{x.lines.length > 0 && <ul>{x.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {x.open ? <div className="aktionen"><button type="button" className="btn klein" onClick={() => openTarget(x.open)}>{x.button}</button></div>
        : x.state === "offen" ? <div className="aktionen"><button type="button" className="btn klein" disabled={busy} onClick={() => act([x], true)}>{x.button}</button><button type="button" className="btn still klein" disabled={busy} onClick={() => act([x], false)}>Verwerfen</button></div>
        : <small role="status">{DONE[x.state]}</small>}</div>;
  }

  function Assistant() {
    const { p, store } = useApp(), [text, setText] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false), log = useRef(null), anhang = useAnhang();
    const msgs = p.assistant || [];
    useLayoutEffect(() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs.length, p.asking]);
    const send = async (t) => { t = t.trim(); const x = anhang.daten; if ((!t && !x.liste.length) || p.asking || anhang.laedt) return; setText(""); anhang.leeren(); setMsg(""); try { await store.askAssistant(t, x.images, x.dokumente); } catch (e) { setMsg(e.message); setText((now) => now || t); anhang.zurueck(x); } };
    const act = async (xs, ok) => { setBusy(true); setMsg(""); try { for (const x of xs) await store.decide(x.id, ok); } catch (e) { setMsg(e.message); } setBusy(false); };
    return <section className="assistent" aria-label="Assistent">
      <div className="log" ref={log} role="log" aria-live="polite" tabIndex={0} aria-label="Gespräch mit dem Assistenten">
        {!msgs.length && !p.asking && <div className="msg t"><p>Was soll ich für dich anlegen? Ich kann Aufgaben, Karteikarten, Themen, Termine und Lernpläne vorbereiten. Du bestätigst, bevor etwas gespeichert wird.</p></div>}
        {msgs.map((m) => { const open = (m.suggestions || []).filter((x) => x.state === "offen" && !x.open);
          return <React.Fragment key={m.id}><div className={"msg " + m.who}>{anhangText(m) && <span className="stufe">{anhangText(m)}</span>}{m.text && <p>{m.text}</p>}</div>{m.suggestions?.map((x) => <Suggestion key={x.id} {...{ x, busy, act }} />)}
            {open.length > 1 && !open.some((x) => x.kind === "termin_loeschen") && <button type="button" className="btn klein alle" disabled={busy} onClick={() => act(open, true)}>Alle {open.length} bestätigen</button>}</React.Fragment>; })}
        {p.asking && <><div className="msg u"><p>{p.asking}</p></div><div className="msg t tippt" aria-label="Assistent schreibt"><i /><i /><i /></div></>}
      </div>
      <div className="eingabe">{msg && <p className="warnung" role="alert">{msg}</p>}
        {!p.ai ? <p className="hinweis">Der Assistent braucht die KI, und sie ist gerade nicht verbunden.</p> : <>
          {!msgs.length && !p.asking && <div className="chips" role="group" aria-label="Vorschläge">{START.map((x) => <button type="button" key={x} onClick={() => send(x)}>{x}</button>)}</div>}
          {anhang.vorschau}
          <form onSubmit={(e) => { e.preventDefault(); send(text); }}>{anhang.knopf}<textarea onPaste={anhang.einfuegen} rows={2} maxLength={4000} value={text} placeholder="Schreib, was du brauchst" aria-label="Nachricht an den Assistenten" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} />
            <button type="submit" className="btn senden" aria-label="Senden" disabled={(!text.trim() && !anhang.da) || anhang.laedt || !!p.asking}><Icon n="send" /></button></form></>}
        {msgs.length > 0 && !p.asking && <button type="button" className="neu-chat" onClick={() => store.resetAssistant().catch((e) => setMsg(e.message))}>Neues Gespräch</button>}</div>
    </section>;
  }
  return { Assistant };
}
