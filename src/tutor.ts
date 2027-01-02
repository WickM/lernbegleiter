/** Die Hilfe-Leiter als reine Regel. Die KI beurteilt die Antwort und formuliert, dieser Code entscheidet, was als Nächstes passiert. */
export const VERDICTS = ["richtig", "teilweise", "falsch", "weiss_nicht", "hinweis", "frust", "rueckfrage", "weiter", "anderes"] as const;
export type Verdict = (typeof VERDICTS)[number];
export type Message = { id: string; who: "t" | "u" | "s"; text: string; rung?: number; tag?: string; end?: boolean; skip?: boolean; fotos?: number; dateien?: string[]; bild?: string };
export type Chat = { phase: "vorwissen" | "leiter" | "transfer" | "feynman" | "verknuepfen" | "fertig"; stage: number; tries: number; maxStage: number; retry: number; seenBefore: string | null; msgs: Message[];
  /** Freier Modus: so will die Person gerade lernen. stoff ist das Material dazu, punkte zählt die schon gewerteten Antworten. */
  auftrag?: string; stoff?: string; punkte?: number };
export type Move = { set: Partial<Chat>; say: string; rung?: number; tag?: string; gain: number; error?: boolean; q?: number; connect?: boolean };

export const startChat = (title: string, seenBefore: string | null): Chat => ({ phase: "vorwissen", stage: 0, tries: 0, maxStage: 0, retry: 0, seenBefore, msgs: [{ id: "m0", who: "t", text: `Was weißt du schon über „${title}“?` }] });

/** Nach einer Lektion fragt der Tutor gleich nach dem Kern. Wer hängt, bekommt die Hilfe-Leiter. */
export const startAfterLesson = (question: string, seenBefore: string | null, ask = false): Chat => ({ phase: "leiter", stage: 0, tries: 0, maxStage: 0, retry: 0, seenBefore, msgs: [{ id: "m0", who: "t", text: ask ? `Frag ruhig, was dir noch unklar ist. Wenn alles klar ist, probier es selbst: ${question}` : question, tag: "Selbst probieren" }] });

const RUNG = ["eine Denkfrage, die zum Kern führt, ohne ihn zu verraten", "einen kleinen Hinweis und eine Frage dazu", "einen stärkeren Hinweis, zum Beispiel einen Vergleich, und eine Frage dazu", "eine Teillösung, bei der nur noch der letzte Schritt fehlt, und die Frage nach diesem Schritt"];
const EXPLAIN = "Bitte darum, jetzt mit eigenen Worten zu erklären, wie oder warum es funktioniert, so dass ein Freund es versteht. Frag nicht noch einmal nach dem, was schon gesagt wurde.";
const CONNECT = "Frage zum Schluss, woran das erinnert, das schon bekannt ist: ein anderes Thema oder etwas aus dem Alltag.";

