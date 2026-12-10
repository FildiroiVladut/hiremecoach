import { monthsBetween, currentYm } from "./dates";
import type { HistoryIssue, ParsedEntry } from "./types";

/**
 * How sure a role is, from the chosen fragment's two best role scores: a clear
 * winner with a strong score is sure, a close call or a weak score is not.
 */
export const roleConfidence = (best: number, secondBest: number) =>
  Math.min(1, Math.max(0, (best - secondBest) / 4)) * Math.min(best / 4, 1);

/** Confidence bands used by the cards. */
export const SURE = 0.8;
export const UNSURE = 0.5;

const WORK = new Set(["job", "freelance"]);

/**
 * Checks the history as a whole: gaps of more than 6 months between jobs,
 * jobs that overlap, and entries with nothing about what was done there.
 */
export function historyIssues(entries: ParsedEntry[], now = new Date()): HistoryIssue[] {
  const issues: HistoryIssue[] = [];
  const work = entries
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => WORK.has(e.kind.value) && e.start)
    .map(({ e, i }) => ({
      i,
      start: e.start!,
      end: e.ongoing ? currentYm(now) : (e.end ?? e.start!),
      // "2024 – 2025" then "2025 – 2026": with years only, a shared year is a handover.
      yearOnly: e.period.confidence <= 0.7,
    }))
    .sort((a, b) => (a.start < b.start ? -1 : 1));

  let reach: { end: string; i: number; yearOnly: boolean } | null = null;
  for (const w of work) {
    if (reach) {
      const byYear = w.yearOnly || reach.yearOnly;
      const overlaps = byYear ? w.start.slice(0, 4) < reach.end.slice(0, 4) : monthsBetween(w.start, reach.end) >= 1;
      if (monthsBetween(reach.end, w.start) > 6) issues.push({ type: "gap", from: reach.end, to: w.start });
      // Overlap: starts at least a month before the other one ended. A shared month is a handover.
      else if (overlaps) issues.push({ type: "overlap", a: reach.i, b: w.i });
    }
    if (!reach || w.end > reach.end) reach = { end: w.end, i: w.i, yearOnly: w.yearOnly };
  }
  entries.forEach((e, i) => {
    if (WORK.has(e.kind.value) && !e.summary.value && !e.result) issues.push({ type: "no-summary", entry: i });
  });
  return issues;
}
