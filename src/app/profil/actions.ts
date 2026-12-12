"use server";

import { z } from "zod";
import { getUserId } from "@/lib/session";
import { saveSkillMark } from "@/lib/skillMarks";

const Kind = z.enum(["EXP", "CERT", "CV", "TEXT"]);
const MarkSchema = z.object({
  skillId: z.string().min(1).max(120).regex(/^[a-z0-9-]+$/),
  confirmed: z.boolean(),
  userLevel: z.number().int().min(1).max(10).nullable(),
  hidden: z.boolean(),
  excluded: z.array(z.string().max(160)).max(40),
  added: z.array(z.object({ kind: Kind, title: z.string().trim().min(1).max(120), detail: z.string().trim().max(240) })).max(10),
});

/** "Amprenta ta": confirm, correct, hide, exclude or add a proof; one skill at a time. */
export async function saveSkillMarkAction(input: unknown): Promise<void> {
  const userId = await getUserId();
  if (!userId) throw new Error("Fă întâi quizul.");
  await saveSkillMark(userId, MarkSchema.parse(input));
}
