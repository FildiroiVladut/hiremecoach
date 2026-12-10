import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { loadEsco } from "@/lib/jobs/esco";
import { matchJob, resolveProfile, type JobProfile } from "@/lib/jobs/jobMatch";
import { parseJob } from "@/lib/jobs/parse";
import { lanesOf } from "@/lib/results";
import { tailorCv, withIsco, type MasterProfile } from "@/lib/tailor/cv";
import { letterText, writeLetter } from "@/lib/tailor/letter";
import JOBS from "@/lib/jobs/__fixtures__/jobs.json";
import MASTER from "@/lib/jobs/__fixtures__/master-chef-pm.json";
import PROFILE from "@/lib/jobs/__fixtures__/profile-chef-pm.json";
import { halfYears, monthsIn, packForDomain, yearsIn, yearsText, type WorkPeriod } from "./years";

const NOW = new Date("2026-12-10T12:00:00Z");
const job = (startYear: number, endYear: number | null, more: Partial<WorkPeriod> = {}): WorkPeriod => ({ kind: "job", role: "Cook", organization: "X", startYear, endYear, ...more });

describe("A5: one way to count years", () => {
  it("year-only = mid-year to mid-year; a same-year role is six months", () => {
    expect(monthsIn([job(2019, 2021)], "career", PACKS, NOW)).toBe(24);
    expect(monthsIn([job(2026, 2026)], "career", PACKS, NOW)).toBe(6);
    expect(monthsIn([job(2019, 2021, { startMonth: 3, endMonth: 8 })], "career", PACKS, NOW)).toBe(30);
  });
  it("parallel jobs count once; a year-only handover splits the shared year", () => {
    expect(monthsIn([job(2019, 2021), job(2020, 2021)], "career", PACKS, NOW)).toBe(24);
    // 2023 – 2025 · 2025 – prezent: Jul 2023 – Jun 2025, then Jul 2025 – Dec 2026.
    expect(monthsIn([job(2023, 2025), job(2025, null)], "career", PACKS, NOW)).toBe(42);
  });
  it("ongoing ends this month in Bucharest, even late on the last day in UTC", () => {
    const late = new Date("2026-11-30T23:30:00Z"); // 1 December in Bucharest
    expect(monthsIn([job(2026, null, { startMonth: 11 })], "career", PACKS, late)).toBe(2);
  });
  it("unpaid and courses don't count; a field counts only its own roles", () => {
    expect(monthsIn([job(2019, 2021, { kind: "curs" }), job(2019, 2021, { kind: "voluntariat" })], "career", PACKS, NOW)).toBe(0);
    const chef = job(2019, 2021, { role: "Chef de partie", organization: "Restaurant" });
    const dev = job(2016, 2018, { role: "Web Developer", organization: "Agency" });
    expect(yearsIn([chef, dev], "field:hospitality", PACKS, NOW)).toBe(2);
    expect(yearsIn([chef, dev], "career", PACKS, NOW)).toBe(4);
  });
  it("text: down to the half year", () => {
    expect([halfYears(10.9), yearsText(10.9, "ro"), yearsText(1, "ro"), yearsText(0.2, "ro"), yearsText(9.5, "en")]).toEqual([10.5, "10,5 ani", "un an", "0,5 ani", "9.5 years"]);
  });
  it("chef fixture: /profil card, tailor summary and letter say the same years", () => {
    const esco = loadEsco();
    const exps = MASTER.experiences as unknown as WorkPeriod[];
    const pack = packForDomain(lanesOf(MASTER.experiences as never)[0].domain, PACKS);
    const card = yearsText(yearsIn(exps, `field:${pack}`, PACKS, NOW), "ro");
    const j = JOBS.find((x) => x.id === "chef-ro-1")!;
    const parsed = parseJob(j, PACKS, esco);
    const resolved = resolveProfile(PROFILE as unknown as JobProfile, PACKS, esco);
    const match = matchJob(resolved, { id: j.id, parsed, text: j.text }, PACKS);
    const tj = { title: j.title, company: j.company, location: j.location, text: j.text, parsed };
    const master = withIsco(MASTER as unknown as MasterProfile, PACKS, esco);
    const cv = tailorCv(master, resolved, tj, match, { packs: PACKS, esco, now: NOW });
    expect(cv.summary).toContain(` ${card} `);
    expect(letterText(writeLetter(master, cv, tj, match, {}, NOW))).toContain(card);
  });
});
