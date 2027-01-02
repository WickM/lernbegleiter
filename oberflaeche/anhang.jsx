/* Fotos an eine Chat-Nachricht hängen. Für Tutor und Assistent, am Computer und am Handy. */
import React, { useRef, useState } from "react";
import { shrink, uid } from "./verbindung.js";
import { Icon, IconBtn } from "./gemeinsam.jsx";

const MAX = 4;
export const fotoText = (n) => n === 1 ? "1 Foto" : `${n} Fotos`;

export function useAnhang() {
  const [fotos, setFotos] = useState([]), [fehler, setFehler] = useState(""), [laedt, setLaedt] = useState(false), wahl = useRef(null);
  const dazu = async (files) => {
    const alle = [...files].filter((f) => f.type.startsWith("image/")); if (!alle.length) return;
    setLaedt(true); const neu = []; let kaputt = false;
    for (const f of alle.slice(0, MAX)) { try { neu.push({ id: uid(), data: await shrink(f) }); } catch { kaputt = true; } }
    setFotos((x) => [...x, ...neu].slice(0, MAX)); setLaedt(false);
    setFehler(kaputt ? "Ein Bild ließ sich nicht öffnen." : fotos.length + alle.length > MAX ? `Höchstens ${MAX} Fotos auf einmal.` : "");
  };
  return {
    bilder: fotos.map((f) => f.data), da: fotos.length > 0, laedt,
    leeren: () => { setFotos([]); setFehler(""); },
    /** Nach einem Sendefehler stehen die Fotos wieder da. */
    zurueck: (images) => setFotos((x) => x.length ? x : images.map((data) => ({ id: uid(), data }))),
    /** Bildschirmfoto aus der Zwischenablage. */
    einfuegen: (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); dazu(f); } },
    knopf: <>
      <input ref={wahl} type="file" accept="image/*" multiple hidden aria-label="Fotos auswählen" onChange={(e) => { dazu([...e.target.files]); e.target.value = ""; }} />
      <button type="button" className="btn still senden" aria-label="Foto anhängen" title="Foto anhängen" disabled={laedt || fotos.length >= MAX} onClick={() => wahl.current.click()}><Icon n="bild" /></button>
    </>,
    vorschau: <>
      {fehler && <p className="warnung" role="alert">{fehler}</p>}
      {laedt && <p className="hinweis" role="status">Foto wird vorbereitet.</p>}
      {fotos.length > 0 && <div className="anhang">{fotos.map((f, i) => <div key={f.id}><img src={"data:image/jpeg;base64," + f.data} alt={`Foto ${i + 1}`} /><IconBtn n="x" label={`Foto ${i + 1} entfernen`} onClick={() => setFotos((x) => x.filter((y) => y.id !== f.id))} /></div>)}</div>}
    </>,
  };
}
