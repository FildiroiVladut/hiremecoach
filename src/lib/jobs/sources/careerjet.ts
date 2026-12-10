import { toText } from "./html";
import { getJson, iso, type Ctx, type Query, type Source, type SourcedJob } from "./types";

interface CareerjetJob { title: string; company: string; locations: string; url: string; description: string; salary: string; date: string }

export const mapCareerjet = (json: unknown): SourcedJob[] =>
  ((json as { jobs?: CareerjetJob[] }).jobs ?? []).map((j) => ({
    source: "careerjet",
    externalId: j.url,
    url: j.url,
    title: toText(j.title),
    company: j.company || "",
    location: j.locations,
    text: toText(j.description),
    postedAt: iso(j.date),
    ...(j.salary ? { salaryText: j.salary } : {}),
  }));

async function search(q: Query, ctx: Ctx, locale: string, location: string) {
  const params = new URLSearchParams({ locale_code: locale, keywords: q.keywords, location, user_ip: q.userIp ?? "127.0.0.1", user_agent: q.userAgent ?? "Mozilla/5.0" });
  const auth = `Basic ${Buffer.from(`${ctx.env.CAREERJET_KEY}:`).toString("base64")}`;
  return mapCareerjet(await getJson(ctx, `https://search.api.careerjet.net/v4/query?${params}`, { headers: { authorization: auth } }));
}

export const careerjet: Source = {
  id: "careerjet",
  name: "Careerjet",
  scope: "ro",
  needsKey: ["CAREERJET_KEY"],
  minIntervalMin: 360,
  attribution: "Careerjet",
  // ro_RO first; some accounts only take en_RO.
  run: (q, ctx) => search(q, ctx, "ro_RO", q.city ?? "").catch(() => search(q, ctx, "en_RO", q.city ?? "")),
};
