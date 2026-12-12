import { describe, expect, it } from "vitest";
import type { ParsedJob } from "@/lib/jobs/parse";
import { answers, contractsOf, hasWords, plannedSearches, rejectReason, scoreJob, titleFit, titleRelevant, titleVariants, type JobFacts } from "./match";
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
  search: { titles: ["Frontend Developer", "React Developer"], cities: ["Cluj-Napoca"], country: "ro", remote: "also", contracts: [], minSalary: null, exclude: [], ...search },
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
  it("searches every title in every city first (up to the cap), then each title remote", () => {
    const s = plannedSearches(profile({ cities: ["Cluj-Napoca", "Iași"] }), 3);
    expect(s).toEqual([
      { keywords: "Frontend Developer", city: "Cluj-Napoca", remote: false, country: "ro" },
      { keywords: "Frontend Developer", city: "Iași", remote: false, country: "ro" },
      { keywords: "React Developer", city: "Cluj-Napoca", remote: false, country: "ro" },
      { keywords: "Frontend Developer", remote: true, country: "ro" },
      { keywords: "React Developer", remote: true, country: "ro" },
    ]);
  });

  it("five titles in one city are all searched there", () => {
    const titles = ["Private Chef", "Chef de Partie", "Bucatar", "Sous Chef", "Web Developer"];
    const local = plannedSearches(profile({ titles, cities: ["București"] })).filter((x) => !x.remote);
    expect(local.map((x) => x.keywords)).toEqual(titles);
  });

  it("no city means the whole country; remote only means no city searches at all", () => {
    expect(plannedSearches(profile({ cities: [], remote: "no", country: "it" }))).toEqual([
      { keywords: "Frontend Developer", remote: false, country: "it" },
      { keywords: "React Developer", remote: false, country: "it" },
    ]);
    expect(plannedSearches(profile({ remote: "only" })).every((s) => s.remote && !s.city)).toBe(true);
  });
});

describe("rejectReason: every choice is a hard filter", () => {
  it("drops a job whose title shares no real word with the wanted titles", () => {
    const chef = profile({ titles: ["Private Chef", "Chef de Partie"], cities: [] });
    expect(rejectReason(job({ title: "Tech Lead (EU-based)", remote: true }), chef)).toBe("Titlul nu seamănă cu posturile tale.");
    expect(rejectReason(job({ title: "Private Equity Analyst" }), chef)).toBe("Titlul nu seamănă cu posturile tale.");
    expect(rejectReason(job({ title: "Sous Chef - Hotel 5*" }), chef)).toBeNull();
  });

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

  it("drops a job two levels above the person, keeps a lower one (the person's choice)", () => {
    expect(rejectReason(job({ parsed: parsed({ seniority: "lead" }) }), profile())).toMatch(/lead/);
    expect(rejectReason(job({ parsed: parsed({ seniority: "intern" }) }), profile())).toBeNull();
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
  it("titleVariants knows Romanian and English names of the same job", () => {
    expect(titleVariants("Bucătar").own).toEqual(["bucatar", "cook"]);
    expect(titleVariants("Bucătar").group).toContain("line cook");
    expect(titleVariants("Sous-Chef").group).toContain("chef adjunct");
    expect(titleVariants("Analist")).toEqual({ own: ["analist", "analyst"], group: [] });
  });

  it("titleRelevant ignores qualifiers like senior, lead, private", () => {
    expect(titleRelevant("Commis Chef", ["Bucătar"])).toBe(true);
    expect(titleRelevant("Senior Backend Developer", ["Frontend Developer"])).toBe(true);
    expect(titleRelevant("Lead Cook", ["Tech Lead"])).toBe(false);
    expect(titleRelevant("Bucătar șef", ["Bucatar"])).toBe(true);
  });

  it("a skill proves a requirement it contains, but not a general one", () => {
    expect(answers("React", { label: "React.js" })).toBe(true);
    expect(answers("Excel avansat", { label: "Excel" })).toBe(true);
    expect(answers("Kitchen leadership", { label: "leadership" })).toBe(false);
    expect(answers("Leadership", { label: "leadership" })).toBe(true);
    expect(answers("Java", { label: "JavaScript" })).toBe(false);
  });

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
    // "developer" is a synonym in the dictionary's group, worth 0.7 next to other words.
    expect(titleFit("Backend Developer", ["Frontend Developer"])).toBe(0.7);
    expect(titleFit("Senior Accountant", ["Contabil"])).toBe(1);
    expect(titleFit("Ospătar", ["Frontend Developer"])).toBe(0);
    // A one-word synonym only when it is the whole job: "Executive Chef" is a chef job.
    expect(titleFit("Executive Chef", ["Head Chef"])).toBe(1);
    expect(titleFit("Full-Stack Developer", ["Web Developer"])).toBe(0.7);
    expect(titleFit("Data Analyst", ["Web Developer"])).toBe(0);
  });
});

