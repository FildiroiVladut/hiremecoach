import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { dbCache, jobsByKeys, type JobRow } from "@/lib/jobs/jobStore";
import { adKey, dedupeJobs } from "@/lib/jobs/queries";
import { drawJobs, SOURCES, type Query, type SourcedJob } from "@/lib/jobs/sources/index";
import { isExpired, isStale } from "@/lib/jobs/freshness";
import { monthlyEur } from "@/lib/quiz/about";
import { hasAiKey } from "./readCv";
import { plannedSearches, quickScore, quickWhy, rejectReason, type JobFacts, type PlannedSearch } from "./match";
import { profileHash, type SimpleProfile } from "./profile";
import { rankJobs, RANK_BATCH } from "./rank";

/**
 * The simple flow's search, start to end:
 * 1. the profile's searches (title × city, plus remote) go to the sources,
 *    each source keeping its own 6 h cache and daily limit (lib/jobs/sources);
 * 2. jobs the person already saved, applied to or skipped are left out, by id
 *    and by ad (the same ad from another source too);
 * 3. the hard filters drop what breaks the person's choices;
 * 4. a quick score orders the rest, and the AI reads the best ones once per
 *    profile version (cached in simple_matches).
 */

/** Sources asked for searches in a city, and for remote ones. Abroad and company boards stay out of the simple flow. */
const CITY_SOURCES = ["jooble", "careerjet"];
const REMOTE_SOURCES = ["himalayas", "remotive", "jobicy"];
/** Cards shown. */
export const MAX_CARDS = 30;

export interface SimpleCard {
  jobId: number;
  title: string;
  company: string;
  location: string;
  url: string;
  source: string;
  postedAt: string | null;
  salary: string | null;
  remote: boolean;
  score: number;
  why: string[];
  missing: string[];
  /** True when the AI read it; false when the score is the quick one. */
  ai: boolean;
}

export interface SearchResult {
  cards: SimpleCard[];
  /** Jobs dropped by the filters, with the most common reasons. */
  filtered: { count: number; top: { reason: string; count: number }[] };
  searches: PlannedSearch[];
  /** Sources that did not answer: the page says so instead of an empty list. */
  errors: string[];
  /** Sources left out because their key is not set (JOOBLE_KEY_RO, CAREERJET_KEY). */
  noKey: string[];
  ai: boolean;
}

const ATTRIBUTION = new Map(SOURCES.map((s) => [s.id, s.attribution]));

const factsOf = (r: JobRow): JobFacts => ({ title: r.title, company: r.company, location: r.location, remote: r.remote, text: r.raw.text ?? "", parsed: r.parsed });

/** The searches to the sources. Jooble's calls go one after another (it times out when asked many at once); the rest in parallel. */
async function collect(searches: readonly PlannedSearch[], ctx: { env: Record<string, string | undefined>; fetch: typeof fetch }) {
  const jobs: SourcedJob[] = [];
  const errors = new Set<string>();
  const noKey = new Set<string>();
  const cache = dbCache();
  const run = async (s: PlannedSearch, sourceId: string) => {
    const source = SOURCES.find((x) => x.id === sourceId);
    if (!source) return;
    const q: Query = { keywords: s.keywords, city: s.city, scope: { ro: true, remote: s.remote, abroad: false, countries: [] }, atsBoards: [] };
    const draw = await drawJobs(q, { cache, ctx, sources: [source] });
    jobs.push(...draw.jobs);
    if (draw.errors.length) errors.add(source.name);
    if (draw.skipped.some((x) => x.reason === "no key")) noKey.add(source.name);
  };
  const pairs = searches.flatMap((s) => (s.remote ? REMOTE_SOURCES : CITY_SOURCES).map((id) => ({ s, id })));
  const jooble = pairs.filter((p) => p.id === "jooble");
  await Promise.all([
    (async () => {
      for (const p of jooble) await run(p.s, p.id);
    })(),
    ...pairs.filter((p) => p.id !== "jooble").map((p) => run(p.s, p.id)),
  ]);
  return { jobs, errors: [...errors], noKey: [...noKey] };
}

