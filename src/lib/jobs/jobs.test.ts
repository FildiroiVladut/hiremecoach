import { describe, expect, it } from "vitest";
import { autoApplyBlocker, type AutoApplyCheck } from "./autoApply";
import { detectApplyEmail, detectSeniority, extractPosting } from "./extract";
import { dedupeKey, matchPosting, type DirectionInput, type Limits, type PostingInput } from "./match";
import { DEFAULT_THRESHOLDS, decide, thresholdErrors } from "./thresholds";
import { tailorCv, writeLetter, letterWords, type CvExperience, type CvSkill } from "@/lib/cv/tailor";
import { unsupportedReason } from "@/lib/cv/verify";

const skills: CvSkill[] = [
  { name: "Vânzări B2B", level: 8, enjoyment: 4, experienceKeys: ["e1"] },
  { name: "Prezentări tehnice", level: 6, enjoyment: 5, experienceKeys: ["e1"] },
  { name: "Automatizare procese", level: 6, enjoyment: 5, experienceKeys: ["e1", "e2"] },
  { name: "Excel / Google Sheets", level: 6, enjoyment: 3, experienceKeys: ["e1"] },
  { name: "Relații cu clienții", level: 7, enjoyment: 4, experienceKeys: ["e1"] },
  { name: "Gătit profesional", level: 8, enjoyment: 2, experienceKeys: ["e3"] },
];

const experiences: CvExperience[] = [
  { key: "e3", kind: "job", role: "Bucătar", organization: "Restaurant Vatra", startYear: 2016, endYear: 2019, description: "Am gătit pentru 200 de porții pe seară. Am făcut meniul de prânz.", result: "" },
  { key: "e1", kind: "job", role: "Agent vânzări B2B", organization: "Firmă SaaS", startYear: 2020, endYear: null, description: "Prospectare, demo-uri pentru clienți, negociere contracte. Am automatizat rapoartele săptămânale în Google Sheets.", result: "+38% vânzări în primul an" },
  { key: "e2", kind: "proiect", role: "Bot Telegram pentru comenzi", organization: "", startYear: 2023, endYear: 2023, description: "Bot care preia comenzi și le pune automat într-un tabel.", result: "" },
];

const directions: DirectionInput[] = [
  { id: 1, role: "Sales Engineer", domain: "Vânzări tehnice · SaaS", keywords: ["sales engineer", "presales"], interest: 5, estimatedInterest: 4, marketDemand: "mare", explore: false, confirmed: true },
  { id: 2, role: "Data Analyst", domain: "Date", keywords: ["data analyst", "SQL"], interest: null, estimatedInterest: 4, marketDemand: "mare", explore: true, confirmed: false },
];

const CHISINAU = { name: "Chișinău", countryCode: "MD", lat: 47.005, lng: 28.858, type: "city" } as const;
const BUCURESTI = { name: "București", countryCode: "RO", lat: 44.432, lng: 26.106, type: "city" } as const;
const limits: Limits = {
  locations: [CHISINAU, { name: "Remote", countryCode: "", lat: null, lng: null, type: "remote" }],
  relocate: false,
  needsAccommodation: false,
  languages: [{ code: "ro", level: "nativ" }, { code: "en", level: "B2" }],
  workModes: ["remote"],
  employmentTypes: [],
  minSalary: { amount: 1500, currency: "EUR", period: "luna" },
  availability: "acum",
  dealBreakers: "ture de noapte",
};

const posting: PostingInput = {
  title: "Junior Sales Engineer (SaaS)",
  company: "Acme",
  location: "Remote · Europe",
  remote: true,
  salary: "2000-2500 EUR",
  description:
    "You will run product demos for B2B customers. Requirements: strong B2B sales experience, experience with CRM tools. Nice to have: SQL. Send your CV to jobs@acme.io.",
};

