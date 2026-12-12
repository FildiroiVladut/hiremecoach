import { z } from "zod";
import { CEFR_LEVELS, CURRENCIES, SALARY_PERIODS } from "@/lib/quiz/about";

/**
 * The simple flow's whole profile: who the person is (read from the CV by the
 * rules in lib/cv/rules, no AI) and what they search for (proposed from the
 * CV, confirmed on one screen).
 *
 * `CvReading` is a raw first draft (from the CV or the example); it goes
 * through `normalizeProfile` into `SimpleProfile`, which is what is saved,
 * with every bound checked by `SimpleProfileSchema`.
 */

/** The same five levels a job ad is read with (lib/jobs/parse). */
export const SENIORITIES = ["intern", "junior", "mid", "senior", "lead"] as const;
export type Seniority = (typeof SENIORITIES)[number];

export const REMOTE_PREFS = ["no", "also", "only"] as const;
export type RemotePref = (typeof REMOTE_PREFS)[number];
export const REMOTE_LABELS: Record<RemotePref, string> = { no: "Doar la birou", also: "Birou sau remote", only: "Doar remote" };

/** Where the non-remote searches look: Romania, or a country an abroad source covers (Jooble with its key, Adzuna). */
export const SEARCH_COUNTRIES = ["ro", "it", "de", "at", "nl", "gb", "fr", "es", "be", "ch", "pl"] as const;
export type SearchCountry = (typeof SEARCH_COUNTRIES)[number];
export const COUNTRY_LABELS: Record<SearchCountry, string> = {
  ro: "România",
  it: "Italia",
  de: "Germania",
  at: "Austria",
  nl: "Olanda",
  gb: "Marea Britanie",
  fr: "Franța",
  es: "Spania",
  be: "Belgia",
  ch: "Elveția",
  pl: "Polonia",
};

export const CONTRACTS = ["full-time", "part-time", "contract", "internship"] as const;
export type Contract = (typeof CONTRACTS)[number];
export const CONTRACT_LABELS: Record<Contract, string> = {
  "full-time": "Normă întreagă",
  "part-time": "Part-time",
  contract: "Contract / freelance",
  internship: "Internship",
};

/** A first draft of the profile, before cleaning: lists may hold duplicates, empty items, odd numbers. */
export interface CvReading {
  person: {
    name: string;
    headline: string;
    seniority: Seniority;
    yearsExperience: number;
    languages: { code: string; level: (typeof CEFR_LEVELS)[number] }[];
    skills: string[];
    experiences: { title: string; company: string; period: string; summary: string }[];
  };
  search: { titles: string[]; cities: string[]; remote: RemotePref; country?: SearchCountry };
}

const text = (max: number) => z.string().trim().max(max);

export const SimpleProfileSchema = z.object({
  person: z.object({
    name: text(120),
    headline: text(160),
    seniority: z.enum(SENIORITIES),
    yearsExperience: z.number().min(0).max(60),
    languages: z.array(z.object({ code: z.string().regex(/^[a-z]{2,3}$/), level: z.enum(CEFR_LEVELS) })).max(12),
    skills: z.array(text(60).min(1)).max(40),
    experiences: z
      .array(z.object({ title: text(120), company: text(120), period: text(60), summary: text(400) }))
      .max(15),
  }),
  search: z.object({
    titles: z.array(text(80).min(2)).min(1).max(5),
    cities: z.array(text(80).min(2)).max(5),
    /** Profiles saved before the country was asked search Romania. */
    country: z.enum(SEARCH_COUNTRIES).default("ro"),
    remote: z.enum(REMOTE_PREFS),
    contracts: z.array(z.enum(CONTRACTS)).max(CONTRACTS.length),
    /** Per month or per hour; null when the person names no minimum. */
    minSalary: z.object({ amount: z.number().positive().max(1_000_000), currency: z.enum(CURRENCIES), period: z.enum(SALARY_PERIODS) }).nullable(),
    /** Words a job must not contain ("vânzări la telefon", "ture de noapte"). */
    exclude: z.array(text(60).min(2)).max(10),
  }),
});
export type SimpleProfile = z.infer<typeof SimpleProfileSchema>;

/** Same text twice (case and spaces aside) once, empty ones out, at most `max`. */
export function uniq(list: readonly string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const v = raw.replace(/\s+/g, " ").trim();
    const k = v.toLowerCase();
    if (!v || seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

const clip = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** A draft made safe to save: trimmed, deduplicated, clamped. The search's own choices start empty. */
export function normalizeProfile(r: CvReading): SimpleProfile {
  const p = r.person;
  const titles = uniq(r.search.titles.map((t) => clip(t, 80)).filter((t) => t.length >= 2), 5);
  return {
    person: {
      name: clip(p.name, 120),
      headline: clip(p.headline, 160),
      seniority: p.seniority,
      yearsExperience: Math.max(0, Math.min(60, Math.round(Number.isFinite(p.yearsExperience) ? p.yearsExperience : 0))),
      languages: p.languages
        .map((l) => ({ code: l.code.trim().toLowerCase(), level: l.level }))
        .filter((l, i, all) => /^[a-z]{2,3}$/.test(l.code) && all.findIndex((x) => x.code === l.code) === i)
        .slice(0, 12),
      skills: uniq(p.skills.map((s) => clip(s, 60)), 40),
      experiences: p.experiences.slice(0, 15).map((e) => ({
        title: clip(e.title, 120),
        company: clip(e.company, 120),
        period: clip(e.period, 60),
        summary: clip(e.summary, 400),
      })),
    },
    search: {
      // A CV with no readable role still needs one search: the headline's first part.
      titles: titles.length ? titles : uniq([clip(p.headline.split(/[·,|–-]/)[0] ?? "", 80)].filter((t) => t.length >= 2), 1),
      cities: uniq(r.search.cities.map((c) => clip(c, 80)).filter((c) => c.length >= 2), 5),
      country: r.search.country ?? "ro",
      remote: r.search.remote,
      contracts: [],
      minSalary: null,
      exclude: [],
    },
  };
}
