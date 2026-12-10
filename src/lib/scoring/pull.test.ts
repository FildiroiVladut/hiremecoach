import { describe, expect, it } from "vitest";
import type { Experience } from "@/lib/quiz/schema";
import { demoAnalysis } from "@/lib/analysis/demo";
import { buildProfile } from "@/lib/analysis/build";
import { buildResults, type ResultsInput } from "@/lib/results";
import { estimatePull, keepPull, type PullQuiz, spreadFlat } from "./pull";

let n = 0;
const exp = (role: string, organization: string, startYear: number, endYear: number | null, p: Partial<Experience> = {}): Experience => ({
  id: `e${++n}`, kind: "job", role, organization, startYear, endYear, description: "", result: "", enjoyment: null, ...p,
});
// The chef/PM fixture: a kitchen career with a web/PM detour, chef work up to now.
const chefPm = [
  exp("Line Cook", "Hard Rock Cafe", 2015, 2016, { description: "200+ covers a night" }),
  exp("Web Developer", "Studio", 2016, 2018, { description: "Built websites for clients." }),
  exp("IT Project Manager", "Nion", 2019, 2020, { description: "Website projects end to end." }),
  exp("Head Chef", "Chouette Bistro", 2020, 2021, { description: "Ran a 30–40 cover bistro, led the team." }),
  exp("Sous Chef", "Grano", 2025, 2026, { description: "Ran prep and the line, trained the team." }),
  exp("Head Chef", "Barko", 2024, 2025, { description: "Led a 15-person brigade at 100+ covers a day." }),
  exp("Private Chef", "Freelance", 2026, null, { kind: "freelance", description: "Private dinners and events." }),
];
const goals = { mainGoal: "", interests: "", timeframe: "", energizers: "", drainers: "", dealBreakers: "", surpriseMe: false };
const quiz = (over: Partial<PullQuiz> = {}): PullQuiz => ({ domains: ["hospitality", "software"], experiences: chefPm, goals, ...over });
const role = (r: string, areas: string[], adjacent = false) => ({ role: r, areas, adjacent });

describe("P2: pull estimated from quiz signals", () => {
  it("hospitality roles get 4 or more, with their reasons", () => {
    for (const r of ["Head Chef", "Private Chef", "Executive Chef", "Sous-chef"]) {
      const e = estimatePull(role(r, ["hospitality"]), quiz(), 2026);
      expect([r, e.pull >= 4]).toEqual([r, true]);
      expect(e.why).toContain("Ales primul pe Dial");
    }
    expect(estimatePull(role("Head Chef", ["hospitality"]), quiz(), 2026)).toEqual({
      pull: 5,
      why: ["Ales primul pe Dial", "Cea mai recentă experiență e aici", "Ai avut titlul ăsta în ultimii 2 ani"],
    });
  });
  it("liking, goal match, a cold domain and halves", () => {
    const liked = chefPm.map((e) => (e.organization === "Barko" ? { ...e, enjoyment: 5 } : e));
    expect(estimatePull(role("Head Chef", ["hospitality"]), quiz({ experiences: liked, domains: [] }), 2026).why[0]).toBe("Ți-a plăcut (5) la Barko");
    const goal = estimatePull(role("Data Analyst", ["data"]), quiz({ goals: { ...goals, mainGoal: "Vreau să devin data analyst" } }), 2026);
    expect(goal).toEqual({ pull: 3, why: ["Domeniu nou, neales pe Dial", "Se potrivește cu obiectivul tău"] });
    expect(estimatePull(role("Culinary Consultant", ["hospitality"], true), quiz(), 2026).pull).toBe(4);
  });
  it("a domain marked 'nu mai vreau' gets 2 or less", () => {
    const q = quiz({ domains: ["hospitality"], goals: { ...goals, mainGoal: "Nu mai vreau în IT, vreau doar bucătărie" } });
    const pm = estimatePull(role("IT Project Manager", ["software"]), q, 2026);
    expect(pm.pull).toBeLessThanOrEqual(2);
    expect(pm.why).toContain("Ai scris că nu mai vrei asta");
    expect(estimatePull(role("Head Chef", ["hospitality"]), q, 2026).why).not.toContain("Ai scris că nu mai vrei asta");
    const noMore = estimatePull(role("Frontend Developer", ["software"]), quiz({ goals: { ...goals, dealBreakers: "no more web development, please" } }), 2026);
    expect(noMore.why).toContain("Ai scris că nu mai vrei asta");
  });
  it("at least 3 distinct pull values across the top 8 roles of the results", () => {
    const answers = { domains: ["hospitality", "software"] as never, experiences: chefPm, skills: [], goals, about: { locations: [{ name: "București", countryCode: "RO", lat: 0, lng: 0, type: "city" as const }], relocate: false, needsAccommodation: false, languages: [], workModes: [], employmentTypes: [], minSalary: { amount: null, currency: "EUR", period: "luna" } as never, availability: "acum" as never }, cv: { text: "", pdfBase64: null, pdfName: null } };
    const p = buildProfile(answers as never, demoAnalysis(answers as never, 2026), 2026);
    const input: ResultsInput = {
      profile: { version: 1, createdAt: new Date(2026, 11, 10), analyzedBy: "demo", quizAnswers: answers as never },
      skills: p.skills,
      directions: p.directions.map((d, i) => ({ ...d, id: i + 1, interest: null, confirmed: false })) as never,
    };
    const pulls = buildResults(input, new Date(2026, 11, 10)).roles.slice(0, 8).map((r) => r.pull);
    expect(new Set(pulls).size, JSON.stringify(pulls)).toBeGreaterThanOrEqual(3);
  });
  it("a pull the person set is never overwritten: not by the estimate, not by a re-run", () => {
    const d = { role: "Head Chef", fitParts: { coverage: 80, coveragePct: 80, motivation: 50, market: 66, seniority: 100 }, fit: 88, explore: false } as never;
    expect(keepPull(d, [{ role: "head chef", interest: 2 }])).toMatchObject({ interest: 2 });
    expect(keepPull(d, [{ role: "Head Chef", interest: null }])).not.toHaveProperty("interest");
  });
});

describe("B2: a flat map spreads by rank", () => {
  const role = (id: number, fit: number, over: Partial<{ pull: number; estimated: boolean; dialRank: number; unexpected: boolean }> = {}) => ({ id, fit, pull: 5, estimated: true, dialRank: 0, unexpected: false, ...over });
  it("8 roles at pull 5: top Dial field 5 → 4, wild card 3; a set pull never moves", () => {
    const roles = [role(1, 93), role(2, 87), role(3, 85), role(4, 81), role(5, 79), role(6, 77), role(7, 72, { unexpected: true }), role(8, 70, { estimated: false })];
    const m = spreadFlat(roles)!;
    expect([1, 2, 3, 4, 5, 6, 7].map((id) => m.get(id))).toEqual([5, 5, 4.5, 4.5, 4, 4, 3]);
    expect(m.has(8)).toBe(false);
  });
  it("second Dial field starts at 4; a map that isn't flat is left alone", () => {
    const flat = [role(1, 90), role(2, 85), role(3, 80), role(4, 70, { dialRank: 1 }), role(5, 60)];
    expect(spreadFlat(flat)!.get(4)).toBe(4);
    const varied = [role(1, 90, { pull: 5 }), role(2, 85, { pull: 4 }), role(3, 80, { pull: 3 }), role(4, 70, { pull: 5 })];
    expect(spreadFlat(varied)).toBeNull();
  });
});
