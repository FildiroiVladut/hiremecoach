import "server-only";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/** The uploaded CV files (U8): one row per distinct file per person, found again by its sha256. */

export const CV_FILE_MAX = 5 * 1024 * 1024;
export const CV_MIMES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function cvMime(name: string): string | null {
  const ext = name.toLowerCase().match(/\.(pdf|docx)$/)?.[1];
  return ext ? CV_MIMES[ext] : null;
}

/** Stores the file (or finds the same bytes stored before) and returns its id. */
export async function storeCvFile(userId: string, file: { name: string; mime: string; bytes: Buffer }): Promise<string> {
  if (file.bytes.length > CV_FILE_MAX) throw new Error("too large");
  const sha256 = createHash("sha256").update(file.bytes).digest("hex");
  const db = await getDb();
  const [found] = await db
    .select({ id: schema.cvFiles.id })
    .from(schema.cvFiles)
    .where(and(eq(schema.cvFiles.userId, userId), eq(schema.cvFiles.sha256, sha256)));
  if (found) return found.id;
  const [row] = await db
    .insert(schema.cvFiles)
    .values({ userId, name: file.name.slice(0, 200), mime: file.mime, bytes: file.bytes, sha256 })
    .onConflictDoNothing()
    .returning({ id: schema.cvFiles.id });
  if (row) return row.id;
  const [again] = await db
    .select({ id: schema.cvFiles.id })
    .from(schema.cvFiles)
    .where(and(eq(schema.cvFiles.userId, userId), eq(schema.cvFiles.sha256, sha256)));
  return again.id;
}

/** The person's own file, or null (another person's id reads as missing). */
export async function getCvFile(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.cvFiles)
    .where(and(eq(schema.cvFiles.id, id), eq(schema.cvFiles.userId, userId)));
  return row ?? null;
}

/** Name of a stored file, for the profile page. */
export async function cvFileName(userId: string, id: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await getDb();
  const [row] = await db
    .select({ name: schema.cvFiles.name })
    .from(schema.cvFiles)
    .where(and(eq(schema.cvFiles.id, id), eq(schema.cvFiles.userId, userId)));
  return row?.name ?? null;
}
