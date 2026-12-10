import { describe, expect, it } from "vitest";
import { cleanSkills, skillProblem } from "./valid";

describe("skill names", () => {
  it("keeps real skills, acronyms and symbols", () => {
    for (const n of ["Fresh pasta & Italian", "SQL", "HACCP", "UI/UX", "C++", "3D modelling", "Banqueting & large events", "Allergens, special diets & wellness", "Excel / Google Sheets", "Negociere"])
      expect([n, skillProblem(n)]).toEqual([n, null]);
  });
  it("drops what a sidebar leaves behind", () => {
    expect(skillProblem("000+ guests")).toBe("number");
    expect(skillProblem("50–60 covers")).toBe("number");
    expect(skillProblem("Bucharest")).toBe("place");
    expect(skillProblem("Râmnicu Vâlcea")).toBe("place");
    expect(skillProblem("Milano, Italia")).toBe("place");
    expect(skillProblem("RANGE OF EXPERIENCE")).toBe("heading");
    expect(skillProblem("Range of experience")).toBe("heading");
    expect(skillProblem("Skills")).toBe("heading");
    expect(skillProblem("Wedding")).toBe("event");
    expect(skillProblem("MICHELIN Guide")).toBe("award");
    expect(skillProblem("Gault&Millau")).toBe("award");
    expect(skillProblem("chef@example.com")).toBe("contact");
  });
  it("cleans a list and keeps each name once", () => {
    const list = ["Menu development", "menu  development", "Wedding", "Bucharest", "Kitchen leadership"].map((name) => ({ name }));
    expect(cleanSkills(list).map((s) => s.name)).toEqual(["Menu development", "Kitchen leadership"]);
  });
  it("regression: fragments an older reader saved (owner's draft, 2026-12-10)", () => {
    const seen = ["a weekend", "cities", "by referral", "high-end night clubs", "Breakfast & brunch to party menus in", "Catering team serving 2", "Menus and team training in other", "Small private events to a 600-guest"];
    for (const n of seen) expect([n, skillProblem(n)]).not.toEqual([n, null]);
    // Still skills: "and" inside, a place-like word inside, an acronym at the end.
    for (const n of ["Hiring & training", "Team leadership & training", "Hotel operations", "Food cost in Excel", "Wine pairing", "Allergens, special diets & wellness"])
      expect([n, skillProblem(n)]).toEqual([n, null]);
  });
});
