import { headers } from "next/headers";
import { adKey } from "@/lib/jobs/queries";
import { dbCache } from "@/lib/jobs/jobStore";
import { drawJobs, SOURCES, type Query, type SourcedJob } from "@/lib/jobs/sources/index";
import { ADS_PER_CV, ETALON_CVS, type EtalonSearch } from "@/lib/etalon/cvs";

/**
 * SPEC Phase 0: collects the etalon's real ads once, as a JSON download.
 * Never in production. /api/etalon?cv=vladut (or avocat, mecanic, hr, all).
 * Each source keeps its own cache and Jooble's daily limit (lib/jobs/sources).
 */
export const maxDuration = 300;

const SOURCES_FOR: Record<EtalonSearch["where"], string[]> = {
  ro: ["jooble", "careerjet"],
  remote: ["himalayas", "remotive", "jobicy"],
  abroad: ["jooble-abroad", "adzuna", "arbeitnow"],
};

interface EtalonAd {
  n: number;
  source: string;
  externalId: string;
  foundWith: string;
  title: string;
  company: string;
  location: string;
  url: string;
  postedAt: string | null;
  salary: string | null;
  text: string;
}

export async function GET(req: Request) {
  if (process.env.VERCEL_ENV === "production") return new Response("Not found", { status: 404 });
  const wanted = new URL(req.url).searchParams.get("cv") ?? "all";
  const cvs = ETALON_CVS.filter((c) => wanted === "all" || c.id === wanted);
  if (!cvs.length) return Response.json({ error: `cv necunoscut: ${wanted}`, cvs: ETALON_CVS.map((c) => c.id) }, { status: 400 });

  const h = await headers();
  const ctx = { env: process.env, fetch };
  const cache = dbCache();
  const out = [];
  for (const cv of cvs) {
    const found: { s: EtalonSearch; jobs: SourcedJob[] }[] = [];
    const errors: string[] = [];
    const skipped: string[] = [];
    // Jooble one call after another (it times out when asked many at once); the rest in parallel.
    for (const s of cv.searches) {
      const q: Query = {
        keywords: s.keywords,
        city: s.where === "ro" ? cv.city : undefined,
        scope: { ro: true, remote: s.where === "remote", abroad: s.where === "abroad", countries: s.country ? [s.country] : [] },
        atsBoards: [],
        userIp: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined,
        userAgent: h.get("user-agent") ?? undefined,
      };
      const sources = SOURCES.filter((x) => SOURCES_FOR[s.where].includes(x.id));
      // Jooble abroad answers nothing, silently, without the country's own key: say so.
      if (s.country && !ctx.env[`JOOBLE_KEY_${s.country.toUpperCase()}`]) skipped.push(`jooble-abroad: no key JOOBLE_KEY_${s.country.toUpperCase()}`);
      const draw = await drawJobs(q, { cache, ctx, sources });
      found.push({ s, jobs: draw.jobs });
      errors.push(...draw.errors.map((e) => `${e.source} · ${s.keywords}: ${e.message}`));
      skipped.push(...draw.skipped.filter((x) => x.reason !== "scope").map((x) => `${x.source}: ${x.reason}`));
    }
    // Round-robin over the searches, each ad once: every search gets its place in the pool.
    const seen = new Set<string>();
    const ads: EtalonAd[] = [];
    for (let i = 0; ads.length < ADS_PER_CV && found.some((f) => i < f.jobs.length); i++) {
      for (const f of found) {
        const j = f.jobs[i];
        if (!j || ads.length >= ADS_PER_CV) continue;
        const key = j.company ? adKey({ title: j.title, company: j.company, location: j.location ?? "" }) : `${j.source}|${j.externalId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        ads.push({
          n: ads.length + 1,
          source: j.source,
          externalId: j.externalId,
          foundWith: `${f.s.keywords} (${f.s.where}${f.s.country ? ` ${f.s.country}` : ""})`,
          title: j.title,
          company: j.company,
          location: j.location ?? "",
          url: j.url,
          postedAt: j.postedAt ?? null,
          salary: j.salaryText ?? null,
          text: j.text.slice(0, 2500),
        });
      }
    }
    out.push({ id: cv.id, label: cv.label, file: cv.file, searches: cv.searches, found: found.reduce((a, f) => a + f.jobs.length, 0), errors, skipped: [...new Set(skipped)], ads });
  }
  const body = JSON.stringify({ generatedAt: new Date().toISOString(), cvs: out }, null, 1);
  return new Response(body, {
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="etalon-${wanted}.json"`, "cache-control": "no-store" },
  });
}
