import { describe, expect, it } from "vitest";
import { formatTitle, readFreeText, textLanguage } from "./freetext";
import { laneFor } from "./lanes";

const NOW = new Date(2026, 11, 10);
const one = (text: string, lang: "ro" | "en" = "en") => readFreeText(text, { source: "t1", lang, now: NOW })[0];

describe("free text → blocks", () => {
  it("a sector without a company name, a year, and an English title", () => {
    const e = one("analist și operator CRM la o firmă de fotovoltaice, 2023");
    expect(e).toMatchObject({
      role: "CRM Analyst & Operator",
      roleSure: 0.85,
      organization: "",
      orgSure: 0,
      sector: "fotovoltaice",
      start: "2023-01",
      end: "2023-12",
      yearOnly: true,
      periodSure: 0.7,
      kind: "job",
    });
    expect(laneFor(e)).toBe("sales");
  });

  it("'din … până în …' with a lead-in, in Romanian", () => {
    const e = one("din 2021 până în 2023 am fost ospătar la Hilton", "ro");
    expect(e).toMatchObject({ role: "Ospătar", organization: "Hilton", orgSure: 0.8, start: "2021-01", end: "2023-12", ongoing: false });
    expect(laneFor(e)).toBe("hospitality");
    expect(one("din 2021 până în 2023 am fost ospătar la Hilton").role).toBe("Waiter");
  });

  it("a duration alone sets no dates and keeps the length", () => {
    const e = one("am lucrat 2 ani ca bucătar la Casa Veche, București", "ro");
    expect(e).toMatchObject({ role: "Bucătar", organization: "Casa Veche", location: "București", start: null, periodSure: 0, months: 24 });
  });

  it("between … and …, since …, several items and kinds", () => {
    const [a, b, c] = readFreeText("between Aug 2019 and Mar 2020 web developer at Nion; din 2024 voluntar la Crucea Roșie\nfreelance designer, 2022", { source: "t2", lang: "en", now: NOW });
    expect(a).toMatchObject({ role: "Web Developer", organization: "Nion", start: "2019-08", end: "2020-03", yearOnly: false });
    expect(b).toMatchObject({ kind: "voluntariat", organization: "Crucea Roșie", start: "2024-01", ongoing: true, id: "t2:1" });
    expect(c).toMatchObject({ kind: "freelance", start: "2022-01" });
  });

  it("titles and languages", () => {
    expect(formatTitle("operator CRM", "en")).toBe("CRM Operator");
    expect(formatTitle("Sous Chef", "en")).toBe("Sous Chef");
    expect(formatTitle("analist și operator CRM", "ro")).toBe("Analist & operator CRM");
    expect(textLanguage("Led the kitchen and built the menu with the team")).toBe("en");
    expect(textLanguage("Am condus bucătăria și am făcut meniul cu echipa")).toBe("ro");
  });
});

describe("a company named in the sentence", () => {
  it("'o firmă ce se numește X', with the title before ' - la'", () => {
    expect(one("Analist - la o firma ce se numeste Soare energy, 2022-2024")).toMatchObject({
      role: "Analyst",
      organization: "Soare Energy",
      orgSure: 0.85,
      sector: "",
      start: "2022-01",
      end: "2024-12",
    });
    expect(one("am fost contabil la o firmă care se numea alfa consult din 2019 până în 2021", "ro")).toMatchObject({ role: "Contabil", organization: "Alfa Consult", start: "2019-01" });
  });
  it("'numită / called / named X'", () => {
    expect(one("operator CRM la o companie numită Verde Solar, 2023", "ro")).toMatchObject({ organization: "Verde Solar", orgSure: 0.85 });
    expect(one("sales analyst at a company called blue harbor - 2021")).toMatchObject({ role: "Sales Analyst", organization: "Blue Harbor" });
  });
  it("'compania X' only when X is written with a capital", () => {
    expect(one("analist la compania Soare Energy, 2023", "ro")).toMatchObject({ organization: "Soare Energy", orgSure: 0.85 });
    expect(one("ospătar la compania mea, 2023", "ro")).toMatchObject({ organization: "mea" });
  });
  it("'la X' still works, and the named phrase alone is never the title", () => {
    expect(one("ospătar la Hilton, 2019", "ro")).toMatchObject({ role: "Ospătar", organization: "Hilton", orgSure: 0.8 });
    expect(one("o firmă ce se numește Soare energy", "ro")).toMatchObject({ role: "", organization: "Soare Energy" });
  });
});
