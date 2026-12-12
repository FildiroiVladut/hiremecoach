import type { ParsedJob } from "@/lib/jobs/parse";
import type { Contract, Seniority, SimpleProfile } from "./profile";

/**
 * The simple flow's search logic, pure (no I/O, no runtime imports, so it is
 * tested on its own): what to ask the sources, which jobs break the person's
 * choices, and a first score before the AI ranks the best ones.
 *
 * Every choice on the confirm screen is a hard filter here: a job that breaks
 * one never reaches the list. The score only orders what is left.
 */

/** One search sent to the sources: a title, in a city or remote. */
export interface PlannedSearch {
  keywords: string;
  /** Unset: the whole country. */
  city?: string;
  remote: boolean;
}

/** Most searches one build sends: Jooble's free plan counts every one. */
export const MAX_SEARCHES = 6;

/**
 * Each title in each city (or the whole country when no city is set), plus
 * each title remote when remote is wanted. The first title is searched
 * everywhere before the second: the cap cuts the least important searches.
 */
export function plannedSearches(p: SimpleProfile, max = MAX_SEARCHES): PlannedSearch[] {
  const { titles, cities, remote } = p.search;
  const places: { city?: string; remote: boolean }[] = [
    ...(remote === "only" ? [] : cities.length ? cities.map((city) => ({ city, remote: false })) : [{ remote: false }]),
    ...(remote === "no" ? [] : [{ remote: true }]),
  ];
  return titles.flatMap((keywords) => places.map((place) => ({ keywords, ...place }))).slice(0, max);
}

/** Lower case, no diacritics, punctuation as spaces. */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();

/** Whole words only: "java" is not in "javascript", "auto" is not in "automatizare". */
export const hasWords = (hay: string, needle: string) => {
  const n = fold(needle);
  return !!n && ` ${fold(hay)} `.includes(` ${n} `);
};

/** What the filters and the score read from a stored job. */
export interface JobFacts {
  title: string;
  company: string;
  location: string;
  remote: boolean;
  text: string;
  parsed: ParsedJob | null;
}

const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2", "nativ"];
const LEVELS: Seniority[] = ["intern", "junior", "mid", "senior", "lead"];

const CONTRACT_WORDS: [Contract, RegExp][] = [
  ["part-time", /\b(?:part[\s-]?time|jumatate de norma|norma partiala|4 ore)\b/],
  ["internship", /\b(?:intern(?:ship)?|stagiu|stagiar|practica|trainee)\b/],
  ["contract", /\b(?:freelance|freelancer|pfa|b2b|contractor|contract de colaborare)\b/],
  ["full-time", /\b(?:full[\s-]?time|norma intreaga|8 ore)\b/],
];

/** The contract kinds a job names; empty when it names none (then it is not filtered on it). */
export const contractsOf = (title: string, text: string): Contract[] => {
  const t = fold(`${title} ${text}`);
  return CONTRACT_WORDS.filter(([, re]) => re.test(t)).map(([k]) => k);
};

const isRemote = (j: JobFacts) => j.remote || j.parsed?.place.remote === "yes" || /\bremote\b/.test(fold(j.location));

/** A city of the person's list in the job's place: "Cluj-Napoca, RO" answers "Cluj". */
function inCities(j: JobFacts, cities: readonly string[]): boolean | null {
  const where = fold([j.location, j.parsed?.place.city ?? ""].join(" "));
  if (!where) return null;
  return cities.some((c) => {
    const city = fold(c);
    const first = city.split(" ")[0];
    return ` ${where} `.includes(` ${city} `) || (first.length >= 4 && ` ${where} `.includes(` ${first} `));
  });
}

/**
 * Why the job breaks one of the person's choices, or null when it breaks none.
 * `minEur` / `jobEur`: the person's minimum and the ad's top salary, both EUR a month.
 */
export function rejectReason(j: JobFacts, p: SimpleProfile, money: { minEur: number | null; jobEur: number | null } = { minEur: null, jobEur: null }): string | null {
  const s = p.search;
  const remote = isRemote(j);
  const hybrid = j.parsed?.place.remote === "hybrid";

  if (remote && !hybrid) {
    if (s.remote === "no") return "E remote; tu ai ales doar la birou.";
  } else {
    if (s.remote === "only") return "Nu e remote.";
    if (s.cities.length && inCities(j, s.cities) === false) return `E în ${j.location || "alt oraș"}, nu în ${s.cities.join(" / ")}.`;
  }

  if (s.contracts.length) {
    const kinds = contractsOf(j.title, j.text);
    if (kinds.length && !kinds.some((k) => s.contracts.includes(k))) return `E ${kinds.join(" / ")}.`;
  }

  if (money.minEur && money.jobEur && money.jobEur < money.minEur) return "Salariul din anunț e sub minimul tău.";

  for (const l of j.parsed?.languages ?? []) {
    if (!l.must) continue;
    const have = CEFR.indexOf(p.person.languages.find((x) => x.code === l.lang)?.level ?? "");
    const need = CEFR.indexOf(l.level ?? "B1");
    if (have < 0 || need - have >= 2) return `Cere ${l.lang.toUpperCase()} ${l.level ?? "B1"}.`;
  }

  const lvl = j.parsed?.seniority;
  if (lvl) {
    const gap = LEVELS.indexOf(lvl) - LEVELS.indexOf(p.person.seniority);
    if (gap >= 2) return `E pentru ${lvl}; tu ești ${p.person.seniority}.`;
    if (gap <= -2) return `E pentru ${lvl}, sub nivelul tău.`;
  }

  const hay = `${j.title} ${j.text}`;
  const bad = s.exclude.find((w) => hasWords(hay, w));
  if (bad) return `Conține „${bad}”.`;

  return null;
}

const STOP = new Set(["si", "de", "la", "in", "cu", "pe", "and", "of", "the", "for", "with", "a", "m", "f", "d"]);
const words = (s: string) => new Set(fold(s).split(" ").filter((w) => w.length > 1 && !STOP.has(w)));

/** Share of the search title's words found in the job's title, best title wins. 0–1. */
export function titleFit(jobTitle: string, titles: readonly string[]): number {
  const job = words(jobTitle);
  let best = 0;
  for (const t of titles) {
    const want = words(t);
    if (!want.size) continue;
    const hit = [...want].filter((w) => job.has(w)).length;
    best = Math.max(best, hit / want.size);
  }
  return best;
}

export interface QuickScore {
  score: number;
  /** The person's skills the ad names. */
  matched: string[];
}

/**
 * A first score, 0–100, from the title and the skills the ad names: half each.
 * It orders the jobs before the AI reads the best ones, and stands in for the
 * AI when there is no key.
 */
export function quickScore(j: JobFacts, p: SimpleProfile): QuickScore {
  const hay = `${j.title} ${j.text}`;
  const matched = p.person.skills.filter((s) => hasWords(hay, s));
  // Eight named skills count as full coverage: ads rarely list more of anyone's.
  const skills = p.person.skills.length ? Math.min(1, matched.length / Math.min(8, p.person.skills.length)) : 0;
  const score = Math.round(100 * (0.5 * titleFit(j.title, p.search.titles) + 0.5 * skills));
  return { score, matched };
}

/** The reasons a card shows without the AI: the skills the ad names. */
export const quickWhy = (q: QuickScore): string[] => (q.matched.length ? [`Anunțul cere ${q.matched.slice(0, 5).join(", ")}: le ai în CV.`] : []);
