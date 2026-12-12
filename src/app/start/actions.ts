"use server";

import { ensureUserId } from "@/lib/session";
import { DEMO_PROFILE } from "@/lib/simple/demo";
import { SimpleProfileSchema, type SimpleProfile } from "@/lib/simple/profile";
import { hasAiKey, CvReadError, readCv } from "@/lib/simple/readCv";
import { saveSearchProfile } from "@/lib/simple/store";

export type ReadOutcome = { profile: SimpleProfile } | { error: string };

/** The CV, read by one AI call. Nothing is saved until the person confirms. */
export async function readCvAction(form: FormData): Promise<ReadOutcome> {
  const file = form.get("cv");
  if (!(file instanceof File) || !file.size) return { error: "Alege un fișier." };
  if (!hasAiKey()) return { error: "Citirea CV-ului are nevoie de o cheie Anthropic (ANTHROPIC_API_KEY). Până atunci, încearcă profilul de exemplu." };
  try {
    return { profile: await readCv({ name: file.name, mime: file.type, bytes: Buffer.from(await file.arrayBuffer()) }) };
  } catch (e) {
    if (e instanceof CvReadError) return { error: e.message };
    console.error("readCv failed", e);
    return { error: "CV-ul nu a putut fi citit. Încearcă din nou." };
  }
}

/** The example profile, to try the flow without a CV or a key. */
export async function demoProfileAction(): Promise<SimpleProfile> {
  return structuredClone(DEMO_PROFILE);
}

/** The confirmed profile: saved, and the job list reads it next. */
export async function saveProfileAction(input: unknown): Promise<{ error: string } | { ok: true }> {
  const parsed = SimpleProfileSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.path.join(".") === "search.titles" ? "Adaugă cel puțin un titlu de post." : "Verifică câmpurile marcate și încearcă din nou." };
  }
  const userId = await ensureUserId();
  await saveSearchProfile(userId, parsed.data);
  return { ok: true };
}
