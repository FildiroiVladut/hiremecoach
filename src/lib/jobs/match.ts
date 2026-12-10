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
import { distanceKm, resolveLocation } from "@/lib/geo/places";
import { EU_COUNTRIES, foldPlace, type Place } from "@/lib/geo/types";
import { CEFR_LEVELS, languageName, LANGUAGES, monthlyEur, parseSalary, type About, type CefrLevel } from "@/lib/quiz/about";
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

/** The quiz's "Despre tine" answers, plus what the person won't accept. Every one is a hard filter. */
export type Limits = About & { dealBreakers: string };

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

const HYBRID = /hibrid|hybrid/i;
const SEASONAL = /sezon(?:ier|ul|al)|seasonal|summer season|winter season|stagional|saison/i;
const CONTRACT = /contract (?:pe )?(?:perioad[aă] determinat[aă]|proiect)|fixed[- ]term|temporary contract|temporar|project[- ]based|contract de \d+ luni|\d+[- ]month contract/i;
const ACCOMMODATION = /cazare|accommodation|housing|lodging|alloggio|locuin[tț][aă] (?:asigurat|oferit)|staff house|room and board|vitto e alloggio/i;
const IMMEDIATE = /start imediat|[iî]ncepere imediat[aă]|angajare imediat[aă]|immediate start|start immediately|start asap|\basap\b|urgent/i;

const EMPLOYMENT_PATTERNS: [Limits["employmentTypes"][number], RegExp][] = [
  ["full-time", /full[- ]time|norm[aă] [iî]ntreag[aă]|8\s?h(?:ours)?\/zi|40\s?h/i],
  ["part-time", /part[- ]time|jum[aă]tate de norm[aă]|norm[aă] par[tț]ial[aă]|4\s?h\/zi|20\s?h/i],
  ["freelance", /freelanc|\bpfa\b|colaborare|contractor|b2b contract/i],
  ["evenimente", /eveniment|\bevents? (?:staff|team|only)|banquet staff|extra (?:staff|waiter|cook|chef)|zilier|per event/i],
];

const MODE_WORDS: Record<string, string> = { birou: "la sediu", hibrid: "hibrid", remote: "remote" };

/** Work mode and job kind: remote, hybrid, on site, seasonal, fixed-term. */
function workModeProblem(p: PostingInput, text: string, modes: Limits["workModes"]): string | null {
  if (!modes.length) return null;
  const hybrid = HYBRID.test(`${p.location} ${text}`);
  const place = modes.filter((m) => m === "birou" || m === "hibrid" || m === "remote");
  if (place.length) {
    const chosen = place.map((m) => MODE_WORDS[m]).join(" sau ");
    if (p.remote && !hybrid && !place.includes("remote")) return `E un job remote; ai ales ${chosen}.`;
    if (!p.remote && hybrid && !place.includes("hibrid") && !place.includes("birou")) return "E hibrid, iar tu ai ales doar remote.";
    if (!p.remote && !hybrid && !place.includes("birou")) return place.includes("hibrid") ? `E doar la sediu; ai ales ${chosen}.` : "Nu e remote.";
  }
  if (SEASONAL.test(text) && !modes.includes("sezonier")) return "E un job sezonier, pe care nu l-ai ales.";
  if (CONTRACT.test(text) && !modes.includes("contract")) return "E un contract pe perioadă determinată, pe care nu l-ai ales.";
  return null;
}

/** Does a posting's place fall inside one the person picked? */
function inside(r: Place, q: Place): boolean {
  if (q.type === "eu") return EU_COUNTRIES.has(r.countryCode);
  if (q.type === "remote") return false;
  if (r.countryCode !== q.countryCode) return false;
  if (q.type === "country") return true;
  if (q.type === "region") return (r.type === "region" && foldPlace(r.name) === foldPlace(q.name)) || (r.type === "city" && (distanceKm(r, q) ?? Infinity) <= 80);
  return r.type === "city" && (foldPlace(r.name) === foldPlace(q.name) || (distanceKm(r, q) ?? Infinity) <= 40);
}

