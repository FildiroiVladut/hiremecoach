import { fold } from "@/lib/cv/rules/text";
import { findSkill, skillCoverage, type UserSkill } from "@/lib/scoring/fit";
import type { Pack } from "./pack";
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
}
export interface ResolvedProfile extends JobProfile {
  /** Folded skill name → the ids it answers to (ESCO id, alias id). */
  skillIds: Record<string, string[]>;
}

export type MatchPart = "skills" | "years" | "level" | "lang" | "place";
export interface JobMatch {
  jobId: string;
  score: number;
  parts: Record<MatchPart, number>;
  pull: number;
  verdict: string;
  why: string[];
  missing: { label: string; skillId: string; maybe?: string; must: boolean }[];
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
    experiences: profile.experiences.map((e) => (e.isco4 ? e : { ...e, isco4: occupationOf(e.title, packs, esco).best?.isco4 })),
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

export function matchJob(profile: ResolvedProfile, job: { id: string; parsed: ParsedJob; text?: string }, packs: readonly Pack[]): JobMatch {
  const { parsed } = job;
  const text = fold(`${job.text ?? ""}`);

  // ---- gates ----
  let hidden: string | undefined;
  const breaker = profile.dealBreakers.map(norm).find((d) => d.length >= 4 && norm(text).includes(d));
  if (breaker) hidden = `Conține „${breaker}”, pe care nu-l accepți.`;

  // ---- skills ----
  const reqs = parsed.reqs.map((r) => ({ r, have: haveFor(r, profile) }));
  const skills = skillCoverage(reqs.map(({ r, have }) => ({ weight: r.weight, have: have?.level ?? 0, need: FULL_LEVEL })));

  // ---- years in the job's ISCO group ----
  const group = parsed.occupation?.isco4.slice(0, 2);
  const months = group ? profile.experiences.filter((e) => e.isco4?.startsWith(group)).reduce((a, e) => a + e.months, 0) : 0;
  const years = parsed.minYears ? 100 * Math.min(months / 12 / parsed.minYears, 1) : 100;

  // ---- level ----
  const level = parsed.seniority && profile.seniority ? Math.max(0, 100 - 25 * Math.abs(RANK[parsed.seniority] - RANK[profile.seniority])) : 100;

  // ---- languages ----
  let lang = 100;
  for (const l of parsed.languages.filter((x) => x.must)) {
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
  const place = pl.remote === "yes" || sameCity || profile.place.relocate || (!pl.city && !pl.country) ? 100 : pl.country && pl.country === profile.place.country ? 60 : 30;

  const parts = { skills: Math.round(skills), years: Math.round(years), level, lang, place };
  // One matched skill out of one named is not a 100% skill match: what the ad doesn't say is unproven.
  const named = parsed.reqs.reduce((a, r) => a + r.weight, 0);
  const sure = Math.min(1, named / SURE_WEIGHT);
  const score = Math.round(0.6 * skills * sure + 0.15 * years + 0.1 * level + 0.1 * lang + 0.05 * place);

  // ---- why you ----
  const matched = reqs.filter((x): x is { r: (typeof reqs)[number]["r"]; have: ProfileSkill } => !!x.have).sort((a, b) => b.r.weight * b.have.level - a.r.weight * a.have.level);
  const proof = (s: ProfileSkill) => profile.experiences.find((e) => e.skills?.some((k) => norm(k) === norm(s.name)));
  const why: string[] = [];
  let resultLine: string | undefined;
  for (const { r, have } of matched.slice(0, 3)) {
    const e = proof(have);
    why.push(e ? `${r.label} · ${e.title} · ${e.org}` : `${r.label} · nivel ${have.level}/10`);
    resultLine ??= e?.result;
  }
  if (resultLine && why.length) why.push(resultLine);

  // ---- what's missing ----
  const order = { must: 0, inferred: 1, nice: 2 } as const;
  const missing = reqs
    .filter((x) => !x.have)
    .sort((a, b) => order[a.r.kind] - order[b.r.kind] || b.r.weight - a.r.weight)
    .slice(0, 4)
    .map(({ r }) => {
      const near = packs.flatMap((p) => p.adjacent?.[r.label] ?? []).map((n) => profile.skills.find((s) => norm(s.name) === norm(n))).find(Boolean);
      return { label: r.label, skillId: r.skillId, must: r.kind === "must", ...(near ? { maybe: near.name } : {}) };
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
