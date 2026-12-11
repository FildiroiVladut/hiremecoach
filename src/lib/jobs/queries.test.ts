import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import type { RoleLite } from "./feed";
import { mergeCards } from "./feed";
import { adKey, buildQueries, dedupeJobs, queriesFor, resolveRole } from "./queries";

const r = (role: string, fit: number, following = false): RoleLite => ({ role, fit, following, unexpected: false });
const CHEF: RoleLite[] = [r("Head Chef", 93), r("Private Chef", 88), r("Executive Chef", 86), r("Sous Chef", 80), r("Kitchen Manager", 70, true)];
const kw = (qs: { keywords: string }[]) => qs.map((q) => q.keywords);
const RO = /[ăâîșț]|bucătar|chef privat|chef executiv|manager bucătărie/;

describe("D1: pack titles in Romanian and English", () => {
  it("every pack role lists both languages, and its neighbours are roles of the same pack", () => {
    for (const p of PACKS) for (const [, role] of Object.entries(p.roles ?? {})) {
      expect(role.titles.ro.length && role.titles.en.length).toBeTruthy();
      role.neighbours.forEach((n) => expect(p.roles).toHaveProperty(n));
    }
  });
  it("a direction's text finds its pack role, whole words, most of the text", () => {
    expect(resolveRole("Head Chef", PACKS)?.id).toBe("head-chef");
    expect(resolveRole("Sous-chef", PACKS)?.id).toBe("sous-chef");
    expect(resolveRole("Bucătar (cook)", PACKS)?.id).toBe("cook");
    expect(resolveRole("F&B / Culinary Manager", PACKS)?.id).toBe("culinary-manager");
    expect(resolveRole("Data Analyst", PACKS)?.pack.id).toBe("it");
    // "chef" alone is 4 letters of 23: not a Head Chef search.
    expect(resolveRole("Chef R&D / dezvoltare meniuri", PACKS)).toBeNull();
    // "pm" is an alias, but not inside "development".
    expect(resolveRole("Specialist automatizări RevOps", PACKS)).toBeNull();
  });
});

describe("D1: buildQueries", () => {
  it("chef fixture → 4–6 queries with both Romanian and English titles, best direction first", () => {
    const qs = buildQueries(CHEF, PACKS);
    expect(qs.length).toBeGreaterThanOrEqual(4);
    expect(qs.length).toBeLessThanOrEqual(6);
    expect(kw(qs).some((k) => RO.test(k))).toBe(true);
    expect(kw(qs)).toContain("head chef");
    expect(kw(qs).slice(0, 2)).toEqual(["bucătar șef", "head chef"]);
    // The followed role is searched even when it is outside the top 3.
    expect(kw(qs)).toContain("manager bucătărie");
    expect(new Set(kw(qs).map((k) => k.toLowerCase())).size).toBe(qs.length);
  });
  it("room left: a hotel / resort search and a neighbour role", () => {
    const qs = buildQueries([r("Head Chef", 93), r("Private Chef", 88)], PACKS);
    expect(qs.find((q) => q.kind === "venue")?.keywords).toBe("bucătar șef hotel");
    expect(qs.find((q) => q.kind === "neighbour")?.keywords).toBe("manager bucătărie");
    expect(qs.length).toBe(6);
  });
  it("no hotel search outside HoReCa; an unknown role is searched as written", () => {
    const qs = buildQueries([r("Data Analyst", 80), r("Chef R&D / dezvoltare meniuri", 60)], PACKS);
    expect(qs.some((q) => q.kind === "venue")).toBe(false);
    expect(kw(qs)).toEqual(expect.arrayContaining(["analist de date", "data analyst", "Chef R&D"]));
  });
});

describe("D1: Jooble budget", () => {
  const qs = buildQueries(CHEF, PACKS);
  it("at most 6 Jooble calls a build", () => {
    expect(queriesFor("jooble", qs, { joobleLeft: 80, abroadCountries: 0 })).toHaveLength(6);
    // Abroad shares the 6: 3 for Romania, 3 calls over 3 countries = 1 query each.
    expect(queriesFor("jooble", qs, { joobleLeft: 80, abroadCountries: 3 })).toHaveLength(3);
    expect(queriesFor("jooble-abroad", qs, { joobleLeft: 80, abroadCountries: 3 })).toHaveLength(1);
  });
  it("15 calls left today → only the top 2 queries", () => {
    expect(kw(queriesFor("jooble", qs, { joobleLeft: 15, abroadCountries: 0 }))).toEqual(["bucătar șef", "head chef"]);
  });
  it("free sources get every query, company boards run once", () => {
    expect(queriesFor("careerjet", qs, { joobleLeft: 0, abroadCountries: 0 })).toHaveLength(qs.length);
    expect(queriesFor("ats", qs, { joobleLeft: 80, abroadCountries: 0 })).toHaveLength(1);
  });
});

describe("D1: one ad once", () => {
  const job = (source: string, externalId: string, title: string, company: string, location: string) => ({ source, externalId, title, company, location });
  it("found by two queries → once; the same ad on two ids → once", () => {
    const a = job("jooble", "1", "Bucătar Șef", "Hotel Ambasador", "București, Romania");
    const out = dedupeJobs([a, { ...a }, job("jooble", "2", "bucatar sef", "Hotel Ambasador", "Bucharest"), job("jooble", "3", "Sous Chef", "Hotel Ambasador", "București")]);
    expect(out.map((j) => j.externalId)).toEqual(["1", "3"]);
  });
  it("across sources: the card already on the board stays", () => {
    const c = (jobId: number, source: string, score: number) => ({ jobId, source, title: "Head Chef", company: "Barko", location: "Cluj-Napoca", match: { score } });
    const merged = mergeCards([c(1, "jooble", 80)], [c(2, "careerjet", 85)]);
    expect(merged.map((x) => x.jobId)).toEqual([1]);
    expect(adKey({ title: "Head Chef", company: "", location: "Cluj" })).toBe("head chef||cluj");
  });
});
