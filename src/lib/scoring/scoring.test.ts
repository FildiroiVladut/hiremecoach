import { describe, expect, it } from "vitest";
import type { Experience } from "@/lib/quiz/schema";
import { calibrate, collectFacts, coveredYears, evidenceBand, evidenceLevel } from "./evidence";
import { computeFitParts, fitScore, isExploreRole, isUnexpected, type UserSkill } from "./fit";

const NOW = 2026;
const exp = (over: Partial<Experience>): Experience => ({
  id: "e1",
  kind: "job",
  role: "Agent vânzări",
  organization: "",
  startYear: 2022,
  endYear: 2024,
  description: "",
  result: "",
  enjoyment: 4,
  ...over,
});

describe("evidence band (grila 1–10)", () => {
  it("only courses → 1–2", () => {
    expect(evidenceBand(collectFacts([exp({ kind: "curs" })], false, NOW))).toEqual([1, 2]);
  });
  it("no evidence at all → 1–2", () => {
    expect(evidenceBand(collectFacts([], false, NOW))).toEqual([1, 2]);
  });
  it("personal project → 3–4", () => {
    expect(evidenceBand(collectFacts([exp({ kind: "proiect" })], false, NOW))).toEqual([3, 4]);
  });
  it("paid under 2 years → 5–6", () => {
    const f = collectFacts([exp({ startYear: 2025, endYear: 2026 })], false, NOW);
    expect(evidenceBand(f)).toEqual([5, 6]);
  });
  it("2+ years with a number in the result → 7–8", () => {
    const f = collectFacts([exp({ result: "+38% vânzări" })], false, NOW);
    expect(evidenceBand(f)).toEqual([7, 8]);
  });
  it("2+ years, nothing measurable → stays 5–6", () => {
    expect(evidenceBand(collectFacts([exp({})], false, NOW))).toEqual([5, 6]);
  });
  it("led or taught with 2+ paid years → 9–10", () => {
    expect(evidenceBand(collectFacts([exp({})], true, NOW))).toEqual([9, 10]);
  });
});

describe("evidence level", () => {
  it("clamps an inflated AI level into the band", () => {
    const f = collectFacts([exp({ kind: "proiect" })], false, NOW);
    expect(evidenceLevel(9, f, NOW)).toBe(4);
  });
  it("+1 for a quantified result, below the 7–8 band its numbers would open", () => {
    const f = collectFacts([exp({ startYear: 2025, endYear: 2026, result: "12 clienți noi" })], false, NOW);
    expect(evidenceLevel(6, f, NOW)).toBe(7);
    const two = collectFacts([exp({ result: "12 clienți noi" })], false, NOW);
    expect(evidenceLevel(7, two, NOW)).toBe(7); // the numbers already opened 7–8
  });
  it("the +1 never reaches 9–10 without leading or teaching", () => {
    const f = collectFacts([exp({ result: "+38% vânzări" })], false, NOW);
    expect(evidenceLevel(8, f, NOW)).toBe(8);
    const led = collectFacts([exp({ result: "+38% vânzări" })], true, NOW);
    expect(evidenceLevel(9, led, NOW)).toBe(9);
    expect(evidenceLevel(10, led, NOW)).toBe(10);
  });
  it("−1 when last used more than 3 years ago", () => {
    const f = collectFacts([exp({ startYear: 2015, endYear: 2018 })], false, NOW);
    expect(evidenceLevel(6, f, NOW)).toBe(5);
  });
  it("never leaves 1–10", () => {
    const f = collectFacts([exp({ result: "100%" })], true, NOW);
    expect(evidenceLevel(10, f, NOW)).toBe(10);
    const old = collectFacts([exp({ kind: "curs", startYear: 2010, endYear: 2010 })], false, NOW);
    expect(evidenceLevel(1, old, NOW)).toBe(1);
  });
  it("ongoing experience counts until the current year", () => {
    const f = collectFacts([exp({ startYear: 2023, endYear: null })], false, NOW);
    expect(f.paidYears).toBe(3);
    expect(f.lastUsedYear).toBe(NOW);
  });
});

describe("calibration", () => {
  it("flags a gap of 3 or more", () => {
    expect(calibrate(4, 3)).toBe("supraevaluat"); // 8 vs 3
    expect(calibrate(2, 8)).toBe("subevaluat"); // 4 vs 8
    expect(calibrate(4, 7)).toBeNull(); // 8 vs 7
    expect(calibrate(null, 5)).toBeNull();
  });
});

