import { describe, expect, it } from "vitest";
import type { ParsedJob } from "@/lib/jobs/parse";
import { contractsOf, hasWords, plannedSearches, quickScore, rejectReason, titleFit, type JobFacts } from "./match";
import type { SimpleProfile } from "./profile";

const profile = (search: Partial<SimpleProfile["search"]> = {}, person: Partial<SimpleProfile["person"]> = {}): SimpleProfile => ({
  person: {
    name: "",
    headline: "Frontend Developer · 4 ani",
    seniority: "mid",
    yearsExperience: 4,
    languages: [
      { code: "ro", level: "nativ" },
      { code: "en", level: "B2" },
    ],
    skills: ["React", "TypeScript", "CSS", "Next.js"],
    experiences: [],
    ...person,
  },
  search: { titles: ["Frontend Developer", "React Developer"], cities: ["Cluj-Napoca"], remote: "also", contracts: [], minSalary: null, exclude: [], ...search },
});

const parsed = (p: Partial<ParsedJob> = {}): ParsedJob => ({
  occupation: null,
  alternatives: [],
  packId: "generic",
  seniority: null,
  minYears: null,
  languages: [],
  place: { remote: null },
  certificates: [],
  reqs: [],
  ...p,
});

const job = (j: Partial<JobFacts> = {}): JobFacts => ({
  title: "Frontend Developer",
  company: "Acme",
  location: "Cluj-Napoca, RO",
  remote: false,
  text: "Lucrezi cu React și TypeScript.",
  parsed: parsed(),
  ...j,
});

describe("plannedSearches", () => {
  it("searches the first title everywhere before the second, then stops at the cap", () => {
    const s = plannedSearches(profile({ cities: ["Cluj-Napoca", "Iași"] }), 4);
    expect(s).toEqual([
      { keywords: "Frontend Developer", city: "Cluj-Napoca", remote: false },
      { keywords: "Frontend Developer", city: "Iași", remote: false },
      { keywords: "Frontend Developer", remote: true },
      { keywords: "React Developer", city: "Cluj-Napoca", remote: false },
    ]);
  });

  it("no city means the whole country; remote only means no city searches at all", () => {
    expect(plannedSearches(profile({ cities: [], remote: "no" }))).toEqual([
      { keywords: "Frontend Developer", remote: false },
      { keywords: "React Developer", remote: false },
    ]);
    expect(plannedSearches(profile({ remote: "only" })).every((s) => s.remote && !s.city)).toBe(true);
  });
});

describe("rejectReason: every choice is a hard filter", () => {
  it("keeps a job in one of the cities", () => {
    expect(rejectReason(job(), profile())).toBeNull();
    // "Cluj" in the list answers "Cluj-Napoca" in the ad, and the other way round.
    expect(rejectReason(job({ location: "Cluj" }), profile())).toBeNull();
  });

  it("drops a job in another city, unless it is remote and remote is wanted", () => {
    expect(rejectReason(job({ location: "Iași" }), profile())).toMatch(/Iași/);
    expect(rejectReason(job({ location: "Iași", remote: true }), profile())).toBeNull();
    expect(rejectReason(job({ location: "Remote" }), profile())).toBeNull();
  });

  it("a hybrid job still has to be in a city of the list", () => {
    expect(rejectReason(job({ location: "Iași", parsed: parsed({ place: { remote: "hybrid" } }) }), profile())).toMatch(/Iași/);
  });

  it("follows the remote choice both ways", () => {
    expect(rejectReason(job({ remote: true, location: "Remote" }), profile({ remote: "no" }))).toMatch(/remote/);
    expect(rejectReason(job(), profile({ remote: "only" }))).toBe("Nu e remote.");
  });

  it("keeps a job whose place is unknown: it can't be told apart", () => {
    expect(rejectReason(job({ location: "" }), profile())).toBeNull();
  });

  it("drops a contract the person did not pick, keeps an ad that names none", () => {
    const p = profile({ contracts: ["full-time"] });
    expect(rejectReason(job({ text: "Post part-time, 4 ore pe zi." }), p)).toMatch(/part-time/);
    expect(rejectReason(job({ text: "Normă întreagă." }), p)).toBeNull();
    expect(rejectReason(job({ text: "Fără detalii." }), p)).toBeNull();
  });

  it("drops a salary under the minimum only when the ad states one", () => {
    expect(rejectReason(job(), profile(), { minEur: 1500, jobEur: 1200 })).toMatch(/Salariul/);
    expect(rejectReason(job(), profile(), { minEur: 1500, jobEur: 1800 })).toBeNull();
    expect(rejectReason(job(), profile(), { minEur: 1500, jobEur: null })).toBeNull();
  });

  it("drops a must-have language two levels above the person's, or one they don't speak", () => {
    const de = parsed({ languages: [{ lang: "de", level: "B2", must: true }] });
    expect(rejectReason(job({ parsed: de }), profile())).toMatch(/DE B2/);
    const enC2 = parsed({ languages: [{ lang: "en", level: "C1", must: true }] });
    expect(rejectReason(job({ parsed: enC2 }), profile())).toBeNull();
    const nice = parsed({ languages: [{ lang: "de", level: "C1", must: false }] });
    expect(rejectReason(job({ parsed: nice }), profile())).toBeNull();
  });

  it("drops a level two steps away in either direction", () => {
    expect(rejectReason(job({ parsed: parsed({ seniority: "lead" }) }), profile())).toMatch(/lead/);
    expect(rejectReason(job({ parsed: parsed({ seniority: "intern" }) }), profile())).toMatch(/sub nivelul/);
    expect(rejectReason(job({ parsed: parsed({ seniority: "senior" }) }), profile())).toBeNull();
  });

  it("excluded words match whole words only", () => {
    const p = profile({ exclude: ["auto"] });
    expect(rejectReason(job({ text: "Automatizare procese." }), p)).toBeNull();
    expect(rejectReason(job({ text: "Industria auto." }), p)).toMatch(/auto/);
    expect(rejectReason(job({ text: "Program în ture de noapte." }), profile({ exclude: ["ture de noapte"] }))).toMatch(/ture de noapte/);
  });
});

describe("matching words", () => {
  it("hasWords ignores case and diacritics, never matches inside a word", () => {
    expect(hasWords("Experiență cu JavaScript", "java")).toBe(false);
    expect(hasWords("Java și Spring", "java")).toBe(true);
    expect(hasWords("Bucătar șef", "bucatar sef")).toBe(true);
    expect(hasWords("C++ și C#", "c++")).toBe(true);
  });

  it("contractsOf reads Romanian and English", () => {
    expect(contractsOf("Stagiar marketing", "")).toEqual(["internship"]);
    expect(contractsOf("Dev", "Colaborare PFA sau B2B, full-time")).toEqual(["contract", "full-time"]);
  });

  it("titleFit is the share of the wanted title found in the job's", () => {
    expect(titleFit("Senior Frontend Developer (m/f/d)", ["Frontend Developer"])).toBe(1);
    expect(titleFit("Backend Developer", ["Frontend Developer"])).toBe(0.5);
    expect(titleFit("Ospătar", ["Frontend Developer"])).toBe(0);
  });
});

describe("quickScore", () => {
  it("a matching title with the person's skills scores above an unrelated one", () => {
    const good = quickScore(job({ text: "React, TypeScript, CSS și Next.js." }), profile());
    const bad = quickScore(job({ title: "Contabil", text: "Excel și balanțe." }), profile());
    expect(good.matched).toEqual(["React", "TypeScript", "CSS", "Next.js"]);
    expect(good.score).toBe(100);
    expect(bad.score).toBe(0);
  });
});