describe("thresholds", () => {
  it("accepts the defaults and enforces the anti-spam limits", () => {
    expect(thresholdErrors(DEFAULT_THRESHOLDS)).toEqual([]);
    expect(thresholdErrors({ alert: 75, auto: 65, dailyLimit: 10 }).join()).toMatch(/sub 70/);
    expect(thresholdErrors({ alert: 80, auto: 80, dailyLimit: 10 }).join()).toMatch(/peste cel de alertă/);
    expect(thresholdErrors({ alert: 75, auto: 85, dailyLimit: 30 }).join()).toMatch(/0 și 25/);
  });
  it("maps scores to alert, digest or ignore", () => {
    expect(decide(75, DEFAULT_THRESHOLDS)).toBe("alerta");
    expect(decide(74, DEFAULT_THRESHOLDS)).toBe("rezumat");
    expect(decide(59, DEFAULT_THRESHOLDS)).toBe("ignorat");
  });
});

describe("reading a posting", () => {
  it("separates mandatory from nice-to-have skills and finds the apply email", () => {
    const f = extractPosting(posting.title, posting.description);
    expect(f.seniority).toBe("junior");
    expect(f.language).toBe("en");
    expect(f.applyEmail).toBe("jobs@acme.io");
    const by = Object.fromEntries(f.requiredSkills.map((r) => [r.name, r.mandatory]));
    expect(by["Vânzări B2B"]).toBe(true);
    expect(by["CRM"]).toBe(true);
    expect(by["SQL"]).toBe(false);
  });
  it("ignores an email that isn't the apply channel", () => {
    expect(detectApplyEmail("Questions? privacy@acme.io handles GDPR.")).toBeNull();
  });
  it("reads seniority from the title first", () => {
    expect(detectSeniority("Senior Account Executive")).toBe("senior");
    expect(detectSeniority("Stagiar marketing")).toBe("intern");
  });
});

