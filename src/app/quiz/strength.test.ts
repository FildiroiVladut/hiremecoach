import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCvText, toCvImport } from "@/lib/cv/rules";
import { emptyDraft, emptyExperience, type Draft } from "./draft";
import { addCv } from "./master";
import { cardScore, gapMonths, profileStrength, strengthDelta } from "./strength";

const NOW = new Date(2026, 11, 10);
const fx = (f: string) => toCvImport(parseCvText(readFileSync(`test/fixtures/cv/${f}`, "utf8"), {}, NOW), NOW);
const card = (over: Partial<ReturnType<typeof emptyExperience>>) => ({ ...emptyExperience("e1"), ...over });

describe("card score", () => {
  it("6 fields; kind is always done; 'no name' counts for the company; the metric is a bonus", () => {
    expect(cardScore(card({ role: "Analyst" }))).toEqual({ done: 2, of: 6, metric: false });
    expect(cardScore(card({ role: "Analyst", noOrg: true, startYear: "2022", activities: ["Excel dashboards"], enjoyment: 4, result: "~400 offers / month" }))).toEqual({ done: 6, of: 6, metric: true });
  });
  it("a new block starts with no liking value", () => {
    expect(emptyExperience("x").enjoyment).toBeNull();
    const d = addCv(emptyDraft(), fx("two-careers-anon.txt"), { label: "b", now: NOW }).draft;
    expect(d.experiences.every((e) => e.enjoyment === null)).toBe(true);
  });
});

describe("profile strength", () => {
  it("the four terms, by hand", () => {
    const d: Draft = {
      ...emptyDraft(),
      sources: [{ id: "cv-1" }, { id: "txt-1" }] as Draft["sources"],
      experiences: [
        card({ id: "a", role: "Analyst", organization: "Soare Energy", startYear: "2017", endYear: "2026", ongoing: true, description: "CRM", enjoyment: 4, result: "400 offers" }),
        card({ id: "b", role: "Cook", startYear: "2016", endYear: "2016" }),
      ],
    };
    // a: 6/6, b: role + kind + when = 3/6 → 0.75; metric 1/2; sources 2/3; gap 0 months since 2017 is covered and 2016 too.
    const s = profileStrength(d, NOW);
    expect(gapMonths(d.experiences, NOW)).toBe(0);
    expect([s.completeness, s.metrics, s.sources, s.coverage]).toEqual([0.75, 0.5, 2 / 3, 1]);
    expect(s.percent).toBe(Math.round(100 * (0.55 * 0.75 + 0.15 * 0.5 + 0.15 * (2 / 3) + 0.15)));
  });
  it("a number added shows as a delta", () => {
    const before: Draft = { ...emptyDraft(), experiences: [card({ role: "Analyst", startYear: "2020", endYear: "2026", ongoing: true })] };
    const after = { ...before, experiences: [{ ...before.experiences[0], result: "~400 offers / month" }] };
    expect(strengthDelta(before, after, NOW)).toBe(15);
  });
});
