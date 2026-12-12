import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { SkillMark } from "@/lib/amprenta";

/** The person's marks on their skills in "Amprenta ta", kept across re-analyses by skill id. */

export async function skillMarks(userId: string): Promise<SkillMark[]> {
  const db = await getDb();
  const rows = await db.select().from(schema.skillMarks).where(eq(schema.skillMarks.userId, userId));
  return rows.map(({ skillId, confirmed, userLevel, hidden, excluded, added }) => ({ skillId, confirmed, userLevel, hidden, excluded, added }));
}

export async function saveSkillMark(userId: string, m: SkillMark): Promise<void> {
  const db = await getDb();
  const values = { confirmed: m.confirmed, userLevel: m.userLevel, hidden: m.hidden, excluded: m.excluded, added: m.added, updatedAt: new Date() };
  await db
    .insert(schema.skillMarks)
    .values({ userId, skillId: m.skillId, ...values })
    .onConflictDoUpdate({ target: [schema.skillMarks.userId, schema.skillMarks.skillId], set: values });
}
