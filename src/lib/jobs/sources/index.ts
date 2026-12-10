import { arbeitnow, adzuna } from "./abroad";
import { ats } from "./ats";
import { careerjet } from "./careerjet";
import { jooble, joobleAbroad } from "./jooble";
import { himalayas, jobicy, remotive } from "./remote";
import type { Ctx, Query, Source, SourcedJob } from "./types";

export * from "./types";

/**
 * Every source that is fetched, Romania first. The boards with no public API
 * (eJobs, BestJobs, OLX, LinkedIn, Hipo, EURES) are never fetched: the packs
 * link to them and the person pastes back what they like.
 */
export const SOURCES: Source[] = [jooble, careerjet, ats, himalayas, remotive, jobicy, adzuna, arbeitnow, joobleAbroad];

/** Jooble's free plan allows 100 calls a day; stop at 90 to leave room for manual searches. */
export const JOOBLE_DAILY_MAX = 90;

/** Where fetched jobs are kept (Neon in the app, memory in tests). */
export interface JobCache {
  /** The jobs of a fetch of this source and query younger than `since`, or null. */
  recent(source: string, queryKey: string, since: Date): Promise<SourcedJob[] | null>;
  save(source: string, queryKey: string, jobs: SourcedJob[], at: Date): Promise<void>;
  /** Calls made to this source on that day (UTC "2026-12-11"), failed ones included. */
  usage(source: string, day: string): Promise<Usage>;
  /** Counts one call; `error` is null when it answered. */
  logCall(source: string, day: string, error: string | null, at: Date): Promise<void>;
}

export interface Usage {
  count: number;
  lastError: string | null;
}

/** The quota day: Jooble counts in UTC. */
export const usageDay = (at: Date) => at.toISOString().slice(0, 10);

export interface Draw {
  jobs: SourcedJob[];
  /** Sources left out, and why: scope off, no key, daily limit. Not errors. */
  skipped: { source: string; reason: "scope" | "no key" | "daily limit" }[];
  errors: { source: string; message: string }[];
  cached: string[];
}

export const queryKey = (q: Query) =>
  JSON.stringify([q.keywords.trim().toLowerCase(), (q.city ?? "").toLowerCase(), [...q.scope.countries].sort(), q.atsBoards.map((b) => `${b.kind}:${b.slug}`).sort()]);

const inScope = (s: Source, q: Query) => s.scope === "ro" || (s.scope === "remote" ? q.scope.remote : q.scope.abroad);

export async function drawJobs(q: Query, deps: { cache: JobCache; ctx: Ctx; sources?: Source[]; now?: Date }): Promise<Draw> {
  const { cache, ctx, sources = SOURCES, now = new Date() } = deps;
  const out: Draw = { jobs: [], skipped: [], errors: [], cached: [] };
  const key = queryKey(q);
  const day = usageDay(now);

  await Promise.all(
    sources.map(async (s) => {
      if (!inScope(s, q)) return out.skipped.push({ source: s.id, reason: "scope" });
      if (s.needsKey?.some((k) => !ctx.env[k])) return out.skipped.push({ source: s.id, reason: "no key" });
      const hit = await cache.recent(s.id, key, new Date(now.getTime() - s.minIntervalMin * 60_000));
      if (hit) {
        out.cached.push(s.id);
        return out.jobs.push(...hit);
      }
      if (s.id.startsWith("jooble") && (await cache.usage("jooble", day)).count + (await cache.usage("jooble-abroad", day)).count >= JOOBLE_DAILY_MAX) {
        return out.skipped.push({ source: s.id, reason: "daily limit" });
      }
      let jobs: SourcedJob[];
      try {
        jobs = await s.run(q, ctx);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        await cache.logCall(s.id, day, message, now);
        return out.errors.push({ source: s.id, message });
      }
      await cache.logCall(s.id, day, null, now);
      await cache.save(s.id, key, jobs, now);
      out.jobs.push(...jobs);
    }),
  );
  const seen = new Set<string>();
  out.jobs = out.jobs.filter((j) => !seen.has(`${j.source}|${j.externalId}`) && !!seen.add(`${j.source}|${j.externalId}`));
  return out;
}

/** In memory: for tests, and for a page that has no database yet. */
export function memoryCache(): JobCache & { fetches: { source: string; key: string; at: Date; jobs: SourcedJob[] }[] } {
  const fetches: { source: string; key: string; at: Date; jobs: SourcedJob[] }[] = [];
  const calls = new Map<string, Usage>();
  return {
    fetches,
    async usage(source, day) {
      return calls.get(`${day}|${source}`) ?? { count: 0, lastError: null };
    },
    async logCall(source, day, error) {
      const u = calls.get(`${day}|${source}`) ?? { count: 0, lastError: null };
      calls.set(`${day}|${source}`, { count: u.count + 1, lastError: error });
    },
    async recent(source, key, since) {
      const f = fetches.filter((x) => x.source === source && x.key === key && x.at >= since).at(-1);
      return f ? f.jobs : null;
    },
    async save(source, key, jobs, at) {
      fetches.push({ source, key, at, jobs });
    },
  };
}
