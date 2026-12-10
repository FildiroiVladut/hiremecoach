import { describe, expect, it } from "vitest";
import { parseCvText, toCvImport } from "@/lib/cv/rules";
import { applyCvImport, emptyDraft, exampleDraft } from "./draft";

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
    expect(d.experiences.every((e) => e.fromCv && e.enjoyment === 3)).toBe(true);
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
    expect(d.experiences[0].check?.organization?.value).toBe("Alfa SRL");
    expect(d.experiences[0].check?.organization?.confidence).toBeGreaterThanOrEqual(0.8);
    expect(d.cvIssues).toEqual([
      { type: "gap", from: "2019-08", to: "2021-03" },
      { type: "no-summary", id: d.experiences[0].id },
    ]);
  });

  it("keeps what the person wrote when adding", () => {
    const before = exampleDraft();
    const d = applyCvImport(before, data, "add", { name: "cv.pdf", base64: "AAA" });
    expect(d.experiences).toHaveLength(6);
    expect(d.experiences.slice(0, 3)).toEqual(before.experiences);
    expect(d.about.languages).toBe(before.about.languages);
    expect(d.skills.filter((s) => s.name === "Negociere")).toHaveLength(1);
    expect(d.cv.pdfName).toBe("cv.pdf");
  });
});
