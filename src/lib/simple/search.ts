import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { dbCache, jobsByKeys, type JobRow } from "@/lib/jobs/jobStore";
import { adKey, dedupeJobs } from "@/lib/jobs/queries";
import { drawJobs, SOURCES, type Query, type SourcedJob } from "@/lib/jobs/sources/index";
import { isExpired, isStale } from "@/lib/jobs/freshness";
import { monthlyEur } from "@/lib/quiz/about";
import { plannedSearches, rejectReason, scoreJob, type JobFacts, type JobScore, type PlannedSearch } from "./match";
import { COUNTRY_LABELS, type SearchCountry, type SimpleProfile } from "./profile";
import { placeLine } from "@/lib/jobs/feed";

/**
 * The simple flow's search, start to end:
 * 1. the profile's searches (title × city, plus remote) go to the sources,
 *    each source keeping its own 6 h cache and daily limit (lib/jobs/sources);
 * 2. jobs the person already saved, applied to or skipped are left out, by id
 *    and by ad (the same ad from another source too);
 * 3. the hard filters drop what breaks the person's choices;
 * 4. the rest are scored by rules (lib/simple/match), best first. No AI.
 */

/** Sources asked for searches in Romania, in another country, and for remote ones. Company boards stay out of the simple flow. */
const RO_SOURCES = ["jooble", "careerjet"];
const ABROAD_SOURCES = ["jooble-abroad", "adzuna"];
const REMOTE_SOURCES = ["himalayas", "remotive", "jobicy"];

const sourcesFor = (s: PlannedSearch) => (s.remote ? REMOTE_SOURCES : s.country === "ro" ? RO_SOURCES : ABROAD_SOURCES);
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
    const abroad = !s.remote && s.country !== "ro";
    // Jooble abroad needs the country's own key; without it the source would answer nothing, silently.
    if (sourceId === "jooble-abroad" && !ctx.env[`JOOBLE_KEY_${s.country.toUpperCase()}`]) {
      noKey.add(`Jooble ${COUNTRY_LABELS[s.country as SearchCountry] ?? s.country}`);
      return;
    }
    // Abroad sources search the whole country (they take no city); the city filter then keeps the person's cities.
    const q: Query = { keywords: s.keywords, city: abroad ? undefined : s.city, scope: { ro: true, remote: s.remote, abroad, countries: abroad ? [s.country] : [] }, atsBoards: [] };
    const draw = await drawJobs(q, { cache, ctx, sources: [source] });
    jobs.push(...draw.jobs);
    // The source's own reason ("answered 403: Invalid API key"), so a wrong key or referer shows on the page.
    if (draw.errors.length) errors.add(`${source.name} (${draw.errors[0].message.slice(0, 140)})`);
    if (draw.skipped.some((x) => x.reason === "no key")) noKey.add(source.name);
  };
  // The same abroad search for two cities is one call: those sources take no city.
  const seen = new Set<string>();
  const pairs = searches
    .flatMap((s) => sourcesFor(s).map((id) => ({ s, id })))
    .filter(({ s, id }) => {
      const key = `${id}|${s.keywords}|${ABROAD_SOURCES.includes(id) ? "" : (s.city ?? "")}`;
      return !seen.has(key) && !!seen.add(key);
    });
  const jooble = pairs.filter((p) => p.id.startsWith("jooble"));
  await Promise.all([
    (async () => {
      for (const p of jooble) await run(p.s, p.id);
    })(),
    ...pairs.filter((p) => !p.id.startsWith("jooble")).map((p) => run(p.s, p.id)),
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
  const kept: { row: JobRow; fit: JobScore }[] = [];
  for (const row of rows) {
    const facts = factsOf(row);
    const why = rejectReason(facts, profile, { minEur, jobEur: row.parsed?.salaryNorm?.max ?? null });
    if (why) {
      // "E în Iași, nu în Cluj" → "E în alt oraș": one line per kind of reason.
      const kind = why.replace(/ în .*$/, " în alt oraș.").replace(/„.*”/, "un cuvânt exclus");
      reasons.set(kind, (reasons.get(kind) ?? 0) + 1);
      continue;
    }
    kept.push({ row, fit: scoreJob(facts, profile) });
  }
  kept.sort((a, b) => b.fit.score - a.fit.score);

  const cards: SimpleCard[] = kept.slice(0, MAX_CARDS).map(({ row, fit }) => ({
    jobId: row.id,
    title: row.title,
    company: row.company,
    location: placeLine(row.location, row.remote).text,
    url: row.url,
    source: ATTRIBUTION.get(row.source) ?? row.source,
    postedAt: row.postedAt?.toISOString() ?? null,
    salary: row.raw.salaryText ?? null,
    remote: row.remote || row.parsed?.place.remote === "yes",
    ...fit,
  }));

  const top = [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([reason, count]) => ({ reason, count }));
  return { cards, filtered: { count: rows.length - kept.length, top }, searches, errors, noKey };
}
