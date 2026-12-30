/* Start: Anmelden, erstes Profil, dann die Oberfläche für Computer oder Handy. */
import "@fontsource-variable/inter";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Desktop from "./desktop.jsx";
import Handy from "./handy.jsx";
import { api, load, setOnLogout } from "./verbindung.js";
import "./start.css";

/** Handy: Touch-Gerät mit kurzer Seite unter 600 px, auch quer gehalten, oder ein schmales Fenster. */
const isPhone = () => window.innerWidth < 700 || (matchMedia("(pointer:coarse)").matches && Math.min(screen.width, screen.height) < 600);

/** Ein Quiz oder Test läuft nach dem Neuladen nicht weiter. Solche Tabs gehen darum nicht wieder auf. */
const tidy = (s) => ({ ...s, profiles: Object.fromEntries(Object.entries(s.profiles).map(([id, p]) => {
  const keep = (t) => (t.kind === "note" ? p.concepts[t.ref] : !["quiz", "test", "cards", "session"].includes(t.kind) && !t.ref.startsWith("neu:"));
  const panes = p.panes.map((x) => { const tabs = x.tabs.filter(keep); return { tabs, active: tabs.some((t) => t.id === x.active) ? x.active : (tabs.at(-1)?.id ?? null) }; }).filter((x, i) => i === 0 || x.tabs.length);
  // Nichts offen, oder nur der Lernstand von früher: Dann beginnt es mit dem Lernweg.
  if (panes.length === 1 && panes[0].tabs.every((t) => t.id === "topic:")) panes[0] = { tabs: [{ id: "lernweg:", kind: "lernweg", ref: "" }], active: "lernweg:" };
  return [id, { ...p, panes, focus: Math.min(p.focus, panes.length - 1), tests: {}, last: p.concepts[p.last] ? p.last : null }];
})) });

function Login({ onDone }) {
  const [pw, setPw] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const go = async (e) => { e.preventDefault(); setBusy(true); setMsg(""); try { await api("POST", "/anmelden", { password: pw }); onDone(); } catch (x) { setMsg(x.message); setBusy(false); } };
  return <form className="start" onSubmit={go}><h1>Lernbegleiter</h1><label>Familien-Passwort<input type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
    {msg && <p className="fehler" role="alert">{msg}</p>}<button type="submit" disabled={!pw || busy}>Anmelden</button></form>;
}

const AGES = [["unter 10", "einfach"], ["10 bis 13", "einfach"], ["14 bis 17", "mittel"], ["18 oder älter", "fach"]];
function FirstProfile({ onDone }) {
  const [f, setF] = useState({ name: "", age: "", goal: "", minutes: 15 }), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const go = async (e) => { e.preventDefault(); setBusy(true); setMsg(""); try { await api("POST", "/profile", { ...f, name: f.name.trim(), level: AGES.find(([a]) => a === f.age)[1] }); onDone(); } catch (x) { setMsg(x.message); setBusy(false); } };
  return <form className="start" onSubmit={go}><h1>Schön, dass du da bist</h1><p>Lege das erste Profil an. Weitere kannst du später hinzufügen.</p>
    <label>Name<input autoFocus maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
    <label>Alter<select value={f.age} onChange={(e) => setF({ ...f, age: e.target.value })}><option value="">Auswählen</option>{AGES.map(([a]) => <option key={a}>{a}</option>)}</select></label>
    <label>Wofür lernst du?<input maxLength={300} placeholder="In der Schule sicherer werden" value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value })} /></label>
    <label>Minuten am Tag<select value={f.minutes} onChange={(e) => setF({ ...f, minutes: +e.target.value })}>{[10, 15, 30, 45].map((m) => <option key={m}>{m}</option>)}</select></label>
    {msg && <p className="fehler" role="alert">{msg}</p>}<button type="submit" disabled={!f.name.trim() || !f.age || busy}>Profil anlegen</button></form>;
}

function Start() {
  const [x, setX] = useState({ view: "laden" }), [toast, setToast] = useState(null), timer = useRef(0);
  const begin = useCallback(async () => {
    try { const s = await load(); setX(s ? { view: "app", start: tidy(s) } : { view: "neu" }); }
    catch (e) { setX(e.status === 401 ? { view: "anmelden" } : { view: "fehler", text: e.message }); }
  }, []);
  useEffect(() => { setOnLogout(() => setX({ view: "anmelden" })); begin(); }, []);
  // Wird das Fenster schmal oder breit gezogen, wechselt die Oberfläche mit frischem Stand.
  const [phone, setPhone] = useState(isPhone);
  useEffect(() => { let t; const f = () => { clearTimeout(t); t = setTimeout(() => { if (isPhone() !== phone) { setPhone(!phone); setX((o) => (o.view === "app" ? { view: "laden" } : o)); begin(); } }, 250); }; addEventListener("resize", f); return () => { clearTimeout(t); removeEventListener("resize", f); }; }, [phone]);
  const onError = (e) => { clearTimeout(timer.current); setToast(e.message); timer.current = setTimeout(() => setToast(null), 7000); };
  const onLogout = async () => { try { await api("POST", "/abmelden"); setX({ view: "anmelden" }); } catch (e) { onError(e); } };
  return <>
    {x.view === "laden" && <p className="start" role="status">Lernbegleiter wird geladen.</p>}
    {x.view === "fehler" && <div className="start"><h1>Lernbegleiter</h1><p role="alert">{x.text}</p><button type="button" onClick={begin}>Noch einmal versuchen</button></div>}
    {x.view === "anmelden" && <Login onDone={begin} />}
    {x.view === "neu" && <FirstProfile onDone={begin} />}
    {x.view === "app" && (phone ? <Handy start={x.start} onError={onError} onLogout={onLogout} /> : <Desktop start={x.start} onError={onError} onLogout={onLogout} />)}
    {toast && <div className="meldung" role="alert">{toast}<button type="button" aria-label="Meldung schließen" onClick={() => setToast(null)}>×</button></div>}
  </>;
}
createRoot(document.getElementById("app")).render(<Start />);
