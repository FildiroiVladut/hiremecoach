"use server";

import { ensureUserId } from "@/lib/session";
import { DEMO_PROFILE } from "@/lib/simple/demo";
import { SimpleProfileSchema, type SimpleProfile } from "@/lib/simple/profile";
import { saveSearchProfile } from "@/lib/simple/store";

/** The example profile, to try the flow without a CV. */
export async function demoProfileAction(): Promise<SimpleProfile> {
  return structuredClone(DEMO_PROFILE);
}

/** The confirmed profile: saved, and the job list reads it next. */
export async function saveProfileAction(input: unknown): Promise<{ error: string } | { ok: true }> {
  const parsed = SimpleProfileSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.path.join(".") === "search.titles" ? "Adaugă cel puțin un post." : "Verifică câmpurile și încearcă din nou." };
  }
  const userId = await ensureUserId();
  await saveSearchProfile(userId, parsed.data);
  return { ok: true };
}
