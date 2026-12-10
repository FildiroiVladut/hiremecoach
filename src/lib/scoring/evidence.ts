import { LEADERSHIP_TITLE, QUANTITY, RECOGNITION } from "@/lib/analysis/synonyms";
import { PAID_KINDS, type Experience } from "@/lib/quiz/schema";

/**
 * "Nivelul pe dovezi" (1–10). The AI proposes a level, but the code has the
 * last word: it derives the band the facts allow (years, paid or not, digits
 * in the results, last use) and clamps the AI's number into it.
 */

export type Band = readonly [min: number, max: number];

export interface EvidenceFacts {
  /** Years of paid use (job/freelance) across the linked experiences. */
  paidYears: number;
  /** Linked experiences exist, and not all of them are courses. */
  hasPractice: boolean;
  /** At least one linked experience states a result with a number in it, or measures the work (team, covers, guests, rating, revenue). */
  quantified: boolean;
  /** One of the linked paid experiences has a title that leads people (Head Chef, manager…). */
  leadershipTitle: boolean;
  /** The linked work was recognised (MICHELIN, Gambero Rosso, JRE, Gault&Millau, 50 Best…). */
  recognition: boolean;
  /** Most recent year the skill was used; null when there is no evidence. */
  lastUsedYear: number | null;
  /** AI judgement: led people on this skill, taught it, or remarkable results. */
  ledOrTaught: boolean;
}

export const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

/** Length of one experience in years; a same-year experience counts as half. */
export function experienceYears(exp: Experience, currentYear: number): number {
  const end = exp.endYear ?? currentYear;
  return Math.max(0.5, end - exp.startYear);
}

export function collectFacts(
  linked: Experience[],
  ledOrTaught: boolean,
  currentYear: number,
): EvidenceFacts {
  const paid = linked.filter((e) => PAID_KINDS.includes(e.kind));
  return {
    paidYears: paid.reduce((sum, e) => sum + experienceYears(e, currentYear), 0),
    hasPractice: linked.some((e) => e.kind !== "curs"),
    quantified: linked.some((e) => /\d/.test(e.result) || QUANTITY.test(e.description)),
    leadershipTitle: paid.some((e) => LEADERSHIP_TITLE.test(e.role)),
    recognition: linked.some((e) => RECOGNITION.test(`${e.role} ${e.organization} ${e.description} ${e.result}`)),
    lastUsedYear: linked.length
      ? Math.max(...linked.map((e) => e.endYear ?? currentYear))
      : null,
    ledOrTaught,
  };
}

/** The fixed grid from the spec, as a band of allowed levels. */
export function evidenceBand(f: EvidenceFacts): Band {
  if (!f.hasPractice) return [1, 2]; // only courses or theory
  if (f.paidYears === 0) return [3, 4]; // personal projects, occasional use
  if (f.paidYears < 2) return [5, 6]; // paid, under 2 years
  if (f.ledOrTaught || f.leadershipTitle) return [9, 10]; // led others, taught it
  if (f.quantified) return [7, 8]; // 2+ years with measurable results
  return [5, 6]; // 2+ years but nothing measurable to show
}

/**
 * Final level: AI proposal clamped into the band, then the decided
 * adjustments (+1 for a quantified result, +1 for a leadership title, +1 for
 * a recognition, −1 if unused for over 3 years), kept within 1–10.
 */
export function evidenceLevel(
  aiLevel: number,
  facts: EvidenceFacts,
  currentYear: number,
): number {
  const [min, max] = evidenceBand(facts);
  let level = clamp(Math.round(aiLevel), min, max);
  if (facts.quantified) level += 1;
  if (facts.leadershipTitle) level += 1;
  if (facts.recognition) level += 1;
  if (facts.lastUsedYear !== null && currentYear - facts.lastUsedYear > 3) level -= 1;
  // 9–10 is reserved for leading or teaching: the +1 for numbers can't reach it
  // on its own (the 7–8 band already counts those same numbers).
  const ceiling = facts.ledOrTaught || facts.leadershipTitle ? 10 : 8;
  return clamp(level, 1, ceiling);
}

export type Calibration = "supraevaluat" | "subevaluat" | null;

/** Self-rating (1–5) is doubled and compared to the evidence level. A gap of 3+ is flagged. */
export function calibrate(selfRating: number | null, level: number): Calibration {
  if (selfRating === null) return null;
  const diff = selfRating * 2 - level;
  if (diff >= 3) return "supraevaluat";
  if (diff <= -3) return "subevaluat";
  return null;
}
