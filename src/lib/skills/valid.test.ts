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
});
