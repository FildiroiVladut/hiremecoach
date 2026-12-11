import type { RawJob } from "../parse";

export type Scope = "ro" | "remote" | "abroad";

/** Where the person wants to work. Romania is always on; the rest only when picked. */
export interface JobScope {
  ro: true;
  remote: boolean;
  abroad: boolean;
  /** ISO codes, lower case, for "abroad": gb, de, nl… */
  countries: string[];
  /** G3: sources the person turned off on /jobs (ids): not asked at all. */
  off?: string[];
}
export const DEFAULT_SCOPE: JobScope = { ro: true, remote: false, abroad: false, countries: [] };

/** The country Jooble and the credit line name, by ISO code (G3). */
export const COUNTRY: Record<string, { en: string; ro: string }> = {
  ro: { en: "Romania", ro: "România" },
  de: { en: "Germany", ro: "Germania" },
  at: { en: "Austria", ro: "Austria" },
  nl: { en: "Netherlands", ro: "Olanda" },
  gb: { en: "United Kingdom", ro: "Marea Britanie" },
  it: { en: "Italy", ro: "Italia" },
  fr: { en: "France", ro: "Franța" },
  es: { en: "Spain", ro: "Spania" },
  be: { en: "Belgium", ro: "Belgia" },
  ch: { en: "Switzerland", ro: "Elveția" },
  pl: { en: "Poland", ro: "Polonia" },
};

export interface Query {
  keywords: string;
  city?: string;
  scope: JobScope;
  atsBoards: { kind: string; slug: string }[];
  /** Careerjet wants the searcher's own IP and browser. */
  userIp?: string;
  userAgent?: string;
}

/** A job as a source gives it: the ad (RawJob) plus where it came from. */
export interface SourcedJob extends RawJob {
  source: string;
  externalId: string;
  url: string;
  company: string;
  postedAt?: string;
  remote?: boolean;
  salaryText?: string;
  /** JSON-LD `validThrough`: the ad's own end date (D2). Past it, the ad is dropped. */
  validThrough?: string;
}

export interface Ctx {
  env: Record<string, string | undefined>;
  fetch: typeof fetch;
}

export interface Source {
  id: string;
  name: string;
  scope: Scope;
  /** Env vars that must all be set, or the source is skipped quietly. */
  needsKey?: string[];
  /** Reuse a fetch younger than this for the same query. */
  minIntervalMin: number;
  /** Shown next to every job from it, with a link back. */
  attribution: string;
  /** False: free for non-commercial use only. */
  commercial?: boolean;
  run(q: Query, ctx: Ctx): Promise<SourcedJob[]>;
}

const UA = "HireMeCoach (open-source job search assistant)";

export async function getJson(ctx: Ctx, url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await ctx.fetch(url, {
    ...init,
    headers: { "user-agent": UA, accept: "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!res.ok) {
    // Keep the source's own reason ("Invalid API key", "Missing param user_ip"…), short, for /surse.
    const why = (await res.text().catch(() => "")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    throw new Error(`${new URL(url).host} answered ${res.status}${why ? `: ${why}` : ""}`);
  }
  return res.json();
}

const RO_PLACES = /\b(?:romania|românia|bucharest|bucuresti|bucurești|cluj|iasi|iași|timisoara|timișoara|brasov|brașov|constanta|constanța|craiova|oradea|sibiu|arad|galati|galați|ploiesti|ploiești|pitesti|pitești|targu mures|târgu mureș|baia mare|suceava|bacau|bacău)\b/i;
/** A location in Romania (for company boards that list every country). */
export const inRomania = (where: string) => RO_PLACES.test(where) || /(?:^|[\s,(])RO(?:$|[\s,)])/.test(where);

export const iso = (v: unknown) => {
  if (typeof v === "number") return new Date(v > 1e12 ? v : v * 1000).toISOString();
  if (typeof v === "string" && v) {
    const d = new Date(/^\d+$/.test(v) ? Number(v) * (v.length > 11 ? 1 : 1000) : v.replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d(?::\d\d)?) UTC$/, "$1T$2Z"));
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  return undefined;
};
