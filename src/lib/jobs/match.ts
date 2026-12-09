import {
  computeFitParts,
  findSkill,
  fitScore,
  type Demand,
  type FitParts,
  type RequiredSkill,
  type Seniority,
  type UserSkill,
} from "@/lib/scoring/fit";
import type { PostingFacts } from "./extract";

/**
 * Scores one posting against the profile with the same formula as the
 * directions (40/20/15/15/10), after the hard filters. AI may read the
 * posting; the score and the filters stay in code.
 */

export interface PostingInput {
  title: string;
  company: string;
  location: string;
  description: string;
  salary: string | null;
  remote: boolean;
}

export interface DirectionInput {
  id: number;
  role: string;
  domain: string;
  keywords: string[];
  interest: number | null;
  estimatedInterest: number;
  marketDemand: Demand;
  explore: boolean;
  confirmed: boolean;
}

export interface Limits {
  location: string;
  workMode: "remote" | "hibrid" | "birou" | "oricare";
  minSalary: string;
  dealBreakers: string;
}

export type MatchOutcome =
  | { filtered: string }
  | {
      filtered: null;
      score: number;
      parts: FitParts;
      direction: DirectionInput | null;
      covered: string[];
      missing: string[];
      reasons: string[];
    };

export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();

const STOP = new Set(["and", "the", "for", "with", "sau", "din", "pentru", "role", "remote", "junior", "senior", "mid", "intern"]);
const tokens = (s: string) => new Set(normalize(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w)));

/** Same company and title within 30 days counts as already seen. */
export const dedupeKey = (company: string, title: string) => `${normalize(company)}|${normalize(title)}`;
export const DEDUPE_DAYS = 30;
/** Under this many recognised skills, coverage is capped at 50. */
export const MIN_KNOWN_SKILLS = 3;

/** The direction whose role and keywords overlap the posting's title the most; confirmed ones win ties. */
export function pickDirection(title: string, facts: PostingFacts, directions: DirectionInput[]): DirectionInput | null {
  const titleTokens = tokens(title);
  const factSkills = new Set(facts.requiredSkills.map((r) => normalize(r.name)));
  let best: { d: DirectionInput; score: number } | null = null;
  for (const d of directions) {
    let score = 0;
    // The whole role name must be in the title ("Engineer" alone doesn't make a Sales Engineer job).
    const roleTokens = [...tokens(d.role)];
    if (roleTokens.length && roleTokens.every((t) => titleTokens.has(t))) score += 4;
    for (const k of d.keywords) {
      const kt = tokens(k);
      if (kt.size && [...kt].every((t) => titleTokens.has(t))) score += 2;
      if (factSkills.has(normalize(k))) score += 1;
    }
    if (d.confirmed) score += 0.5;
    if (score >= 3 && (!best || score > best.score)) best = { d, score };
  }
  return best?.d ?? null;
}

const SALARY_NUMBERS = /(\d[\d.,\s]{2,})\s*(k\b)?/gi;
function salaryCeiling(text: string): number | null {
  const values = [...text.matchAll(SALARY_NUMBERS)].map((m) => {
    const n = Number(m[1].replace(/[.,\s]/g, ""));
    return m[2] ? n * 1000 : n;
  });
  return values.length ? Math.max(...values) : null;
}

/** Hard filters, applied before the score: a posting that breaks one never shows up. */
export function hardFilter(p: PostingInput, limits: Limits, direction: DirectionInput | null, seniority: Seniority): string | null {
  const text = normalize(`${p.title} ${p.description}`);

  if (limits.workMode === "remote" && !p.remote) return "Nu e remote.";

  if (!p.remote && limits.workMode !== "remote") {
    const wanted = [...tokens(limits.location)].filter((t) => !/^(oriunde|oricare|remote|hibrid)$/.test(t));
    const where = normalize(p.location);
    if (wanted.length && !wanted.some((t) => where.includes(t))) return `Locația (${p.location}) nu e una dintre cele alese.`;
  }

  const min = salaryCeiling(limits.minSalary);
  const offered = p.salary ? salaryCeiling(p.salary) : null;
  if (min && offered && offered < min) return `Salariul (${p.salary}) e sub minimul tău.`;

  for (const term of limits.dealBreakers.split(/[,;\n]+/).map((t) => normalize(t)).filter((t) => t.length >= 4)) {
    if (text.includes(term)) return `Conține „${term}”, pe care nu-l accepți.`;
  }

  // Exploration roles: only intern, entry or junior postings.
  if (direction?.explore && (seniority === "mid" || seniority === "senior")) {
    return "Rol de explorat: căutăm doar posturi de intern sau junior.";
  }
  return null;
}

export function matchPosting(
  p: PostingInput,
  facts: PostingFacts,
  skills: UserSkill[],
  directions: DirectionInput[],
  limits: Limits,
): MatchOutcome {
  const direction = pickDirection(p.title, facts, directions);
  const filtered = hardFilter(p, limits, direction, facts.seniority);
  if (filtered) return { filtered };

  const demand: Demand = direction?.marketDemand ?? "medie";
  const computed = computeFitParts(facts.requiredSkills, skills, demand, facts.seniority);
  // Few recognised skills say little about the job: the coverage stays prudent instead of "2 of 2 = 100%".
  const parts = facts.requiredSkills.length < MIN_KNOWN_SKILLS ? { ...computed, coverage: Math.min(computed.coverage, 50) } : computed;
  const interest = direction ? (direction.interest ?? direction.estimatedInterest) : 3;
  const score = fitScore(parts, interest);

  const covered: string[] = [];
  const missing: string[] = [];
  for (const r of facts.requiredSkills) (findSkill(r.name, skills) ? covered : missing).push(r.name);

  return { filtered: null, score, parts, direction, covered, missing, reasons: reasonsFor(facts.requiredSkills, skills, direction, interest) };
}

function reasonsFor(required: RequiredSkill[], skills: UserSkill[], direction: DirectionInput | null, interest: number): string[] {
  const reasons: string[] = [];
  const strong = required
    .map((r) => ({ r, s: findSkill(r.name, skills) }))
    .filter((x) => x.s && x.s.level >= x.r.minLevel)
    .map((x) => `${x.s!.name} (${x.s!.level}/10)`);
  const have = required.filter((r) => findSkill(r.name, skills)).length;
  if (required.length) reasons.push(`Acoperi ${have} din ${required.length} skilluri cerute.`);
  if (required.length < MIN_KNOWN_SKILLS) reasons.push(`Am recunoscut doar ${required.length} skilluri în anunț, așa că scorul e prudent.`);
  if (strong.length) reasons.push(`Ai deja nivelul cerut la ${strong.slice(0, 3).join(", ")}.`);
  if (direction) reasons.push(`Se potrivește cu direcția „${direction.role}” (interes ${interest}/5).`);
  return reasons.slice(0, 4);
}
