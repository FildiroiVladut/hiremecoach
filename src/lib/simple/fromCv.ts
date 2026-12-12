import type { CvImport } from "@/lib/cv/rules";
import { parseLanguages } from "@/lib/quiz/about";
import { normalizeProfile, type Seniority, type SimpleProfile } from "./profile";

/**
 * What the rule-based CV reader (lib/cv/rules, in the browser, no AI) found,
 * as a first draft of the simple profile: experiences, skills, languages,
 * years and level, plus a proposed search (the latest roles, the latest city).
 * The person checks and fixes everything on the next screen.
 */

/** Work that counts for years and level: paid, or a placement in the trade. */
const PAID = new Set(["job", "freelance", "stagiu"]);

type Entry = CvImport["entries"][number];

const monthIndex = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return y * 12 + ((m || 1) - 1);
};

/** Years of paid work, each month once: two jobs at the same time don't add up. */
export function paidYears(entries: readonly Entry[], now = new Date()): number {
  const months = new Set<number>();
  const current = now.getFullYear() * 12 + now.getMonth();
  for (const e of entries) {
    if (!PAID.has(e.kind) || e.container || !e.start) continue;
    const from = monthIndex(e.start);
    const to = e.ongoing || !e.end ? (e.ongoing ? current : from) : monthIndex(e.end);
    for (let m = from; m <= Math.min(to, current); m++) months.add(m);
  }
  return Math.round((months.size / 12) * 10) / 10;
}

/** The level the years point to. Leading people is the person's to say: "lead" is never guessed. */
export const seniorityFor = (years: number): Seniority => (years < 1 ? "intern" : years < 3 ? "junior" : years < 6 ? "mid" : "senior");

/** Newest first: ongoing work, then by end (or start) date. */
const recency = (e: Entry) => (e.ongoing ? Number.MAX_SAFE_INTEGER : monthIndex(e.end ?? e.start ?? "0-1"));

const periodOf = (e: Entry) => {
  const from = e.start?.slice(0, 4) ?? "";
  const to = e.ongoing ? "prezent" : (e.end?.slice(0, 4) ?? "");
  return from && to && from !== to ? `${from} – ${to}` : from || to;
};

/** "Cluj-Napoca, România" → "Cluj-Napoca"; a remote job has no city. */
const cityOf = (location: string) => {
  const first = location.split(/[,;|(]/)[0]?.trim() ?? "";
  return /remote|la distanta|la distanță/i.test(first) ? "" : first;
};

export function profileFromCv(cv: CvImport, now = new Date()): SimpleProfile {
  const work = cv.entries.filter((e) => !e.container && e.role.trim()).sort((a, b) => recency(b) - recency(a));
  const paid = work.filter((e) => PAID.has(e.kind));
  const years = paidYears(cv.entries, now);
  const latest = (paid[0] ?? work[0])?.role.trim() ?? "";
  const wholeYears = Math.round(years);
  return normalizeProfile({
    person: {
      name: "",
      headline: latest ? (wholeYears ? `${latest} · ${wholeYears} ${wholeYears === 1 ? "an" : "ani"}` : latest) : cv.headline,
      seniority: seniorityFor(years),
      yearsExperience: years,
      languages: parseLanguages(cv.languages),
      skills: cv.skills.map((s) => s.name),
      experiences: work.slice(0, 15).map((e) => ({
        title: e.role,
        company: e.organization,
        period: periodOf(e),
        summary: e.result ? `${e.description} ${e.result}`.trim() : e.description,
      })),
    },
    search: {
      // The roles of the latest two paid jobs: the trade the person is in now.
      titles: paid.slice(0, 2).map((e) => e.role),
      cities: [paid.map((e) => cityOf(e.location)).find(Boolean) ?? ""],
      remote: "also",
    },
  });
}
