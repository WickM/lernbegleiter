/* Dateien an eine Chat-Nachricht hängen. Für Tutor und Assistent, am Computer und am Handy. */
import React, { useRef, useState } from "react";
import { uid } from "./verbindung.js";
import { Icon, IconBtn } from "./gemeinsam.jsx";
import { ERLAUBT, lies } from "./dateien.js";

const MAX_BILDER = 8, MAX_DOKUMENTE = 4;
export const anhangText = (m) => [...(m.dateien || []), m.fotos ? (m.fotos === 1 ? "1 Bild" : `${m.fotos} Bilder`) : ""].filter(Boolean).join(", ");
const zaehle = (xs) => xs.reduce((n, x) => n + x.bilder.length, 0);

export function useAnhang() {
  const [liste, setListe] = useState([]), [fehler, setFehler] = useState(""), [laedt, setLaedt] = useState(false), wahl = useRef(null);
  const dazu = async (files) => {
    if (!files.length || laedt) return;
    setLaedt(true); setFehler(""); const neu = []; let hinweis = "";
    for (const f of files) {
      try {
        const r = await lies(f, MAX_BILDER - zaehle(liste) - zaehle(neu));
        if (r.mehr) hinweis = `Nicht alles passt: höchstens ${MAX_BILDER} Bilder oder Seiten auf einmal.`;
        if (r.bilder.length || r.text) neu.push({ id: uid(), name: f.name, bild: f.type.startsWith("image/"), bilder: r.bilder, text: r.text || "" });
      } catch (e) { hinweis = /^(Alte|Es gehen|Dieses)/.test(e.message) ? e.message : `„${f.name}“ ließ sich nicht öffnen.`; }
    }
    setListe((x) => [...x, ...neu]); setLaedt(false); setFehler(hinweis);
  };
  const dokumente = liste.filter((x) => !x.bild).map((x) => ({ name: x.name.slice(0, 200), text: x.text }));
  const daten = { images: liste.flatMap((x) => x.bilder), dokumente: dokumente.slice(0, MAX_DOKUMENTE), liste };
  return {
    daten, da: liste.length > 0, laedt,
    leeren: () => { setListe([]); setFehler(""); },
    /** Nach einem Sendefehler stehen die Dateien wieder da. */
    zurueck: (d) => setListe((x) => x.length ? x : d?.liste || []),
    /** Bildschirmfoto oder Datei aus der Zwischenablage. */
    einfuegen: (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); dazu(f); } },
    knopf: <>
      <input ref={wahl} type="file" accept={ERLAUBT} multiple hidden aria-label="Dateien auswählen" onChange={(e) => { dazu([...e.target.files]); e.target.value = ""; }} />
      <button type="button" className="btn still senden" aria-label="Datei hochladen" title="Bild, PDF oder Word hochladen" disabled={laedt || dokumente.length >= MAX_DOKUMENTE} onClick={() => wahl.current.click()}><Icon n="anhang" /></button>
    </>,
    vorschau: <>
      {fehler && <p className="warnung" role="alert">{fehler}</p>}
      {laedt && <p className="hinweis" role="status">Datei wird vorbereitet.</p>}
      {liste.length > 0 && <div className="anhang">{liste.map((f) => <div key={f.id}>{f.bild ? <img src={"data:image/jpeg;base64," + f.bilder[0]} alt={f.name} /> : <span className="dok">{f.name}</span>}<IconBtn n="x" label={`${f.name} entfernen`} onClick={() => setListe((x) => x.filter((y) => y.id !== f.id))} /></div>)}</div>}
    </>,
  };
}
