import { monthsOf } from "@/lib/cv/merge";
import { isBlank, type Draft, type DraftExperience } from "./draft";

/**
 * How complete a card is, and how strong the whole profile reads. One set of
 * rules for the Deck, the Spec sheet and the timeline's stats.
 */

export type CardField = "role" | "kind" | "company" | "when" | "what" | "liked";
export const CARD_FIELDS: CardField[] = ["role", "kind", "company", "when", "what", "liked"];

/** Which of the 6 fields are done. */
export function cardFields(e: DraftExperience): Record<CardField, boolean> {
  return {
    role: !!e.role.trim(),
    kind: true, // always set (job by default)
    company: !!e.organization.trim() || !!e.noOrg,
    when: !!e.startYear,
    what: (e.activities?.length ?? 0) > 0 || !!e.description.trim(),
    liked: e.enjoyment !== null && e.enjoyment !== undefined,
  };
}

export const hasMetric = (e: DraftExperience) => /\d/.test(e.result);

/** "5/6": done fields; the metric is a bonus tick on top. */
export function cardScore(e: DraftExperience): { done: number; of: 6; metric: boolean } {
  return { done: Object.values(cardFields(e)).filter(Boolean).length, of: 6, metric: hasMetric(e) };
}

/** Months in the last 10 years (to `now`) that no experience covers. */
export function gapMonths(exps: DraftExperience[], now = new Date()): number {
  const end = now.getFullYear() * 12 + now.getMonth();
  const from = end - 119;
  const covered = new Set<number>();
  for (const e of exps) {
    if (!e.startYear) continue;
    const pad = (n: number) => String(n).padStart(2, "0");
    const m = monthsOf(
      {
        start: `${e.startYear}-${pad(e.startMonth ?? 1)}`,
        end: e.ongoing ? null : `${e.endYear || e.startYear}-${pad(e.endMonth ?? 12)}`,
        ongoing: e.ongoing,
      },
      now,
    );
    if (!m) continue;
    for (let x = Math.max(m[0], from); x <= Math.min(m[1], end); x++) covered.add(x);
  }
  return 120 - covered.size;
}

export interface Strength {
  percent: number;
  /** The four terms, each 0..1, for the tests and the score rail. */
  completeness: number;
  metrics: number;
  sources: number;
  coverage: number;
}

/**
 * round(100 × (0.55 × avg card completeness + 0.15 × share of cards with a
 * metric (a proposed one counts half) + 0.15 × min(sources, 3) / 3 + 0.15 × (1 − gap months in the last
 * 10 years / 120))).
 */
export function profileStrength(d: Draft, now = new Date()): Strength {
  const exps = d.experiences.filter((e) => !isBlank(e));
  const completeness = exps.length ? exps.reduce((a, e) => a + cardScore(e).done / 6, 0) / exps.length : 0;
  // A metric proposed from a fact and not yet confirmed counts half.
  const metrics = exps.length ? exps.reduce((a, e) => a + (hasMetric(e) ? (e.metricProposed ? 0.5 : 1) : 0), 0) / exps.length : 0;
  const sources = Math.min(d.sources?.length ?? 0, 3) / 3;
  const coverage = exps.length ? 1 - gapMonths(exps, now) / 120 : 0;
  const percent = Math.round(100 * (0.55 * completeness + 0.15 * metrics + 0.15 * sources + 0.15 * coverage));
  return { percent, completeness, metrics, sources, coverage };
}

/** What a change would add, in points: "+8% if added". */
export function strengthDelta(before: Draft, after: Draft, now = new Date()): number {
  return profileStrength(after, now).percent - profileStrength(before, now).percent;
}
