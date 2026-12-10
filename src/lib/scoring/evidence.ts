import { LEADERSHIP_TITLE, QUANTITY, RECOGNITION } from "@/lib/analysis/synonyms";
import { PAID_KINDS, type Experience } from "@/lib/quiz/schema";

/**
 * "Nivelul pe dovezi" (1–10). The AI proposes a level, but the code has the
 * last word: it derives the band the facts allow (years, paid or not, digits
 * in the results, last use) and clamps the AI's number into it.
 */

export type Band = readonly [min: number, max: number];

export interface EvidenceFacts {
  /** Years of paid use (job/freelance) across the linked experiences, overlaps counted once. */
  paidYears: number;
  /** Linked experiences exist, and not all of them are courses. */
  hasPractice: boolean;
  /** At least one linked experience states a result with a number in it, or measures the work (team, covers, guests, rating, revenue). */
  quantified: boolean;
  /** The skill is about leading people and one of the linked paid experiences has a title that leads people (Head Chef, manager…). A Head Chef title says nothing about their website skills. */
  leadershipTitle: boolean;
  /** The linked work was recognised (MICHELIN, Gambero Rosso, JRE, Gault&Millau, 50 Best…). */
  recognition: boolean;
  /** Most recent year the skill was used; null when there is no evidence. */
  lastUsedYear: number | null;
  /** Led people on this skill or taught it: a sentence says so about this skill, not just anywhere in the job. */
  ledOrTaught: boolean;
}

export const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

/** Length of one experience in years; a same-year experience counts as half. */
export function experienceYears(exp: Experience, currentYear: number): number {
  const end = exp.endYear ?? currentYear;
  return Math.max(0.5, end - exp.startYear);
}

/** When an experience ran, in years on one axis: [start, end). Months refine it when known. */
function span(exp: Experience, currentYear: number): [number, number] {
  const start = exp.startYear + (exp.startMonth ? (exp.startMonth - 1) / 12 : 0);
  let end = exp.endYear === null || exp.endYear === undefined ? currentYear : exp.endYear + (exp.endMonth ? exp.endMonth / 12 : 0);
  if (end - start < 0.5) end = start + 0.5; // a same-year experience counts as half, as in experienceYears
  return [start, end];
}

/**
 * Years covered by the experiences, each moment counted once: two jobs held
 * at the same time, or the same job read from two CVs, don't add up.
 */
export function coveredYears(exps: Experience[], currentYear: number): number {
  const spans = exps.map((e) => span(e, currentYear)).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [from, to] = [-Infinity, -Infinity];
  for (const [a, b] of spans) {
    if (a > to) {
      if (to > from) total += to - from;
      [from, to] = [a, b];
    } else to = Math.max(to, b);
  }
  if (to > from) total += to - from;
  return Math.round(total * 100) / 100;
}

/** "6 months", "in 2 months", "a 20-year-established restaurant", "2019": how long or when, not how much. */
const DURATION = /\b\d+[\s-]*(?:\+\s*)?(?:years?|yrs?|months?|weeks?|days?|ani|an|luni|lun[aă]|s[aă]pt[aă]m[aâ]ni|zile)\b(?:[\s-]*(?:old|established|long))?|\b(?:19|20)\d{2}\b/gi;
export const withoutDurations = (s: string) => s.replace(DURATION, "");

export function collectFacts(
  linked: Experience[],
  ledOrTaught: boolean,
  currentYear: number,
  /** The skill is about leading people (kitchen leadership, hiring, training): only then does a leader's title count. */
  leadsPeople = true,
  /** Whether the recognitions concern this skill; by default any recognition on a linked job counts. */
  recognised?: boolean,
): EvidenceFacts {
  const paid = linked.filter((e) => PAID_KINDS.includes(e.kind));
  return {
    paidYears: coveredYears(paid, currentYear),
    hasPractice: linked.some((e) => e.kind !== "curs"),
    quantified: linked.some((e) => /\d/.test(withoutDurations(e.result)) || QUANTITY.test(e.description)),
    leadershipTitle: leadsPeople && paid.some((e) => LEADERSHIP_TITLE.test(e.role)),
    recognition: recognised ?? linked.some((e) => (e.recognitions ?? []).length > 0 || RECOGNITION.test(`${e.role} ${e.organization} ${e.description} ${e.result}`)),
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
 * a recognition, −1 if unused for over 3 years). The adjustments together lift
 * a level at most one step over its band, under a year of paid use stays at 5
 * or less, and only leading or teaching this very skill reaches 9–10.
 */
export function evidenceLevel(
  aiLevel: number,
  facts: EvidenceFacts,
  currentYear: number,
): number {
  const [min, max] = evidenceBand(facts);
  let level = clamp(Math.round(aiLevel), min, max);
  // A fact that opened the band doesn't count a second time inside it:
  // numbers open 7–8, leading opens 9–10.
  if (facts.quantified && min < 7) level += 1;
  if (facts.leadershipTitle && min < 9) level += 1;
  if (facts.recognition) level += 1;
  level = Math.min(level, max + 1);
  if (facts.lastUsedYear !== null && currentYear - facts.lastUsedYear > 3) level -= 1;
  // 9–10 is reserved for leading or teaching: the +1 for numbers can't reach it
  // on its own (the 7–8 band already counts those same numbers).
  let ceiling = facts.ledOrTaught || facts.leadershipTitle ? 10 : 8;
  if (facts.hasPractice && facts.paidYears < 1) ceiling = Math.min(ceiling, 5); // six months of something is not a strength yet
  // Not used for over five years: whatever it was then, today it is a memory.
  if (facts.lastUsedYear !== null && currentYear - facts.lastUsedYear > 5) ceiling = Math.min(ceiling, 5);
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
