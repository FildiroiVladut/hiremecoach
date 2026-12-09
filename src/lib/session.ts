import "server-only";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/**
 * Phase 1 has no sign-in: each browser gets an anonymous user, kept in an
 * httpOnly cookie. Google sign-in arrives with Gmail in phase 2.
 */

const COOKIE = "hmc_uid";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The current user's id, or null. Safe to call while rendering. */
export async function getUserId(): Promise<string | null> {
  const value = (await cookies()).get(COOKIE)?.value;
  return value && UUID.test(value) ? value : null;
}

/** The current user's id, creating the user if needed. Server Actions only (it sets a cookie). */
export async function ensureUserId(): Promise<string> {
  const db = await getDb();
  const existing = await getUserId();
  if (existing) {
    const [row] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, existing));
    if (row) return row.id;
  }
  const [user] = await db.insert(schema.users).values({}).returning({ id: schema.users.id });
  (await cookies()).set(COOKIE, user.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return user.id;
}
