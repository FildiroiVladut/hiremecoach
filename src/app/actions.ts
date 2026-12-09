"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { buildProfile } from "@/lib/analysis/build";
import { AnalysisError, analyzeWithClaude, hasClaudeCredentials } from "@/lib/analysis/claude";
import { demoAnalysis } from "@/lib/analysis/demo";
import { saveProfile, updateDirection } from "@/lib/profiles";
import { QuizAnswersSchema } from "@/lib/quiz/schema";
import { ensureUserId, getUserId } from "@/lib/session";

export type SubmitResult = { error: string } | undefined;

/** Phase 1 → 2: validate the quiz, analyze it, save a new profile version, show the results. */
export async function submitQuiz(raw: unknown): Promise<SubmitResult> {
  const parsed = QuizAnswersSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Răspunsurile nu sunt complete." };
  }
  const quiz = parsed.data;

  const useClaude = hasClaudeCredentials();
  let analysis;
  try {
    analysis = useClaude ? await analyzeWithClaude(quiz) : demoAnalysis(quiz);
  } catch (error) {
    if (error instanceof AnalysisError) return { error: error.message };
    console.error("analysis failed", error);
    return { error: "Analiza nu a mers. Încearcă din nou." };
  }

  const userId = await ensureUserId();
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
