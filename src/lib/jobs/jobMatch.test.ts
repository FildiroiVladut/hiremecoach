import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { computeFitParts, skillCoverage } from "@/lib/scoring/fit";
import { loadEsco } from "./esco";
import { parseJob } from "./parse";
import { confirmSkill, matchJob, resolveProfile, verdictOf, type JobProfile } from "./jobMatch";
import JOBS from "./__fixtures__/jobs.json";
import PROFILE from "./__fixtures__/profile-chef-pm.json";

const esco = loadEsco();
const profile = resolveProfile(PROFILE as unknown as JobProfile, PACKS, esco);
const job = (id: string) => {
  const j = JOBS.find((x) => x.id === id)!;
  return { id, parsed: parseJob(j, PACKS, esco), text: j.text };
};
const score = (id: string, p = profile) => matchJob(p, job(id), PACKS);

describe("J3: matchJob", () => {
  it("chef/PM profile: chef job ≥ 80, IT job < 50, sales in between", () => {
    const [chef, it, sales] = [score("chef-ro-1"), score("it-en-1"), score("sales-ro-1")];
    expect(chef.score).toBeGreaterThanOrEqual(80);
    expect(chef.verdict).toBe("Strong shot");
    expect(it.score).toBeLessThan(50);
    expect(sales.score).toBeGreaterThan(it.score);
    expect(sales.score).toBeLessThan(chef.score);
  });
  it("why you: evidence lines plus one result; keywords as the ad spells them", () => {
    const chef = score("chef-ro-1");
    expect(chef.why[0]).toMatch(/^leading a kitchen team · Head Chef · /);
    expect(chef.why.length).toBeLessThanOrEqual(4);
    expect(chef.keywords).toEqual(expect.arrayContaining(["paste proaspete", "bucătărie italiană"]));
    expect(chef.pull).toBe(4);
  });
  it("what's missing: at most 4, must-haves first", () => {
    const m = score("it-en-1").missing;
    expect(m.length).toBe(4);
    expect(m.every((x) => x.must)).toBe(true);
  });
  it("a deal-breaker or a language missing by 2+ levels hides the job, with the reason", () => {
    expect(score("chef-ro-1", { ...profile, dealBreakers: ["food cost"] }).hidden).toMatch(/food cost/);
    expect(score("it-en-1", { ...profile, languages: [{ lang: "en", level: "A2" }] }).hidden).toMatch(/EN C1/);
    const oneShort = score("it-en-1", { ...profile, languages: [{ lang: "en", level: "B2" }] });
    expect(oneShort.hidden).toBeUndefined();
    expect(oneShort.parts.lang).toBe(40);
  });
  it("adjacency: Vue suggests React; confirming raises the score, and twice is the same as once", () => {
    const dev = resolveProfile({ ...(PROFILE as unknown as JobProfile), skills: [{ name: "Vue.js", level: 6 }, { name: "TypeScript", level: 6 }] }, PACKS, esco);
    const before = matchJob(dev, job("it-en-1"), PACKS);
    const react = before.missing.find((m) => m.label === "React");
    // React is only "nice" here: it shows once the must-haves are covered or with fewer gaps.
    const all = matchJob(dev, { ...job("it-en-1"), parsed: { ...job("it-en-1").parsed, reqs: job("it-en-1").parsed.reqs.filter((r) => ["React", "TypeScript"].includes(r.label)) } }, PACKS);
    expect(all.missing).toEqual([{ label: "React", skillId: expect.any(String), must: false, maybe: "Vue.js" }]);
    expect(react === undefined || react.maybe === "Vue.js").toBe(true);
    const once = confirmSkill(dev, "React", "Vue.js", PACKS, esco);
    expect(once.skills.at(-1)).toEqual({ name: "React", level: 5, source: "confirmed" });
    expect(matchJob(once, job("it-en-1"), PACKS).score).toBeGreaterThan(before.score);
    expect(confirmSkill(once, "React", "Vue.js", PACKS, esco)).toBe(once);
  });
  it("the skill part is the Results fit formula (one shared helper)", () => {
    const skills = [{ name: "Italian cuisine", level: 9, enjoyment: null }, { name: "negotiation", level: 4, enjoyment: null }];
    const required = [{ name: "Italian cuisine", mandatory: true, minLevel: 7 }, { name: "negotiation", mandatory: false, minLevel: 7 }];
    const fit = computeFitParts(required, skills, "medie", "mid").coverage;
    expect(fit).toBe(Math.round(skillCoverage([{ weight: 2, have: 9, need: 7 }, { weight: 1, have: 4, need: 7 }])));
    const jobLike = matchJob(resolveProfile({ ...(PROFILE as unknown as JobProfile), skills: skills.map(({ name, level }) => ({ name, level })) }, PACKS, esco), {
      id: "x",
      parsed: { ...job("chef-ro-1").parsed, reqs: [{ skillId: "a", label: "Italian cuisine", weight: 2, kind: "must" }, { skillId: "b", label: "negotiation", weight: 1, kind: "nice" }] },
    }, PACKS);
    expect(jobLike.parts.skills).toBe(fit);
  });
  it("verdict bands", () => {
    expect([80, 79, 65, 64, 50, 49].map(verdictOf)).toEqual(["Strong shot", "Worth a try", "Worth a try", "Stretch", "Stretch", "Long shot"]);
  });
});

describe("J3: thin ads", () => {
  it("an ad naming one skill doesn't score like a full match", () => {
    const parsed = { ...job("chef-ro-1").parsed, minYears: null, seniority: null, languages: [], reqs: [{ skillId: "x", label: "Italian cuisine", weight: 3, kind: "must" as const }] };
    const m = matchJob(profile, { id: "thin", parsed }, PACKS);
    expect(m.parts.skills).toBe(100);
    expect(m.thin).toBe(true);
    expect(m.score).toBeLessThan(65);
    expect(score("chef-ro-1").thin).toBeUndefined();
  });
});

describe("J3: compound skill names", () => {
  it("'Supplier & stock control' and 'Fresh pasta & Italian' prove each part", () => {
    const p = resolveProfile({ ...(PROFILE as unknown as JobProfile), skills: [
      { name: "Team leadership & training", level: 9 }, { name: "Fresh pasta & Italian", level: 8 }, { name: "Supplier & stock control", level: 7 },
      { name: "Waste control & cross-utilisation", level: 6 }, { name: "Fine dining & tasting menus", level: 8 },
    ] }, PACKS, esco);
    const m = score("chef-ro-1", p);
    expect(m.missing.map((x) => x.label)).toEqual([]);
    expect(m.score).toBeGreaterThanOrEqual(80);
  });
});