/** Location, relocation and housing, for a posting that isn't remote. */
function locationProblem(p: PostingInput, text: string, limits: Limits): string | null {
  const picked = limits.locations.filter((q) => q.type !== "remote");
  const away = `Locația (${p.location}) nu e una dintre cele alese.`;
  if (!picked.length) {
    // Only "Remote" picked: an on-site job is out, unless the person accepts on-site work.
    if (limits.locations.length) return limits.workModes.some((m) => m === "birou" || m === "hibrid") ? null : away;
    // An older answer: its free-text location, word by word.
    const wanted = foldPlace(limits.legacyLocation ?? "").split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !/^(oriunde|oricare|remote|hibrid|sau)$/.test(t));
    const where = foldPlace(p.location);
    return wanted.length && !wanted.some((t) => where.includes(t)) ? away : null;
  }
  const places = resolveLocation(p.location);
  if (!places.length) {
    // A place too small for the list: its text may still name a picked one.
    const where = foldPlace(p.location);
    return picked.some((q) => where.includes(foldPlace(q.name))) ? null : away;
  }
  const local = places.some((r) => picked.some((q) => (q.type === "city" || q.type === "region") && inside(r, q)));
  if (local) return null;
  const wider = places.some((r) => picked.some((q) => inside(r, q)));
  // Moving: anywhere in the countries of the places picked.
  const countries = new Set(picked.map((q) => q.countryCode));
  const relocating = limits.relocate && places.some((r) => countries.has(r.countryCode) || (countries.has("EU") && EU_COUNTRIES.has(r.countryCode)));
  if (!wider && !relocating) return away;
  // Not where the person lives (no picked city or region): housing may be a condition.
  if (limits.relocate && limits.needsAccommodation && !ACCOMMODATION.test(text)) return "Te muți doar cu cazare, iar anunțul nu oferă cazare.";
  return null;
}

const LEVEL_ORDER = (l: CefrLevel) => CEFR_LEVELS.indexOf(l);
/** Words that set the level a posting asks for, folded. Fluent is read as B2: postings use it loosely. */
const REQUIRED_LEVEL: [CefrLevel, RegExp][] = [
  ["C2", /\b(?:native|nativ[aă]?|c2|mother tongue)\b/],
  ["C1", /\bc1\b/],
  ["B2", /\b(?:fluent|fluenta|fluency|b2|excellent|very good|foarte bun[aă]|avansat[aă]?|advanced|proficien\w*)\b/],
  ["B1", /\b(?:b1|intermediate|intermediar|good|bun[aă]|conversational)\b/],
];

/** A language the posting requires at a level the person doesn't have. */
function languageProblem(text: string, limits: Limits): string | null {
  const t = foldPlace(text);
  for (const [code, , aliases] of LANGUAGES) {
    for (const a of aliases) {
      const re = new RegExp(`([^.;\\n]{0,40})\\b${a}\\b([^.;\\n]{0,40})`);
      const m = re.exec(t);
      if (!m) continue;
      const around = `${m[1]} ${m[2]}`;
      const need = REQUIRED_LEVEL.find(([, w]) => w.test(around))?.[0];
      if (!need || /nice to have|a plus|un avantaj|constituie un avantaj|preferabil|optional/.test(around)) break;
      const have = limits.languages.find((l) => l.code === code);
      if (!have || LEVEL_ORDER(have.level) < LEVEL_ORDER(need)) {
        return `Cere ${languageName(code).toLowerCase()} la nivel ${need}${have ? `; tu ai ${have.level === "nativ" ? "nativ" : have.level}` : ""}.`;
      }
      break;
    }
  }
  return null;
}

/** Hard filters, applied before the score: a posting that breaks one never shows up, and never becomes an alert. */
export function hardFilter(p: PostingInput, limits: Limits, direction: DirectionInput | null, seniority: Seniority): string | null {
  const raw = `${p.title} ${p.description}`;
  const text = normalize(raw);

  const mode = workModeProblem(p, raw, limits.workModes);
  if (mode) return mode;

  if (!p.remote || HYBRID.test(raw)) {
    const where = locationProblem(p, raw, limits);
    if (where) return where;
  }

  if (limits.minSalary.amount > 0 && p.salary) {
    // The top of the posting's range; a bare number is read in the person's own currency.
    const offered = parseSalary(p.salary, "high", limits.minSalary.currency);
    if (offered && monthlyEur(offered) < monthlyEur(limits.minSalary)) return `Salariul (${p.salary}) e sub minimul tău.`;
  }

  if (limits.employmentTypes.length) {
    const kinds = EMPLOYMENT_PATTERNS.filter(([, re]) => re.test(raw)).map(([k]) => k);
    if (kinds.length && !kinds.some((k) => limits.employmentTypes.includes(k))) return `E ${kinds.join(" / ")}, iar tu ai ales ${limits.employmentTypes.join(", ")}.`;
  }

  if (limits.availability === "3-luni" && IMMEDIATE.test(raw)) return "Cere începere imediată; tu ești disponibil abia în 3 luni.";

  const language = languageProblem(raw, limits);
  if (language) return language;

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