export async function findJobs(userId: string, profile: SimpleProfile): Promise<SearchResult> {
  const searches = plannedSearches(profile);
  const { jobs, errors, noKey } = await collect(searches, { env: process.env, fetch });
  const db = await getDb();
  const now = new Date();

  // What the person already decided, by job and by ad: a skipped ad found again on another source stays out.
  const decided = await db
    .select({ jobId: schema.pipeline.jobId, title: schema.jobs.title, company: schema.jobs.company, location: schema.jobs.location })
    .from(schema.pipeline)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.pipeline.jobId))
    .where(eq(schema.pipeline.userId, userId));
  const decidedIds = new Set(decided.map((d) => d.jobId));
  const decidedAds = new Set(decided.filter((d) => d.company).map(adKey));

  const rows = dedupeJobs(await jobsByKeys(jobs)).filter(
    (r) => !decidedIds.has(r.id) && !(r.company && decidedAds.has(adKey(r))) && !r.closedAt && !isExpired(r.raw, now) && !isStale(r.postedAt?.toISOString(), now),
  );

  // Hard filters.
  const minEur = profile.search.minSalary ? monthlyEur(profile.search.minSalary) : null;
  const reasons = new Map<string, number>();
  const kept: { row: JobRow; quick: ReturnType<typeof quickScore> }[] = [];
  for (const row of rows) {
    const facts = factsOf(row);
    const why = rejectReason(facts, profile, { minEur, jobEur: row.parsed?.salaryNorm?.max ?? null });
    if (why) {
      // "E în Iași, nu în Cluj" → "E în …": one line per kind of reason.
      const kind = why.replace(/ în .*$/, " în alt oraș.").replace(/„.*”/, "un cuvânt exclus");
      reasons.set(kind, (reasons.get(kind) ?? 0) + 1);
      continue;
    }
    kept.push({ row, quick: quickScore(facts, profile) });
  }
  kept.sort((a, b) => b.quick.score - a.quick.score);
  const shortlist = kept.slice(0, MAX_CARDS);

  // AI ranking, once per job and profile version.
  const hash = profileHash(profile);
  const ids = shortlist.map((k) => k.row.id);
  const stored = ids.length
    ? await db
        .select()
        .from(schema.simpleMatches)
        .where(and(eq(schema.simpleMatches.userId, userId), eq(schema.simpleMatches.profileHash, hash), inArray(schema.simpleMatches.jobId, ids)))
    : [];
  const ranked = new Map<number, { score: number; why: string[]; missing: string[] }>(stored.map((m) => [m.jobId, { score: m.score, why: m.why, missing: m.missing }]));
  const ai = hasAiKey();
  const unread = shortlist.filter((k) => !ranked.has(k.row.id)).slice(0, RANK_BATCH);
  if (ai && unread.length) {
    try {
      const fresh = await rankJobs(
        profile,
        unread.map((k) => ({ id: k.row.id, title: k.row.title, company: k.row.company, location: k.row.location, text: k.row.raw.text ?? "" })),
      );
      if (fresh.length) {
        await db
          .insert(schema.simpleMatches)
          .values(fresh.map((r) => ({ userId, jobId: r.id, profileHash: hash, score: r.score, why: r.why, missing: r.missing })))
          .onConflictDoNothing();
        for (const r of fresh) ranked.set(r.id, r);
      }
    } catch (e) {
      // The list still shows, with the quick score; the page says the AI did not answer.
      console.error("rankJobs failed", e);
      errors.push("AI (ordonarea)");
    }
  }

  const cards: SimpleCard[] = shortlist.map(({ row, quick }) => {
    const r = ranked.get(row.id);
    return {
      jobId: row.id,
      title: row.title,
      company: row.company,
      location: row.location,
      url: row.url,
      source: ATTRIBUTION.get(row.source) ?? row.source,
      postedAt: row.postedAt?.toISOString() ?? null,
      salary: row.raw.salaryText ?? null,
      remote: row.remote || row.parsed?.place.remote === "yes",
      score: r?.score ?? quick.score,
      why: r?.why ?? quickWhy(quick),
      missing: r?.missing ?? [],
      ai: !!r,
    };
  });
  // AI-read cards first (their scores are comparable to each other), then the rest.
  cards.sort((a, b) => Number(b.ai) - Number(a.ai) || b.score - a.score);

  const top = [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([reason, count]) => ({ reason, count }));
  return { cards, filtered: { count: rows.length - kept.length, top }, searches, errors, noKey, ai };
}