export function move(c: Chat, v: Verdict): Move {
  const stay = (say: string, set: Partial<Chat> = {}, error = false): Move => ({ set, say, gain: 0, error });
  const good = v === "richtig" || v === "teilweise";
  if (v === "anderes") return stay("Geh kurz und freundlich darauf ein und führe zur letzten Frage zurück. Bei Sorgen, Angst oder Gefahr: Nimm es ernst und rate, mit einer Vertrauensperson zu sprechen.");
  // Nach dem Abschluss geht das Gespräch frei weiter. Es zählt nichts mehr, darum darf hier gefragt und vertieft werden.
  if (c.phase === "fertig") return stay("Das Konzept ist besprochen, das Gespräch geht frei weiter. Beantworte Fragen vollständig und mit einem Beispiel. Will die Person Verständnisfragen, stelle eine nach der anderen, insgesamt höchstens drei, und sag nach jeder Antwort, was stimmt und was fehlt. Geht es um das ganze Thema, frag nach dem Zusammenhang zwischen den Konzepten aus thema. Sag danach, was sitzt und was sich zu wiederholen lohnt. Hier darf eine Antwort auch ohne Frage enden.");
  if (v === "rueckfrage") return stay("Beantworte die Rückfrage zuerst richtig und verständlich, mit einem kurzen Beispiel. Verrät die Antwort die Lösung deiner offenen Frage, erkläre nur den Teil davor. Lade kurz zu weiteren Rückfragen ein und führe dann zur offenen Frage zurück.");
  if (v === "weiter") return stay("Nimm den Wunsch auf und bring sofort neuen Stoff: Erkläre den nächsten Baustein des Konzepts, vor allem wie es funktioniert, in wenigen kurzen Sätzen mit einem Beispiel. Bestehe nicht auf dem Wortlaut der offenen Frage. Stelle danach eine neue Frage zum gerade Erklärten, die zum selben Schritt passt und Nachdenken verlangt.");
  const solve = (lead: string): Move => ({ set: { phase: "transfer", stage: 4, maxStage: 4, retry: 0 }, say: `${lead} Erkläre die vollständige Lösung verständlich. Stelle danach eine leichte neue Frage, in der dasselbe Wissen angewendet wird.`, rung: 4, gain: 0 });
  const next = (lead: string, error = false): Move => {
    const n = c.stage + 1; if (n >= 4) return { ...solve(lead), error };
    return { set: { stage: n, tries: 0, maxStage: Math.max(c.maxStage, n) }, say: `${lead} Gib dann ${RUNG[n]}. Verrate die Lösung nicht.`, rung: n, gain: 0, error };
  };
  switch (c.phase) {
    case "vorwissen": return { set: { phase: "leiter", stage: 0, tries: 0 }, say: good ? `Knüpfe kurz an das Vorwissen an. Stelle dann ${RUNG[0]}.` : `Mach Mut. Erkläre dann zuerst die Grundidee in drei bis vier kurzen Sätzen mit einem Beispiel aus dem Alltag und knüpfe an Bekanntes aus baut_auf an, wenn es passt. Stelle danach ${RUNG[0]}.`, rung: 0, gain: good ? 1 : 0 };
    case "leiter":
      if (v === "richtig") return { set: { phase: "transfer", retry: 0 }, say: "Bestätige und sag in ein bis zwei Sätzen, warum das stimmt. Stelle dann eine neue Frage, in der dasselbe Wissen auf einen anderen Fall angewendet wird.", tag: "Ohne Hilfe", gain: c.stage >= 3 ? 0.5 : 1 };
      if (v === "frust") return solve("Zeig Verständnis.");
      if (v === "hinweis") return next("Sag kurz ja.");
      if (c.tries + 1 >= 2) return next(v === "weiss_nicht" ? "Sag, dass das in Ordnung ist." : "Sag freundlich, was noch nicht stimmt.", v !== "weiss_nicht");
      return stay(v === "weiss_nicht" ? "Sag, dass das in Ordnung ist, und ermutige zu einer Vermutung. Verrate nichts." : "Sag freundlich, was schon stimmt und was noch nicht passt, und bitte um einen zweiten Versuch. Verrate die Lösung nicht.", { tries: c.tries + 1 }, v !== "weiss_nicht");
    case "transfer":
      if (v === "richtig") return { set: { phase: "feynman", retry: 0 }, say: `Bestätige kurz mit Begründung. ${EXPLAIN}`, tag: "Erklären", gain: c.maxStage >= 4 ? 1 : 2 };
      if (c.retry === 0 && v !== "frust") return stay("Gib einen kleinen Denkanstoß zur selben Frage und bitte um einen zweiten Versuch. Verrate die Lösung nicht.", { retry: 1 });
      return { set: { phase: "feynman", retry: 0 }, say: `Erkläre den Zusammenhang in zwei Sätzen. ${EXPLAIN}`, tag: "Erklären", gain: 0 };
    case "feynman": {
      if (v !== "richtig" && c.retry === 0) return stay("Lob, was gelungen ist. Nenne genau einen Baustein, der noch fehlt, und bitte um eine Ergänzung. Gib keinen Satzanfang vor und sag die Lösung nicht vor.", { retry: 1 });
      const ok = v === "richtig";
      if (v === "frust") return { set: { phase: "fertig" }, say: "Zeig Verständnis, fasse das Konzept in zwei Sätzen richtig zusammen und schließe das Gespräch ab. Stelle keine Frage mehr.", gain: 0, q: 2 };
      // Selbst erklären ist das Ziel des Gesprächs und zählt darum doppelt, außer die Lösung war vorher zu sehen.
      return { set: { phase: "verknuepfen", retry: 0 }, say: `${ok ? "Lob die Erklärung konkret." : "Danke für die Mühe und fasse das Konzept in zwei Sätzen richtig zusammen."} ${CONNECT}`, tag: "Verknüpfen", gain: ok ? (c.maxStage >= 4 ? 1 : 2) : 0, q: !ok ? 2 : c.maxStage >= 4 ? 3 : c.maxStage > 0 ? 4 : 5 };
    }
    case "verknuepfen": return good
      ? { set: { phase: "fertig" }, say: "Greif die Verbindung auf: Sag, was daran passt, und wenn nötig, wo der Vergleich endet. Schließe das Gespräch ab. Stelle keine Frage mehr.", gain: 0, connect: true }
      : { set: { phase: "fertig" }, say: "Nenne freundlich selbst eine passende Verbindung zu etwas Bekanntem und schließe das Gespräch ab. Stelle keine Frage mehr.", gain: 0 };
  }
}
/** Ersetzt den Text unter einer Überschrift in der Notiz. */
export function setSection(body: string, heading: string, text: string) {
  const parts = body.split(/^(?=## )/m), i = parts.findIndex((p) => p.startsWith("## " + heading)), block = `## ${heading}\n${text}\n\n`;
  if (i < 0) return block + body;
  parts[i] = block; return parts.join("");
}
/** Hängt eine Zeile an einen Abschnitt an. Fehlt er, kommt er ans Ende. */
export function addToSection(body: string, heading: string, line: string) {
  const parts = body.split(/^(?=## )/m), i = parts.findIndex((p) => p.startsWith("## " + heading));
  if (i < 0) return `${body.trimEnd()}\n\n## ${heading}\n${line}\n`.trimStart();
  parts[i] = `${parts[i]!.trimEnd()}\n${line}\n${i < parts.length - 1 ? "\n" : ""}`; return parts.join("");
}
