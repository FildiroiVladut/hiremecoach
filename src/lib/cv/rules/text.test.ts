import { describe, expect, it } from "vitest";
import { sentences } from "./text";

describe("sentences (U6)", () => {
  it("does not cut after an abbreviation", () => {
    expect(sentences("Coordonez o echipă de 3 avocați pe dosare de litigii comerciale cu valoare de 2–40 mil. EUR. Counsel in 4 ICC arbitrations.", { clauses: true })).toEqual([
      "Coordonez o echipă de 3 avocați pe dosare de litigii comerciale cu valoare de 2–40 mil. EUR.",
      "Counsel in 4 ICC arbitrations.",
    ]);
    for (const a of ["mld.", "nr.", "dr.", "str.", "ex.", "etc.", "art.", "alin.", "lit.", "Sf.", "ing.", "prof.", "e.g.", "i.e.", "vs.", "M."]) {
      expect(sentences(`Un text cu ${a} Ceva după.`, { clauses: true }), a).toHaveLength(1);
    }
  });
  it("a bullet always starts a new sentence; clauses split on ';'", () => {
    expect(sentences("Unu • Doi; trei", { clauses: true })).toEqual(["Unu", "Doi;", "trei"]);
  });
});
