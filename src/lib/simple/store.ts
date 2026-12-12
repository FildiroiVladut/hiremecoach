import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { SimpleProfileSchema, type SimpleProfile } from "./profile";

/** The person's simple profile, or null. A stored profile that no longer parses counts as none. */
export async function getSearchProfile(userId: string): Promise<SimpleProfile | null> {
  const db = await getDb();
  const [row] = await db.select().from(schema.searchProfiles).where(eq(schema.searchProfiles.userId, userId));
  if (!row) return null;
  const parsed = SimpleProfileSchema.safeParse(row.profile);
  return parsed.success ? parsed.data : null;
}

export async function saveSearchProfile(userId: string, profile: SimpleProfile): Promise<void> {
  const db = await getDb();
  const at = new Date();
  await db
    .insert(schema.searchProfiles)
    .values({ userId, profile, updatedAt: at })
    .onConflictDoUpdate({ target: schema.searchProfiles.userId, set: { profile, updatedAt: at } });
}
