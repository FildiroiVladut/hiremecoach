import { describe, expect, it } from "vitest";
import type { CvImport } from "@/lib/cv/rules";
import { SimpleProfileSchema } from "./profile";
import { paidYears, profileFromCv, seniorityFor } from "./fromCv";

type Entry = CvImport["entries"][number];

const entry = (e: Partial<Entry>): Entry => ({
  kind: "job",
  kindSure: 1,
  role: "",
  roleSure: 1,
  roleOptions: [],
  organization: "",
  orgSure: 1,
  orgOptions: [],
  location: "",
  sector: "",
  start: null,
  end: null,
  ongoing: false,
  yearOnly: false,
  periodSure: 1,
  description: "",
  result: "",
  recognitions: [],
  ...e,
});

const cv = (entries: Entry[], more: Partial<CvImport> = {}): CvImport =>
  ({ entries, experiences: [], skills: [], languages: "", text: "", headline: "", summary: "", notes: [], by: "rules", issues: [], scanned: false, ...more }) as unknown as CvImport;

const NOW = new Date("2026-12-12T12:00:00Z");

describe("paidYears", () => {
  it("counts each month once, ongoing work up to now, and leaves courses out", () => {
    const years = paidYears(
      [
        entry({ start: "2020-01", end: "2021-12" }),
        // Overlaps the first one by a year: only 2022 adds.
        entry({ kind: "freelance", start: "2021-01", end: "2022-12" }),
        entry({ kind: "curs", start: "2015-01", end: "2019-12" }),
        entry({ start: "2025-12", ongoing: true }),
      ],
      NOW,
    );
    expect(years).toBe(4.1);
  });

  it("the level follows the years; lead is never guessed", () => {
    expect([0.5, 2, 4, 12].map(seniorityFor)).toEqual(["intern", "junior", "mid", "senior"]);
  });
});

describe("profileFromCv", () => {
  const read = cv(
    [
      entry({ role: "Junior Web Developer", organization: "Agenția Pixel", location: "Iași", start: "2019-03", end: "2022-02", description: "Site-uri pentru clienți." }),
      entry({ role: "Frontend Developer", organization: "Shopfront SRL", location: "Cluj-Napoca, România", start: "2022-03", ongoing: true, description: "Checkout în React.", result: "Conversie +12%." }),
      entry({ kind: "curs", role: "Curs UX", start: "2018-01", end: "2018-06" }),
    ],
    { skills: [{ name: "React", years: "" }, { name: "react", years: "" }, { name: "TypeScript", years: "" }], languages: "Română - nativ, Engleză C1" },
  );

  it("proposes the latest roles and the latest city, newest experience first", () => {
    const p = profileFromCv(read, NOW);
    expect(p.search.titles).toEqual(["Frontend Developer", "Junior Web Developer"]);
    expect(p.search.cities).toEqual(["Cluj-Napoca"]);
    expect(p.person.experiences.map((e) => e.title)).toEqual(["Frontend Developer", "Junior Web Developer", "Curs UX"]);
    expect(p.person.experiences[0]).toEqual({ title: "Frontend Developer", company: "Shopfront SRL", period: "2022 – prezent", summary: "Checkout în React. Conversie +12%." });
  });

  it("reads years, level, skills and languages, and the result saves", () => {
    const p = profileFromCv(read, NOW);
    expect(p.person.yearsExperience).toBe(8);
    expect(p.person.seniority).toBe("senior");
    expect(p.person.headline).toBe("Frontend Developer · 8 ani");
    expect(p.person.skills).toEqual(["React", "TypeScript"]);
    expect(p.person.languages).toEqual([
      { code: "ro", level: "nativ" },
      { code: "en", level: "C1" },
    ]);
    expect(SimpleProfileSchema.safeParse(p).success).toBe(true);
  });

  it("a CV with no work still gives a profile the person can fill in", () => {
    const p = profileFromCv(cv([], { headline: "Absolventă de Drept" }), NOW);
    expect(p.person.headline).toBe("Absolventă de Drept");
    expect(p.search.titles).toEqual(["Absolventă de Drept"]);
    expect(p.search.cities).toEqual([]);
  });
});
