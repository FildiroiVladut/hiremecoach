import { describe, expect, it } from "vitest";
import { rankedScore, shownScore, titleFit, titleHalves } from "./titleFit";

const IT = ["Manager de proiect IT", "IT Project Manager", "Project Manager", "Analist de afaceri IT", "Business Analyst", "Administrator de sistem IT", "Web Developer", "Sales Engineer"];

describe("titleFit", () => {
  it("the searched role ranks above engineering ads that share tech words", () => {
    const score = (title: string, match: number) => rankedScore(match, titleFit(title, IT));
    const relevant = ["IT Project Manager", "Project Manager (Automotive)", "Senior Business Analyst", "Project Manager Officer"].map((t) => score(t, 20));
    const unrelated = ["Lead Embedded Software Engineer", "Senior Frontend Software Engineer (Angular) with German", "Full Stack Developer Senior- Backend Focus", "Senior Data Engineer (Snowflake & AWS)"].map((t) => score(t, 54));
    expect(Math.min(...relevant)).toBeGreaterThan(Math.max(...unrelated));
    expect(Math.min(...relevant)).toBeGreaterThanOrEqual(50);
  });
  it("Romanian and English titles meet", () => {
    expect(titleFit("Manager proiect IT", ["IT Project Manager"])).toBe(100);
    expect(titleFit("Business Analyst", ["Analist de afaceri IT"])).toBeGreaterThanOrEqual(75);
  });
  it("shown score: the searched role leaves the drawer, an unrelated one goes there", () => {
    expect(shownScore(33, "IT Project Manager", IT).score).toBeGreaterThanOrEqual(50);
    expect(shownScore(54, "Senior Data Scientist", IT).score).toBeLessThan(50);
    expect(shownScore(54, "Lead Embedded Software Engineer", IT).score).toBeLessThan(shownScore(33, "Project Manager (Automotive)", IT).score);
    expect(shownScore(70, "Bucătar", ["bucătar șef", "head chef"]).score).toBeGreaterThanOrEqual(70);
    expect(shownScore(70, "Anything", []).score).toBe(70);
  });
  it("nothing in common is 0", () => {
    expect(titleFit("Bucătar", IT)).toBe(0);
  });
});

/**
 * Retest of 12.12 on the preview, with the profile saved before the new analysis:
 * Plan A/B names as ESCO wrote them, the person's own titles, and the match scores the board showed.
 */
describe("board of 12.12 (IT profile, old analysis)", () => {
  const targets = [
    "Manager de proiect în domeniul TIC", "Dezvoltator web", "Administrator de sistem în domeniul TIC", "Account Manager", "Sales Engineer",
    "manager de proiect", "project manager", "web developer", "system administrator",
    ...titleHalves(["Analyst & System Administrator", "IT Project Manager", "Web Developer & Event Organiser"]),
  ];
  const s = (t: string, m: number) => shownScore(m, t, targets).score;
  const deck = [
    ["Project Manager Officer", 13], ["Purchasing Project Manager", 20], ["IT Project Manager", 33], ["Project Manager (Automotive)", 33],
    ["Senior Business Analyst (Payments/Insurance)", 14], ["Business Analyst in Controlling Area", 5],
  ] as const;
  const drawer = [
    ["Lead Embedded Software Engineer", 54], ["Senior Frontend Software Engineer (Angular) with German", 50], ["Full Stack Developer Senior- Backend Focus", 50],
    ["Senior Java Software Engineer", 50], ["Cloud Engineer Senior", 46], ["Senior Product Manager (Enterprise)", 24], ["Technical Product Owner with German", 42], ["DevOps Team Leader", 19],
  ] as const;
  for (const [t, m] of deck) it(`in the deck: ${t}`, () => expect(s(t, m)).toBeGreaterThanOrEqual(50));
  for (const [t, m] of drawer) it(`in the drawer: ${t}`, () => expect(s(t, m)).toBeLessThan(50));
  it("every deck ad above every drawer ad", () => {
    expect(Math.min(...deck.map(([t, m]) => s(t, m)))).toBeGreaterThan(Math.max(...drawer.map(([t, m]) => s(t, m))));
  });
});