describe("fit score", () => {
  const skills: UserSkill[] = [
    { name: "Vânzări B2B", level: 8, enjoyment: 4 },
    { name: "Automatizare procese", level: 6, enjoyment: 5 },
  ];

  it("full coverage with matching names (diacritics ignored)", () => {
    const p = computeFitParts(
      [{ name: "vanzari b2b", mandatory: true, minLevel: 7 }],
      skills,
      "mare",
      "mid",
    );
    expect(p.coverage).toBe(100);
    expect(p.coveragePct).toBe(100);
    expect(p.market).toBe(100);
  });

  it("a missing mandatory skill caps coverage at 50", () => {
    const p = computeFitParts(
      [
        { name: "Vânzări B2B", mandatory: true, minLevel: 5 },
        { name: "Automatizare procese", mandatory: false, minLevel: 5 },
        { name: "Python", mandatory: true, minLevel: 5 },
      ],
      skills,
      "medie",
      "junior",
    );
    expect(p.coverage).toBe(50);
    expect(p.coveragePct).toBe(67);
  });

  it("weights components 40/20/15/15/10", () => {
    const parts = { coverage: 100, coveragePct: 100, motivation: 100, market: 100, seniority: 100 };
    expect(fitScore(parts, 5)).toBe(100);
    expect(fitScore(parts, 1)).toBe(80); // interest is worth 20 points
  });

  it("unexpected needs another domain and 60%+ coverage", () => {
    const p = { coverage: 70, coveragePct: 60, motivation: 50, market: 66, seniority: 65 };
    expect(isUnexpected(true, p)).toBe(true);
    expect(isUnexpected(false, p)).toBe(false);
    expect(isUnexpected(true, { ...p, coveragePct: 59 })).toBe(false);
  });

  it("explore role: interest 4+ and coverage under 50", () => {
    const p = { coverage: 35, coveragePct: 33, motivation: 50, market: 66, seniority: 65 };
    expect(isExploreRole(5, p)).toBe(true);
    expect(isExploreRole(3, p)).toBe(false);
    expect(isExploreRole(5, { ...p, coverage: 50 })).toBe(false);
  });
});

describe("paid years: each moment once", () => {
  it("two jobs at the same time, or one job read twice, don't add up", () => {
    const a = exp({ id: "a", startYear: 2018, endYear: 2020 });
    expect(coveredYears([a], NOW)).toBe(2);
    expect(coveredYears([a, { ...a, id: "a2" }], NOW)).toBe(2);
    expect(coveredYears([a, exp({ id: "b", startYear: 2019, endYear: 2021 })], NOW)).toBe(3);
    expect(coveredYears([a, exp({ id: "c", startYear: 2022, endYear: 2023 })], NOW)).toBe(3);
  });
  it("months narrow it; a same-year job is half a year", () => {
    expect(coveredYears([exp({ startYear: 2026, startMonth: 6, endYear: 2026, endMonth: 9 })], NOW)).toBe(0.5);
    expect(coveredYears([exp({ startYear: 2024, startMonth: 1, endYear: 2024, endMonth: 12 })], NOW)).toBe(1);
  });
  it("duplicates no longer push the band up", () => {
    const short = exp({ startYear: 2025, endYear: 2026 });
    expect(evidenceBand(collectFacts([short, { ...short, id: "x" }, { ...short, id: "y" }], false, NOW))).toEqual([5, 6]);
  });
});

describe("9–10 belongs to the skill", () => {
  const lead = exp({ role: "Head Chef", startYear: 2018, endYear: 2024, result: "40 covers" });
  it("a Head Chef title lifts people skills only", () => {
    expect(evidenceLevel(6, collectFacts([lead], false, NOW, true), NOW)).toBe(9);
    expect(evidenceLevel(6, collectFacts([lead], false, NOW, false), NOW)).toBe(7);
  });
  it("bonuses lift at most one step over the band", () => {
    const f = { ...collectFacts([exp({ startYear: 2024, endYear: 2026 })], false, NOW, false), recognition: true, quantified: false };
    expect(evidenceBand(f)).toEqual([5, 6]);
    expect(evidenceLevel(6, f, NOW)).toBe(7);
  });
  it("under a year of paid use stays at 5 or less, even led", () => {
    const short = exp({ role: "Head Chef", startYear: 2026, startMonth: 1, endYear: 2026, endMonth: 6, result: "20%" });
    expect(evidenceLevel(6, collectFacts([short], true, NOW, true), NOW)).toBeLessThanOrEqual(5);
  });
});
