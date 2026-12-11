import { toText } from "./html";
import { COUNTRY, getJson, iso, type Ctx, type Query, type Source, type SourcedJob } from "./types";

interface JoobleJob { id: number | string; title: string; location: string; snippet: string; salary: string; source: string; type: string; link: string; company: string; updated: string }

export const mapJooble = (json: unknown): SourcedJob[] =>
  ((json as { jobs?: JoobleJob[] }).jobs ?? []).map((j) => ({
    source: "jooble",
    externalId: String(j.id),
    url: j.link,
    title: toText(j.title),
    company: j.company || "",
    location: j.location,
    text: toText(j.snippet),
    postedAt: iso(j.updated),
    ...(j.salary ? { salaryText: j.salary } : {}),
  }));

/**
 * Keys are per country (JOOBLE_KEY_RO, JOOBLE_KEY_DE…) and each only works on
 * its country's host: a RO key on jooble.org answers 403.
 */
export const joobleHost = (country: string) => `${country.toLowerCase() === "gb" ? "uk" : country.toLowerCase()}.jooble.org`;

const call = (country: string, key: string, q: Query, location: string, ctx: Ctx) =>
  getJson(ctx, `https://${joobleHost(country)}/api/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ keywords: q.keywords, location, radius: "40", page: "1" }),
  }).then(mapJooble);

export const jooble: Source = {
  id: "jooble",
  name: "Jooble",
  scope: "ro",
  needsKey: ["JOOBLE_KEY_RO"],
  minIntervalMin: 360,
  attribution: "Jooble",
  run: (q, ctx) => call("ro", ctx.env.JOOBLE_KEY_RO!, q, q.city ?? "Romania", ctx),
};

export const joobleAbroad: Source = {
  id: "jooble-abroad",
  name: "Jooble",
  scope: "abroad",
  minIntervalMin: 360,
  attribution: "Jooble",
  // Only the countries that have their own key; none means nothing to do. Each search is placed in its country (G3).
  run: async (q, ctx) =>
    (await Promise.all(q.scope.countries.filter((c) => ctx.env[`JOOBLE_KEY_${c.toUpperCase()}`]).map((c) => call(c, ctx.env[`JOOBLE_KEY_${c.toUpperCase()}`]!, q, COUNTRY[c]?.en ?? "", ctx)))).flat(),
};
