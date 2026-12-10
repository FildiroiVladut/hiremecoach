import { describe, expect, it } from "vitest";
import { handoversOf, onlySharedYear, monthSpans, monthsCovered, sharedShare, type Period } from "./handover";

const NOW = new Date(2026, 11, 10);
const p = (startYear: number, endYear: number | null, more: Partial<Period> = {}): Period => ({ startYear, endYear, ...more });
const ym = (m: number) => `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`;
const spans = (ps: Period[]) => monthSpans(ps, NOW).map((s) => s && `${ym(s[0])}..${ym(s[1])}`);

describe("year-only handovers", () => {
  it("2023 – 2025 · 2025 – prezent: split at June, nothing counted twice", () => {
    const ps = [p(2023, 2025), p(2025, null)];
    expect(handoversOf(ps)).toEqual([{ first: 0, next: 1, year: 2025, month: 6, confirmed: false }]);
    expect(spans(ps)).toEqual(["2023-01..2025-06", "2025-07..2026-12"]);
    expect(sharedShare(...(monthSpans(ps, NOW) as [[number, number], [number, number]]))).toBe(0);
    expect(monthsCovered(ps, NOW)).toBe(48);
  });
  it("the person's month replaces the proposal", () => {
    const ps = [p(2023, 2025, { handoverMonth: 3 }), p(2025, null)];
    expect(handoversOf(ps)[0]).toMatchObject({ month: 3, confirmed: true });
    expect(spans(ps)).toEqual(["2023-01..2025-03", "2025-04..2026-12"]);
  });
  it("a chain of year-only jobs: one line, each year once", () => {
    const ps = [p(2017, 2018), p(2018, 2019), p(2019, 2020), p(2020, 2021)];
    expect(handoversOf(ps)).toHaveLength(3);
    const s = monthSpans(ps, NOW);
    for (let i = 1; i < s.length; i++) expect(s[i]![0]).toBe(s[i - 1]![1] + 1);
    expect(monthsCovered(ps, NOW)).toBe(60);
  });
  it("not handovers: month precision, same start year, more than the shared year", () => {
    expect(handoversOf([p(2023, 2025, { endMonth: 9 }), p(2025, null)])).toEqual([]);
    expect(handoversOf([p(2023, 2025), p(2025, null, { startMonth: 2 })])).toEqual([]);
    expect(handoversOf([p(2025, 2025), p(2025, null)])).toEqual([]);
    expect(handoversOf([p(2022, 2025), p(2024, null)])).toEqual([]);
    expect(handoversOf([p(2016, 2018), p(2017, 2018)])).toEqual([]);
    const real = monthSpans([p(2019, 2020), p(2019, 2020)], NOW);
    expect(sharedShare(real[0], real[1])).toBe(1);
  });
  it("one shared year, no months: not parallel; two shared years or months: parallel", () => {
    expect(onlySharedYear(p(2026, null), p(2026, 2026), NOW)).toBe(true);
    expect(onlySharedYear(p(2023, 2025), p(2025, 2026), NOW)).toBe(true);
    expect(onlySharedYear(p(2019, 2020), p(2019, 2020), NOW)).toBe(false);
    expect(onlySharedYear(p(2026, null, { startMonth: 2 }), p(2026, 2026), NOW)).toBe(false);
  });
});
