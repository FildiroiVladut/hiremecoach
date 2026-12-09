import { describe, expect, it } from "vitest";
import { checkImport, parseCvText } from "./parse";

const NOW = 2026;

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

describe("parseCvText", () => {
  const r = parseCvText(roCv, NOW);

  it("finds every entry with its period", () => {
    expect(r.experiences.map((e) => [e.role, e.startYear, e.endYear, e.ongoing])).toEqual([
      ["Agent vânzări B2B", "2022", "2024", false],
      ["Bot Telegram pentru programări", "2024", "", true],
      ["Curs online de design UI în Figma", "2023", "2023", false],
    ]);
  });

  it("splits role from organization and guesses the kind", () => {
    expect(r.experiences[0].organization).toBe("Firmă SaaS SRL");
    expect(r.experiences[0].kind).toBe("job");
    expect(r.experiences[2].kind).toBe("curs");
  });

  it("moves the line with a number into the result", () => {
    expect(r.experiences[0].result).toBe("Am crescut vânzările cu 38% în primul an");
    expect(r.experiences[0].description).toContain("Negociere contracte anuale");
    expect(r.experiences[0].description).not.toContain("38%");
    expect(r.experiences[1].result).toBe("120 de programări pe lună");
  });

  it("reads the listed skills without levels, and the languages", () => {
    const names = r.skills.map((s) => s.name);
    expect(names).toEqual(["Negociere", "Excel", "Python", "Figma"]);
    expect(r.skills.find((s) => s.name === "Negociere")?.years).toBe("2");
    expect(r.languages).toBe("Română – nativ, Engleză – B2");
  });

  it("ignores the contact block and the profile summary", () => {
    expect(r.experiences.some((e) => /ion@|Agent de vânzări care/.test(e.role + e.description))).toBe(false);
  });

  it("reads CVs that put the period above the title, in English", () => {
    const en = parseCvText(
      `Work Experience
Jan 2019 - Mar 2021
Line Cook
Hotel Grand Ltd
- Prepared 200 covers a night
- Trained two new cooks
Apr 2021 - Present
Sous Chef
Bistro Nord
- Ran the kitchen on weekends`,
      NOW,
    );
    expect(en.experiences.map((e) => [e.role, e.organization, e.startYear, e.endYear, e.ongoing])).toEqual([
      ["Line Cook", "Hotel Grand Ltd", "2019", "2021", false],
      ["Sous Chef", "Bistro Nord", "2021", "", true],
    ]);
    expect(en.experiences[0].result).toBe("Prepared 200 covers a night");
  });

  it("doesn't take the last bullet-less line of a job as the next job's title", () => {
    const flat = parseCvText("Experiență\nAgent — Firma SRL\n2022 – 2024\nProspectare\nAm crescut vânzările cu 38%\nBot Telegram | 2024 – prezent\n120 de programări", NOW);
    expect(flat.experiences.map((e) => [e.role, e.result])).toEqual([
      ["Agent", "Am crescut vânzările cu 38%"],
      ["Bot Telegram", "120 de programări"],
    ]);
  });

  it("works without section headings", () => {
    const plain = parseCvText("Freelance web designer, 2020 - 2023\nSite-uri pentru 15 clienți", NOW);
    expect(plain.experiences[0]).toMatchObject({ kind: "freelance", role: "Freelance web designer", startYear: "2020" });
  });
});

