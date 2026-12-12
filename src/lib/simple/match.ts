import RO_EN from "@/lib/cv/dictionaries/titles-ro-en.json";
import SYNONYMS from "@/lib/cv/dictionaries/title-synonyms.json";
import type { ParsedJob } from "@/lib/jobs/parse";
import type { Contract, Seniority, SimpleProfile } from "./profile";

/**
 * The simple flow's search logic, pure (no I/O, no AI): what to ask the
 * sources, which jobs break the person's choices, and how well each one left
 * fits. Its only data are the title dictionaries the CV reader already uses
 * (Romanian ↔ English, synonyms).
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

/** Most searches in a city one build sends: Jooble's free plan counts every one. */
export const MAX_SEARCHES = 6;
/** Remote searches go to free boards; still, one per title, five at most. */
export const MAX_REMOTE = 5;

/**
 * Every title in each city (or the whole country when no city is set), first
 * title first, up to the cap; then every title remote when remote is wanted.
 * Remote searches don't eat the city ones: with five titles and one city,
 * all five are searched in the city.
 */
export function plannedSearches(p: SimpleProfile, max = MAX_SEARCHES): PlannedSearch[] {
  const { titles, cities, remote, country } = p.search;
  const where: (string | undefined)[] = cities.length ? cities : [undefined];
  const local: PlannedSearch[] =
    remote === "only" ? [] : titles.flatMap((keywords) => where.map((city) => ({ keywords, ...(city ? { city } : {}), remote: false, country }))).slice(0, max);
  const away: PlannedSearch[] = remote === "no" ? [] : titles.slice(0, MAX_REMOTE).map((keywords) => ({ keywords, remote: true, country }));
  return [...local, ...away];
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

// ---------- titles ----------

const STOP = new Set(["si", "de", "la", "in", "cu", "pe", "and", "of", "the", "for", "with", "a", "m", "f", "d"]);
const words = (s: string) => new Set(fold(s).split(" ").filter((w) => w.length > 1 && !STOP.has(w)));

/** Words that say how senior or what kind, not what the job is: "Senior", "Private", "Lead". */
const QUALIFIERS = new Set(["senior", "junior", "mid", "lead", "head", "principal", "staff", "private", "intern", "trainee", "sr", "jr", "ii", "iii", "sef", "asistent", "assistant", "executive"]);

const GROUPS = (SYNONYMS as string[][]).map((g) => g.map(fold));
const RO_TO_EN = new Map(Object.entries(RO_EN as Record<string, string>).map(([ro, en]) => [fold(ro), fold(en)]));

/**
 * A title with the names it also goes by, from the CV reader's dictionaries.
 * `own`: the title and its English name ("Bucătar" → bucatar, cook). `group`:
 * the rest of its synonym group (line cook, commis, kitchen assistant…). A
 * title the dictionaries don't know is only itself.
 */
export function titleVariants(title: string): { own: string[]; group: string[] } {
  const f = fold(title);
  const en = RO_TO_EN.get(f);
  const own = [...new Set([f, ...(en ? [en] : [])])];
  const group = new Set<string>();
  for (const g of GROUPS) if (g.includes(f) || (en && g.includes(en))) for (const x of g) if (!own.includes(x)) group.add(x);
  return { own, group: [...group] };
}

/** What a one-word synonym is worth when the job's title says more than that word. */
const LOOSE_SYNONYM = 0.7;

/**
 * Share of a title's words found in the job's title, best title wins. 0–1.
 * A one-word synonym ("chef", "developer", "bucatar") is worth 1 when it is all
 * the job's title says besides qualifiers ("Executive Chef"), and 0.7 when the
 * title says more ("Full-Stack Developer" for a web developer, "Bucatar
 * Restaurant Delivery" for a line cook).
 */
export function titleFit(jobTitle: string, titles: readonly string[]): number {
  const job = words(jobTitle);
  const core = [...job].filter((w) => !QUALIFIERS.has(w));
  const fit = (v: string) => {
    const want = words(v);
    return want.size ? [...want].filter((w) => job.has(w)).length / want.size : 0;
  };
  let best = 0;
  for (const t of titles) {
    const { own, group } = titleVariants(t);
    for (const v of own) best = Math.max(best, fit(v));
    for (const v of group) {
      const want = [...words(v)];
      if (want.length === 1) best = Math.max(best, !job.has(want[0]) ? 0 : core.length === 1 ? 1 : LOOSE_SYNONYM);
      else best = Math.max(best, fit(v));
    }
  }
  return best;
}

/**
 * The job's title shares a real word with one of the wanted titles or their
 * variants: "Commis Chef" is near "Bucătar", "Sous Chef" near "Private Chef",
 * "Tech Lead" near neither (only "lead"/"private" would link them).
 */
export function titleRelevant(jobTitle: string, titles: readonly string[]): boolean {
  const job = words(jobTitle);
  const all = titles.flatMap((t) => {
    const v = titleVariants(t);
    return [...v.own, ...v.group];
  });
  return all.some((t) => [...words(t)].some((w) => w.length >= 3 && !QUALIFIERS.has(w) && job.has(w)));
}

// ---------- filters ----------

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

  // Only a job far above the person is out. A lower one is the person's choice
  // (a head chef asking for Chef de Partie, a chef going back to web work): it only scores lower.
  const lvl = j.parsed?.seniority;
  if (lvl && LEVELS.indexOf(lvl) - LEVELS.indexOf(p.person.seniority) >= 2) return `E pentru ${lvl}; tu ești ${p.person.seniority}.`;

  const hay = `${j.title} ${j.text}`;
  const bad = s.exclude.find((w) => hasWords(hay, w));
  if (bad) return `Conține „${bad}”.`;

  return null;
}

