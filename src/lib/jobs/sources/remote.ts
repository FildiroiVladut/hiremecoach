import { toText } from "./html";
import { getJson, iso, type Source, type SourcedJob } from "./types";

/** Remote work for a foreign company, open to people living in Romania. */

export const mapHimalayas = (json: unknown): SourcedJob[] =>
  ((json as { jobs?: { guid: string; title: string; companyName: string; locationRestrictions?: string[]; description?: string; pubDate?: number | string; applicationLink: string; minSalary?: number | null; maxSalary?: number | null; currency?: string; salaryPeriod?: string }[] }).jobs ?? []).map((j) => ({
    source: "himalayas",
    externalId: j.guid,
    url: j.applicationLink,
    title: j.title,
    company: j.companyName,
    location: (j.locationRestrictions ?? []).length > 6 ? "Remote (many countries, Romania included)" : (j.locationRestrictions ?? []).join(", ") || "Remote",
    text: toText(j.description ?? ""),
    postedAt: iso(j.pubDate),
    remote: true,
    ...(j.minSalary ? { salaryText: `${j.minSalary}${j.maxSalary ? ` - ${j.maxSalary}` : ""} ${j.currency ?? ""} ${j.salaryPeriod === "annual" ? "/year" : ""}`.trim() } : {}),
  }));

export const himalayas: Source = {
  id: "himalayas",
  name: "Himalayas",
  scope: "remote",
  minIntervalMin: 360,
  attribution: "Himalayas",
  run: async (q, ctx) => mapHimalayas(await getJson(ctx, `https://himalayas.app/jobs/api/search?${new URLSearchParams({ q: q.keywords, country: "RO" })}`, ctx.env.HIMALAYAS_KEY ? { headers: { authorization: `Bearer ${ctx.env.HIMALAYAS_KEY}` } } : {})),
};

export const mapRemotive = (json: unknown): SourcedJob[] =>
  ((json as { jobs?: { id: number; url: string; title: string; company_name: string; candidate_required_location: string; description: string; publication_date: string; salary?: string }[] }).jobs ?? [])
    // Remote "USA only" and the like are not open to someone in Romania.
    .filter((j) => /worldwide|anywhere|europe|emea|romania|\beu\b/i.test(j.candidate_required_location))
    .map((j) => ({
      source: "remotive",
      externalId: String(j.id),
      url: j.url,
      title: j.title,
      company: j.company_name,
      location: j.candidate_required_location,
      text: toText(j.description),
      postedAt: iso(j.publication_date),
      remote: true,
      ...(j.salary ? { salaryText: j.salary } : {}),
    }));

export const remotive: Source = {
  id: "remotive",
  name: "Remotive",
  scope: "remote",
  minIntervalMin: 360,
  attribution: "Remotive",
  run: async (q, ctx) => mapRemotive(await getJson(ctx, `https://remotive.com/api/remote-jobs?${new URLSearchParams({ search: q.keywords, limit: "50" })}`)),
};

export const mapJobicy = (json: unknown): SourcedJob[] =>
  ((json as { jobs?: { id: number; url: string; jobTitle: string; companyName: string; jobGeo: string; jobDescription?: string; jobExcerpt?: string; pubDate: string }[] }).jobs ?? []).map((j) => ({
    source: "jobicy",
    externalId: String(j.id),
    url: j.url,
    title: toText(j.jobTitle),
    company: toText(j.companyName),
    location: j.jobGeo,
    text: toText(j.jobDescription ?? j.jobExcerpt ?? ""),
    postedAt: iso(j.pubDate),
    remote: true,
  }));

export const jobicy: Source = {
  id: "jobicy",
  name: "Jobicy",
  scope: "remote",
  minIntervalMin: 60,
  attribution: "Jobicy",
  run: async (q, ctx) => mapJobicy(await getJson(ctx, `https://jobicy.com/api/jobs?${new URLSearchParams({ tag: q.keywords, geo: "europe", count: "50" })}`)),
};
