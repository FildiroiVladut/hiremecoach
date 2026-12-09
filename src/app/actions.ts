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

export type ImportCvResult = { ok: import("@/lib/cv/parse").CvImport } | { error: string };

const MAX_CV_BYTES = 4 * 1024 * 1024;

/** Quiz step 2: read an uploaded (or pasted) CV into experiences and skills, for the person to check. */
export async function importCv(form: FormData): Promise<ImportCvResult> {
  const { cvFileText, ImportError, readCv } = await import("@/lib/cv/read");
  const file = form.get("file");
  const pasted = String(form.get("text") ?? "");
  let text = pasted;
  let pdfBase64: string | undefined;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_CV_BYTES) return { error: "Fișierul trebuie să aibă sub 4 MB." };
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) return { error: "Încarcă un PDF, un document Word (.docx) sau un fișier text." };
    try {
      text = await cvFileText(file);
    } catch {
      return { error: "Nu am putut deschide fișierul. Încearcă alt format sau lipește textul." };
    }
    if (/\.pdf$/i.test(file.name)) pdfBase64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  }
  const useClaude = hasClaudeCredentials();
  if (!text.trim() && !(useClaude && pdfBase64)) {
    return { error: "Nu am găsit text în CV. Dacă e o poză scanată, lipește textul de mână." };
  }
  try {
    const data = await readCv({ pdfBase64, text }, useClaude);
    if (!data.experiences.length && !data.skills.length) {
      return { error: "N-am recunoscut experiențe în CV. Completează-le de mână sau verifică dacă perioadele apar ca „2020 – 2022”." };
    }
    return { ok: data };
  } catch (error) {
    if (error instanceof ImportError) return { error: error.message };
    console.error("cv import failed", error);
    return { error: "Citirea CV-ului nu a mers. Încearcă din nou." };
  }
}
