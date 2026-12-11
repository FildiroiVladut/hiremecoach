import { describe, expect, it } from "vitest";
import { axisOf, initialsOf } from "./timelineAxis";

const NOW = new Date(2026, 11, 10);
const m = (y: number, mo = 1) => y * 12 + mo - 1;

describe("B5: the timeline's axis", () => {
  it("linear when the last year is quiet", () => {
    const a = axisOf([2016, 2020], [[m(2016), m(2019, 12)], [m(2020), m(2025, 6)]], NOW);
    expect(a.zoomFrom).toBeNull();
    const w = (y: number) => a.pct(m(y + 1)) - a.pct(m(y));
    expect(w(2026)).toBeCloseTo(w(2018));
  });
  it("three roles in the last 12 months: 2026 is three times as wide, after a break", () => {
    const a = axisOf([2016, 2026, 2026, 2026], [[m(2016), m(2025, 12)], [m(2026, 1), m(2026, 3)], [m(2026, 4), m(2026, 6)], [m(2026, 7), m(2026, 12)]], NOW);
    expect(a.zoomFrom).toBe(m(2026));
    const w = (y: number) => a.pct(m(y + 1)) - a.pct(m(y));
    expect(w(2026) / w(2020)).toBeCloseTo(3);
    expect(a.pct(m(2016))).toBe(0);
    expect(a.pct(m(2027))).toBeCloseTo(100);
  });
  it("initials for a narrow block", () => {
    expect([initialsOf("Private Chef"), initialsOf("Chef de Partie"), initialsOf("F&B / Culinary Manager"), initialsOf("")]).toEqual(["PC", "CDP", "FBC", "?"]);
  });
});
