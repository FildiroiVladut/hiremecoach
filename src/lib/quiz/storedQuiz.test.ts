import { describe, expect, it } from "vitest";
import { readStoredQuiz } from "./schema";

// A profile saved on 9.12, before the Dial and the structured "Despre tine".
const old = {
  about: { location: "Cluj-Napoca", languages: "engleză B2", workMode: "hybrid" },
  experiences: [{ id: "e1", title: "Sales Engineer", org: "Acme", start: "2020-01", end: "2023-06", description: "Am vândut", kind: "job" }],
  skills: [{ name: "Vânzări B2B", years: 3, selfRating: 4 }],
  goals: { mainGoal: "", interests: "", timeframe: "", energizers: "", drainers: "", dealBreakers: "", surpriseMe: false, minSalary: "6000 RON" },
  cv: { text: "CV", pdfName: null },
};

describe("readStoredQuiz", () => {
  it("reads a profile from before the Dial without throwing", () => {
    const q = readStoredQuiz(old);
    expect(q.domains).toEqual([]);
    expect(Array.isArray(q.about.locations)).toBe(true);
    expect(q.about.legacyLocation).toBe("Cluj-Napoca");
    expect(q.cv).toEqual({ text: "CV", pdfName: null });
  });

  it("fills what readers rely on even when old answers don't fit the shape", () => {
    const q = readStoredQuiz({ about: "?", experiences: "x", goals: null });
    expect(q.domains).toEqual([]);
    expect(q.about.locations).toEqual([]);
    expect(q.experiences).toEqual([]);
    expect(q.goals.surpriseMe).toBe(false);
  });

  it("keeps a current profile as it is", () => {
    const q = readStoredQuiz({ ...old, domains: ["software"], about: { locations: [{ name: "Remote", countryCode: "", lat: null, lng: null, type: "remote" }] } });
    expect(q.domains).toEqual(["software"]);
    expect(q.about.locations[0].type).toBe("remote");
  });
});
