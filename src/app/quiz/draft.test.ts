import { describe, expect, it } from "vitest";
import { parseCvText, toCvImport } from "@/lib/cv/rules";
import { emptyDraft, exampleDraft, withLandingDomain } from "./draft";
import { applyCvImport } from "./master";

const NOW = new Date(2026, 11, 10);

const roCv = `Ion Popescu
ion@example.com · +373 600 00 000

Profil
Agent de vânzări care automatizează ce poate.

Experiență profesională
Agent vânzări B2B — Firmă SaaS SRL
03/2022 – 12/2024
• Prospectare și demo-uri pentru clienți noi
• Negociere contracte anuale
• Am crescut vânzările cu 38% în primul an

Bot Telegram pentru programări | 2024 – prezent
- Bot care preia programările pentru un salon
- 120 de programări pe lună

Educație
Curs online de design UI în Figma
2023

Competențe
Negociere, Excel (avansat), Python - mediu
Figma

Limbi străine
Română – nativ
Engleză – B2`;

describe("applyCvImport", () => {
  const data = toCvImport(parseCvText(roCv, {}, NOW), NOW);

  it("fills an empty quiz and marks every experience for checking", () => {
    const d = applyCvImport(emptyDraft(), data, "replace", null);
    expect(d.experiences).toHaveLength(3);
    expect(d.experiences.every((e) => e.fromCv && e.enjoyment === null)).toBe(true);
    expect(new Set(d.experiences.map((e) => e.id)).size).toBe(3);
    expect(d.about.languages).toEqual([{ code: "ro", level: "nativ" }, { code: "en", level: "B2" }]);
    expect(d.cv.text).toContain("Agent vânzări B2B");
    expect(d.cvSource).toBe("generic");
  });

  it("keeps how sure each field is, and points history questions at experience ids", () => {
    const gappy = toCvImport(
      parseCvText("Experiență\nAgent — Alfa SRL\n01/2015 – 08/2019\nOspătar — Beta SRL\n03/2021 – 12/2022\nAm servit 80 de mese pe zi.", {}, NOW),
      NOW,
    );
    const d = applyCvImport(emptyDraft(), gappy, "replace", null);
    const agent = d.experiences.find((e) => e.organization === "Alfa SRL")!;
    expect(agent.check?.organization?.confidence).toBeGreaterThanOrEqual(0.8);
    expect(agent).toMatchObject({ startYear: "2015", startMonth: 1, endYear: "2019", endMonth: 8 });
    // The gap shows on the timeline, not as a question here.
    expect(d.cvIssues).toEqual([{ type: "no-summary", id: agent.id }]);
  });

  it("keeps what the person wrote when adding, and merges the job the CV tells again", () => {
    const before = exampleDraft();
    const d = applyCvImport(before, data, "add", { name: "cv.pdf", base64: "AAA" });
    // The typed profile is a source too: the B2B job is one block told by both, the CV adds its other two.
    expect(d.experiences).toHaveLength(5);
    const agent = d.experiences.find((e) => e.id === "e1")!;
    expect(agent.sources).toEqual(["saved-1", "cv-1"]);
    // What the person typed wins over the CV.
    expect(agent).toMatchObject({ role: "Agent vânzări B2B", organization: "Firmă SaaS", location: "Chișinău", description: before.experiences[0].description });
    expect(d.about.languages).toBe(before.about.languages);
    expect(d.skills.filter((s) => s.name === "Negociere")).toHaveLength(1);
    expect(d.cv.pdfName).toBe("cv.pdf");
  });
});

describe("F1: arriving from the landing Dial", () => {
  it("picks the field and opens the Domenii step", () => {
    const r = withLandingDomain(emptyDraft(), "hospitality");
    expect(r.draft.domains).toEqual(["hospitality"]);
    expect(r.step).toBe("domenii");
  });
  it("keeps fields already picked and never adds one twice", () => {
    const d = { ...emptyDraft(), domains: ["software" as const] };
    expect(withLandingDomain(d, "hospitality").draft.domains).toEqual(["software", "hospitality"]);
    expect(withLandingDomain(d, "software").draft.domains).toEqual(["software"]);
  });
  it("ignores a missing or unknown id", () => {
    const d = emptyDraft();
    expect(withLandingDomain(d, null)).toEqual({ draft: d, step: null });
    expect(withLandingDomain(d, "astronaut")).toEqual({ draft: d, step: null });
  });
});
