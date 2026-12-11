import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import type { RoleLite } from "./feed";
import { mergeCards } from "./feed";
import { MAX_QUERIES } from "./queries";
import { buildPlanQueries, goodJobs, planBLine, planBQueries, planRoles, PLAN_B_MIN_GOOD, siteTitle, wantsPlanB } from "./plans";
import type { TargetRole } from "./tiers";

const r = (role: string, fit: number, following = false): RoleLite => ({ role, fit, following, unexpected: false });
const DIRS = [r("Private Chef", 90), r("Head Chef", 85), r("Data Analyst", 62), r("WordPress developer", 58), r("Sous Chef", 70)];
const TIERS: TargetRole[] = [
  { roleId: "private-chef", tier: "A" },
  { roleId: "data-analyst", tier: "B" },
  { roleId: "web-developer", tier: "B" },
];
const card = (jobId: number, score: number, plan: "A" | "B" = "A") => ({ jobId, title: `Job ${jobId}`, company: `Co ${jobId}`, location: "București", source: "jooble", tooFar: false, stale: false, floor: null, plan, match: { score } });
const good = (n: number) => Array.from({ length: n }, (_, i) => card(i + 1, 75));
const kw = (qs: { keywords: string }[]) => qs.map((q) => q.keywords);

describe("G2: Plan A first, Plan B when A is thin", () => {
  it("each plan searches only its own roles; a followed role outside the plans stays in A", () => {
    expect(planRoles(DIRS, TIERS, "A", PACKS).map((x) => x.role)).toEqual(["Private Chef"]);
    expect(planRoles(DIRS, TIERS, "B", PACKS).map((x) => x.role)).toEqual(["Data Analyst", "WordPress developer"]);
    expect(planRoles([...DIRS.slice(0, 4), r("Sous Chef", 70, true)], TIERS, "A", PACKS).map((x) => x.role)).toEqual(["Private Chef", "Sous Chef"]);
    // Picked in Obiective, never proposed by the analysis: searched by its pack name.
    expect(planRoles(DIRS, [...TIERS, { roleId: "barista", tier: "A" }], "A", PACKS).map((x) => x.role)).toEqual(["Private Chef", "Barista"]);
    const a = kw(buildPlanQueries(DIRS, PACKS, { tiers: TIERS, plan: "A" }));
    const b = kw(buildPlanQueries(DIRS, PACKS, { tiers: TIERS, plan: "B" }));
    expect(a).toContain("chef privat");
    expect(a.some((q) => /analist|data|web|wordpress/i.test(q))).toBe(false);
    expect(b).toEqual(expect.arrayContaining(["analist de date", "programator web"]));
  });

  it("12 good Plan A jobs: no Plan B queries", () => {
    expect(goodJobs(good(12))).toBe(12);
    expect(wantsPlanB("auto", good(12), 2)).toBe(false);
  });

  it("3 good Plan A jobs: Plan B queries run, and its jobs come tagged, under A jobs of similar fit", () => {
    const thin = [...good(3), card(10, 40), { ...card(11, 90), stale: true }, { ...card(12, 90), source: "paste" }];
    expect(goodJobs(thin)).toBe(3);
    expect(wantsPlanB("auto", thin, 2)).toBe(true);
    const a = buildPlanQueries(DIRS, PACKS, { tiers: TIERS, plan: "A" });
    const b = buildPlanQueries(DIRS, PACKS, { tiers: TIERS, plan: "B" });
    const jooble = planBQueries("jooble", a, b, { joobleLeft: 100, abroadCountries: 0 });
    expect(jooble.length).toBeGreaterThan(0);
    expect(jooble.every((q) => kw(b).includes(q.keywords))).toBe(true);
    // D1's budget holds for both plans together; the company boards ran once, with A.
    expect(a.slice(0, MAX_QUERIES).length + jooble.length).toBeLessThanOrEqual(MAX_QUERIES);
    expect(planBQueries("ats", a, b, { joobleLeft: 100, abroadCountries: 0 })).toEqual([]);
    expect(planBQueries("remotive", a, b, { joobleLeft: 100, abroadCountries: 0 }).length).toBe(b.length);
    const deck = mergeCards([card(1, 72), card(2, 60)], [card(20, 74, "B"), card(21, 90, "B")]);
    expect(deck.map((c) => [c.jobId, c.plan])).toEqual([[21, "B"], [1, "A"], [20, "B"], [2, "A"]]);
  });

  it("the toggle: Plan A + B forces B even with a full deck; Plan A keeps it out; no B roles, nothing to ask", () => {
    expect(wantsPlanB("AB", good(12), 2)).toBe(true);
    expect(wantsPlanB("A", good(1), 2)).toBe(false);
    expect(wantsPlanB("auto", [], 0)).toBe(false);
    expect(PLAN_B_MIN_GOOD).toBe(8);
  });

  it("the header line and the job-site titles", () => {
    expect(planBLine(["Private Chef"], ["Data Analyst", "WordPress"])).toBe("Am găsit puține joburi de Private Chef, așa că am adăugat și Plan B: Data Analyst, WordPress.");
    expect(planBLine(["Private Chef", "Head Chef"], ["Data Analyst"])).toBe("Am găsit puține joburi de Private Chef și Head Chef, așa că am adăugat și Plan B: Data Analyst.");
    expect(siteTitle("Private Chef", PACKS, "ro")).toBe("chef privat");
    expect(siteTitle("Private Chef", PACKS, "abroad")).toBe("private chef");
    expect(siteTitle("Chef R&D / dezvoltare meniuri", PACKS, "ro")).toBe("Chef R&D");
  });
});
