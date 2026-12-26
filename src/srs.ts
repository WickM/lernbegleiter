/** Wiederholung pro Aufgabe mit FSRS (ts-fsrs). Die Mastery bleibt pro Konzept, der Termin eines Konzepts ist der früheste Termin seiner Aufgaben. */
import { createEmptyCard, fsrs, generatorParameters, Rating, type Card, type Grade } from "ts-fsrs";

const f = fsrs(generatorParameters({ request_retention: 0.9, maximum_interval: 365, enable_fuzz: true, enable_short_term: false }));

/** Karten bewertet man selbst, alle anderen Aufgaben nach ihrem Ergebnis. */
export function gradeOf(score: number, rating?: unknown): Grade {
  if (rating === "nochmal") return Rating.Again;
  if (rating === "schwer") return Rating.Hard;
  if (rating === "gut") return Rating.Good;
  if (rating === "leicht") return Rating.Easy;
  return score >= 1 ? Rating.Good : score > 0 ? Rating.Hard : Rating.Again;
}

export const parseCard = (s: string): Card => { const c = JSON.parse(s); return { ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined }; };

/** Nächster Stand nach einer Bewertung. Ohne Vorgeschichte ist die Aufgabe neu. */
export function review(prev: Card | null, g: Grade, now: Date): Card {
  const c = prev ?? createEmptyCard(now);
  return f.next(c, now, g).card;
}
