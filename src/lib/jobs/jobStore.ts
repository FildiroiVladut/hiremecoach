import "server-only";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { PACKS } from "@/data/packs";
import { loadEsco } from "./esco";
import { parseJob } from "./parse";
import type { JobCache, SourcedJob } from "./sources/index";

/** The fetched-jobs cache in Postgres: `jobs` (shared) and `job_fetches` (one row per call). */

export type JobRow = typeof schema.jobs.$inferSelect;

/** Stores jobs (new ones parsed once; known ones keep their reading) and returns their rows. */
export async function upsertJobs(list: SourcedJob[]): Promise<JobRow[]> {
  if (!list.length) return [];
  const db = await getDb();
  const esco = loadEsco();
  const rows = list.map((j) => ({
    source: j.source,
    externalId: j.externalId,
    url: j.url,
    title: j.title,
    company: j.company,
    location: j.location ?? "",
    remote: !!j.remote,
    postedAt: j.postedAt ? new Date(j.postedAt) : null,
    raw: j,
    parsed: parseJob(j, PACKS, esco),
  }));
  const out: JobRow[] = [];
  // In slices: one statement per 100 jobs.
  for (let i = 0; i < rows.length; i += 100) {
    out.push(
      ...(await db
        .insert(schema.jobs)
        .values(rows.slice(i, i + 100))
        .onConflictDoUpdate({
          target: [schema.jobs.source, schema.jobs.externalId],
          set: { title: sql`excluded.title`, company: sql`excluded.company`, location: sql`excluded.location`, url: sql`excluded.url`, raw: sql`excluded.raw`, fetchedAt: sql`now()` },
        })
        .returning()),
    );
  }
  return out;
}

export function dbCache(): JobCache {
  return {
    async recent(source, queryKey, since) {
      const db = await getDb();
      const [f] = await db
        .select()
        .from(schema.jobFetches)
        .where(and(eq(schema.jobFetches.source, source), eq(schema.jobFetches.queryKey, queryKey), gte(schema.jobFetches.at, since)))
        .orderBy(desc(schema.jobFetches.at))
        .limit(1);
      if (!f) return null;
      if (!f.jobIds.length) return [];
      return (await db.select().from(schema.jobs).where(inArray(schema.jobs.id, f.jobIds))).map((r) => r.raw);
    },
    async save(source, queryKey, list, at) {
      const db = await getDb();
      const rows = await upsertJobs(list);
      await db.insert(schema.jobFetches).values({ source, queryKey, jobIds: rows.map((r) => r.id), at });
    },
    async usage(source, day) {
      const db = await getDb();
      const [r] = await db.select().from(schema.sourceUsage).where(and(eq(schema.sourceUsage.source, source), eq(schema.sourceUsage.day, day)));
      return { count: r?.count ?? 0, lastError: r?.lastError ?? null };
    },
    async logCall(source, day, error, at) {
      const db = await getDb();
      await db
        .insert(schema.sourceUsage)
        .values({ day, source, count: 1, lastError: error, lastAt: at })
        .onConflictDoUpdate({ target: [schema.sourceUsage.day, schema.sourceUsage.source], set: { count: sql`${schema.sourceUsage.count} + 1`, lastError: error, lastAt: at } });
    },
  };
}

/** One query per source on (source, external_id), so the unique index answers it instead of a scan of every job. */
export async function jobsByKeys(keys: { source: string; externalId: string }[]): Promise<JobRow[]> {
  if (!keys.length) return [];
  const db = await getDb();
  const bySource = new Map<string, Set<string>>();
  for (const k of keys) {
    if (!bySource.has(k.source)) bySource.set(k.source, new Set());
    bySource.get(k.source)!.add(k.externalId);
  }
  const parts = await Promise.all(
    [...bySource].map(([source, ids]) => db.select().from(schema.jobs).where(and(eq(schema.jobs.source, source), inArray(schema.jobs.externalId, [...ids])))),
  );
  return parts.flat();
}

export async function jobById(id: number): Promise<JobRow | undefined> {
  const db = await getDb();
  const [r] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
  return r;
}
