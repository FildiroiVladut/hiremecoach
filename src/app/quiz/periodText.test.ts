import { describe, expect, it } from "vitest";
import { durationText, handleLabel } from "./periodText";

const NOW = new Date("2026-12-10T12:00:00Z");
const exp = (startYear: string, endYear: string, more: { startMonth?: number | null; endMonth?: number | null; ongoing?: boolean } = {}) => ({ startYear, endYear, startMonth: null, endMonth: null, ongoing: false, ...more });

describe("A7: period labels at the precision written", () => {
  it("year-only handles say the month is unknown; no January or December", () => {
    const e = exp("2026", "2026");
    expect([handleLabel(e, "start"), handleLabel(e, "end")]).toEqual(["Început: 2026 (luna necunoscută)", "Sfârșit: 2026 (luna necunoscută)"]);
    expect(handleLabel(e, "start") + handleLabel(e, "end")).not.toMatch(/-01|-12|ianuarie|decembrie/);
  });
  it("month precision names the month; ongoing ends at present; empty is unset", () => {
    const e = exp("2025", "2026", { startMonth: 3, endMonth: 9 });
    expect([handleLabel(e, "start"), handleLabel(e, "end")]).toEqual(["Început: martie 2025", "Sfârșit: septembrie 2026"]);
    expect(handleLabel(exp("2024", "", { ongoing: true }), "end")).toBe("Sfârșit: prezent");
    expect(handleLabel(exp("", ""), "start")).toBe("Început: nesetat");
    // Months only at the start, none at the end: the end stays unknown.
    expect(handleLabel(exp("2026", "", { startMonth: 6 }), "end")).toBe("Sfârșit: 2026 (luna necunoscută)");
  });
  it("durations: a one-year role is a few months; year-only spans count mid-year to mid-year", () => {
    expect(durationText(exp("2026", "2026"), NOW)).toBe("câteva luni");
    expect(durationText(exp("2019", "2021"), NOW)).toBe("2 ani");
    expect(durationText(exp("2025", "2026", { startMonth: 3, endMonth: 9 }), NOW)).toBe("1 an 7 luni");
  });
});
