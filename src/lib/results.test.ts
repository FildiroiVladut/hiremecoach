import { describe, expect, it } from "vitest";
import type { Experience } from "@/lib/quiz/schema";
import { archetypeOf, buildResults, cvFixesOf, honestPicture, lanesOf, type ResultsInput } from "./results";

const NOW = new Date(2026, 11, 10);
let n = 0;
const exp = (role: string, organization: string, startYear: number, endYear: number | null, p: Partial<Experience> = {}): Experience => ({
  id: `e${++n}`, kind: "job", role, organization, startYear, endYear, description: "", result: "", enjoyment: null, ...p,
});
const chef = [
  exp("Line Cook", "Grill House", 2017, 2018),
  exp("Cook", "Bistro", 2018, 2019),
  exp("Head Chef", "Brasserie", 2020, 2021, { description: "Opened the kitchen from zero in 2 months." }),
  exp("Head Chef", "Country Club", 2022, 2024),
  exp("Web Developer", "Studio", 2015, 2016),
  exp("IT Project Manager", "Agency", 2019, 2020),
  exp("CRM Analyst", "Solar Co", 2022, 2024, { inCv: false }),
];
const skill = (name: string, level: number, keys: string[] = []) => ({ name, level, selfRating: null, calibration: null, evidenceNote: "x · y", experienceKeys: keys });

describe("archetype", () => {
  const lanes = lanesOf(chef);
  it("lanes count paid roles, largest first", () => {
    expect(lanes.map((l) => [l.domain, l.roles])).toEqual([["hospitality", 4], ["software", 2], ["sales", 1]]);
  });
  it("a management or project skill at 6+ adds operator", () => {
    expect(archetypeOf(lanes, [skill("Project management", 6)], chef)).toBe("Chef-operator");
  });
  it("otherwise the second lane, when it has 2+ roles", () => {
    expect(archetypeOf(lanes, [skill("Project management", 5)], chef)).toBe("Chef-constructor");
  });
  it("a second lane with one role and no strong skills adds nothing", () => {
    const one = chef.filter((e) => e.organization !== "Studio");
    expect(archetypeOf(lanesOf(one), [], one)).toBe("Chef");
  });
});

describe("honest picture", () => {
  it("years in the main domain, the first senior title, and the other lanes", () => {
    const lanes = lanesOf(chef);
    expect(honestPicture(chef, lanes, 10.6, "Kitchen leadership")).toEqual({
      lead: "Zece ani în bucătării.",
      muted: "Head Chef după 3 ani.", // from line cook in 2017, not from the 2015 web job
      tail: "Și o a doua viață, discretă, în software, vânzări și CRM, pe care puțini bucătari o au.",
    });
  });
  it("one lane: the strongest proof instead", () => {
    const kitchen = chef.slice(0, 4);
    expect(honestPicture(kitchen, lanesOf(kitchen), 7, "Kitchen leadership").tail).toBe("Cea mai solidă dovadă: Kitchen leadership.");
  });
});

const input = (over: Partial<ResultsInput["profile"]["quizAnswers"]> = {}): ResultsInput => ({
  profile: {
    version: 2, createdAt: NOW, analyzedBy: "demo",
    quizAnswers: {
      domains: ["hospitality"], experiences: chef, skills: [], strength: 82,
      goals: { mainGoal: "", interests: "", timeframe: "", energizers: "", drainers: "", dealBreakers: "", surpriseMe: false },
      about: { locations: [{ name: "Milano", countryCode: "IT", lat: 0, lng: 0, type: "city" }], relocate: false, needsAccommodation: false, languages: [{ code: "it", level: "A2" }], workModes: [], employmentTypes: [], minSalary: { amount: null, currency: "EUR", period: "luna" } as never, availability: "acum" },
      cv: { text: "KEY SKILLS\nMenu development\nMICHELIN Guide\nEDUCATION\n" },
      ...over,
    },
  },
  skills: [skill("Kitchen leadership", 9), { ...skill("Negociere", 2), evidenceNote: "Declarat, fără o experiență care să-l dovedească" }],
  directions: [{ id: 1, role: "Head Chef", domain: "HoReCa", seniority: "senior", fit: 88, interest: null, estimatedInterest: 3, unexpected: false, why: "w", missing: "m", confirmed: false, explore: false, fitParts: { coverage: 80, coveragePct: 80, motivation: 50, market: 66, seniority: 100 }, requiredSkills: [{ name: "Food cost", mandatory: true, minLevel: 6 }] }],
});

describe("CV fixes", () => {
  it("a block missing from every CV, awards in the skills section, a busy year, a skill nothing shows", () => {
    const fixes = cvFixesOf(input(), NOW);
    expect(fixes.map((f) => f.kind)).toEqual(["Subevaluează", "Etichetat greșit", "Supraevaluează"]);
    expect(fixes[0].text).toBe("CRM Analyst la Solar Co (2022–2024) lipsește din CV.");
    expect(fixes[1].text).toMatch(/^MICHELIN era trecut la skilluri/);
  });
  it("three roles in one year asks for a headline", () => {
    const busy = [...chef, exp("Private Chef", "Freelance", 2023, null, { kind: "freelance" })];
    expect(cvFixesOf(input({ experiences: busy }), NOW).find((f) => f.kind === "Titlu")?.text).toBe("2024 are 3 roluri. Pune în față Private Chef și ține restul pe un rând.");
  });
});

describe("buildResults", () => {
  it("puts it together: pull estimated until set, gaps from numbers, missing skills and language", () => {
    const r = buildResults(input(), NOW);
    expect(r).toMatchObject({ archetype: "Chef-constructor", seniority: "Senior", city: "Milano", strength: 82, method: "rules" });
    expect(r.roles[0]).toMatchObject({ pull: 3, pullEstimated: true, following: false });
    expect(r.gaps.map((g) => g.title)).toEqual(["Fără cifre la bucătăriile tale", "Food cost: dovadă subțire", "Italiană A2"]);
    expect(r.strengths[1]).toEqual({ title: "Construit de la zero", detail: "Brasserie: Opened the kitchen from zero in 2 months." });
  });
});
