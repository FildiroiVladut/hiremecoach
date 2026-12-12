import { z } from "zod";
import { CEFR_LEVELS, CURRENCIES, SALARY_PERIODS } from "@/lib/quiz/about";

/**
 * The simple flow's whole profile: who the person is (read from the CV) and
 * what they search for (proposed from the CV, confirmed on one screen).
 *
 * Two schemas: `CvReadingSchema` is what the AI fills (structured outputs take
 * no numeric bounds, so ranges live in the descriptions), and
 * `SimpleProfileSchema` is what is saved, with every bound checked.
 * `normalizeProfile` turns the first into the second.
 */

/** The same five levels a job ad is read with (lib/jobs/parse). */
export const SENIORITIES = ["intern", "junior", "mid", "senior", "lead"] as const;
export type Seniority = (typeof SENIORITIES)[number];

export const REMOTE_PREFS = ["no", "also", "only"] as const;
export type RemotePref = (typeof REMOTE_PREFS)[number];
export const REMOTE_LABELS: Record<RemotePref, string> = { no: "Doar la birou", also: "Birou sau remote", only: "Doar remote" };

export const CONTRACTS = ["full-time", "part-time", "contract", "internship"] as const;
export type Contract = (typeof CONTRACTS)[number];
export const CONTRACT_LABELS: Record<Contract, string> = {
  "full-time": "Normă întreagă",
  "part-time": "Part-time",
  contract: "Contract / freelance",
  internship: "Internship",
};

const Language = z.object({
  code: z.string().describe("Cod ISO 639-1, litere mici: ro, en, ru, de…"),
  level: z.enum(CEFR_LEVELS).describe("Nivel CEFR; „nativ” pentru limba maternă"),
});

const Experience = z.object({
  title: z.string().describe("Postul, cum e scris în CV"),
  company: z.string().describe("Firma; gol dacă lipsește"),
  period: z.string().describe("Perioada, scurt: „2021 – prezent”"),
  summary: z.string().describe("O frază: ce a făcut concret, cu cifre dacă există în CV"),
});

/** What the AI returns from a CV. */
export const CvReadingSchema = z.object({
  person: z.object({
    name: z.string().describe("Numele din CV; gol dacă lipsește"),
    headline: z.string().describe("O linie: rolul principal și anii, ex. „Frontend Developer · 4 ani”"),
    seniority: z.enum(SENIORITIES).describe("Nivelul real după ani și responsabilități, nu după titlu; „lead” doar dacă a condus oameni"),
    yearsExperience: z.number().describe("Anii de muncă plătită în domeniul principal, 0–50; perioadele suprapuse o singură dată"),
    languages: z.array(Language),
    skills: z.array(z.string()).describe("8–20 skilluri concrete, nume scurte (React, Negociere B2B, HACCP), cele mai importante primele"),
    experiences: z.array(Experience).describe("Experiențele de muncă, cea mai recentă prima, maxim 10"),
  }),
  search: z.object({
    titles: z
      .array(z.string())
      .describe("2–4 titluri de post pentru căutare, cum apar pe job boarduri, în limba pieței (română pentru România): rolul actual și pasul firesc următor"),
    cities: z.array(z.string()).describe("Orașul din CV, dacă apare; altfel gol"),
    remote: z.enum(REMOTE_PREFS).describe("„also” dacă meseria se poate face remote, altfel „no”"),
  }),
});
export type CvReading = z.infer<typeof CvReadingSchema>;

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

/** The AI's reading, made safe to save: trimmed, deduplicated, clamped. The search's own choices start empty. */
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
      remote: r.search.remote,
      contracts: [],
      minSalary: null,
      exclude: [],
    },
  };
}

/** A short, stable fingerprint of what the ranking depends on: a new one ranks the jobs again. */
export function profileHash(p: SimpleProfile): string {
  const key = JSON.stringify([p.person.seniority, p.person.yearsExperience, p.person.skills, p.person.languages, p.search]);
  // FNV-1a, 32 bit: enough to tell two versions of one person's profile apart.
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
