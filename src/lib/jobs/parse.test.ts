import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { loadEsco } from "./esco";
import { bareTitle, occupationOf, parseJob } from "./parse";
import JOBS from "./__fixtures__/jobs.json";

const esco = loadEsco();
const job = (id: string) => parseJob(JOBS.find((j) => j.id === id)!, PACKS, esco);

describe("J2: parseJob", () => {
  it("IT EN: software developer, 6+ must reqs, 3 years, English a must", () => {
    const p = job("it-en-1");
    expect(p.occupation).toMatchObject({ label: "software developer", confidence: 1 });
    expect(p.packId).toBe("it");
    expect(p.reqs.filter((r) => r.kind === "must").length).toBeGreaterThanOrEqual(6);
    expect(p.reqs.filter((r) => r.kind === "nice").map((r) => r.label)).toEqual(expect.arrayContaining(["React", "AWS"]));
    expect(p.minYears).toBe(3);
    expect(p.languages).toContainEqual({ lang: "en", level: "C1", must: true });
    expect(p.seniority).toBe("senior");
    expect(p.place).toEqual({ city: "Cluj", country: "RO", remote: "hybrid" });
  });
  it("chef RO: head chef (bucătar-șef), HACCP from the certificates, Italian cuisine isn't a language", () => {
    const p = job("chef-ro-1");
    expect(p.occupation?.label).toBe("head chef");
    expect(esco.occupations.get(p.occupation!.escoId)!.labels).toContain("maestru bucatar sef");
    expect(p.certificates).toContain("HACCP");
    expect(p.packId).toBe("hospitality");
    expect(p.reqs.map((r) => r.label)).toEqual(expect.arrayContaining(["leading a kitchen team", "control of food costs", "fresh pasta"]));
    expect(p.languages).toEqual([{ lang: "it", level: "B1", must: false }]);
  });
  it("driver: under 4 skills found, so ESCO essentials are inferred; permis CE is a certificate", () => {
    const p = job("driver-ro-1");
    expect(p.occupation?.label).toBe("cargo vehicle driver");
    const inferred = p.reqs.filter((r) => r.kind === "inferred");
    expect(inferred.length).toBeGreaterThan(0);
    expect(inferred.length).toBeLessThanOrEqual(8);
    expect(inferred.every((r) => r.weight === 2)).toBe(true);
    expect(p.certificates).toEqual(expect.arrayContaining(["permis CE", "atestat profesional", "card tahograf"]));
  });
  it("salary: '4.500 - 6.000 lei net/lună' is 4500–6000 RON a month", () => {
    expect(job("it-ro-1").salary).toEqual({ min: 4500, max: 6000, currency: "RON", period: "month", net: true });
    expect(job("it-en-2").salary).toEqual({ min: 2500, max: 3200, currency: "EUR", period: "month", net: false });
  });
  it("titles: seniority words and gender marks go; sales and RO IT ads find their occupation", () => {
    expect(bareTitle("Senior Software Engineer (m/f/d)")).toBe("software engineer");
    expect(bareTitle("Junior QA Engineer m/w/d")).toBe("qa engineer");
    expect(job("sales-ro-1")).toMatchObject({ occupation: { label: "sales account manager" }, packId: "sales-pm", minYears: 3 });
    expect(job("sales-ro-1").certificates).toContain("permis B");
    expect(job("it-ro-1")).toMatchObject({ occupation: { label: "software developer" }, seniority: "junior", minYears: 1 });
  });
  it("years in words; an unsure title proposes up to 3 occupations; a learned title wins", () => {
    expect(parseJob({ title: "Data Analyst", text: "Requirements\nAt least three years with SQL" }, PACKS, esco).minYears).toBe(3);
    const odd = parseJob({ title: "Ninja de interior", text: "" }, PACKS, esco);
    expect(odd.occupation).toBeNull();
    expect(odd.alternatives.length).toBeLessThanOrEqual(3);
    const chefId = job("chef-ro-1").occupation!.escoId;
    expect(parseJob({ title: "Ninja de interior", text: "" }, PACKS, esco, { learned: { "ninja de interior": chefId } }).occupation).toMatchObject({ escoId: chefId, confidence: 1 });
  });
});

describe("AI means artificial intelligence in a job title", () => {
  it("AI engineer titles read as the AI engineer, never the insemination technician", () => {
    for (const t of ["Senior AI Engineer", "AI Engineer", "AI Specialist", "AI Developer", "ML Engineer"]) {
      const best = occupationOf(t, PACKS, esco).best;
      expect([t, best?.label]).toEqual([t, "artificial intelligence engineer"]);
    }
  });
  it("the farm job keeps its own titles", () => {
    expect(occupationOf("Animal artificial insemination technician", PACKS, esco).best?.label).toMatch(/insemination/);
  });
});