describe("matching a posting", () => {
  it("scores it with the direction's interest and explains why", () => {
    const f = extractPosting(posting.title, posting.description);
    const m = matchPosting(posting, f, skills, directions, limits);
    if (m.filtered !== null) throw new Error(m.filtered);
    expect(m.direction?.role).toBe("Sales Engineer");
    expect(m.missing).toContain("CRM");
    expect(m.score).toBeGreaterThan(50);
    expect(m.reasons.length).toBeGreaterThanOrEqual(2);
  });
  it("applies the hard filters before scoring", () => {
    const f = extractPosting(posting.title, posting.description);
    expect(matchPosting({ ...posting, remote: false, location: "Iași" }, f, skills, directions, limits)).toEqual({ filtered: "Nu e remote." });
    expect(matchPosting({ ...posting, salary: "900 EUR" }, f, skills, directions, limits).filtered).toMatch(/sub minimul/);
    expect(matchPosting({ ...posting, description: posting.description + " Program în ture de noapte." }, f, skills, directions, limits).filtered).toMatch(/ture de noapte/);
  });
  it("filters by the structured answers of 'Despre tine'", () => {
    const f = extractPosting(posting.title, posting.description);
    const onSite: Limits = { ...limits, locations: [BUCURESTI], workModes: [] };
    const at = (location: string, extra = "", l: Limits = onSite) =>
      matchPosting({ ...posting, remote: false, location, description: posting.description + extra }, f, skills, directions, l).filtered;
    // Same city, a nearby town, another city of the country, another country.
    expect(at("București, România")).toBeNull();
    expect(at("Voluntari")).toBeNull();
    expect(at("Cluj-Napoca")).toMatch(/nu e una dintre cele alese/);
    expect(at("Berlin, Germany")).toMatch(/nu e una dintre cele alese/);
    // Willing to move: the rest of the country, and housing when asked for.
    const moving: Limits = { ...onSite, relocate: true, needsAccommodation: true };
    expect(at("Cluj-Napoca", " Oferim cazare.", moving)).toBeNull();
    expect(at("Cluj-Napoca", "", moving)).toMatch(/cazare/);
    expect(at("Berlin, Germany", " Accommodation provided.", moving)).toMatch(/nu e una dintre cele alese/);
    // "Oriunde în UE" and a country.
    expect(at("Berlin, Germany", "", { ...onSite, locations: [{ name: "Oriunde în UE", countryCode: "EU", lat: null, lng: null, type: "eu" }] })).toBeNull();
    expect(at("Milano", "", { ...onSite, locations: [{ name: "Italia", countryCode: "IT", lat: 41.9, lng: 12.5, type: "country" }] })).toBeNull();
  });
  it("compares salaries across currencies and periods", () => {
    const f = extractPosting(posting.title, posting.description);
    const pay = (salary: string, min: Limits["minSalary"]) => matchPosting({ ...posting, salary }, f, skills, directions, { ...limits, minSalary: min }).filtered;
    expect(pay("8.000 lei", { amount: 1500, currency: "EUR", period: "luna" })).toBeNull(); // ~1.600 €
    expect(pay("6.000 lei", { amount: 1500, currency: "EUR", period: "luna" })).toMatch(/sub minimul/); // ~1.200 €
    expect(pay("12 €/h", { amount: 1500, currency: "EUR", period: "luna" })).toBeNull(); // 2.016 € a month
    expect(pay("£20k a year", { amount: 2000, currency: "EUR", period: "luna" })).toMatch(/sub minimul/); // ~1.917 €
  });
  it("filters on work mode, job type, availability and required languages", () => {
    const f = extractPosting(posting.title, posting.description);
    const m = (extra: string, l: Partial<Limits>, p: Partial<PostingInput> = {}) =>
      matchPosting({ ...posting, ...p, description: posting.description + extra }, f, skills, directions, { ...limits, ...l }).filtered;
    expect(m("", { workModes: ["birou"] })).toMatch(/E un job remote/);
    expect(m(" Seasonal role for the summer season.", { workModes: ["remote"] })).toMatch(/sezonier/);
    expect(m(" Seasonal role for the summer season.", { workModes: ["remote", "sezonier"] })).toBeNull();
    expect(m(" Part-time, 20h a week.", { employmentTypes: ["full-time"] })).toMatch(/part-time/);
    expect(m(" Immediate start.", { availability: "3-luni" })).toMatch(/începere imediată/);
    expect(m(" Immediate start.", { availability: "acum" })).toBeNull();
    expect(m(" Fluent German is required.", {})).toMatch(/germană la nivel B2/);
    expect(m(" Fluent English is required.", {})).toBeNull(); // B2 covers "fluent"
    expect(m(" German is a plus.", {})).toBeNull();
  });
  it("only keeps intern or junior postings for exploration roles", () => {
    const p = { ...posting, title: "Senior Data Analyst", description: "Experience with SQL dashboards and data analysis is required." };
    const f = extractPosting(p.title, p.description);
    expect(matchPosting(p, f, skills, directions, limits).filtered).toMatch(/Rol de explorat/);
  });
  it("doesn't tie a job to a direction on one shared word", () => {
    const p = { ...posting, title: "Tier III Service Desk Engineer", description: "Help customers by phone. Track tickets in Excel." };
    const f = extractPosting(p.title, p.description);
    const m = matchPosting(p, f, skills, directions, limits);
    if (m.filtered !== null) throw new Error(m.filtered);
    expect(m.direction).toBeNull();
    // Two recognised skills, both covered: coverage is capped, so it's no alert.
    expect(m.parts.coverage).toBeLessThanOrEqual(50);
    expect(m.score).toBeLessThan(DEFAULT_THRESHOLDS.alert);
  });
  it("treats the same company and title as already seen", () => {
    expect(dedupeKey("Acme ", "Junior Sales Engineer (SaaS)")).toBe(dedupeKey("acme", "junior sales engineer saas"));
  });
});

