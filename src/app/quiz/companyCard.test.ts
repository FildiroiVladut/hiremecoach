import { describe, expect, it } from "vitest";
import { asksCompany, openCompany, typeCompany } from "./companyCard";

describe("E1: the company card asks only about a name it was given", () => {
  it("typing a name letter by letter never turns into a question", () => {
    let c = openCompany("");
    for (const ch of "Shanti") {
      c = typeCompany(c, c.organization + ch);
      expect(asksCompany(c)).toBe(false);
    }
  });
  it("a name from the CV is asked once, as 'Barko?'", () => {
    expect(asksCompany(openCompany("Barko"))).toBe(true);
    expect(asksCompany(openCompany("  "))).toBe(false);
  });
});
