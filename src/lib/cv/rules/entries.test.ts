import { describe, expect, it } from "vitest";
import { classifyHeader } from "./entries";
import { parseCvText } from "./index";

const NOW = new Date(2026, 11, 10);
const head = (text: string, section: Parameters<typeof classifyHeader>[1] = "experience") =>
  classifyHeader([{ text, bold: false }], section);

describe("classifyHeader", () => {
  it("Sales Representative — Nordic Software SRL", () => {
    const h = head("Sales Representative — Nordic Software SRL");
    expect(h.title.value).toBe("Sales Representative");
    expect(h.organization.value).toBe("Nordic Software SRL");
    expect(h.organization.confidence).toBeGreaterThanOrEqual(0.8);
    expect(h.title.confidence).toBeGreaterThanOrEqual(0.5);
  });

  it("Contabil la Alfa Consult SRL", () => {
    const h = head("Contabil la Alfa Consult SRL");
    expect([h.title.value, h.organization.value]).toEqual(["Contabil", "Alfa Consult SRL"]);
    expect(h.organization.confidence).toBe(1);
  });

  it("ASE București / Licență Finanțe (education)", () => {
    const h = head("ASE București / Licență Finanțe", "education");
    expect([h.title.value, h.organization.value]).toEqual(["Licență Finanțe", "ASE București"]);
    expect(h.title.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it("splits a place off a comma, and keeps a degree's commas", () => {
    const h = head("Sous Chef · Grano, Bucharest");
    expect([h.title.value, h.organization.value, h.location.value]).toEqual(["Sous Chef", "Grano", "Bucharest"]);
    const d = classifyHeader(
      [
        { text: "Bachelor's, Cybernetics,", bold: false },
        { text: "Statistics & Economic", bold: false },
        { text: "Informatics", bold: false },
        { text: "Bucharest University of Economic Studies", bold: false },
      ],
      "education",
    );
    expect(d.title.value).toBe("Bachelor's, Cybernetics, Statistics & Economic Informatics");
    expect(d.organization.value).toBe("Bucharest University of Economic Studies");
  });

  it("is unsure when nothing tells company from position, and offers both", () => {
    const h = head("Alpha — Beta");
    expect(h.title.confidence).toBeLessThan(0.5);
    expect(h.title.candidates).toContain("Beta");
  });

  it("an occupations list (ESCO) makes an unknown title sure", () => {
    const isOccupation = (f: string) => f === "lacatus mecanic";
    const h = classifyHeader([{ text: "Lăcătuș mecanic — Beta", bold: false }], "experience", { isOccupation });
    expect(h.title.value).toBe("Lăcătuș mecanic");
    expect(h.title.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it("uses what this person corrected before", () => {
    const learned = new Map([["alpha", "company" as const]]);
    const h = classifyHeader([{ text: "Alpha — Beta", bold: false }], "experience", { learned });
    expect(h.organization.value).toBe("Alpha");
    expect(h.organization.confidence).toBeGreaterThanOrEqual(0.8);
  });
});

describe("entries", () => {
  it("reads a LinkedIn-style block (company, title, period, location, description)", () => {
    const cv = parseCvText(
      `Experience
Bitdefender
Software Engineer
March 2021 - Present (3 years 9 months)
Bucharest, Romania
Built the scanning service used by 2 million users.`,
      {},
      NOW,
    );
    const e = cv.entries[0];
    expect([e.title.value, e.organization.value, e.start, e.ongoing]).toEqual(["Software Engineer", "Bitdefender", "2021-03", true]);
  });

  it("flags gaps, overlaps and missing descriptions", () => {
    const cv = parseCvText(
      `Experiență
Agent vânzări — Alfa SRL
01/2015 – 08/2019
Am vândut 200 de abonamente.
Ospătar — Beta SRL
03/2020 – 12/2022
Bucătar — Gama SRL
06/2022 – prezent
Am gătit pentru 100 de invitați pe seară.`,
      {},
      NOW,
    );
    expect(cv.issues).toEqual([
      { type: "gap", from: "2019-08", to: "2020-03" },
      { type: "overlap", a: 1, b: 2 },
      { type: "no-summary", entry: 1 },
    ]);
  });
});

describe("grouped entries", () => {
  it("an 'Earlier career' entry lists its roles instead of being one job", () => {
    const cv = parseCvText(
      "Experience\nHead Chef · Alfa Bistro 2020 – 2021\nRan the kitchen.\nEarlier career 2017 – 2020\nChef de Partie, Kaiamo (50 Best Discovery · JRE) · Cook, Koketerie · Line Cook, Hard Rock Cafe (200+ covers a night)",
      {},
      new Date(2026, 0, 1),
    );
    const e = cv.entries[1];
    expect(e.title.value).toBe("Chef de Partie · Cook · Line Cook");
    expect(e.organization.value).toBe("Kaiamo · Koketerie · Hard Rock Cafe");
    expect(e.start).toBe("2017-01");
  });
});
