import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { computeFitParts, skillCoverage } from "@/lib/scoring/fit";
import { loadEsco } from "./esco";
import { parseJob } from "./parse";
import { confirmSkill, dedupeNear, matchJob, nearSame, resolveProfile, scoreOf, verdictOf, type JobProfile } from "./jobMatch";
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

describe("B8: honest score breakdown", () => {
  it("parts the ad doesn't ask about are null ('—') and left out of the score", () => {
    const base = job("chef-ro-1").parsed;
    const parsed = { ...base, minYears: null, seniority: null, languages: [], place: { remote: null } };
    const m = matchJob(profile, { id: "quiet", parsed }, PACKS);
    expect(m.parts).toMatchObject({ years: null, level: null, lang: null, place: null });
    // Only skills are left: the score is the skill part, not lifted by four free 100s.
    expect(m.score).toBe(m.parts.skills);
    expect(scoreOf({ skills: 27, years: null, level: null, lang: null, place: null })).toBe(27);
    expect(scoreOf({ skills: 27, years: 100, level: 100, lang: 100, place: 100 })).toBe(56);
  });
  it("an office ad that asks nothing else no longer scores like a fit for a chef", () => {
    const text = "Purchasing Project Manager. You will drive project management, project management principles and supplier negotiation across plants.";
    const m = matchJob(profile, { id: "pm", parsed: parseJob({ title: "Purchasing Project Manager", text }, PACKS, esco), text }, PACKS);
    expect(m.score).toBeLessThan(50);
  });
  it("a short ad for a role the person has done is scored from the role, a far one is not", () => {
    const sous = "Căutăm sous chef pentru restaurant cu 60 de locuri.";
    const m = matchJob(profile, { id: "s", parsed: parseJob({ title: "Sous chef", text: sous, location: "București" }, PACKS, esco), text: sous }, PACKS);
    expect(m.score).toBeGreaterThanOrEqual(50);
    expect(m.why[0]).toMatch(/^Ai lucrat ca /);
    const drive = "Angajăm șofer camion internațional, categoria CE.";
    expect(matchJob(profile, { id: "d", parsed: parseJob({ title: "Șofer camion internațional", text: drive }, PACKS, esco), text: drive }, PACKS).score).toBeLessThan(30);
  });
});

describe("B8: 'De ce tu' without near-duplicates", () => {
  it("same root words ≥ 2/3 are one idea; the highest level stays", () => {
    expect(nearSame("project management", "project management principles")).toBe(true);
    expect(nearSame("project management", "project management methodology")).toBe(true);
    expect(nearSame("project management", "stock control")).toBe(false);
    const items = [
      { label: "project management principles", level: 5 },
      { label: "project management", level: 8 },
      { label: "project management methodology", level: 6 },
      { label: "stock control", level: 7 },
    ];
    expect(dedupeNear(items, (x) => x.label, (x) => x.level)).toEqual([{ label: "project management", level: 8 }, { label: "stock control", level: 7 }]);
  });
});

describe("B8: role evidence from the same field only counts a little", () => {
  it("a chef reading a short assistant-waiter ad doesn't get a strong score", () => {
    const text = "Restaurant angajează ajutor ospătar, program în ture.";
    const m = matchJob(profile, { id: "w", parsed: parseJob({ title: "Ajutor ospătar", text, location: "București" }, PACKS, esco), text }, PACKS);
    expect(m.score).toBeLessThan(50);
  });
});
