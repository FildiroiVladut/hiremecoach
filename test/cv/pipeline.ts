import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDocument, toCvImport } from "@/lib/cv/rules";
import { readDocx, readPdf, readText } from "@/lib/cv/rules/reader";
import type { CvDocument } from "@/lib/cv/rules/types";
import { emptyDraft, toAnswers, type Draft } from "@/app/quiz/draft";
import { addCv } from "@/app/quiz/master";
import { demoAnalysis } from "@/lib/analysis/demo";
import { buildProfile } from "@/lib/analysis/build";
import { buildResults } from "@/lib/results";
import type { DomainId } from "@/lib/quiz/domains";
import { understand } from "@/lib/esco/understand";
import { skillsFromCv } from "@/lib/esco/skills";
import { markProposals, withOccupation } from "@/app/quiz/occupation";

/**
 * One CV fixture through the same path as the quiz, without the AI:
 * read → parse → addCv → answers → demoAnalysis → buildProfile → buildResults.
 * Used by test/cv/universal.test.ts and by the chef snapshots.
 */
export const NOW = new Date(2026, 11, 10);
export const FIXTURES = join(process.cwd(), "test/fixtures/cv");

export async function readFixture(file: string): Promise<CvDocument> {
  const path = file.startsWith("/") ? file : join(FIXTURES, file);
  const bytes = readFileSync(path);
  if (/\.pdf$/i.test(path)) return readPdf(new Uint8Array(bytes));
  if (/\.docx$/i.test(path)) return readDocx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  return readText(bytes.toString("utf8"));
}

export async function draftOf(files: string[], domains: DomainId[] = []): Promise<Draft> {
  let d = emptyDraft();
  for (const f of files) {
    const cv = toCvImport(parseDocument(await readFixture(f), {}, NOW), NOW);
    d = addCv(d, cv, { label: f, now: NOW }).draft;
  }
  return { ...understood(d), domains };
}

/** What useOccupations does in the quiz: every role gets its ESCO occupation (E2). */
export function understood(d: Draft): Draft {
  const input = { headline: d.cv.headline, experiences: d.experiences.map((e) => ({ ...e, occupation: e.occupation ?? null })), declared: d.cv.declared };
  const guesses = understand(input);
  const escoSkills = skillsFromCv(input, guesses, NOW.getFullYear());
  return markProposals({ ...d, escoSkills, experiences: d.experiences.map((e) => (guesses[e.id] ? withOccupation(e, guesses[e.id]) : e)) }, NOW);
}

export function analyse(d: Draft) {
  const quiz = toAnswers(d);
  const analysis = demoAnalysis(quiz, NOW.getFullYear());
  const profile = buildProfile(quiz, analysis, NOW.getFullYear());
  const results = buildResults(
    {
      profile: { version: 1, createdAt: NOW, analyzedBy: "demo", quizAnswers: { ...quiz, cv: { text: quiz.cv.text } } },
      skills: profile.skills,
      directions: profile.directions.map((dir, i) => ({ ...dir, id: i + 1, interest: null, confirmed: false })),
    },
    NOW,
  );
  return { quiz, analysis, profile, results };
}

/** The parts of a result a person sees, small enough to snapshot. */
export function summary(r: ReturnType<typeof analyse>) {
  return {
    lanes: r.results.lanes.map((l) => `${l.label}:${l.domain}:${l.roles}`),
    archetype: r.results.archetype,
    directions: r.profile.directions.map((d) => `${d.role}|${d.fit}|${d.unexpected ? "U" : ""}`),
    skills: r.profile.skills.map((s) => `${s.name}:${s.level}`),
  };
}
