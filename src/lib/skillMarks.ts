import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { SkillMark } from "@/lib/amprenta";

/** The person's marks on their skills in "Amprenta ta", kept across re-analyses by skill id. */

/** The marks are an extra: if they cannot be read, the profile still shows, without them. */
export async function skillMarks(userId: string): Promise<SkillMark[]> {
  try {
    const db = await getDb();
    const rows = await db.select().from(schema.skillMarks).where(eq(schema.skillMarks.userId, userId));
    return rows.map(({ skillId, confirmed, userLevel, hidden, excluded, added }) => ({ skillId, confirmed, userLevel, hidden, excluded: excluded ?? [], added: added ?? [] }));
  } catch (err) {
    console.error("skill_marks read failed", err);
    return [];
  }
}

export async function saveSkillMark(userId: string, m: SkillMark): Promise<void> {
  const db = await getDb();
  const values = { confirmed: m.confirmed, userLevel: m.userLevel, hidden: m.hidden, excluded: m.excluded, added: m.added, updatedAt: new Date() };
  await db
    .insert(schema.skillMarks)
    .values({ userId, skillId: m.skillId, ...values })
    .onConflictDoUpdate({ target: [schema.skillMarks.userId, schema.skillMarks.skillId], set: values });
}
