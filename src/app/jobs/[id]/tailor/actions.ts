"use server";

import { z } from "zod";
import { hasClaudeCredentials } from "@/lib/analysis/claude";
import { getUserId } from "@/lib/session";
import type { CvDraft } from "@/lib/tailor/cv";
import type { Letter } from "@/lib/tailor/letter";
import { polishBullet } from "@/lib/tailor/polish";
import { STUDENT_STATUS } from "@/lib/quiz/about";
import { lockTailored, saveLineToProfile, saveStudentStatus } from "@/lib/tailor/store";
import { markApplied } from "@/lib/jobs/applications";
import { CvS, LetterS, Text } from "@/lib/tailor/input";
import { PhotoS, StyleS, type CvStyle } from "@/lib/tailor/style";

async function requireUser() {
  const id = await getUserId();
  if (!id) throw new Error("Fă întâi quizul.");
  return id;
}

/** "Salvează versiunea": the CV, letter, how the paper looks and the photo, as one new version. */
export async function lockAction(jobId: number, cv: CvDraft, letter: Letter, suggested: CvDraft, style?: CvStyle, photo?: string | null) {
  const userId = await requireUser();
  return lockTailored(userId, z.number().int().positive().parse(jobId), CvS.parse(cv), LetterS.parse(letter), CvS.parse(suggested), StyleS.parse(style ?? {}), PhotoS.nullable().parse(photo ?? null));
}

/** "Ești student?" from the tailor page's warning. */
export async function studentAction(status: string): Promise<boolean> {
  const userId = await requireUser();
  return saveStudentStatus(userId, z.enum(STUDENT_STATUS).parse(status));
}

export async function saveLineAction(expId: string, text: string): Promise<boolean> {
  const userId = await requireUser();
  return saveLineToProfile(userId, z.string().min(1).max(40).parse(expId), Text.parse(text));
}

/** Only the bullet's text leaves; null when there's no key or nothing better came back. */
export async function polishAction(text: string): Promise<string | null> {
  await requireUser();
  if (!hasClaudeCredentials()) return null;
  try {
    return await polishBullet(z.string().trim().min(3).max(400).parse(text));
  } catch {
    return null;
  }
}

/** "I sent it" or "Applied on the site": the application moves to Applied, with its channel. */
export async function appliedAction(jobId: number, channel: "email-manual" | "site" | "other", contactEmail: string): Promise<boolean> {
  const userId = await requireUser();
  const parsed = z.union([z.literal(""), z.string().trim().email().max(200)]).safeParse(contactEmail);
  if (!parsed.success) return false;
  const email = parsed.data;
  return !!(await markApplied(userId, z.number().int().positive().parse(jobId), z.enum(["email-manual", "site", "other"]).parse(channel), email || null));
}
