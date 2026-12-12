import { fold } from "@/lib/cv/rules/text";
import { findSkill, skillCoverage, type UserSkill } from "@/lib/scoring/fit";
import { packForIsco, type Pack } from "./pack";
import type { Esco } from "./esco";
import { occupationOf, type ParsedJob, type Seniority } from "./parse";

/**
 * How well a job fits a profile (brief §5). Pure: the profile is resolved once
 * (ESCO ids for its skills, ISCO codes for its experiences) and then matched
 * against any number of jobs with no lookups.
 */

const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2", "nativ"] as const;
const RANK: Record<Seniority, number> = { intern: 0, junior: 1, mid: 2, senior: 3, lead: 4 };
/** A skill at this level (1–10) counts in full. */
const FULL_LEVEL = 7;
/** Three must-haves' worth: an ad naming less is read with care, not taken as a full match. */
const SURE_WEIGHT = 9;
/** Role evidence from another job in the same field: the setting, not the job. */
const NEAR_MAX = 3;
/** ISCO's skill level by major group: managers and professionals 4, technicians 3, clerical to operators 2, elementary 1. */
const skillRank = (isco4: string) => ({ "1": 4, "2": 4, "3": 3, "9": 1 } as Record<string, number>)[isco4[0]] ?? 2;
/** Share of a job's guessed (occupation) skills an experience's occupation must have to be on the same trade line. */
const LINE_SHARE = 0.3;
const lineShare = (e: ProfileExperience, guessed: ReadonlySet<string>) =>
  e.essentials?.length && guessed.size ? e.essentials.filter((id) => guessed.has(id)).length / guessed.size : 0;
/** Months in a sibling occupation (same ISCO minor group) count this much towards the job's own. */
const SIBLING_SHARE = 0.8;

export interface ProfileSkill {
  name: string;
  level: number;
  source?: "cv" | "quiz" | "confirmed";
}
export interface ProfileExperience {
  title: string;
  org: string;
  months: number;
  skills?: string[];
  result?: string;
  /** Filled by resolveProfile when missing. */
  isco4?: string;
  /** Years since it ended; 0 or missing while it goes on. */
  yearsSince?: number;
  /** Its ESCO occupation, when known; filled by resolveProfile when missing. */
  escoId?: string;
  /** That occupation's essential ESCO skills: filled by resolveProfile. */
  essentials?: string[];
}
export interface JobProfile {
  seniority: Seniority | null;
  languages: { lang: string; level: string }[];
  place: { city?: string; country?: string; relocate?: boolean; remote?: boolean };
  dealBreakers: string[];
  /** Pull 1–5 by ESCO occupation id, ISCO-4 or ISCO-2 code, most specific first. */
  pulls?: Record<string, number>;
  skills: ProfileSkill[];
  experiences: ProfileExperience[];
  /** The CV's own words (descriptions, results, recognitions): the kind of places the person worked in (lib/jobs/rung). */
  cvText?: string;
}
export interface ResolvedProfile extends JobProfile {
  /** Folded skill name → the ids it answers to (ESCO id, alias id). */
  skillIds: Record<string, string[]>;
}

export type MatchPart = "skills" | "years" | "level" | "lang" | "place";
/** Weights of the parts; a part the ad doesn't ask about is left out and the rest share its weight. */
export const PART_WEIGHTS: Record<MatchPart, number> = { skills: 0.6, years: 0.15, level: 0.1, lang: 0.1, place: 0.05 };
/** A part the ad doesn't ask about is null: the card shows "—", the score leaves it out. */
export type MatchParts = { skills: number } & Record<Exclude<MatchPart, "skills">, number | null>;
export interface JobMatch {
  jobId: string;
  score: number;
  parts: MatchParts;
  pull: number;
  verdict: string;
  why: string[];
  /** `label` is the requirement's own name (used to confirm it); `shown` is how the UI writes it (B4). */
  missing: { label: string; shown?: string; skillId: string; maybe?: string; must: boolean }[];
  hidden?: string;
  /** The ad names too few skills to be sure: the skill part counts in proportion. */
  thin?: boolean;
  /** Matched skill labels as the job writes them (chapter 3 mirrors them). */
  keywords: string[];
}

