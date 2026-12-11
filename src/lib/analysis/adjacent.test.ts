import { describe, expect, it } from "vitest";
import type { Experience, QuizAnswers } from "@/lib/quiz/schema";
import { ADJACENT, adjacentDirections, evidenceLine } from "./adjacent";
import { adjacentTitles, isAdjacentRole } from "./adjacentRoles";
import { buildProfile } from "./build";
import { demoAnalysis } from "./demo";
import { PACKS } from "@/data/packs";
import { buildQueries } from "@/lib/jobs/queries";

let n = 0;
const exp = (role: string, organization: string, startYear: number, endYear: number | null, p: Partial<Experience> = {}): Experience => ({
  id: `a${++n}`, kind: "job", role, organization, startYear, endYear, description: "", result: "", enjoyment: null, ...p,
});
const chefPm = [
  exp("Line Cook", "Hard Rock Cafe", 2015, 2016, { description: "200+ covers a night" }),
  exp("Web Developer", "Studio", 2016, 2018, { description: "Built websites for clients." }),
  exp("IT Project Manager", "Nion", 2019, 2020, { description: "Website projects end to end, planned sprints, automated reports." }),
  exp("Head Chef", "Chouette Bistro", 2020, 2021, { description: "Ran a 30–40 cover bistro, led the team, menus and stock." }),
  exp("Head Chef", "Barko", 2024, 2025, { description: "Led a 15-person brigade at 100+ covers a day, supplier orders." }),
  exp("Private Chef", "Freelance", 2026, null, { kind: "freelance", description: "Private dinners and events." }),
];
const developer = [
  exp("Frontend Developer", "Studio", 2019, 2022, { description: "Built React apps for clients, wrote the docs, ran demos." }),
  exp("Software Developer", "Nion", 2022, null, { description: "JavaScript and SQL, automated reports, mentored two juniors." }),
];
const quiz = (domains: string[], experiences: Experience[], surpriseMe = false) =>
  ({
    domains,
    strength: undefined,
    about: { locations: [{ name: "București", countryCode: "RO", lat: null, lng: null, type: "city" }], relocate: false, needsAccommodation: false, languages: [], workModes: [], employmentTypes: [], minSalary: { amount: 0, currency: "RON", period: "luna" }, availability: "acum" },
    experiences,
    skills: [],
    goals: { mainGoal: "", interests: "", timeframe: "", energizers: "", drainers: "", dealBreakers: "", surpriseMe },
    cv: { text: "", pdfBase64: null, pdfName: null },
  }) as unknown as QuizAnswers;
const profile = (q: QuizAnswers) => buildProfile(q, demoAnalysis(q, 2026), 2026);
const KITCHEN = /chef|bucătări|culinar|food|iaht/i;

describe("D5: adjacent roles, per pack", () => {
  it("every table is valid and every role can be searched (D1 titles)", () => {
    expect(ADJACENT.map((t) => t.pack).sort()).toEqual(["hospitality", "it", "sales-pm"]);
    for (const t of ADJACENT) for (const r of t.roles) expect(adjacentTitles(r.role)?.ro.length).toBeGreaterThan(0);
  });

  it("chef-pm: ≥ 2 adjacent directions, marked, with De ce tu and Ce lipsește in Romanian", () => {
    const dirs = profile(quiz(["hospitality", "software"], chefPm, true)).directions;
    const adj = dirs.filter((d) => isAdjacentRole(d.role));
    expect(adj.length).toBeGreaterThanOrEqual(2);
    expect(adj.length).toBeLessThanOrEqual(3);
    expect(dirs.length).toBeLessThanOrEqual(8);
    for (const d of adj) {
      expect(d.unexpected).toBe(true);
      expect(d.fit).toBeGreaterThanOrEqual(60);
      // De ce tu: the role's reason, then the person's own line, quoted.
      expect(d.why).toMatch(/Tu: .+ la .+: „.+”\./);
      expect(d.missing).not.toMatch(/\b(the|and|with)\b/);
    }
    // The person's own top directions are never pushed out.
    expect(dirs.filter((d) => !d.unexpected).length).toBeGreaterThanOrEqual(4);
  });

  it("the proof is the person's own words, from the experience with the most evidence", () => {
    const line = evidenceLine(chefPm, ["hospitality"], ["brigad", "supplier"]);
    expect(line).toBe("Tu: Head Chef la Barko: „Led a 15-person brigade at 100+ covers a day, supplier orders”.");
  });

  it("a missing skill names its 5-minute fix, at most 3", () => {
    const { directions } = adjacentDirections(quiz(["hospitality"], chefPm), ["Gătit profesional"]);
    const ops = directions.find((d) => d.role.startsWith("Manager operațiuni bucătărie"))!;
    expect(ops.missing.split(" · ").length).toBeLessThanOrEqual(3);
    expect(ops.missing).toContain("(în 5 minute: ");
  });

  it("other Dial fields raise the fit: food-tech customer success gets the IT bonus", () => {
    expect(adjacentDirections(quiz(["hospitality", "software"], chefPm), []).bonus.get("Customer success în food-tech")).toBe(5);
    expect(adjacentDirections(quiz(["hospitality"], chefPm.filter((e) => !/web|it project/i.test(e.role))), []).bonus.get("Customer success în food-tech")).toBe(0);
  });

  it("a pure IT profile gets IT adjacent roles, never kitchen ones", () => {
    const { directions } = adjacentDirections(quiz(["software"], developer), []);
    expect(directions.length).toBeGreaterThan(0);
    expect(directions.some((d) => KITCHEN.test(d.role))).toBe(false);
    const shown = profile(quiz(["software"], developer)).directions.filter((d) => isAdjacentRole(d.role));
    expect(shown.some((d) => KITCHEN.test(d.role))).toBe(false);
  });

  it("Caută joburi → searches an adjacent role with its own titles (D1)", () => {
    const qs = buildQueries([{ role: "Chef pre-opening pentru hoteluri", fit: 70, following: true, unexpected: true }], PACKS).map((q) => q.keywords);
    expect(qs).toEqual(expect.arrayContaining(["chef pre-opening", "pre-opening chef"]));
  });
});
