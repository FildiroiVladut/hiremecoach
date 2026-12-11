import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { benchmarkFrom, benchmarkLine, quantile, titleRole, type SalaryAd } from "./benchmark";
import { parseJob } from "./parse";
import { loadEsco } from "./esco";
import { NET_OF_BRUT_RO, normSalary } from "./salary";

const NOW = new Date("2026-12-11T10:00:00Z");
const day = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
/** A head-chef ad paying `lei` net a month (EUR inside, 1 leu = 0.2 €). */
const ad = (lei: number, city: string | null, title = "Bucătar Șef - Restaurant Italian", at = day(3), ro = true): SalaryAd => ({
  title,
  city,
  ro,
  at,
  norm: normSalary({ min: lei, max: lei, currency: "RON", period: "month", net: true }, ro)!,
});

describe("D3: normalising an ad's salary", () => {
  it("RO brut → net, flagged; unstated → net, assumed; per year and per hour → per month", () => {
    const brut = normSalary({ min: 10000, max: 10000, currency: "RON", period: "month", net: false }, true)!;
    expect(brut).toMatchObject({ basis: "net", converted: true, assumed: false, min: Math.round(10000 * 0.2 * NET_OF_BRUT_RO) });
    expect(normSalary({ min: 6000, currency: "RON", period: "month" }, true)).toMatchObject({ basis: "net", assumed: true, converted: false, min: 1200, max: 1200 });
    expect(normSalary({ min: 24000, max: 36000, currency: "EUR", period: "year", net: false }, false)).toMatchObject({ min: 2000, max: 3000, basis: "brut", converted: false });
    expect(normSalary({ min: 25, currency: "RON", period: "hour" }, true)?.min).toBe(840);
    // Misread numbers are no salary.
    expect(normSalary({ min: 120, currency: "RON", period: "month" }, true)).toBeNull();
  });
  it("parseJob stores salaryNorm, and reads the source's own salary field", () => {
    const p = parseJob({ title: "Bucătar șef", text: "Restaurant în București caută bucătar șef.", location: "București", salaryText: "8000 - 9000 lei brut" }, PACKS, loadEsco());
    expect(p.salaryNorm).toMatchObject({ converted: true, basis: "net", min: Math.round(8000 * 0.2 * NET_OF_BRUT_RO) });
  });
});

describe("D3: benchmark", () => {
  it("an ad title names its role by the longest match", () => {
    expect(titleRole("Bucatar Sef - Restaurant Italian Sector 1", PACKS)).toBe("hospitality/head-chef");
    expect(titleRole("Sous Chef pentru hotel 5*", PACKS)).toBe("hospitality/sous-chef");
    expect(titleRole("Contabil", PACKS)).toBeNull();
  });
  it("≥ 5 ads in the city → the city's median and quartiles", () => {
    const ads = [5000, 6000, 7000, 8000, 9000].map((l) => ad(l, "București"));
    const b = benchmarkFrom(ads, "Head Chef", "București", PACKS, NOW)!;
    expect(b).toMatchObject({ scope: "city", place: "București", n: 5 });
    expect(benchmarkLine(b, "Head Chef", "RON")).toBe("Head Chef · București · median 7.000 lei net · 6.000–8.000 (25–75%) · din 5 anunțuri");
  });
  it("< 5 in the city but ≥ 5 in Romania → România; other roles, old ads and ads abroad do not count", () => {
    const ads = [
      ...[5000, 6000].map((l) => ad(l, "București")),
      ...[7000, 8000, 9000].map((l) => ad(l, "Cluj-Napoca")),
      ad(20000, "București", "Sous Chef"),
      ad(30000, "București", "Bucătar șef", day(120)),
      ad(40000, "Milano", "Head Chef", day(2), false),
    ];
    const b = benchmarkFrom(ads, "Head Chef", "București", PACKS, NOW)!;
    expect(b).toMatchObject({ scope: "ro", place: "România", n: 5 });
  });
  it("< 5 anywhere → the pack's starting range, by city size, labelled as such", () => {
    const few = [ad(6000, "București"), ad(7000, "Iași")];
    expect(benchmarkLine(benchmarkFrom(few, "Head Chef", "București", PACKS, NOW)!, "Head Chef", "RON")).toBe("Head Chef · București · 5.000–9.000 lei net · sursă: estimare inițială");
    expect(benchmarkFrom(few, "Head Chef", "Sibiu", PACKS, NOW)).toMatchObject({ scope: "seed", low: 800, high: 1400 });
    // No city in Romania: the range is Romania's.
    expect(benchmarkFrom([], "Head Chef", null, PACKS, NOW)).toMatchObject({ scope: "seed", place: "România" });
  });
  it("shown in the person's currency; a role no pack knows has no line", () => {
    const ads = [5000, 6000, 7000, 8000, 9000].map((l) => ad(l, "București"));
    expect(benchmarkLine(benchmarkFrom(ads, "Head Chef", "București", PACKS, NOW)!, "Head Chef", "EUR")).toContain("median 1.400 € net");
    expect(benchmarkFrom(ads, "Specialist automatizări RevOps", "București", PACKS, NOW)).toBeNull();
  });
  it("quartiles interpolate", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([10], 0.25)).toBe(10);
  });
});
