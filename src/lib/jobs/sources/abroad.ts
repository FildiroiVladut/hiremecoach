import { toText } from "./html";
import { getJson, iso, type Source, type SourcedJob } from "./types";

/** Jobs in another country: only when the person picks "Abroad". */

const ADZUNA = new Set(["gb", "de", "nl", "fr", "it", "pl", "at", "be", "es", "ch"]);

export const mapAdzuna = (json: unknown): SourcedJob[] =>
  ((json as { results?: { id: string; title: string; description: string; redirect_url: string; created: string; company?: { display_name?: string }; location?: { display_name?: string }; salary_min?: number; salary_max?: number }[] }).results ?? []).map((j) => ({
    source: "adzuna",
    externalId: j.id,
    url: j.redirect_url,
    title: toText(j.title),
    company: j.company?.display_name ?? "",
    location: j.location?.display_name ?? "",
    text: toText(j.description),
    postedAt: iso(j.created),
    ...(j.salary_min ? { salaryText: `${j.salary_min}${j.salary_max ? ` - ${j.salary_max}` : ""} /year` } : {}),
  }));

export const adzuna: Source = {
  id: "adzuna",
  name: "Adzuna",
  scope: "abroad",
  needsKey: ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"],
  minIntervalMin: 360,
  attribution: "Adzuna",
  run: async (q, ctx) =>
    (
      await Promise.all(
        q.scope.countries
          .filter((c) => ADZUNA.has(c))
          .map(async (c) => mapAdzuna(await getJson(ctx, `https://api.adzuna.com/v1/api/jobs/${c}/search/1?${new URLSearchParams({ app_id: ctx.env.ADZUNA_APP_ID!, app_key: ctx.env.ADZUNA_APP_KEY!, what: q.keywords, results_per_page: "30" })}`))),
      )
    ).flat(),
};

export const mapArbeitnow = (json: unknown): SourcedJob[] =>
  ((json as { data?: { slug: string; company_name: string; title: string; description: string; remote: boolean; url: string; location: string; created_at: number }[] }).data ?? []).map((j) => ({
    source: "arbeitnow",
    externalId: j.slug,
    url: j.url,
    title: j.title,
    company: j.company_name,
    location: j.location,
    text: toText(j.description),
    postedAt: iso(j.created_at),
    remote: j.remote,
  }));

const words = (s: string) => s.toLowerCase().split(/\s+/).filter((w) => w.length > 2);

export const arbeitnow: Source = {
  id: "arbeitnow",
  name: "Arbeitnow",
  scope: "abroad",
  minIntervalMin: 360,
  attribution: "Arbeitnow",
  commercial: false,
  // The feed has no search: keep the jobs whose title shares a word with the query.
  run: async (q, ctx) => mapArbeitnow(await getJson(ctx, "https://www.arbeitnow.com/api/job-board-api")).filter((j) => words(q.keywords).some((w) => j.title.toLowerCase().includes(w))),
};