const req = (label: string, kind: "must" | "nice" | "inferred" = "must", weight = 3): ParsedJob["reqs"][number] => ({ skillId: `alias:${label}`, label, kind, weight });

const chef = profile(
  { titles: ["Private Chef", "Chef de Partie", "Bucatar", "Sous Chef", "Web Developer"], cities: ["București"] },
  {
    seniority: "senior",
    skills: ["Team leadership & training", "Menu development & seasonal cooking", "Website building, setup & maintenance"],
    experiences: [
      { title: "Sous Chef", company: "Grano", period: "2025 – 2026", summary: "" },
      { title: "Head Chef", company: "Barko", period: "2024 – 2025", summary: "" },
      { title: "Line Cook", company: "Hard Rock Cafe", period: "2017 – 2018", summary: "" },
      { title: "Web Developer & Event Organiser", company: "DOF", period: "2016 – 2018", summary: "" },
    ],
  },
);

describe("scoreJob (no AI)", () => {
  it("a job the person wants and has done ranks high, and the card says where they did it", () => {
    const s = scoreJob(job({ title: "Executive Sous Chef", text: "Hotel 5*." }), chef);
    // title 1 · experience 1 · skills and level unknown, left out
    expect(s.score).toBe(100);
    expect(s.why[0]).toBe("Ai lucrat ca Sous Chef · Grano (2025 – 2026).");
    expect(s.why).toContain("Anunțul spune puțin despre ce cere: citește-l înainte să aplici.");
  });

  it("a Romanian title is matched with an English experience", () => {
    const s = scoreJob(job({ title: "Bucatar", text: "Restaurant în Sectorul 6." }), chef);
    expect(s.why[0]).toBe("Ai lucrat ca Line Cook · Hard Rock Cafe (2017 – 2018).");
    expect(s.score).toBe(100);
  });

  it("tells jobs apart by the ad's own requirements, and lists the missing ones, must-haves first", () => {
    const ad = job({ title: "Full-Stack Developer", text: "", parsed: parsed({ reqs: [req("AWS"), req("TypeScript"), req("website maintenance", "nice", 1), req("AI", "nice", 1)] }) });
    const s = scoreJob(ad, chef);
    // title and experience: "developer", a one-word synonym next to other words → 0.7 · skills: 1 of 8 weight
    expect(s.score).toBe(Math.round((100 * (0.35 * 0.7 + 0.3 * 0.7 + 0.2 * (1 / 8))) / 0.85));
    expect(s.missing).toEqual(["AWS", "TypeScript", "AI"]);
  });

  it("a level below the person scores lower than the same level", () => {
    const same = scoreJob(job({ title: "Sous Chef", parsed: parsed({ seniority: "senior" }) }), chef).score;
    const below = scoreJob(job({ title: "Sous Chef", parsed: parsed({ seniority: "junior" }) }), chef).score;
    expect(same).toBeGreaterThan(below);
  });

  it("compound skills count part by part, general parts don't", () => {
    const s = scoreJob(job({ title: "Sous Chef", text: "Seasonal cooking, training of the team." }), chef);
    expect(s.why).toContain("Anunțul pomenește Menu development & seasonal cooking: le ai în CV.");
  });

  it("guessed requirements don't count as named ones", () => {
    const j = job({ text: "", parsed: parsed({ reqs: [req("Docker", "inferred"), req("Kubernetes", "inferred"), req("AWS", "inferred")] }) });
    expect(scoreJob(j, profile()).missing).toEqual([]);
  });
});