const norm = (s: string) => fold(s).replace(/[^\p{L}\d+#.]+/gu, " ").trim();

/** "Supplier & stock control", "Fresh pasta & Italian": each part counts on its own, at the cluster's level. */
const partsOf = (name: string) => {
  const parts = name.split(/\s*(?:&|,|\/|\+|\bși\b|\bsi\b|\band\b)\s*/i).map((p) => p.trim()).filter((p) => p.length > 2);
  return parts.length > 1 ? [name, ...parts] : [name];
};

function idsOf(name: string, packs: readonly Pack[], esco: Esco): string[] {
  return [...new Set(partsOf(name).flatMap((p) => idsOfOne(p, packs, esco)))];
}

function idsOfOne(name: string, packs: readonly Pack[], esco: Esco): string[] {
  const n = norm(name);
  const ids = new Set<string>([`alias:${n}`]);
  const direct = esco.skillByLabel.get(n);
  if (direct) ids.add(direct.id);
  for (const p of packs) {
    for (const [k, v] of Object.entries(p.skillAliases)) {
      if (norm(k) !== n && norm(v) !== n) continue;
      ids.add(`alias:${norm(v)}`);
      const e = esco.skillByLabel.get(norm(v));
      if (e) ids.add(e.id);
    }
  }
  return [...ids];
}

/** ESCO ids for the skills, ISCO codes for the experiences: done once per profile, not per job. */
export function resolveProfile(profile: JobProfile, packs: readonly Pack[], esco: Esco): ResolvedProfile {
  return {
    ...profile,
    experiences: profile.experiences.map((e) => {
      const read = e.isco4 && e.escoId ? null : occupationOf(e.title, packs, esco).best;
      const escoId = e.escoId ?? (e.isco4 ? undefined : read?.escoId);
      return { ...e, isco4: e.isco4 ?? read?.isco4, ...(escoId ? { escoId, essentials: esco.occupations.get(escoId)?.essential ?? [] } : {}) };
    }),
    skillIds: Object.fromEntries(profile.skills.map((s) => [norm(s.name), idsOf(s.name, packs, esco)])),
  };
}

/** The profile skill that answers a requirement, if any: the tailor uses the same rule as the score. */
export function haveFor(req: ParsedJob["reqs"][number], p: ResolvedProfile): ProfileSkill | undefined {
  const byId = p.skills.find((s) => p.skillIds[norm(s.name)]?.includes(req.skillId) || p.skillIds[norm(s.name)]?.includes(`alias:${norm(req.label)}`) || norm(s.name) === norm(req.label));
  if (byId) return byId;
  // The same loose match the Results page uses (one name containing the other).
  const loose = findSkill(req.label, p.skills.map((s): UserSkill => ({ name: s.name, level: s.level, enjoyment: null })));
  return loose && p.skills.find((s) => s.name === loose.name);
}

/** The weighted mean of the parts the ad asks about; skills always count. */
export function scoreOf(parts: MatchParts): number {
  let sum = 0;
  let w = 0;
  for (const [k, v] of Object.entries(parts) as [MatchPart, number | null][]) {
    if (v === null) continue;
    sum += PART_WEIGHTS[k] * v;
    w += PART_WEIGHTS[k];
  }
  return Math.round(sum / w);
}

const cefr = (l?: string) => (l ? CEFR.indexOf(l as (typeof CEFR)[number]) : -1);

export const verdictOf = (score: number) => (score >= 80 ? "Strong shot" : score >= 65 ? "Worth a try" : score >= 50 ? "Stretch" : "Long shot");

function pullOf(job: ParsedJob, p: JobProfile): number {
  const o = job.occupation;
  if (!o || !p.pulls) return 3;
  return p.pulls[o.escoId] ?? p.pulls[o.isco4] ?? p.pulls[o.isco4.slice(0, 2)] ?? 3;
}

/** How the job spells a skill: the alias or label as written in the line it came from. */
function spelled(req: ParsedJob["reqs"][number]): string {
  if (req.term) return req.term;
  if (!req.quote) return req.label;
  const at = fold(req.quote).indexOf(fold(req.label));
  return at >= 0 ? req.quote.slice(at, at + req.label.length) : req.label;
}

/** Words that carry a skill's meaning: "project management principles" → project, management, principles. */
const STOP = new Set(["and", "of", "the", "for", "with", "in", "to", "a", "si", "de", "cu", "la", "in", "pe", "din"]);
const rootsOf = (label: string) => new Set(norm(label).split(" ").filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.slice(0, 6)));

/** Near-duplicates: two labels sharing ≥ 2/3 of the longer one's root words ("project management" ≈ "project management methodology"). */
export function nearSame(a: string, b: string): boolean {
  const [x, y] = [rootsOf(a), rootsOf(b)];
  if (!x.size || !y.size) return norm(a) === norm(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.max(x.size, y.size) >= 2 / 3;
}

/** One line per idea: of near-duplicates, the one held at the highest level stays (first wins a tie). */
export function dedupeNear<T>(items: readonly T[], label: (t: T) => string, level: (t: T) => number): T[] {
  const out: T[] = [];
  for (const it of items) {
    const at = out.findIndex((o) => nearSame(label(o), label(it)));
    if (at < 0) out.push(it);
    else if (level(it) > level(out[at])) out[at] = it;
  }
  return out;
}

/**
 * A short ad names no skills; the app guesses them from the occupation ("inferred").
 * Those guesses are what the job's role needs, so having done that role answers
 * them: the same ISCO-4 reaches the full level in three and a half years. The
 * same field in another job (a chef reading an assistant waiter's ad) only
 * shows the setting is known: level 3 at most.
 */
function roleEvidence(job: ParsedJob, p: ResolvedProfile, packs: readonly Pack[]): { level: number; exp?: ProfileExperience } {
  const isco = job.occupation?.isco4;
  if (!isco) return { level: 0 };
  const field = job.packId !== "generic" ? job.packId : packForIsco(isco, packs).id;
  // The job's own occupation skills, which a short ad's guessed requirements are.
  const guessed = new Set(job.reqs.filter((r) => r.kind === "inferred").map((r) => r.skillId));
  let months = 0;
  let near = 0;
  let exp: ProfileExperience | undefined;
  for (const e of p.experiences) {
    if (!e.isco4) continue;
    const same = e.isco4 === isco;
    // The same ISCO minor group is the same trade under another name: a lawyer for a legal adviser's post, a cook for a chef's.
    // Not among managers: ISCO groups them by the business they run, so an HR manager and a clinical project manager are "siblings" there.
    const sibling = !same && !isco.startsWith("1") && e.isco4.slice(0, 3) === isco.slice(0, 3);
    const inField = !same && !sibling && field !== "generic" && packForIsco(e.isco4, packs).id === field;
    if (!same && !sibling && !inField) continue;
    // A higher rung of the same trade line proves the lower one: a head chef can cook. The line is the skills the two
    // share: a head chef and an assistant waiter work in the same field, not on the same line.
    const above = inField && skillRank(e.isco4) > skillRank(isco) && lineShare(e, guessed) >= LINE_SHARE;
    if (same) months += fresh(e);
    else if (sibling || above) months += fresh(e) * SIBLING_SHARE;
    else near += fresh(e);
    if (!exp || (same && exp.isco4 !== isco) || (same === (exp.isco4 === isco) && e.months > exp.months)) exp = e;
  }
  const level = (m: number) => Math.round(((m / 12) * FULL_LEVEL) / 3.5);
  return { level: Math.max(Math.min(FULL_LEVEL, level(months)), Math.min(NEAR_MAX, level(near))), exp };
}

/** Titles that lead people. Not "manager" or "coordinator": a project manager or an account manager leads no team. */
const LEAD_TITLE = /\b(?:head|executive|lead|sef|director|chief)\b/;
/** Experience that ended more than this many years ago counts half: old skills fade. */
const FADE_YEARS = 5;
const fresh = (e: ProfileExperience) => e.months * ((e.yearsSince ?? 0) > FADE_YEARS ? 0.5 : 1);

/**
 * The person's level in the job's own trade (SPEC Phase 1): a head chef with two
 * old years of web work is senior for a kitchen and junior for a web team.
 * The trade is the job's ISCO 2-digit group, or its pack's field. Each month of
 * experience there counts; leading people there makes it "lead". With no
 * occupation read from the ad, the career-wide level stands.
 */
export function levelIn(job: ParsedJob, p: ResolvedProfile, packs: readonly Pack[]): Seniority | null {
  const isco = job.occupation?.isco4;
  if (!isco) return p.seniority;
  const field = job.packId !== "generic" ? job.packId : packForIsco(isco, packs).id;
  const there = p.experiences.filter((e) => e.isco4 && (e.isco4.slice(0, 2) === isco.slice(0, 2) || (field !== "generic" && packForIsco(e.isco4, packs).id === field)));
  if (!there.length) return "intern";
  if (there.some((e) => e.months >= 12 && LEAD_TITLE.test(fold(e.title)))) return "lead";
  const years = there.reduce((a, e) => a + fresh(e), 0) / 12;
  return years >= 6 ? "senior" : years >= 3 ? "mid" : years >= 1 ? "junior" : "intern";
}

export function matchJob(profile: ResolvedProfile, job: { id: string; parsed: ParsedJob; text?: string }, packs: readonly Pack[], shownAs: (r: ParsedJob["reqs"][number]) => string = (r) => r.label): JobMatch {
  const { parsed } = job;
  const text = fold(`${job.text ?? ""}`);

  // ---- gates ----
  let hidden: string | undefined;
  const breaker = profile.dealBreakers.map(norm).find((d) => d.length >= 4 && norm(text).includes(d));
  if (breaker) hidden = `Conține „${breaker}”, pe care nu-l accepți.`;

  // ---- skills ----
  const reqs = parsed.reqs.map((r) => ({ r, have: haveFor(r, profile) }));
  const role = parsed.reqs.some((r) => r.kind === "inferred") ? roleEvidence(parsed, profile, packs) : { level: 0 };
  // A guessed requirement nobody names in the profile is answered by the role, if the person has done it.
  const levelOf = ({ r, have }: (typeof reqs)[number]) => Math.max(have?.level ?? 0, r.kind === "inferred" ? role.level : 0);
  const skills = skillCoverage(reqs.map((x) => ({ weight: x.r.weight, have: levelOf(x), need: FULL_LEVEL })));

  // ---- years in the job's ISCO group ----
  const group = parsed.occupation?.isco4.slice(0, 2);
  const months = group ? profile.experiences.filter((e) => e.isco4?.startsWith(group)).reduce((a, e) => a + e.months, 0) : 0;
  const years = parsed.minYears ? 100 * Math.min(months / 12 / parsed.minYears, 1) : null;

  // ---- level: the person's level in this job's trade, not across the whole career ----
  const mine = levelIn(parsed, profile, packs);
  const level = parsed.seniority && mine ? Math.max(0, 100 - 25 * Math.abs(RANK[parsed.seniority] - RANK[mine])) : null;

  // ---- languages ----
  const musts = parsed.languages.filter((x) => x.must);
  let lang: number | null = musts.length ? 100 : null;
  for (const l of musts) {
    const have = cefr(profile.languages.find((x) => x.lang === l.lang)?.level);
    const need = cefr(l.level ?? "B1");
    if (have >= need) continue;
    lang = 40;
    // Missing by two CEFR levels or more (or not spoken at all): the job is filtered out.
    if (!hidden && (have < 0 || need - have >= 2)) hidden = `Cere ${l.lang.toUpperCase()} ${l.level ?? "B1"}${have >= 0 ? `; tu ai ${CEFR[have]}` : ""}.`;
  }

  // ---- place ----
  const pl = parsed.place;
  const sameCity = !!pl.city && !!profile.place.city && norm(pl.city) === norm(profile.place.city);
  const place = !pl.city && !pl.country && pl.remote !== "yes" ? null : pl.remote === "yes" || sameCity || profile.place.relocate ? 100 : pl.country && pl.country === profile.place.country ? 60 : 30;

  const parts: MatchParts = { skills: Math.round(skills), years: years === null ? null : Math.round(years), level, lang, place };
  // One matched skill out of one named is not a 100% skill match: what the ad doesn't say is unproven.
  const named = parsed.reqs.reduce((a, r) => a + r.weight, 0);
  const sure = Math.min(1, named / SURE_WEIGHT);
  // Guessed requirements met only by the role: likely, not shown by the ad, so they count at 80%.
  const guessed = parsed.reqs.length > 0 && parsed.reqs.every((r) => r.kind === "inferred") ? 0.8 : 1;
  const score = scoreOf({ ...parts, skills: skills * sure * guessed });

  // ---- why you ----
  const matched = reqs.filter((x): x is { r: (typeof reqs)[number]["r"]; have: ProfileSkill } => !!x.have).sort((a, b) => b.r.weight * b.have.level - a.r.weight * a.have.level);
  const proof = (s: ProfileSkill) => profile.experiences.find((e) => e.skills?.some((k) => norm(k) === norm(s.name)));
  const why: string[] = [];
  let resultLine: string | undefined;
  for (const { r, have } of dedupeNear(matched, (x) => x.r.label, (x) => x.have.level).slice(0, 3)) {
    const e = proof(have);
    why.push(e ? `${shownAs(r)} · ${e.title} · ${e.org}` : `${shownAs(r)} · nivel ${have.level}/10`);
    resultLine ??= e?.result;
  }
  // A short ad: the reason is the role itself.
  if (!why.length && role.exp && role.level > 0) why.push(`Ai lucrat ca ${role.exp.title} · ${role.exp.org}`);
  if (resultLine && why.length) why.push(resultLine);

  // ---- what's missing ----
  const order = { must: 0, inferred: 1, nice: 2 } as const;
  const missing = reqs
    .filter((x) => !levelOf(x))
    .sort((a, b) => order[a.r.kind] - order[b.r.kind] || b.r.weight - a.r.weight)
    .slice(0, 4)
    .map(({ r }) => {
      const near = packs.flatMap((p) => p.adjacent?.[r.label] ?? []).map((n) => profile.skills.find((s) => norm(s.name) === norm(n))).find(Boolean);
      const shown = shownAs(r);
      return { label: r.label, skillId: r.skillId, must: r.kind === "must", ...(shown !== r.label ? { shown } : {}), ...(near ? { maybe: near.name } : {}) };
    });

  return {
    jobId: job.id,
    score,
    parts,
    pull: pullOf(parsed, profile),
    verdict: verdictOf(score),
    why,
    missing,
    ...(hidden ? { hidden } : {}),
    ...(sure < 1 ? { thin: true } : {}),
    keywords: [...new Set(matched.map(({ r }) => spelled(r)))],
  };
}

/**
 * "Maybe you have it": the person confirms a skill the app only suggested. It
 * joins the profile one level under the skill that suggested it. Confirming
 * twice changes nothing.
 */
export function confirmSkill(profile: ResolvedProfile, label: string, from: string, packs: readonly Pack[], esco: Esco): ResolvedProfile {
  if (profile.skills.some((s) => norm(s.name) === norm(label))) return profile;
  const base = profile.skills.find((s) => norm(s.name) === norm(from));
  const skill: ProfileSkill = { name: label, level: Math.max(1, (base?.level ?? 2) - 1), source: "confirmed" };
  return { ...profile, skills: [...profile.skills, skill], skillIds: { ...profile.skillIds, [norm(label)]: idsOf(label, packs, esco) } };
}
