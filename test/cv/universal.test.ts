import { describe, expect, it } from "vitest";
import { analyse, draftOf } from "./pipeline";

/**
 * Round 5: any CV, any profession. Each fixture goes through the whole no-AI
 * pipeline; the assertions grow task by task (U, E, P chapters).
 * `it.fails` marks a check that is still red: it flips to `it` when fixed.
 */
const NON_HOSPITALITY = [
  "avocat-ilinca.pdf",
  "avocat-ilinca-docx.docx",
  "inginer-constructii.txt",
  "asistenta-medicala.txt",
  "cv-test-hr-corina-vasilescu-moraru.pdf",
  "cv-test-mecanic-sorin-tanase.pdf",
  "cv-test-pilot-radu-ilies.pdf",
];
/** Still red: fixed by E6 / P0. */
const RED = new Set(NON_HOSPITALITY);
const HORECA = /bucăt|bucatar|\bchef\b|horeca|restaurant|food cost|hospitality|gătit/i;

describe("no HoReCa leaks for CVs outside hospitality", () => {
  for (const f of NON_HOSPITALITY) {
    (RED.has(f) ? it.fails : it)(`${f}: nothing from hospitality in directions, skills or lanes`, async () => {
      const r = analyse(await draftOf([f]));
      const shown = JSON.stringify({ d: r.profile.directions, s: r.profile.skills, l: r.results.lanes, roles: r.results.roles });
      expect(shown).not.toMatch(HORECA);
    });
  }
});

describe("the reader (chapter U)", () => {
  it("U6: the Senior Associate result keeps '2–40 mil. EUR'", async () => {
    const { parseDocument } = await import("@/lib/cv/rules");
    const { readFixture, NOW } = await import("./pipeline");
    const cv = parseDocument(await readFixture("avocat-ilinca.pdf"), {}, NOW);
    expect(cv.entries[0].result).toBe("Coordonez o echipă de 3 avocați pe dosare de litigii comerciale cu valoare de 2–40 mil. EUR");
  });
});
