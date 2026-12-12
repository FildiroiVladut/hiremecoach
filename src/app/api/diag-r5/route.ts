import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

/** TEMPORARY (round 5 fix): which migrations production has. No user data. */
export async function GET() {
  const out: Record<string, unknown> = {};
  try {
    const db = await getDb();
    const q = async (k: string, s: ReturnType<typeof sql>) => {
      try {
        out[k] = await db.execute(s);
      } catch (e) {
        out[k] = `ERR ${String((e as Error).message).slice(0, 300)}`;
      }
    };
    await q("tables", sql`select to_regclass('public.skill_marks')::text as skill_marks, to_regclass('public.cv_files')::text as cv_files`);
    await q("migrations", sql`select id, hash, created_at from drizzle.__drizzle_migrations order by created_at desc limit 4`);
  } catch (e) {
    out.connect = `ERR ${String((e as Error).message).slice(0, 300)}`;
  }
  return Response.json(out);
}
