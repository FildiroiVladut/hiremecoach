import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { loadEsco } from "./esco";
import { jobProfileOf, monthsOf } from "./profileFor";

const now = new Date("2026-12-10");
const exp = (role: string, startYear: number, endYear: number | null, description = "", kind = "job") =>
  ({ id: role, kind, role, organization: "Org, City", startYear, endYear, startMonth: 1, endMonth: 12, description, result: "Led 15 people. Then more.", enjoyment: null }) as never;
const quiz = {
  domains: ["hospitality"],
  about: { locations: [{ name: "București", countryCode: "RO", lat: null, lng: null, type: "city" }], relocate: false, languages: [{ code: "en", level: "C1" }], workModes: [] },
  experiences: [exp("Head Chef, Bistro", 2022, null, "Ran supplier orders and the stock control."), exp("Line Cook", 2017, 2019), exp("Barista course", 2016, 2016, "", "curs")],
  skills: [],
  goals: { mainGoal: "", interests: "", timeframe: "", energizers: "", drainers: "", dealBreakers: "ture de noapte, call center", surpriseMe: false },
} as never;

describe("the stored profile as matchJob reads it", () => {
  const p = jobProfileOf(
    { quiz, skills: [{ name: "Supplier & stock control", level: 7 }, { name: "Python", level: 3 }], directions: [{ role: "Head Chef", interest: null, estimatedInterest: 5 }] },
    PACKS,
    loadEsco(),
    now,
  );
  it("lead from a recent head title; paid work only; first title and org", () => {
    expect(p.seniority).toBe("lead");
    expect(p.experiences.map((e) => [e.title, e.org])).toEqual([["Head Chef", "Org"], ["Line Cook", "Org"]]);
    expect(p.experiences[0].result).toBe("Led 15 people.");
  });
  it("a cluster skill is proved by the experience that names one of its parts", () => {
    expect(p.experiences[0].skills).toEqual(["Supplier & stock control"]);
    expect(p.experiences[1].skills).toEqual([]);
  });
  it("place, languages, deal-breakers and pulls by occupation", () => {
    expect(p.place).toEqual({ city: "București", country: "RO", relocate: false, remote: false });
    expect(p.languages).toEqual([{ lang: "en", level: "C1" }]);
    expect(p.dealBreakers).toEqual(["ture de noapte", "call center"]);
    expect(Object.values(p.pulls!)).toContain(5);
  });
  it("months count both ends; ongoing runs to now", () => {
    expect(monthsOf({ startYear: 2020, startMonth: 1, endYear: 2020, endMonth: 12 } as never, now)).toBe(12);
    expect(monthsOf({ startYear: 2026, startMonth: 1, endYear: null } as never, now)).toBe(12);
  });
});
