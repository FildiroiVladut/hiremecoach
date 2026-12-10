import { toText } from "./html";
import { getJson, inRomania, iso, type Ctx, type Source, type SourcedJob } from "./types";

/** Companies' own public job boards (from the packs), filtered to Romania. */

type Mapper = (json: unknown, slug: string) => SourcedJob[];
const job = (j: Omit<SourcedJob, "source">): SourcedJob => ({ source: "ats", ...j });

export const ATS_MAPPERS: Record<string, { url: (slug: string) => string; map: Mapper }> = {
  greenhouse: {
    url: (s) => `https://boards-api.greenhouse.io/v1/boards/${s}/jobs?content=true`,
    map: (json, slug) =>
      ((json as { jobs?: { id: number; title: string; absolute_url: string; location?: { name: string }; content?: string; updated_at?: string; company_name?: string }[] }).jobs ?? []).map((j) =>
        job({ externalId: `greenhouse:${slug}:${j.id}`, url: j.absolute_url, title: j.title, company: j.company_name ?? slug, location: j.location?.name ?? "", text: toText(j.content ?? ""), postedAt: iso(j.updated_at) }),
      ),
  },
  lever: {
    url: (s) => `https://api.lever.co/v0/postings/${s}?mode=json`,
    map: (json, slug) =>
      ((json as { id: string; text: string; hostedUrl: string; categories?: { location?: string }; descriptionPlain?: string; createdAt?: number; workplaceType?: string }[]) ?? []).map((j) =>
        job({ externalId: `lever:${slug}:${j.id}`, url: j.hostedUrl, title: j.text, company: slug, location: j.categories?.location ?? "", text: j.descriptionPlain ?? "", postedAt: iso(j.createdAt), remote: j.workplaceType === "remote" }),
      ),
  },
  ashby: {
    url: (s) => `https://api.ashbyhq.com/posting-api/job-board/${s}`,
    map: (json, slug) =>
      ((json as { jobs?: { id: string; title: string; jobUrl: string; location?: string; secondaryLocations?: { location: string }[]; descriptionPlain?: string; publishedAt?: string; isRemote?: boolean }[] }).jobs ?? []).map((j) =>
        job({ externalId: `ashby:${slug}:${j.id}`, url: j.jobUrl, title: j.title, company: slug, location: [j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)].filter(Boolean).join(", "), text: j.descriptionPlain ?? "", postedAt: iso(j.publishedAt), remote: !!j.isRemote }),
      ),
  },
  smartrecruiters: {
    url: (s) => `https://api.smartrecruiters.com/v1/companies/${s}/postings?country=ro&limit=100`,
    map: (json, slug) =>
      ((json as { content?: { id: string; name: string; company?: { name: string }; location?: { city?: string; country?: string; remote?: boolean }; releasedDate?: string; experienceLevel?: { label: string }; function?: { label: string } }[] }).content ?? []).map((j) =>
        job({
          externalId: `smartrecruiters:${slug}:${j.id}`,
          url: `https://jobs.smartrecruiters.com/${slug}/${j.id}`,
          title: j.name,
          company: j.company?.name ?? slug,
          location: [j.location?.city, j.location?.country?.toUpperCase()].filter(Boolean).join(", "),
          // The list has no description; the title, level and function are what we can read without a second call.
          text: [j.experienceLevel?.label, j.function?.label].filter(Boolean).join("\n"),
          postedAt: iso(j.releasedDate),
          remote: !!j.location?.remote,
        }),
      ),
  },
  recruitee: {
    url: (s) => `https://${s}.recruitee.com/api/offers`,
    map: (json, slug) =>
      ((json as { offers?: { id: number; title: string; careers_url: string; location?: string; country_code?: string; description?: string; requirements?: string; published_at?: string; remote?: boolean }[] }).offers ?? []).map((j) =>
        job({ externalId: `recruitee:${slug}:${j.id}`, url: j.careers_url, title: j.title, company: slug, location: [j.location, j.country_code].filter(Boolean).join(", "), text: toText(`${j.description ?? ""}\n${j.requirements ?? ""}`), postedAt: iso(j.published_at), remote: !!j.remote }),
      ),
  },
};

export async function fetchBoard(kind: string, slug: string, ctx: Ctx): Promise<SourcedJob[]> {
  const m = ATS_MAPPERS[kind];
  if (!m) return [];
  return m.map(await getJson(ctx, m.url(slug)), slug).filter((j) => inRomania(j.location ?? ""));
}

export const ats: Source = {
  id: "ats",
  name: "Company boards",
  scope: "ro",
  minIntervalMin: 360,
  attribution: "the company's own careers page",
  // A board that fails is dropped; the others still count.
  run: async (q, ctx) => (await Promise.allSettled(q.atsBoards.map((b) => fetchBoard(b.kind, b.slug, ctx)))).flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
};
