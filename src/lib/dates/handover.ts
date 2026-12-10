/**
 * Year-only periods, read as written. "2023 – 2025" then "2025 – prezent",
 * both without months, is a change of job during 2025, not a year of both:
 * the shared year is split at a month (proposed June, until the person says
 * otherwise). Nothing here invents a month for display: it only decides
 * which months each period covers when counting and comparing them.
 *
 * Only these are handovers: the first ends year-only in Y, the next starts
 * year-only in Y, and the first began before Y (two blocks starting the same
 * year: nothing says which came first). Everything else that shares months
 * is a real overlap.
 */

export interface Period {
  startYear: number;
  startMonth?: number | null;
  /** null: still going. */
  endYear: number | null;
  endMonth?: number | null;
  /** The month the person confirmed for a handover out of this period; unset: the proposal. */
  handoverMonth?: number | null;
}

export const PROPOSED_MONTH = 6;

export interface Handover {
  /** Indexes into the list given. */
  first: number;
  next: number;
  year: number;
  /** The last month of the first period; the next one starts the month after. */
  month: number;
  confirmed: boolean;
}

export function handoversOf(ps: (Period | null)[]): Handover[] {
  const out: Handover[] = [];
  ps.forEach((a, i) => {
    if (!a || a.endYear === null || a.endMonth || a.startYear >= a.endYear) return;
    const month = a.handoverMonth ?? PROPOSED_MONTH;
    ps.forEach((b, j) => {
      if (!b || j === i || b.startMonth || b.startYear !== a.endYear) return;
      // A next period that ends in that year before the handover can't follow it.
      if (b.endYear === a.endYear && b.endMonth && b.endMonth <= month) return;
      out.push({ first: i, next: j, year: a.endYear!, month, confirmed: a.handoverMonth != null });
    });
  });
  return out;
}

/** Months [from, to] each period covers, both included (year × 12 + month − 1), handovers split. */
export function monthSpans(ps: (Period | null)[], now: Date): ([number, number] | null)[] {
  const hs = handoversOf(ps);
  const today = now.getFullYear() * 12 + now.getMonth();
  return ps.map((p, i) => {
    if (!p) return null;
    const asFirst = hs.find((h) => h.first === i);
    const asNext = hs.filter((h) => h.next === i).sort((x, y) => y.month - x.month)[0];
    const from = p.startMonth ? p.startYear * 12 + p.startMonth - 1 : asNext ? asNext.year * 12 + asNext.month : p.startYear * 12;
    const to = p.endYear === null ? today : p.endMonth ? p.endYear * 12 + p.endMonth - 1 : asFirst ? asFirst.year * 12 + asFirst.month - 1 : p.endYear * 12 + 11;
    return [from, Math.max(from, to)];
  });
}

/** Months covered by any of the periods, each counted once. */
export function monthsCovered(ps: (Period | null)[], now: Date): number {
  const months = new Set<number>();
  for (const s of monthSpans(ps, now)) if (s) for (let m = s[0]; m <= s[1]; m++) months.add(m);
  return months.size;
}

/** Shared months of two spans over the shorter one: 1 when one lies inside the other. */
export function sharedShare(x: [number, number] | null, y: [number, number] | null): number {
  if (!x || !y) return 0;
  const shared = Math.min(x[1], y[1]) - Math.max(x[0], y[0]) + 1;
  return shared <= 0 ? 0 : shared / Math.min(x[1] - x[0] + 1, y[1] - y[0] + 1);
}

/**
 * Two year-only periods whose only common time is one calendar year
 * ("2026 – prezent" and "2026"): nothing says they ran side by side, so they
 * aren't treated as parallel. Month-precise dates, or more than one shared
 * year, are a real overlap.
 */
export function onlySharedYear(a: Period, b: Period, now: Date): boolean {
  if (a.startMonth || b.startMonth || a.endMonth || b.endMonth) return false;
  const end = (p: Period) => p.endYear ?? now.getFullYear();
  return Math.min(end(a), end(b)) - Math.max(a.startYear, b.startYear) <= 0;
}
