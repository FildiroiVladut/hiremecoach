import { describe, expect, it } from "vitest";
import { rankedScore, shownScore, titleFit } from "./titleFit";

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
    expect(shownScore(70, "Bucătar", ["bucătar șef", "head chef"]).score).toBe(70);
    expect(shownScore(70, "Anything", []).score).toBe(70);
  });
  it("nothing in common is 0", () => {
    expect(titleFit("Bucătar", IT)).toBe(0);
  });
});
