import { describe, expect, it } from "vitest";
import type { Experience, QuizAnswers } from "@/lib/quiz/schema";
import { buildProfile } from "./build";
import { COMBOS, comboDirections, fieldsWithEvidence, isComboRole } from "./combos";
import { demoAnalysis } from "./demo";

let n = 0;
const exp = (role: string, organization: string, startYear: number, endYear: number | null, p: Partial<Experience> = {}): Experience => ({
  id: `c${++n}`, kind: "job", role, organization, startYear, endYear, description: "", result: "", enjoyment: null, ...p,
});
// The chef/PM fixture (as in scoring/pull.test.ts): kitchens, with a web/PM detour.
const chefPm = [
  exp("Line Cook", "Hard Rock Cafe", 2015, 2016, { description: "200+ covers a night" }),
  exp("Web Developer", "Studio", 2016, 2018, { description: "Built websites for clients." }),
  exp("IT Project Manager", "Nion", 2019, 2020, { description: "Website projects end to end, planned sprints, automated reports." }),
  exp("Head Chef", "Chouette Bistro", 2020, 2021, { description: "Ran a 30–40 cover bistro, led the team, menus and stock." }),
  exp("Head Chef", "Barko", 2024, 2025, { description: "Led a 15-person brigade at 100+ covers a day, supplier orders." }),
  exp("Private Chef", "Freelance", 2026, null, { kind: "freelance", description: "Private dinners and events." }),
];
const goals = (surpriseMe: boolean) => ({ mainGoal: "", interests: "", timeframe: "", energizers: "", drainers: "", dealBreakers: "", surpriseMe });
const quiz = (over: Partial<QuizAnswers> = {}) =>
  ({
    domains: ["hospitality", "software"],
    strength: undefined,
    about: { locations: [{ name: "București", countryCode: "RO", lat: null, lng: null, type: "city" }], relocate: false, needsAccommodation: false, languages: [], workModes: [], employmentTypes: [], minSalary: { amount: null, currency: "RON", per: "month" }, availability: "acum" },
    experiences: chefPm,
    skills: [],
    goals: goals(true),
    cv: { text: "", pdfBase64: null, pdfName: null },
    ...over,
  }) as unknown as QuizAnswers;

const profile = (q: QuizAnswers) => buildProfile(q, demoAnalysis(q, 2026), 2026);

describe("B10: cross-field ideas", () => {
  it("the table is valid and every pair is two different fields", () => {
    expect(COMBOS.length).toBeGreaterThan(0);
    for (const c of COMBOS) expect(c.domains[0]).not.toBe(c.domains[1]);
  });

  it("HoReCa + Software with work in both counts two fields", () => {
    expect(fieldsWithEvidence(quiz()).sort()).toEqual(["hospitality", "software"]);
  });

  it("chef-pm with Surprinde-mă gets at least one combination among the directions, as a wild card", () => {
    const dirs = profile(quiz()).directions;
    const combos = dirs.filter((d) => isComboRole(d.role));
    expect(combos.length).toBeGreaterThanOrEqual(1);
    expect(combos.length).toBeLessThanOrEqual(2);
    expect(combos.every((d) => d.unexpected)).toBe(true);
    expect(dirs.length).toBeLessThanOrEqual(8);
  });

  it("no combination without Surprinde-mă", () => {
    expect(profile(quiz({ goals: goals(false) } as Partial<QuizAnswers>)).directions.some((d) => isComboRole(d.role))).toBe(false);
  });

  it("a single-field profile gets none", () => {
    const kitchen = chefPm.filter((e) => !/web|it project/i.test(e.role));
    expect(comboDirections(quiz({ experiences: kitchen }), [])).toEqual([]);
    expect(profile(quiz({ experiences: kitchen })).directions.some((d) => isComboRole(d.role))).toBe(false);
  });

  it("a field picked on the Dial but never worked in doesn't count", () => {
    expect(comboDirections(quiz({ domains: ["hospitality", "data"] } as Partial<QuizAnswers>), [])).toEqual([]);
  });
});
