import { describe, expect, it } from "vitest";
import type { Experience } from "@/lib/quiz/schema";
import { archetypeOf, buildResults, busyYearText, cvFixesOf, honestPicture, lanesOf, studiesOnly, type ResultsInput } from "./results";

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
    const fix = cvFixesOf(input({ experiences: busy }), NOW).find((f) => f.kind === "Titlu")!;
    expect(fix.text).toBe("În 2024 ai 3 roluri. Propunem: Private Chef ca rol principal, celelalte două grupate sub el.");
    expect(fix.group).toMatchObject({ year: 2024, lead: fix.target });
    expect(fix.group!.members).toHaveLength(2);
  });
  it("B1: once the person answered for that year, the item is gone", () => {
    const busy = [...chef, exp("Private Chef", "Freelance", 2023, null, { kind: "freelance" })];
    const lead = cvFixesOf(input({ experiences: busy }), NOW).find((f) => f.kind === "Titlu")!.group!;
    for (const choice of ["group", "separate"] as const) {
      expect(cvFixesOf(input({ experiences: busy, groupings: [{ ...lead, choice }] }), NOW).some((f) => f.kind === "Titlu")).toBe(false);
    }
  });
  it("B1: short roles all begun that year read 'roluri scurte'", () => {
    const y = [exp("Private Chef", "Freelance", 2026, null, { kind: "freelance" }), exp("Chef de partie", "La Ripa", 2026, 2026), exp("Sous Chef", "Grano", 2026, 2026), exp("Cook", "Nni", 2026, 2026)];
    expect(busyYearText(2026, y, y[0])).toBe("În 2026 ai 4 roluri scurte. Propunem: Private Chef ca rol principal, celelalte trei grupate sub el.");
  });
});

describe("buildResults", () => {
  it("G1: each direction carries its tier, the default (top A, next B) or the person's own", () => {
    const two = input();
    two.directions = [...two.directions, { ...two.directions[0], id: 2, role: "Data Analyst", domain: "IT", fit: 55 }];
    expect(buildResults(two, NOW).roles.map((r) => [r.role, r.tier])).toEqual([["Head Chef", "A"], ["Data Analyst", "B"]]);
    const own = { ...two, profile: { ...two.profile, quizAnswers: { ...two.profile.quizAnswers, goals: { ...two.profile.quizAnswers.goals, targetRoles: [{ roleId: "data-analyst", tier: "A" as const }] } } } };
    expect(buildResults(own, NOW).roles.map((r) => [r.role, r.tier])).toEqual([["Head Chef", null], ["Data Analyst", "A"]]);
  });
  it("puts it together: pull estimated until set, gaps from numbers, missing skills and language", () => {
    const r = buildResults(input(), NOW);
    expect(r).toMatchObject({ archetype: "Chef-constructor", seniority: "Senior", city: "Milano", strength: 82, method: "rules" });
    // A rules profile saved with 3 everywhere is estimated again: HoReCa picked first on the dial, Head Chef until 2024.
    expect(r.roles[0]).toMatchObject({ pull: 5, pullEstimated: true, following: false });
    expect(r.roles[0].fit).not.toBe(88);
    // Every role is estimated the same way, the AI's too; a pull the person set wins over it.
    const ai = buildResults({ ...input(), profile: { ...input().profile, analyzedBy: "claude" } }, NOW);
    expect(ai.roles[0].pull).toBe(r.roles[0].pull);
    const set = buildResults({ ...input(), directions: input().directions.map((d) => ({ ...d, interest: 2, fit: 70 })) }, NOW);
    expect(set.roles[0]).toMatchObject({ pull: 2, pullEstimated: false, fit: 70, pullWhy: ["Setat de tine"] });
    expect(r.gaps.map((g) => g.title)).toEqual(["Fără cifre la bucătăriile tale", "Controlul food cost-ului: dovadă subțire", "Italiană A2"]);
    // An English sentence is not quoted inside the Romanian page (A4): its facts, else the role alone.
    expect(r.strengths[1].title).toBe("Construit de la zero");
    expect(r.strengths[1].detail).not.toMatch(/Opened|the kitchen/);
  });
  it("'Fără cifre' only when most jobs have no measured result; numbers in the description count, durations don't", () => {
    const measuredChef = chef.map((e, i) =>
      i % 3 === 2 ? e : { ...e, description: i % 2 ? "Led a 6-person kitchen serving 50–60 covers a day." : `${e.description}\n\nRezultate: Up to 15 guests a day.` },
    );
    const gaps = (exps: typeof chef) => buildResults(input({ experiences: exps }), NOW).gaps.map((g) => g.title);
    expect(gaps(measuredChef)).not.toContain("Fără cifre la bucătăriile tale");
    const durations = chef.map((e) => ({ ...e, result: "Managed projects for 6 months, at a 20-year-established place, since 2019" }));
    expect(gaps(durations)).toContain("Fără cifre la bucătăriile tale");
  });
});

describe("A8: a skill known only from a degree", () => {
  const course = { id: "c", kind: "curs", role: "Bachelor's Degree", organization: "Bucharest University", startYear: 2012, endYear: 2015 } as never;
  const job = { id: "j", kind: "job", role: "IT Project Manager", organization: "Nion", startYear: 2019, endYear: 2020 } as never;
  it("is level 3 at most and the tile says 'din studii'", () => {
    expect(studiesOnly({ level: 5, evidenceNote: "Bachelor's Degree · Bucharest University", experienceKeys: ["c"] }, [course, job])).toEqual({ level: 3, evidence: "din studii · Bachelor's Degree · Bucharest University" });
    expect(studiesOnly({ level: 1, evidenceNote: "Bachelor's Degree", experienceKeys: ["c"] }, [course])).toEqual({ level: 1, evidence: "din studii · Bachelor's Degree" });
  });
  it("practice anywhere keeps the level and the note as they are", () => {
    expect(studiesOnly({ level: 5, evidenceNote: "IT Project Manager · Nion", experienceKeys: ["c", "j"] }, [course, job])).toEqual({ level: 5, evidence: "IT Project Manager · Nion" });
    expect(studiesOnly({ level: 4, evidenceNote: "—", experienceKeys: [] }, [course])).toEqual({ level: 4, evidence: "—" });
  });
});
