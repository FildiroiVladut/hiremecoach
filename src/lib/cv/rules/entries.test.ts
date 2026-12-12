import { describe, expect, it } from "vitest";
import { classifyHeader, kindFor, secondedFrom } from "./entries";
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
    // One block per role, newest first, sharing the group's years until the person confirms a split.
    const split = cv.entries.slice(1);
    expect(split.map((e) => [e.title.value, e.organization.value])).toEqual([
      ["Chef de Partie", "Kaiamo"],
      ["Cook", "Koketerie"],
      ["Line Cook", "Hard Rock Cafe"],
    ]);
    expect(split.every((e) => e.start === "2017-01" && e.period.confidence <= 0.5)).toBe(true);
    expect(split.map((e) => e.guess && [e.guess.start, e.guess.end])).toEqual([
      ["2019", "2020"],
      ["2018", "2019"],
      ["2017", "2018"],
    ]);
    expect(split[0].recognitions).toEqual(["50 Best Discovery", "JRE"]);
    expect(split[2].result).toBe("200+ covers a night");
  });

  it("splits placements into stages, one per kitchen", () => {
    const cv = parseCvText(
      "Experience\nChef de Partie · Fine-dining placements, Italy 2026\nLa Ripa, Puglia MICHELIN · Gambero Rosso · ’Nni Lausta, Sicily MICHELIN Guide\nRan the secondi station at La Ripa. Rotated through pasta at ’Nni Lausta.",
      {},
      new Date(2026, 11, 1),
    );
    expect(cv.entries.map((e) => [e.kind.value, e.organization.value, e.location.value])).toEqual([
      ["stagiu", "La Ripa", "Puglia"],
      ["stagiu", "’Nni Lausta", "Sicily"],
    ]);
    expect(cv.entries[0].summary.value).toBe("Ran the secondi station at La Ripa.");
  });
});

describe("headers from a two-career CV", () => {
  const head = (t: string) => {
    const h = classifyHeader([{ text: t, bold: false }], "experience", {});
    return [h.title.value, h.organization.value, h.location.value];
  };
  it("keeps 'La' in a name, a club's full name, and a description after a dash", () => {
    expect(head("Chef de Partie · La Ripa, Vieste, Puglia")).toEqual(["Chef de Partie", "La Ripa", "Vieste, Puglia"]);
    expect(head("Head Chef · Sunday Morning, Stejarii Country Club, Bucharest")).toEqual(["Head Chef", "Sunday Morning, Stejarii Country Club", "Bucharest"]);
    expect(head("Executive & Head Chef · Shanti – South East Asian Kitchen, Bucharest")).toEqual(["Executive & Head Chef", "Shanti – South East Asian Kitchen", "Bucharest"]);
    expect(head("Bucătar la Grano")).toEqual(["Bucătar", "Grano", ""]);
  });
  it("reads a year that opens the line", () => {
    const cv = parseCvText("Experience\n2026 Chef de Partie · La Ripa, Vieste, Puglia\nSecondi station.\n2025 – 2026 Sous Chef · Grano, Bucharest\nRan the pass.", {}, new Date(2026, 11, 1));
    expect(cv.entries.map((e) => e.organization.value)).toEqual(["La Ripa", "Grano"]);
  });
});

describe("recognitions", () => {
  it("rebuilds spaced-out capitals and keeps them out of the description", async () => {
    const { unspace } = await import("./recognitions");
    expect(unspace("G A M B E R O R O S S O J R E – J E U N E S R E S TAU R AT E U R S")).toBe("Gambero Rosso · JRE – Jeunes Restaurateurs");
    expect(unspace("5 0 B E S T D I S C OV E RY G AU LT & M I L L AU · 3 TO Q U E S")).toBe("50 Best Discovery · Gault&Millau · 3 Toques");
    expect(unspace("A normal line of text that has words")).toBe("A normal line of text that has words");
    const cv = parseCvText("Experience\nChef de Partie · Kaiamo 2019 – 2020\nMICHELIN Guide · JRE\nStarted on the vegetable station.", {}, new Date(2026, 0, 1));
    expect(cv.entries[0].recognitions).toEqual(["MICHELIN Guide", "JRE"]);
    expect(cv.entries[0].summary.value).not.toMatch(/MICHELIN/);
  });
});

describe("round 5: kinds from the title line (U4)", () => {
  it.each([
    ["Senior Associate — Dumitrescu, Vlad & Asociații SCA, București", "job"],
    ["Avocat stagiar — Dumitrescu, Vlad & Asociații SCA, București", "stagiu"],
    ["Vacation scheme, Ashby Marlowe LLP, London", "stagiu"],
    ["Volunteer adviser, University of Bristol Law Clinic", "voluntariat"],
    ["Traducător freelance EN/RO/RU", "freelance"],
    ["Practica de vara, Hidroconstructia SA", "stagiu"],
    ["Erasmus internship, Bouygues Construction, Lyon", "stagiu"],
    ["Stagiu clinic: Spitalul de Pediatrie Iași", "stagiu"],
    ["Medic rezident — Spitalul Județean Cluj", "job"],
    ["Auditor intern — Banca X SA", "job"],
    ["Intern — Banca X SA", "stagiu"],
  ])("%s → %s", (line, kind) => {
    expect(kindFor("experience", line).value).toBe(kind);
  });

  it("reads the firm that sent a secondment", () => {
    expect(secondedFrom("Six months sitting with the in-house legal team, sent over by Dumitrescu, Vlad & Asociații under a client arrangement.")).toBe("Dumitrescu, Vlad & Asociații");
    expect(secondedFrom("Detașat de la Construct Nord SA pe șantierul din Lyon.")).toBe("Construct Nord SA");
    expect(secondedFrom("Training intern pentru avocații stagiari")).toBeUndefined();
  });
});
