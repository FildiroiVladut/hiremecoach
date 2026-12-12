import { describe, expect, it } from "vitest";
import { DEMO_PROFILE } from "./demo";
import { normalizeProfile, profileHash, SimpleProfileSchema, uniq, type CvReading } from "./profile";

const reading = (r: { person?: Partial<CvReading["person"]>; search?: Partial<CvReading["search"]> } = {}): CvReading => ({
  person: {
    name: "  Ana   Pop ",
    headline: "Contabilă · 6 ani",
    seniority: "senior",
    yearsExperience: 6.4,
    languages: [
      { code: "RO", level: "nativ" },
      { code: "ro", level: "C1" },
      { code: "english", level: "B2" },
    ],
    skills: ["Excel", "excel ", "SAGA", ""],
    experiences: [{ title: "Contabil", company: "X SRL", period: "2019 – prezent", summary: "Închideri lunare pentru 30 de firme." }],
    ...r.person,
  },
  search: { titles: ["Contabil", "contabil", "Contabil Senior"], cities: ["Iași"], remote: "no", ...r.search },
});

describe("normalizeProfile", () => {
  it("trims, deduplicates and clamps what the AI returned, into a profile that saves", () => {
    const p = normalizeProfile(reading());
    expect(p.person.name).toBe("Ana Pop");
    expect(p.person.yearsExperience).toBe(6);
    expect(p.person.languages).toEqual([{ code: "ro", level: "nativ" }]);
    expect(p.person.skills).toEqual(["Excel", "SAGA"]);
    expect(p.search.titles).toEqual(["Contabil", "Contabil Senior"]);
    expect(p.search).toMatchObject({ cities: ["Iași"], remote: "no", contracts: [], minSalary: null, exclude: [] });
    expect(SimpleProfileSchema.safeParse(p).success).toBe(true);
  });

  it("with no readable title, searches the headline's role", () => {
    expect(normalizeProfile(reading({ search: { titles: [] } })).search.titles).toEqual(["Contabilă"]);
  });

  it("clamps an impossible number of years", () => {
    expect(normalizeProfile(reading({ person: { yearsExperience: 400 } })).person.yearsExperience).toBe(60);
    expect(normalizeProfile(reading({ person: { yearsExperience: Number.NaN } })).person.yearsExperience).toBe(0);
  });
});

describe("profile helpers", () => {
  it("uniq keeps the first spelling and stops at max", () => {
    expect(uniq(["A", "a", " b ", "c"], 2)).toEqual(["A", "b"]);
  });

  it("the hash changes with what the ranking reads, not with the name", () => {
    const renamed = { ...DEMO_PROFILE, person: { ...DEMO_PROFILE.person, name: "Altcineva" } };
    const moved = { ...DEMO_PROFILE, search: { ...DEMO_PROFILE.search, cities: ["Iași"] } };
    expect(profileHash(renamed)).toBe(profileHash(DEMO_PROFILE));
    expect(profileHash(moved)).not.toBe(profileHash(DEMO_PROFILE));
  });

  it("the example profile is valid", () => {
    expect(SimpleProfileSchema.safeParse(DEMO_PROFILE).success).toBe(true);
  });
});
