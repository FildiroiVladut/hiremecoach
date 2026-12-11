import { isNotNull, or, sql, type SQL } from "drizzle-orm";
import * as schema from "@/lib/db/schema";

/**
 * D3's salary ads: posted (or fetched) since `since`, with a salary. The date
 * goes in as an ISO string with a cast, never as a Date: drizzle's postgres-js
 * driver passes timestamps through unserialised, so a Date inside raw `sql`
 * reaches the wire as an object and the query throws ("The string argument
 * must be of type string… Received an instance of Date"). PGlite accepts it,
 * which is why only production failed.
 */
export const salaryWindow = (since: Date): SQL =>
  sql`coalesce(${schema.jobs.postedAt}, ${schema.jobs.fetchedAt}) >= ${since.toISOString()}::timestamptz and (${or(isNotNull(sql`${schema.jobs.parsed}->'salary'`), isNotNull(sql`${schema.jobs.raw}->>'salaryText'`))})`;