// ---------- score ----------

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

/** "Team leadership & training" → itself, "Team leadership", "training": each part can be named on its own. */
const partsOf = (skill: string) => {
  const parts = skill.split(/\s*(?:&|,|\/|\+|\bsi\b|\bși\b|\band\b)\s*/i).map((x) => x.trim()).filter((x) => x.length > 2);
  return parts.length > 1 ? [skill, ...parts] : [skill];
};

/**
 * A person's skill answers a requirement when the ad's words contain the skill
 * or one of its parts ("React" answers "React.js"), or the skill contains a
 * specific requirement ("Excel avansat" answers "Excel"), never a general one.
 * Whole words only: "Java" doesn't answer "JavaScript".
 */
export const answers = (skill: string, req: { term?: string; label: string }) =>
  [req.term, req.label].some(
    (name) => !!name && (partsOf(skill).some((part) => !GENERAL.has(fold(part)) && hasWords(name, part)) || fold(name) === fold(skill) || (!GENERAL.has(fold(name)) && hasWords(skill, name))),
  );

/** The ad's text names the skill, or a specific part of it ("Menu development & seasonal cooking" → "seasonal cooking"). */
const namedIn = (hay: string, skill: string) => partsOf(skill).some((part) => !GENERAL.has(fold(part)) && fold(part).length >= 3 && hasWords(hay, part));

/** Weights of the parts. A part the ad says nothing about is left out and the others share its weight. */
export const SCORE_WEIGHTS = { title: 0.35, experience: 0.3, skills: 0.2, level: 0.15 } as const;
type Part = keyof typeof SCORE_WEIGHTS;
/** Under this many requirements the ad names, the skills are looked for in its text instead. */
const MIN_STATED = 3;

/** The person's experience whose title is closest to the job's, with how close (0–1). */
function closestExperience(jobTitle: string, p: SimpleProfile) {
  let best: { fit: number; e: SimpleProfile["person"]["experiences"][number] } | null = null;
  for (const e of p.person.experiences) {
    const fit = titleFit(jobTitle, [e.title]);
    if (fit > (best?.fit ?? 0)) best = { fit, e };
  }
  return best;
}

/**
 * How well a job that passed the filters fits, 0–100, with the reasons. No AI.
 * The weighted mean of what the ad lets us judge:
 * - title: a wanted title (or a synonym, RO or EN) in the job's title;
 * - experience: the same in a title the person has held ("Bucătar" ↔ "Line Cook");
 * - skills: the share of the ad's own requirements (lib/jobs/parse) the
 *   person's skills answer; an ad naming fewer than three is read for the
 *   person's skills in its text; an ad that names none leaves this part out;
 * - level: same 1, one step below 0.8, one above 0.6, further below 0.5;
 *   left out when the ad doesn't say.
 */
export function scoreJob(j: JobFacts, p: SimpleProfile): JobScore {
  const parts: Partial<Record<Part, number>> = {};
  const why: string[] = [];
  let missing: string[] = [];

  parts.title = titleFit(j.title, p.search.titles);

  const exp = closestExperience(j.title, p);
  parts.experience = exp?.fit ?? 0;
  if (exp && exp.fit >= 0.5) why.push(`Ai lucrat ca ${exp.e.title}${exp.e.company ? ` · ${exp.e.company}` : ""}${exp.e.period ? ` (${exp.e.period})` : ""}.`);

  const skills = p.person.skills;
  const stated = (j.parsed?.reqs ?? []).filter((r) => r.kind !== "inferred");
  if (stated.length >= MIN_STATED) {
    const have = stated.map((r) => ({ r, skill: skills.find((s) => answers(s, r)) }));
    const total = stated.reduce((a, r) => a + r.weight, 0);
    parts.skills = total ? have.filter((x) => x.skill).reduce((a, x) => a + x.r.weight, 0) / total : 0;
    const matched = [...new Set(have.flatMap((x) => (x.skill ? [x.skill] : [])))];
    if (matched.length) why.push(`Ai ${matched.length} din ce cere anunțul: ${matched.slice(0, 4).join(", ")}.`);
    missing = [
      ...new Set(
        have
          .filter((x) => !x.skill)
          .sort((a, b) => Number(b.r.kind === "must") - Number(a.r.kind === "must") || b.r.weight - a.r.weight)
          .map((x) => reqName(x.r)),
      ),
    ].slice(0, 3);
  } else {
    const hay = `${j.title} ${j.text}`;
    const matched = skills.filter((s) => namedIn(hay, s));
    if (matched.length) {
      parts.skills = Math.min(1, matched.length / Math.min(5, skills.length));
      why.push(`Anunțul pomenește ${matched.slice(0, 4).join(", ")}: le ai în CV.`);
    } else why.push("Anunțul spune puțin despre ce cere: citește-l înainte să aplici.");
  }

  const lvl = j.parsed?.seniority;
  if (lvl) {
    const gap = LEVELS.indexOf(lvl) - LEVELS.indexOf(p.person.seniority);
    parts.level = gap === 0 ? 1 : gap === -1 ? 0.8 : gap === 1 ? 0.6 : 0.5;
  }

  if (parts.title === 1 && !why.some((w) => w.startsWith("Ai lucrat"))) why.push("Titlul e unul dintre posturile pe care le cauți.");

  let sum = 0;
  let weight = 0;
  for (const [k, v] of Object.entries(parts) as [Part, number][]) {
    sum += SCORE_WEIGHTS[k] * v;
    weight += SCORE_WEIGHTS[k];
  }
  return { score: Math.round((100 * sum) / weight), why, missing };
}