describe("auto-apply", () => {
  const ok: AutoApplyCheck = { directionAutoApply: true, explore: false, score: 90, autoThreshold: 85, applyChannel: "email", sourceAllowsAutoApply: true, extraQuestions: false, sentToday: 0, dailyLimit: 10 };
  it("goes only when every condition holds", () => {
    expect(autoApplyBlocker(ok)).toBeNull();
    expect(autoApplyBlocker({ ...ok, explore: true })).toMatch(/niciodată/);
    expect(autoApplyBlocker({ ...ok, score: 84 })).toMatch(/85/);
    expect(autoApplyBlocker({ ...ok, applyChannel: "link" })).toMatch(/email/);
    expect(autoApplyBlocker({ ...ok, sourceAllowsAutoApply: false })).toMatch(/doar alertă/);
    expect(autoApplyBlocker({ ...ok, extraQuestions: true })).toMatch(/întrebări/);
    expect(autoApplyBlocker({ ...ok, sentToday: 10 })).toMatch(/limita zilnică/);
  });
});

describe("tailored CV", () => {
  const target = { title: posting.title, company: posting.company, facts: extractPosting(posting.title, posting.description) };

  it("puts the experience that proves the job first and drops the irrelevant ones", () => {
    const { cv, changes } = tailorCv(experiences, skills, target, 2026);
    expect(cv.experiences[0].key).toBe("e1");
    expect(cv.experiences[0].bullets[0]).toMatch(/38%|demo/);
    expect(changes.some((c) => c.includes("urcă"))).toBe(true);
  });
  it("never lists a skill the profile doesn't have", () => {
    const { cv, atsScore } = tailorCv(experiences, skills, target, 2026);
    expect(cv.skills).not.toContain("CRM");
    expect(atsScore).toBeLessThan(100);
    expect(atsScore).toBeGreaterThan(0);
  });
  it("drops a sentence with a number or skill that has no source", () => {
    expect(unsupportedReason("Am crescut vânzările cu 60%", "+38% vânzări în primul an", skills)).toMatch(/60/);
    expect(unsupportedReason("Am lucrat zilnic în Salesforce CRM", "Prospectare, demo-uri", skills)).toMatch(/CRM/);
    expect(unsupportedReason("+38% vânzări în primul an", "+38% vânzări în primul an", skills)).toBeNull();
  });
  it("writes a 150–250 word letter naming the company and the role", () => {
    const { cv } = tailorCv(experiences, skills, target, 2026);
    for (const lang of ["ro", "en"] as const) {
      const letter = writeLetter(cv, target, lang);
      expect(letterWords(letter)).toBeGreaterThanOrEqual(150);
      expect(letterWords(letter)).toBeLessThanOrEqual(250);
      expect(letter).toContain("Acme");
      expect(letter).toContain(posting.title);
    }
  });
});

import { dashboard, isStale, type AppRow } from "./dashboard";

describe("dashboard", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
  const app = (id: number, stage: AppRow["stage"], days: number, direction = "Sales Engineer"): AppRow => ({
    id, stage, sentAt: daysAgo(days), updatedAt: daysAgo(days), direction, title: "t", company: "c", matchId: id,
  });

  it("counts the week, the response rate and the funnel", () => {
    const d = dashboard([app(1, "aplicat", 2), app(2, "interviu", 3), app(3, "respins", 10), app(4, "oferta", 20)], 2, now);
    expect(d.thisWeek).toBe(2);
    expect(d.responseRate).toBe(75);
    expect(d.funnel.map((f) => f.count)).toEqual([4, 3, 2, 1]);
    expect(d.todo.newAlerts).toBe(2);
  });
  it("asks for a follow-up after 7 days and calls it no reply after 21", () => {
    const d = dashboard([app(1, "aplicat", 8), app(2, "aplicat", 3)], 0, now);
    expect(d.todo.followUps.map((a) => a.id)).toEqual([1]);
    expect(isStale(app(3, "aplicat", 21), now)).toBe(true);
    expect(isStale(app(4, "interviu", 30), now)).toBe(false);
  });
  it("ranks directions by response rate and flags 15 applications without an answer", () => {
    const apps = [
      ...Array.from({ length: 15 }, (_, i) => app(i + 1, "fara_raspuns", 25, "Data Analyst")),
      app(100, "interviu", 5),
    ];
    const d = dashboard(apps, 0, now);
    expect(d.directions[0].direction).toBe("Sales Engineer");
    expect(d.directions.find((x) => x.direction === "Data Analyst")?.review).toBe(true);
  });
});
