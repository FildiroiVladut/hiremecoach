"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { buildProfile } from "@/lib/analysis/build";
import { AnalysisError, analyzeWithClaude, hasClaudeCredentials } from "@/lib/analysis/claude";
import { demoAnalysis } from "@/lib/analysis/demo";
import { saveGrouping, saveProfile, saveRoleTier, updateDirection } from "@/lib/profiles";
import { CV_FILE_MAX, cvMime, storeCvFile } from "@/lib/cvFiles";
import { repeatedError } from "@/lib/quiz/repeated";
import { OccupationSchema, QuizAnswersSchema } from "@/lib/quiz/schema";
import type { OccupationGuess, ProvenSkill } from "@/lib/esco/title";
import { ensureUserId, getUserId } from "@/lib/session";
import { getResultsLanguage, RESULTS_LANGUAGES, saveResultsLanguage } from "@/lib/settings";

export type SubmitResult = { error: string } | undefined;

/**
 * Keeps the uploaded CV file (U8) the moment it is read, so "CV vs realitate"
 * and the download link have it. Returns its id, or null when it can't be kept
 * (too large, not a PDF / Word file): reading the CV never depends on this.
 */
export async function uploadCv(form: FormData): Promise<{ id: string; name: string } | null> {
  const file = form.get("file");
  if (!(file instanceof File)) return null;
  const mime = cvMime(file.name);
  if (!mime || file.size > CV_FILE_MAX) return null;
  try {
    const userId = await ensureUserId();
    const id = await storeCvFile(userId, { name: file.name, mime, bytes: Buffer.from(await file.arrayBuffer()) });
    return { id, name: file.name };
  } catch (error) {
    console.error("cv upload failed", error);
    return null;
  }
}

const UnderstandSchema = z.object({
  headline: z.string().max(400).optional(),
  experiences: z
    .array(
      z.object({
        id: z.string().max(40),
        kind: z.string().max(20),
        role: z.string().max(200),
        organization: z.string().max(200),
        description: z.string().max(4000).optional(),
        result: z.string().max(600).optional(),
        startYear: z.union([z.string(), z.number()]).nullish(),
        endYear: z.union([z.string(), z.number()]).nullish(),
        ongoing: z.boolean().optional(),
        occupation: OccupationSchema.nullish(),
      }),
    )
    .max(60),
  declared: z.array(z.object({ name: z.string().max(160), quote: z.string().max(200) })).max(120).optional(),
});

/**
 * Role → ESCO occupation for each experience (round 5, E2): runs on the server,
 * where the ESCO index lives, after a CV is read and when a role changes.
 */
export async function understandCv(input: z.input<typeof UnderstandSchema>): Promise<{ occupations: Record<string, OccupationGuess>; skills: ProvenSkill[] }> {
  const parsed = UnderstandSchema.safeParse(input);
  if (!parsed.success) return { occupations: {}, skills: [] };
  const [{ understand }, { skillsFromCv }] = await Promise.all([import("@/lib/esco/understand"), import("@/lib/esco/skills")]);
  const occupations = understand(parsed.data);
  return { occupations, skills: skillsFromCv(parsed.data, occupations) };
}

/** Phase 1 → 2: validate the quiz, analyze it, save a new profile version, show the results. */
export async function submitQuiz(raw: unknown): Promise<SubmitResult> {
  const parsed = QuizAnswersSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Răspunsurile nu sunt complete." };
  }
  const quiz = parsed.data;
  // The same job twice would count its evidence twice: the timeline merges them first.
  const repeated = repeatedError(quiz.experiences);
  if (repeated) return { error: repeated };

  const useClaude = hasClaudeCredentials();
  const userId = await ensureUserId();
  let analysis;
  try {
    analysis = useClaude ? await analyzeWithClaude(quiz, await getResultsLanguage(userId)) : demoAnalysis(quiz);
  } catch (error) {
    if (error instanceof AnalysisError) return { error: error.message };
    console.error("analysis failed", error);
    return { error: "Analiza nu a mers. Încearcă din nou." };
  }

  await saveProfile(userId, quiz, buildProfile(quiz, analysis), useClaude ? "claude" : "demo");
  redirect("/profil");
}

const DirectionPatch = z.object({
  id: z.number().int().positive(),
  interest: z.number().int().min(1).max(5).optional(),
  confirmed: z.boolean().optional(),
  autoApply: z.boolean().optional(),
});

export async function changeDirection(input: z.input<typeof DirectionPatch>) {
  const { id, ...patch } = DirectionPatch.parse(input);
  const userId = await getUserId();
  if (!userId) throw new Error("Nu există un profil pentru acest browser.");
  await updateDirection(userId, id, patch);
  refresh();
}

const GroupingSchema = z.object({ year: z.number().int().min(1950).max(2100), lead: z.string().min(1).max(80), members: z.array(z.string().min(1).max(80)).max(12), choice: z.enum(["group", "separate"]) });

/** /profil: group a busy year's roles under one lead, or keep them apart. */
export async function groupRoles(input: z.input<typeof GroupingSchema>) {
  const userId = await getUserId();
  if (!userId) throw new Error("Nu există un profil pentru acest browser.");
  await saveGrouping(userId, GroupingSchema.parse(input));
  refresh();
}

const TierPatch = z.object({ role: z.string().trim().min(1).max(120), tier: z.enum(["A", "B"]).nullable() });

/** /profil: a direction moved to Plan A, Plan B or neither (G1). */
export async function changeTier(input: z.input<typeof TierPatch>) {
  const { role, tier } = TierPatch.parse(input);
  const userId = await getUserId();
  if (!userId) throw new Error("Nu există un profil pentru acest browser.");
  await saveRoleTier(userId, role, tier);
  refresh();
}

export type SettingsState = { ok: string } | { error: string } | undefined;

/** /setari: the language analyses, CVs and letters are written in. */
export async function updateSettings(_: SettingsState, form: FormData): Promise<SettingsState> {
  const lang = z.enum(RESULTS_LANGUAGES).safeParse(form.get("resultsLanguage"));
  if (!lang.success) return { error: "Alege română sau engleză." };
  await saveResultsLanguage(await ensureUserId(), lang.data);
  refresh();
  return { ok: "Salvat. Se aplică la următoarea analiză și la documentele noi." };
}
