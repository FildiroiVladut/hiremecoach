import type { ParsedJob } from "@/lib/jobs/parse";
import type { Contract, Seniority, SimpleProfile } from "./profile";

/**
 * The simple flow's search logic, pure (no I/O, no AI, no runtime imports,
 * so it is tested on its own): what to ask the sources, which jobs break the
 * person's choices, and how well each one left fits.
 *
 * Every choice on the confirm screen is a hard filter here: a job that breaks
 * one never reaches the list. The score only orders what is left.
 */

/** One search sent to the sources: a title, in a city of a country, or remote. */
export interface PlannedSearch {
  keywords: string;
  /** Unset: the whole country. */
  city?: string;
  remote: boolean;
  /** ISO code, lower case: where the non-remote search looks. */
  country: string;
}

/** Most searches one build sends: Jooble's free plan counts every one. */
export const MAX_SEARCHES = 6;

/**
 * Each title in each city (or the whole country when no city is set), plus
 * each title remote when remote is wanted. The first title is searched
 * everywhere before the second: the cap cuts the least important searches.
 */
export function plannedSearches(p: SimpleProfile, max = MAX_SEARCHES): PlannedSearch[] {
  const { titles, cities, remote, country } = p.search;
  const places: { city?: string; remote: boolean; country: string }[] = [
    ...(remote === "only" ? [] : cities.length ? cities.map((city) => ({ city, remote: false, country })) : [{ remote: false, country }]),
    ...(remote === "no" ? [] : [{ remote: true, country }]),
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

/** Words that say how senior or what kind, not what the job is: "Senior", "Private", "Lead". */
const QUALIFIERS = new Set(["senior", "junior", "mid", "lead", "head", "principal", "staff", "private", "intern", "trainee", "sr", "jr", "ii", "iii", "sef", "asistent", "assistant"]);

/**
 * The job's title shares a real word with one of the wanted titles: "Sous Chef"
 * is near "Private Chef", "Tech Lead" is not (only "lead"/"private" would link them).
 */
export function titleRelevant(jobTitle: string, titles: readonly string[]): boolean {
  const job = words(jobTitle);
  return titles.some((t) => [...words(t)].some((w) => w.length >= 3 && !QUALIFIERS.has(w) && job.has(w)));
}

/**
 * Why the job breaks one of the person's choices, or null when it breaks none.
 * `minEur` / `jobEur`: the person's minimum and the ad's top salary, both EUR a month.
 */
export function rejectReason(j: JobFacts, p: SimpleProfile, money: { minEur: number | null; jobEur: number | null } = { minEur: null, jobEur: null }): string | null {
  const s = p.search;
  // A board's own search can bring anything ("Private Chef" → "Tech Lead"): the title decides.
  if (!titleRelevant(j.title, s.titles)) return "Titlul nu seamănă cu posturile tale.";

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

export interface JobScore {
  /** 0–100. */
  score: number;
  /** Short reasons the card shows, from the CV and the ad. */
  why: string[];
  /** What the ad asks for that the CV doesn't show: must-haves first. At most 3. */
  missing: string[];
}

/** How the ad names a requirement: its own words when the reader kept them. */
const reqName = (r: ParsedJob["reqs"][number]) => r.term ?? r.label;

/** Requirements too general to be proven by a skill that merely contains the word: "Kitchen leadership" doesn't prove "leadership" in a tech ad. */
const GENERAL = new Set(
  ["leadership", "management", "communication", "comunicare", "teamwork", "team work", "lucru in echipa", "organizare", "organization", "planning", "planificare", "negotiation", "negociere", "sales", "vanzari", "customer service", "problem solving", "training", "coaching"].map((w) => fold(w)),
);

/**
 * A person's skill answers a requirement when the ad's words contain the skill
 * ("React" answers "React.js"), or the skill contains a specific requirement
 * ("Excel avansat" answers "Excel"), never a general one. Whole words only:
 * "Java" doesn't answer "JavaScript".
 */
export const answers = (skill: string, req: { term?: string; label: string }) =>
  [req.term, req.label].some((name) => !!name && (hasWords(name, skill) || (!GENERAL.has(fold(name)) && hasWords(skill, name))));

/** Weights of the score: the title, the skills, the level. */
export const SCORE_WEIGHTS = { title: 0.45, skills: 0.4, level: 0.15 } as const;
/** Under this many requirements the ad names, the skills are counted in its text instead. */
const MIN_STATED = 3;

/**
 * How well a job that passed the filters fits, 0–100, with the reasons. No AI:
 * - title: the share of a wanted title's words in the job's title;
 * - skills: the share of the ad's own requirements (as read by lib/jobs/parse)
 *   the person's skills answer, weighted; an ad naming fewer than three is
 *   read for the person's skills in its text instead (eight count as all);
 * - level: same level 1, one step away 0.6, not stated 0.75.
 */
export function scoreJob(j: JobFacts, p: SimpleProfile): JobScore {
  const skills = p.person.skills;
  const stated = (j.parsed?.reqs ?? []).filter((r) => r.kind !== "inferred");
  let skillPart: number;
  let matched: string[];
  let missing: string[] = [];
  if (stated.length >= MIN_STATED) {
    const have = stated.map((r) => ({ r, skill: skills.find((s) => answers(s, r)) }));
    const total = stated.reduce((a, r) => a + r.weight, 0);
    skillPart = total ? have.filter((x) => x.skill).reduce((a, x) => a + x.r.weight, 0) / total : 0;
    matched = [...new Set(have.flatMap((x) => (x.skill ? [x.skill] : [])))];
    missing = have
      .filter((x) => !x.skill)
      .sort((a, b) => Number(b.r.kind === "must") - Number(a.r.kind === "must") || b.r.weight - a.r.weight)
      .map((x) => reqName(x.r));
    missing = [...new Set(missing)].slice(0, 3);
  } else {
    const hay = `${j.title} ${j.text}`;
    matched = skills.filter((s) => hasWords(hay, s));
    skillPart = skills.length ? Math.min(1, matched.length / Math.min(8, skills.length)) : 0;
  }

  const title = titleFit(j.title, p.search.titles);
  const lvl = j.parsed?.seniority;
  const gap = lvl ? Math.abs(LEVELS.indexOf(lvl) - LEVELS.indexOf(p.person.seniority)) : null;
  const level = gap === null ? 0.75 : gap === 0 ? 1 : gap === 1 ? 0.6 : 0;
  const score = Math.round(100 * (SCORE_WEIGHTS.title * title + SCORE_WEIGHTS.skills * skillPart + SCORE_WEIGHTS.level * level));

  const why: string[] = [];
  if (matched.length) {
    const list = matched.slice(0, 5).join(", ");
    why.push(stated.length >= MIN_STATED ? `Ai ${matched.length} din ce cere anunțul: ${list}.` : `Anunțul pomenește ${list}: le ai în CV.`);
  }
  if (title === 1) why.push("Titlul e unul dintre posturile pe care le cauți.");
  if (gap === 0) why.push(`Nivelul cerut e al tău (${lvl}).`);
  return { score, why, missing };
}
