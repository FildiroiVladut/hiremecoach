import { describe, expect, it } from "vitest";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { exampleDraft, toAnswers } from "@/app/quiz/draft";
import { QuizAnswersSchema } from "@/lib/quiz/schema";
import { buildProfile } from "./build";
import { demoAnalysis } from "./demo";
import { AnalysisSchema, type Analysis } from "./schema";

const quiz = QuizAnswersSchema.parse(toAnswers(exampleDraft()));

describe("structured output schema", () => {
  it("converts to a JSON schema the API accepts (objects closed, all fields required)", () => {
    const format = betaZodOutputFormat(AnalysisSchema);
    const json = JSON.stringify(format);
    expect(json).toContain('"additionalProperties":false');
    // Numeric ranges live in descriptions, not in minimum/maximum.
    expect(json).not.toMatch(/"(minimum|maximum)"/);
  });
});

describe("quiz → analysis → profile", () => {
  const profile = buildProfile(quiz, demoAnalysis(quiz, 2026), 2026);

  it("the example quiz is valid", () => {
    expect(quiz.experiences).toHaveLength(3);
  });

  it("levels follow the grid, not the self-rating", () => {
    const design = profile.skills.find((s) => s.name === "Design UI")!;
    expect(design.level).toBeLessThanOrEqual(2); // only a course
    expect(design.calibration).toBe("supraevaluat"); // said 4/5
    const sales = profile.skills.find((s) => s.name === "Vânzări B2B")!;
    expect(sales.level).toBe(8); // 2+ paid years with a number, not led
  });

  it("flags skills the person did not list", () => {
    expect(profile.skills.find((s) => s.name === "Automatizare procese")?.inferred).toBe(true);
  });

  it("sorts directions by fit and keeps at most 8", () => {
    expect(profile.directions.length).toBeLessThanOrEqual(8);
    const fits = profile.directions.map((d) => d.fit);
    expect(fits).toEqual([...fits].sort((a, b) => b - a));
  });

  it("a role in the person's own domain is not 'unexpected'", () => {
    expect(profile.directions.find((d) => d.role === "Sales Engineer")?.unexpected).toBe(false);
  });

  it("drops a role that breaks a limit (hard filter)", () => {
    const ai: Analysis = demoAnalysis(quiz);
    ai.directions[0] = { ...ai.directions[0], violatesLimits: true };
    const roles = buildProfile(quiz, ai, 2026).directions.map((d) => d.role);
    expect(roles).not.toContain(ai.directions[0].role);
  });

  it("ignores evidence ids the AI made up", () => {
    const ai: Analysis = demoAnalysis(quiz);
    ai.skills[0] = { ...ai.skills[0], evidenceExperienceIds: ["e99"], proposedLevel: 10 };
    const skill = buildProfile(quiz, ai, 2026).skills.find((s) => s.name === ai.skills[0].name)!;
    expect(skill.experienceKeys).toEqual([]);
    expect(skill.level).toBeLessThanOrEqual(2);
  });
});

describe("demo analysis reads Romanian text", () => {
  it("matches words with diacritics (vânzări → Vânzări B2B)", () => {
    const profile = buildProfile(quiz, demoAnalysis(quiz, 2026), 2026);
    expect(profile.skills.find((s) => s.name === "Vânzări B2B")?.experienceKeys.length).toBeGreaterThan(0);
  });

  it("a soft skill mentioned in one experience only is not proven", () => {
    const profile = buildProfile(quiz, demoAnalysis(quiz, 2026), 2026);
    expect(profile.skills.find((s) => s.name === "Relații cu clienții")).toBeUndefined();
  });

  it("roles of a trade the person neither works in nor picked stay out", () => {
    const roles = buildProfile(quiz, demoAnalysis(quiz, 2026), 2026).directions.map((d) => d.role);
    expect(roles).not.toContain("Customer Success Manager"); // support isn't picked
    expect(roles).toContain("Sales Engineer");
  });
});
