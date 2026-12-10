import { describe, expect, it } from "vitest";
import { exactPlaces, resolveLocation, searchPlaces } from "@/lib/geo/places";
import { placeLabel } from "@/lib/geo/types";
import { QuizAnswersSchema } from "./schema";
import { AboutShape, migrateAbout, monthlyEur, parseLanguages, parseSalary, readAbout } from "./about";

describe("place search (bundled GeoNames)", () => {
  it("ignores diacritics and shows the Romanian name", () => {
    expect(placeLabel(searchPlaces("Bucuresti")[0])).toBe("București, RO");
    expect(searchPlaces("chisinau")[0]).toMatchObject({ name: "Chișinău", countryCode: "MD", type: "city" });
    expect(searchPlaces("iasi").map((p) => p.type)).toEqual(expect.arrayContaining(["city", "region"]));
  });
  it("finds countries by their Romanian and English names", () => {
    expect(searchPlaces("Italia")[0]).toMatchObject({ type: "country", countryCode: "IT" });
    expect(searchPlaces("germany")[0]).toMatchObject({ type: "country", countryCode: "DE", name: "Germania" });
  });
  it("offers Remote and 'Oriunde în UE' as options", () => {
    expect(searchPlaces("").map((p) => p.type)).toEqual(["remote", "eu"]);
    expect(searchPlaces("remo")[0].type).toBe("remote");
  });
  it("finds big cities by their other names, and reads a posting's location", () => {
    expect(exactPlaces("Munich")[0]).toMatchObject({ countryCode: "DE", type: "city" });
    expect(resolveLocation("Berlin, Germany").map((p) => p.countryCode)).toEqual(["DE", "DE"]);
  });
});

describe("languages from free text", () => {
  it("reads a CV's languages line", () => {
    expect(parseLanguages("Romanian · Native, English · Fluent, Italian · A2, used daily in Italian kitchens")).toEqual([
      { code: "ro", level: "nativ" },
      { code: "en", level: "C1" },
      { code: "it", level: "A2" },
    ]);
  });
  it("reads Romanian wording", () => {
    expect(parseLanguages("Română (nativ), engleză (B2), rusă - mediu")).toEqual([
      { code: "ro", level: "nativ" },
      { code: "en", level: "B2" },
      { code: "ru", level: "B1" },
    ]);
  });
});

describe("salaries", () => {
  it("reads amounts, currencies and periods", () => {
    expect(parseSalary("1.800 € net")).toEqual({ amount: 1800, currency: "EUR", period: "luna" });
    expect(parseSalary("25 lei/oră")).toEqual({ amount: 25, currency: "RON", period: "ora" });
    expect(parseSalary("3000-4000 RON", "high")).toEqual({ amount: 4000, currency: "RON", period: "luna" });
    expect(parseSalary("£30k a year")).toEqual({ amount: 2500, currency: "GBP", period: "luna" });
    expect(parseSalary("2500")).toBeNull();
    expect(parseSalary("2500", "low", "EUR")?.currency).toBe("EUR");
  });
  it("compares in EUR per month", () => {
    expect(monthlyEur({ amount: 10, currency: "EUR", period: "ora" })).toBe(1680);
  });
});

describe("older answers", () => {
  const old = { location: "Chișinău sau remote", languages: "Română (nativ), engleză (B2)", workMode: "remote", resultsLanguage: "ro" };
  it("are converted on read: remote kept, free text kept only as a fallback", () => {
    const a = readAbout({ about: old, goals: { minSalary: "1.800 € net" } });
    expect(a.locations.map((p) => p.type)).toEqual(["remote"]);
    expect(a.legacyLocation).toBe("Chișinău sau remote");
    expect(a.languages).toEqual([{ code: "ro", level: "nativ" }, { code: "en", level: "B2" }]);
    expect(a.workModes).toEqual(["remote"]);
    expect(a.minSalary).toEqual({ amount: 1800, currency: "EUR", period: "luna" });
  });
  it("a current answer passes through unchanged", () => {
    const a = AboutShape.parse({});
    expect(migrateAbout(a)).toBe(a);
  });
  it("sending the quiz needs at least one place picked from the list", () => {
    const quiz = {
      about: AboutShape.parse({}),
      experiences: [{ id: "e1", kind: "job", role: "Bucătar", startYear: 2020, endYear: null, enjoyment: 3 }],
      skills: [],
      goals: { surpriseMe: true },
      cv: {},
    };
    expect(QuizAnswersSchema.safeParse(quiz).success).toBe(false);
    const withPlace = { ...quiz, about: { ...quiz.about, locations: [{ name: "Remote", countryCode: "", lat: null, lng: null, type: "remote" }] } };
    expect(QuizAnswersSchema.safeParse(withPlace).success).toBe(true);
  });
});