describe("parseCvText on a one-column English CV with · titles and wrapped lines", () => {
  const cv = `Alex Doe
Head Chef
PROFILE
Chef with 9 years in kitchens.
EXPERIENCE
Private Chef · Freelance · Romania 2026 – Present
Cook private events in Bucharest and regular meals for a family of two, tailoring menus to each
client's diets.
Chef de Partie · Fine-dining placements, Italy 2026 · 3 months
Ran the fish station on a tasting menu.
Sous Chef · Grano, Bucharest 2025 – 2026
Ran prep and the line at an Italian restaurant serving 100+ covers a day; hand-made filled pasta daily
and trained kitchen staff.
Earlier career 2017 – 2020
Line Cook, Hard Rock Cafe (200+ covers a night)
KEY SKILLS
Cuisine
Fresh pasta & Italian · Fine dining &
tasting menus · Private dining
Leadership & operations
Menu development · Waste control & cross-
utilisation · Allergens, special diets & wellness
KITCHENS RECOGNISED BY
MICHELIN Guide
LANGUAGES
Romanian · Native
Italian · A2 · used daily in
Italian kitchens
EDUCATION
Bachelor's, Cybernetics,
Statistics & Economic
Informatics
Bucharest University of Economic
Studies, 2018`;
  const r = parseCvText(cv, NOW);

  it("reads every title, place and period, without eating the city as a month", () => {
    expect(r.experiences.map((e) => [e.kind, e.role, e.organization, e.startYear, e.ongoing ? "prezent" : e.endYear])).toEqual([
      ["freelance", "Private Chef", "Freelance · Romania", "2026", "prezent"],
      ["job", "Chef de Partie", "Fine-dining placements, Italy", "2026", "2026"],
      ["job", "Sous Chef", "Grano, Bucharest", "2025", "2026"],
      ["job", "Earlier career", "", "2017", "2020"],
      ["curs", "Bachelor's, Cybernetics, Statistics & Economic Informatics", "Bucharest University of Economic Studies", "2018", "2018"],
    ]);
  });

  it("joins wrapped lines and takes one clause as the result", () => {
    expect(r.experiences[0].description).toBe("Cook private events in Bucharest and regular meals for a family of two, tailoring menus to each client's diets.");
    expect(r.experiences[2].result).toBe("Ran prep and the line at an Italian restaurant serving 100+ covers a day");
    expect(r.experiences[2].description).toContain("trained kitchen staff");
  });

  it("skips skill group labels, joins wrapped skills and stops at the next capitals heading", () => {
    expect(r.skills.map((s) => s.name)).toEqual([
      "Fresh pasta & Italian",
      "Fine dining & tasting menus",
      "Private dining",
      "Menu development",
      "Waste control & cross-utilisation",
      "Allergens, special diets & wellness",
    ]);
    expect(r.languages).toBe("Romanian · Native, Italian · A2 · used daily in Italian kitchens");
  });

  it("leaves out descriptions it can't place on a two-column CV, and says so", () => {
    const twoCol = parseCvText(
      `EXPERIENCE\nCook · A, Bucharest 2024 – 2025\nCook · B, Bucharest 2023 – 2024\nCook · C, Bucharest 2021 – 2023\nCook · D, Bucharest 2019 – 2021\n${"Ran the line and trained staff every day for the busy season. ".repeat(12)}`,
      NOW,
    );
    expect(twoCol.experiences.every((e) => !e.description)).toBe(true);
    expect(twoCol.notes[0]).toMatch(/două coloane/);
  });
});

describe("checkImport", () => {
  it("drops results with numbers the CV doesn't have, and impossible years", () => {
    const checked = checkImport(
      {
        experiences: [
          { kind: "job", role: "Agent", organization: "", startYear: "2022", endYear: "2031", ongoing: false, description: "", result: "+45% vânzări" },
          { kind: "job", role: "Agent 2", organization: "", startYear: "2020", endYear: "2021", ongoing: false, description: "", result: "+38% vânzări" },
          { kind: "job", role: " ", organization: "", startYear: "2020", endYear: "", ongoing: true, description: "", result: "" },
        ],
        skills: [],
        languages: "",
        text: "",
        notes: [],
        by: "claude",
      },
      "Am crescut vânzările cu 38% 2020 2021 2022",
      NOW,
    );
    expect(checked.experiences).toHaveLength(2);
    expect(checked.experiences[0]).toMatchObject({ endYear: "", result: "" });
    expect(checked.experiences[1].result).toBe("+38% vânzări");
  });
});

describe("applyCvImport", async () => {
  const { applyCvImport, emptyDraft, exampleDraft } = await import("@/app/quiz/draft");
  const data = parseCvText(roCv, NOW);

  it("fills an empty quiz and marks every experience for checking", () => {
    const d = applyCvImport(emptyDraft(), data, "replace", null);
    expect(d.experiences).toHaveLength(3);
    expect(d.experiences.every((e) => e.fromCv && e.enjoyment === 3)).toBe(true);
    expect(new Set(d.experiences.map((e) => e.id)).size).toBe(3);
    expect(d.about.languages).toBe("Română – nativ, Engleză – B2");
    expect(d.cv.text).toContain("Agent vânzări B2B");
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
