import { describe, expect, it } from "vitest";
import { measure } from "./measure";

/**
 * SPEC D2: `npm run etalon` prints, for each etalon CV, how many of the first
 * 10 jobs the person would apply to, and why the good ones that did not make
 * it were left out. Vladut's CV is private (test/fixtures/cv/private): without
 * it, his line is skipped.
 */
describe("etalon", () => {
  it("measures the deck against the person's verdicts", async () => {
    const results = await measure();
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      const why: Record<string, number> = {};
      for (const m of r.goodMissed) why[m.why.replace(/\d+/g, "N")] = (why[m.why.replace(/\d+/g, "N")] ?? 0) + 1;
      console.log(`${r.id}: ${r.goodInTop10}/10 „aș aplica” în primele 10 (${r.shown} în față, ${r.good} bune în total) · ratate: ${JSON.stringify(why)}`);
    }
  }, 120_000);
});
