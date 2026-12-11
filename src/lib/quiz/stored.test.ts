import { describe, expect, it } from "vitest";
import { readStoredQuiz } from "./schema";
import { buildResults, type ResultsInput } from "@/lib/results";

/** A profile saved by an early version: about as one string, salary in goals, no domains, experiences without kind or enjoyment, a domain id that no longer exists. */
const OLD = {
  domains: ["horeca-vechi"],
  about: "Chișinău sau remote, română nativ, engleză B2",
  experiences: [
    { id: "e1", role: "Head Chef", organization: "Barko", startYear: 2021, endYear: null, description: "Brigadă de 12" },
    { role: "Sous Chef", startYear: "2019", endYear: 2021 },
    { id: "e3", kind: "job", role: "", startYear: 2018, endYear: 2019, enjoyment: 9 },
  ],
  skills: [{ name: "Kitchen leadership", years: "5" }, { name: "" }, "Negociere"],
  goals: { mainGoal: "Head Chef", minSalary: "1800 EUR", surpriseMe: "da", targetRoles: [{ roleId: "head-chef", tier: "A" }] },
  cv: { text: "CV vechi" },
};

describe("a saved profile of any age reads in today's shape (no page may crash on a missing field)", () => {
  it("repairs what it can, drops what it can't, and needs no place picked", () => {
    const q = readStoredQuiz(OLD);
    expect(q.domains).toEqual([]);
    expect(q.about.locations).toEqual(expect.any(Array));
    expect(q.experiences.map((e) => [e.id, e.role, e.kind, e.enjoyment])).toEqual([["e1", "Head Chef", "altceva", null]]);
    expect(q.skills).toEqual([{ name: "Kitchen leadership", years: 5, selfRating: null }]);
    expect(q.goals).toMatchObject({ mainGoal: "Head Chef", dealBreakers: "", surpriseMe: false });
    expect(q.goals.targetRoles).toEqual([{ roleId: "head-chef", tier: "A" }]);
    expect(readStoredQuiz({ ...OLD, goals: { targetRoles: [1, 2, 3] } }).goals.targetRoles).toBeUndefined();
    expect(q.cv).toEqual({ text: "CV vechi", pdfName: null });
    expect(readStoredQuiz(null).experiences).toEqual([]);
  });

  it("the profile page builds from it without throwing", () => {
    const input = {
      profile: { version: 1, createdAt: new Date(2026, 0, 1), analyzedBy: "demo", quizAnswers: readStoredQuiz(OLD) },
      skills: [],
      directions: [{ id: 1, role: "Head Chef", domain: "HoReCa", seniority: "senior", fit: 80, interest: null, estimatedInterest: 3, unexpected: false, why: "w", missing: "m", confirmed: false, explore: false, fitParts: { coverage: 80, coveragePct: 80, motivation: 50, market: 66, seniority: 100 }, requiredSkills: [] }],
    } as unknown as ResultsInput;
    expect(() => buildResults(input, new Date(2026, 11, 11))).not.toThrow();
  });
});
