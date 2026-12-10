import { describe, expect, it } from "vitest";
import { extractFacts, metricOf, strongestFact, unionFacts } from "./facts";

const kinds = (t: string) => extractFacts(t, "s").map((f) => [f.kind, f.value]);

describe("extractFacts", () => {
  it("reads the four kitchen facts, RO and EN", () => {
    expect(kinds("Am condus o brigadă de 15 persoane.")).toEqual([["people", 15]]);
    expect(kinds("Service of 100+ covers a day.")).toEqual([["volume", 100]]);
    expect(kinds("Nunți de 600 de invitați.")).toEqual([["volume", 600]]);
    expect(kinds("Held a 4.8 rating on Google.")).toEqual([["rating", 4.8]]);
  });
  it("reads money, percent, counts, time and number grammar", () => {
    expect(kinds("Buget 50k € pe an")).toEqual([["money", 50]]);
    expect(kinds("+18% vânzări")).toEqual([["percent", 18]]);
    expect(kinds("3 restaurante deschise")).toEqual([["count", 3]]);
    expect(kinds("Timp de livrare redus cu 20 min")).toEqual([["time", 20]]);
    expect(kinds("1.200 de clienți, 1,200 guests, 1 200 portii")).toEqual([["volume", 1200], ["volume", 1200], ["volume", 1200]]);
    expect(kinds("peste 100 de covers și ~400 de comenzi")).toEqual([["volume", 100], ["volume", 400]]);
    expect(kinds("Led a 15-person multicultural brigade; a team of 6.")).toEqual([["people", 15], ["people", 6]]);
    expect(kinds("hired and trained 15 staff and held 4.8+ ratings")).toEqual([["people", 15], ["rating", 4.8]]);
  });
  it("never reads dates, periods or durations", () => {
    expect(kinds("2019–2021 la Barko, 03/2020 - prezent, 3 years, 6 luni, a 20-year-established restaurant")).toEqual([]);
    expect(kinds("zeci de evenimente")).toEqual([]);
  });
  it("union keeps one per kind and value, the longer sentence; the strongest is people", () => {
    const a = extractFacts("Brigadă de 15 persoane. Rating 4.8 pe Google.", "cv1");
    const b = extractFacts("Am condus o brigadă de 15 persoane la Barko. 100+ covers pe zi. Nunți de 600 de invitați.", "cv2");
    const u = unionFacts([a, b]);
    expect(u.map((f) => [f.kind, f.value]).sort()).toEqual([["people", 15], ["rating", 4.8], ["volume", 100], ["volume", 600]].sort());
    expect(u.find((f) => f.kind === "people")!.from).toBe("cv2");
    expect(metricOf(strongestFact(u)!)).toBe("15 persoane");
  });
});
