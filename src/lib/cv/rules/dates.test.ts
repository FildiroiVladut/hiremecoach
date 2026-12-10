import { describe, expect, it } from "vitest";
import { findPeriod, findSinglePoint } from "./dates";

const NOW = new Date(2026, 11, 10);
const p = (s: string) => {
  const h = findPeriod(s, NOW);
  return h && [h.start, h.ongoing ? "now" : h.end];
};

describe("findPeriod", () => {
  it.each([
    ["2019 - 2021", ["2019-01", "2021-12"]],
    ["2019–2021", ["2019-01", "2021-12"]],
    ["03/2021 – 12/2024", ["2021-03", "2024-12"]],
    ["3/2021 - 5/2022", ["2021-03", "2022-05"]],
    ["03.2021 — 04.2023", ["2021-03", "2023-04"]],
    ["2021-03 to 2022-11", ["2021-03", "2022-11"]],
    ["Mar 2021 - Present", ["2021-03", "now"]],
    ["March 2021 – Current", ["2021-03", "now"]],
    ["mar. 2021 - iun. 2023", ["2021-03", "2023-06"]],
    ["martie 2021 până la iulie 2022", ["2021-03", "2022-07"]],
    ["ian 2020 - prezent", ["2020-01", "now"]],
    ["Ian. 2020 – În prezent", ["2020-01", "now"]],
    ["septembrie 2018 - Până în prezent", ["2018-09", "now"]],
    ["Noiembrie 2019 — decembrie 2020", ["2019-11", "2020-12"]],
    ["01/03/2021 – 30/06/2022", ["2021-03", "2022-06"]],
    ["2024 → acum", ["2024-01", "now"]],
    ["Aug 2020 – Ongoing", ["2020-08", "now"]],
  ])("%s", (text, expected) => {
    expect(p(text)).toEqual(expected);
  });

  it("ignores durations next to the period", () => {
    expect(p("March 2021 - Present (3 years 9 months)")).toEqual(["2021-03", "now"]);
    expect(p("2019 - 2021 (2 ani 3 luni)")).toEqual(["2019-01", "2021-12"]);
  });

  it("keeps the original text and marks year-only periods as less sure", () => {
    const h = findPeriod("Agent — Firma SRL | 2022 – 2024", NOW)!;
    expect(h.text).toBe("2022 – 2024");
    expect(h.confidence).toBe(0.7);
    expect(findPeriod("Mar 2021 - Present", NOW)!.confidence).toBe(0.95);
  });

  it("rejects impossible periods", () => {
    expect(p("2022 - 2019")).toBeNull(); // ends before it starts
    expect(p("2030 - prezent")).toBeNull(); // starts in the future
    expect(p("1960 - 1965")).toBeNull(); // before 1970
    expect(p("05/2027 - 06/2027")).toBeNull();
  });

  it("does not read a city or a number as a date", () => {
    expect(p("Bucharest 2025")).toBeNull();
    expect(p("Am crescut vânzările cu 38% în 2022")).toBeNull();
    expect(p("+40 721 000 000")).toBeNull();
  });
});

describe("findSinglePoint", () => {
  it("reads a year or a month at the end, after a duration", () => {
    expect(findSinglePoint("Universitatea X, 2018", NOW)?.start).toBe("2018-01");
    expect(findSinglePoint("Chef de Partie · Italy 2026 · 3 months", NOW)?.start).toBe("2026-01");
    expect(findSinglePoint("Curs HACCP, mai 2023", NOW)?.start).toBe("2023-05");
    expect(findSinglePoint("2031", NOW)).toBeNull();
  });
});
