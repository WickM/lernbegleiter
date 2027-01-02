/* Macht aus Bild, PDF und Word das, was die KI lesen kann: JPEG und Text. Alles passiert im Browser.
 * PDF und Word werden erst bei Bedarf geladen. */
import { shrink } from "./verbindung.js";

export const ERLAUBT = "image/*,application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

async function pdf(file, platz) {
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  lib.GlobalWorkerOptions.workerSrc = "/pdf.worker.js";
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, standardFontDataUrl: "/pdf/standard_fonts/", cMapUrl: "/pdf/cmaps/", cMapPacked: true });
  try {
    const doc = await task.promise, bilder = [];
    for (let n = 1; n <= Math.min(doc.numPages, platz); n++) {
      const page = await doc.getPage(n), roh = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: 1600 / Math.max(roh.width, roh.height) });
      const c = document.createElement("canvas"); c.width = Math.round(view.width); c.height = Math.round(view.height);
      await page.render({ canvasContext: c.getContext("2d"), viewport: view, background: "#fff" }).promise;
      bilder.push(c.toDataURL("image/jpeg", 0.82).split(",")[1]);
    }
    return { bilder, mehr: doc.numPages > platz };
  } finally { task.destroy(); }
}

async function word(file, platz) {
  const { default: mammoth } = await import("mammoth/mammoth.browser.js");
  const arrayBuffer = await file.arrayBuffer(), eingebettet = [];
  await mammoth.convertToHtml({ arrayBuffer }, { convertImage: mammoth.images.imgElement(async (img) => { eingebettet.push({ type: img.contentType, data: await img.readAsArrayBuffer() }); return { src: "" }; }) });
  const bilder = []; let mehr = false;
  for (const x of eingebettet) { if (bilder.length >= platz) { mehr = true; break; } try { bilder.push(await shrink(new Blob([x.data], { type: x.type }))); } catch { /* Zeichenformate wie EMF kann der Browser nicht */ } }
  const text = (await mammoth.extractRawText({ arrayBuffer })).value.replace(/\n{3,}/g, "\n\n").trim();
  if (!text && !bilder.length) throw new Error("leer");
  return { bilder, text: text.slice(0, 30000), mehr: mehr || text.length > 30000 };
}

/** Liefert { bilder, text?, mehr }. platz ist die Zahl der Seiten und Bilder, die noch mitgehen. */
export async function lies(file, platz) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".docx")) return word(file, platz);
  if (name.endsWith(".doc")) throw new Error("Alte Word-Dateien (.doc) gehen nicht. Bitte als .docx oder PDF speichern.");
  if (name.endsWith(".pdf") || file.type === "application/pdf") return platz ? pdf(file, platz) : { bilder: [], mehr: true };
  if (file.type.startsWith("image/")) return platz ? { bilder: [await shrink(file)], mehr: false } : { bilder: [], mehr: true };
  throw new Error("Es gehen nur Bilder, PDF und Word.");
}
