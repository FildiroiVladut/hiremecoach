import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getLatestProfile } from "@/lib/profiles";

/**
 * Settings that aren't quiz answers. The results language moved here from
 * quiz step "Despre tine": it says how to write, not who the person is.
 */

export const RESULTS_LANGUAGES = ["ro", "en"] as const;
export type ResultsLanguage = (typeof RESULTS_LANGUAGES)[number];

/** The language for analyses, CVs and letters: the setting, else an older quiz answer, else Romanian. */
export async function getResultsLanguage(userId: string | null): Promise<ResultsLanguage> {
  if (!userId) return "ro";
  const db = await getDb();
  const [u] = await db.select({ lang: schema.users.resultsLanguage }).from(schema.users).where(eq(schema.users.id, userId));
  if (u?.lang) return u.lang;
  const old = (await getLatestProfile(userId))?.profile.quizAnswers.about as { resultsLanguage?: unknown } | undefined;
  return old?.resultsLanguage === "en" ? "en" : "ro";
}

export async function saveResultsLanguage(userId: string, lang: ResultsLanguage) {
  const db = await getDb();
  await db.update(schema.users).set({ resultsLanguage: lang }).where(eq(schema.users.id, userId));
}
