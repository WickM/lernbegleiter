// Schlanke Startseite für Stufe 1. Die volle Oberfläche aus den Mockups wird später an dieselbe Schnittstelle angeschlossen.
const app = document.getElementById("app");
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== null && k !== undefined)); return n; };
const show = (...kids) => { app.replaceChildren(...kids.filter(Boolean)); app.querySelector("[autofocus], input")?.focus(); };
const button = (text, onclick, main) => el("button", { type: "button", textContent: text, onclick: async (e) => { e.target.disabled = true; try { await onclick(); } catch (x) { fail(x); } finally { e.target.disabled = false; } }, className: main ? "main" : "" });
const fail = (e) => { if (!e) return; app.querySelector(".error")?.remove(); app.append(el("p", { className: "error", role: "alert", textContent: e.message })); };
const newId = () => { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + x.toString(16).padStart(2, "0")).join(""); };

async function api(path, body, method = body ? "POST" : "GET") {
  let r; try { r = await fetch("api" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) }); } catch { throw new Error("Keine Verbindung zum Server."); }
  const data = r.status === 204 ? null : await r.json().catch(() => ({}));
  // null heißt: Die Anmeldung ist schon zu sehen, keine Meldung nötig.
  if (r.status === 401 && path !== "/anmelden") { login(); throw null; }
  if (!r.ok) throw new Error(data.fehler || "Das hat nicht geklappt.");
  return data;
}
const date = (d) => new Date(d + "T12:00:00").toLocaleDateString("de-AT", { weekday: "short", day: "numeric", month: "long" });
const rows = (xs) => el("ul", {}, ...xs.map(([a, b]) => el("li", {}, el("span", { textContent: a }), el("span", { textContent: b }))));
const form = (label, type, text, submit) => { const input = el("input", { type, required: true, autocomplete: type === "password" ? "current-password" : "off" }); return el("form", { onsubmit: async (e) => { e.preventDefault(); try { await submit(input.value); } catch (x) { fail(x); } } }, el("label", {}, label, input), el("button", { className: "main", textContent: text })); };

function login() { show(el("h1", { textContent: "Lernbegleiter" }), form("Familien-Passwort", "password", "Anmelden", async (password) => { await api("/anmelden", { password }); await start(); })); }
async function start() {
  const ps = await api("/profile"), last = ps.find((p) => p.id === localStorage.profil);
  return last ? today(last) : profiles(ps);
}
function profiles(ps) {
  show(el("h1", { textContent: "Wer lernt heute?" }), el("div", { className: "stack" }, ...ps.map((p) => button(p.name, () => today(p)))),
    el("h2", { textContent: "Neues Profil" }), form("Name", "text", "Anlegen", async (name) => today(await api("/profile", { name }))));
}
async function today(p) {
  localStorage.profil = p.id;
  const t = await api(`/profile/${p.id}/heute`), cards = t.due.some((c) => c.cards);
  const kinds = { lernen: "Lernen", karten: "Karteikarten", quiz: "Quiz", test: "Abschlusstest" };
  const run = (body) => async () => learn(p, await api(`/profile/${p.id}/durchlaeufe`, body));
  const quizTypes = ["mc", "luecke", "rechnen", "offen"];
  show(el("h1", { textContent: `Hallo ${p.name}` }), el("p", { className: "soft", textContent: date(t.date) + (t.exam ? `. Als Nächstes: ${t.exam.title}, ${date(t.exam.day)}.` : ".") }),
    el("div", { className: "row" }, cards ? button("Fällige Karten lernen", run({ mode: "karten", due: true, n: 20 }), true) : button("Karten lernen", run({ mode: "karten", n: 10 }), true), button("Quiz starten", run({ mode: "quiz", types: quizTypes, n: 6 }))),
    t.due.length ? el("h2", { textContent: "Zum Wiederholen" }) : null, t.due.length ? rows(t.due.map((c) => [c.title, c.status])) : null,
    t.steps.length ? el("h2", { textContent: "Aus deinem Lernplan" }) : null, t.steps.length ? rows(t.steps.map((s) => [s.title, `${kinds[s.kind]}, ${s.min} Min.`])) : null,
    t.next.length ? el("h2", { textContent: "Noch neu" }) : null, t.next.length ? rows(t.next.map((c) => [c.title, c.path.replaceAll("/", " / ")])) : null,
    !t.due.length && !t.steps.length && !t.next.length ? el("p", { textContent: "Noch kein Lernstoff da. Er kommt über die Schnittstelle oder über OpenClaw." }) : null,
    el("div", { className: "row" }, button("Profil wechseln", async () => profiles(await api("/profile"))), button("Abmelden", async () => { await api("/abmelden", {}); login(); })));
}
function learn(p, run, i = 0, points = 0) {
  const x = run.tasks[i], end = button("Beenden", () => today(p));
  if (!x) return show(el("h1", { textContent: "Geschafft" }), el("p", { textContent: `${String(points).replace(".", ",")} von ${run.tasks.length} Punkten.` }), button("Weiter", () => today(p), true));
  const head = el("p", { className: "soft", textContent: `${i + 1} von ${run.tasks.length}` });
  const id = newId(), send = (answer) => api(`/durchlaeufe/${run.id}/antworten`, { id, task: x.id, answer });
  if (x.t === "karte") {
    const card = el("div", { className: "card" }, x.front), row = el("div", { className: "row" });
    row.append(button("Umdrehen", () => { card.append(el("hr"), x.back); row.replaceChildren(...["nochmal", "schwer", "gut", "leicht"].map((r) => button(r[0].toUpperCase() + r.slice(1), async () => { const a = await send(r); learn(p, run, i + 1, points + a.score); }))); row.firstChild.focus(); }, true));
    return show(head, card, row, end);
  }
  const done = async (answer) => {
    const a = await send(answer), sol = [a.solution].flat().join(", ");
    show(head, el("h1", { textContent: a.score === 1 ? "Richtig" : a.score ? "Teilweise richtig" : "Noch nicht" }), el("div", { className: "card" }, x.q, el("hr"), a.score === 1 ? sol : `Lösung: ${sol}`), a.comment || a.why ? el("p", { textContent: a.comment || a.why }) : null, el("div", { className: "row" }, button("Weiter", () => learn(p, run, i + 1, points + a.score), true), end));
  };
  if (x.t === "mc") return show(head, el("h1", { textContent: x.q }), el("div", { className: "stack" }, ...x.opts.map((o) => button(o, () => done(o)))), end);
  const inputs = Array.from({ length: x.gaps || 1 }, (_, k) => el("input", { required: true, autocomplete: "off", ariaLabel: x.gaps ? `Lücke ${k + 1}` : "Deine Antwort", placeholder: x.gaps ? `Lücke ${k + 1}` : "Deine Antwort" }));
  show(head, el("h1", { textContent: x.q }), el("form", { onsubmit: async (e) => { e.preventDefault(); const b = e.submitter; if (b) b.disabled = true; try { await done(x.gaps ? inputs.map((n) => n.value) : inputs[0].value); } catch (y) { fail(y); if (b) b.disabled = false; } } }, el("div", { className: "stack" }, ...inputs), el("button", { className: "main", textContent: "Prüfen" })), end);
}
start().catch((e) => { if (!app.children.length) show(el("h1", { textContent: "Lernbegleiter" }), button("Neu laden", () => location.reload())); fail(e); });
