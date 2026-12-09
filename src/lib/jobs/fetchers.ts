import "server-only";
import type { PostingInput } from "./match";

/**
 * Readers for the job boards with a public API. Both ask for a link back to
 * the original posting and the source's name, so the UI always shows them.
 */
export interface FetchedPosting extends PostingInput {
  externalId: string;
  url: string;
  postedAt: Date | null;
}

const USER_AGENT = "HireMeCoach (open-source job search assistant)";

export const stripHtml = (html: string) =>
  html
    .replace(/<\s*(br|\/p|\/li|\/h\d)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "application/json" }, signal: AbortSignal.timeout(12_000), cache: "no-store" });
  if (!res.ok) throw new Error(`${new URL(url).host} a răspuns ${res.status}`);
  return res.json();
}

interface RemotiveJob {
  id: number;
  url: string;
  title: string;
  company_name: string;
  candidate_required_location: string;
  salary: string;
  description: string;
  publication_date: string;
}

export async function fetchRemotive(keyword: string, limit = 15): Promise<FetchedPosting[]> {
  const data = (await getJson(`https://remotive.com/api/remote-jobs?search=${encodeURIComponent(keyword)}&limit=${limit}`)) as { jobs?: RemotiveJob[] };
  return (data.jobs ?? []).map((j) => ({
    externalId: `remotive:${j.id}`,
    url: j.url,
    title: j.title,
    company: j.company_name,
    location: j.candidate_required_location || "Remote",
    remote: true,
    salary: j.salary || null,
    description: stripHtml(j.description).slice(0, 8000),
    postedAt: j.publication_date ? new Date(j.publication_date) : null,
  }));
}

interface ArbeitnowJob {
  slug: string;
  url: string;
  title: string;
  company_name: string;
  location: string;
  remote: boolean;
  description: string;
  created_at: number;
}

/** Arbeitnow has no search: one page of the newest jobs, filtered here by the keywords. */
export async function fetchArbeitnow(keywords: string[]): Promise<FetchedPosting[]> {
  const data = (await getJson("https://www.arbeitnow.com/api/job-board-api")) as { data?: ArbeitnowJob[] };
  const wanted = keywords.map((k) => k.toLowerCase()).filter((k) => k.length > 2);
  return (data.data ?? [])
    .filter((j) => wanted.some((k) => j.title.toLowerCase().includes(k)))
    .slice(0, 25)
    .map((j) => ({
      externalId: `arbeitnow:${j.slug}`,
      url: j.url,
      title: j.title,
      company: j.company_name,
      location: j.location || (j.remote ? "Remote" : ""),
      remote: Boolean(j.remote),
      salary: null,
      description: stripHtml(j.description).slice(0, 8000),
      postedAt: j.created_at ? new Date(j.created_at * 1000) : null,
    }));
}
