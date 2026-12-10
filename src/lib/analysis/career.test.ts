import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { emptyDraft, toAnswers } from "@/app/quiz/draft";
import { applyCvImport } from "@/app/quiz/master";
import { parseCvText, parseDocument, toCvImport, type ParsedCv } from "@/lib/cv/rules";
import { readPdf } from "@/lib/cv/rules/reader";
import { QuizAnswersSchema } from "@/lib/quiz/schema";
import { buildProfile } from "./build";
import { readCareer } from "./career";
import { demoAnalysis } from "./demo";

/**
 * A Head Chef with 9 years, four Head Chef roles and MICHELIN placements must
 * come out as a chef: before this, the demo analysis ranked Customer Success
 * first and rated every kitchen skill 2/10. The committed CV is anonymised;
 * the real one, when present in the git-ignored private folder, runs too.
 */

const NOW = new Date(2026, 11, 10);
const YEAR = 2026;
const FIXTURES = join(process.cwd(), "test/fixtures/cv");

const KITCHEN_SKILLS = [
  "Fresh pasta & Italian",
  "Mediterranean fish & seafood",
  "Fine dining & tasting menus",
  "Menu development",
  "Kitchen leadership",
  "Hiring & training",
  "Supplier & stock control",
  "Waste control & cross-utilisation",
];

function quizFrom(cv: ParsedCv) {
  const draft = applyCvImport({ ...emptyDraft(), about: { ...emptyDraft().about, locations: [{ name: "București", countryCode: "RO", lat: 44.432, lng: 26.106, type: "city" }] } }, toCvImport(cv, NOW), "replace", null);
  return QuizAnswersSchema.parse(toAnswers(draft));
}

function checkChef(name: string, load: () => Promise<ParsedCv>) {
  describe(name, () => {
    it("reads a chef's career, ranks chef roles first and proves kitchen skills", async () => {
      const quiz = quizFrom(await load());
      const career = readCareer(quiz.experiences, YEAR);
      expect(career.family?.id).toBe("culinary");
      // The grouped "Earlier career" entry is read as its 3 jobs (10 in all, 11 when the Italian placements split too).
      expect(career.jobs).toBeGreaterThanOrEqual(10);
      expect(career.groupedRoles).toBe(0);

      const profile = buildProfile(quiz, demoAnalysis(quiz, YEAR), YEAR);
      const top3 = profile.directions.slice(0, 3).map((d) => d.role);
      for (const role of top3) expect(role).toMatch(/chef|f&b|culinary/i);
      expect(profile.directions.map((d) => d.role)).not.toContain("Sous-chef");
      expect(profile.directions.map((d) => d.role)).not.toContain("Customer Success Manager");

      for (const skill of KITCHEN_SKILLS) {
        const s = profile.skills.find((x) => x.name === skill);
        expect(s, skill).toBeDefined();
        // 6 at least: one year of waste control four years ago is a 6 by the grid, not a 7 bought by the Head Chef title.
        expect(s!.level, skill).toBeGreaterThanOrEqual(6);
      }
      // A soft skill never ranks above the trade's own skills.
      const first = profile.skills[0];
      expect(first.name).not.toMatch(/clien|organiz|comunic/i);
      expect(profile.summary).toMatch(/1\d joburi/);
    });
  });
}

checkChef("anonymised Head Chef CV", async () =>
  parseCvText(readFileSync(join(FIXTURES, "chef-anon.txt"), "utf8"), {}, NOW),
);

const privatePdf = join(FIXTURES, "private/two-column.pdf");
if (existsSync(privatePdf)) {
  checkChef("the real two-column CV (private, local only)", async () =>
    parseDocument(await readPdf(new Uint8Array(readFileSync(privatePdf))), {}, NOW),
  );
}

describe("career ladder", () => {
  it("a grouped entry splits its years across its roles", () => {
    const exp = (id: string, role: string, startYear: number, endYear: number | null) => ({
      id, kind: "job" as const, role, organization: "", startYear, endYear, description: "", result: "", enjoyment: 3,
    });
    const c = readCareer([exp("e1", "Chef de Partie · Cook · Line Cook", 2017, 2020), exp("e2", "Sous Chef", 2020, null)], YEAR);
    expect(c.highestTitle).toBe("Sous Chef");
    expect(c.jobs).toBe(1);
    expect(c.groupedRoles).toBe(3);
  });
});
