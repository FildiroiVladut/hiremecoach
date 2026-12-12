import type { QuizAnswers } from "@/lib/quiz/schema";
import { isSkillName } from "@/lib/skills/valid";
import { isRecognition, ledOn, proofFor, provenBy, recognisedFor } from "./proof";
import { calibrate, clamp, collectFacts, evidenceLevel, type Calibration } from "@/lib/scoring/evidence";
import {
  computeFitParts,
  findSkill,
  fitScore,
  isExploreRole,
  isUnexpected,
  type Demand,
  type FitParts,
  type RequiredSkill,
  type Seniority,
  type UserSkill,
} from "@/lib/scoring/fit";
import type { Analysis, LocalDirection, LocalSkill, SKILL_CATEGORIES } from "./schema";
import { recognitionName } from "./recognitions";
import { comboDirections, isComboRole, MAX_COMBOS } from "./combos";
import { adjacentDirections, MAX_ADJACENT, MIN_ADJACENT_FIT, MIN_COVERAGE_PCT } from "./adjacent";
import { isAdjacentRole } from "./adjacentRoles";
import type { Experience } from "@/lib/quiz/schema";

/**
 * Turns the AI's judgement into the stored profile: final evidence levels,
 * calibration flags and fit scores all come from code, never from the model.
 */

export interface ScoredSkill {
  name: string;
  category: (typeof SKILL_CATEGORIES)[number];
  level: number;
  selfRating: number | null;
  inferred: boolean;
  calibration: Calibration;
  marketDemand: Demand;
  evidenceNote: string;
  experienceKeys: string[];
}

export interface ScoredDirection {
  role: string;
  domain: string;
  seniority: Seniority;
  why: string;
  missing: string;
  keywords: string[];
  requiredSkills: RequiredSkill[];
  marketDemand: Demand;
  estimatedInterest: number;
  fitParts: FitParts;
  fit: number;
  unexpected: boolean;
  explore: boolean;
  learningPath: string;
  monthsToLearn: number;
}

export interface ProfileResult {
  summary: string;
  strengths: string[];
  gaps: { gap: string; howToClose: string }[];
  cvVsReality: string[];
  skills: ScoredSkill[];
  directions: ScoredDirection[];
}

const MAX_DIRECTIONS = 8;
/** Directions of the person's own that combinations and adjacent roles never push out. */
const MIN_MAIN = 4;

export const NO_PROOF = "Declarat, fără o experiență care să-l dovedească";

/** Skills about leading people: the only ones a leader's title says something about. */
const LEADS_PEOPLE = /leader|leading|conduc|management (?:de )?echip|team manag|kitchen manag|hiring|recrut|training|instru|mentor|formare|supervi|coordonare echip/i;

/** At most this share of skills may sit at 9-10: the top of the scale has to mean something. */
export const TOP_SHARE = 0.15;

/**
 * Keeps 9-10 for the strongest 15% (by level, then by years of evidence) and
 * moves the rest to 8. Works in place; calibration follows the new level.
 */
export function capTop(skills: ScoredSkill[], byId: Map<string, Experience>) {
  const years = (s: ScoredSkill) =>
    s.experienceKeys.reduce((a, k) => {
      const e = byId.get(k);
      return e ? a + ((e.endYear ?? new Date().getFullYear()) - e.startYear + 1) : a;
    }, 0);
  const top = skills.filter((s) => s.level >= 9).sort((a, b) => b.level - a.level || years(b) - years(a));
  const keep = Math.floor(skills.length * TOP_SHARE);
  for (const s of top.slice(keep)) {
    s.level = 8;
    s.calibration = calibrate(s.selfRating, 8);
  }
}

/** "Head Chef · Shanti, Sous Chef · Barko +2": at most two experiences, newest first. */
export function evidenceLine(linked: Experience[]): string {
  const sorted = [...linked].sort((a, b) => (b.endYear ?? 9999) - (a.endYear ?? 9999) || b.startYear - a.startYear);
  const one = (e: Experience) => [e.role.split(/\s*,\s*/)[0], e.organization.split(/\s*,\s*/)[0]].filter(Boolean).join(" · ");
  return sorted.slice(0, 2).map(one).join(", ") + (sorted.length > 2 ? ` +${sorted.length - 2}` : "");
}

/**
 * The person's own occupation (an ESCO "continui" direction, P2): years in the
 * job show its skills even where no CV line names them, so coverage starts at
 * 50 + 5 per year (≤ 90) and the role's seniority, set from those years, fits.
 */
function heldRole(parts: FitParts, years: number | undefined): FitParts {
  if (!years || years < 1) return parts;
  return { ...parts, coverage: Math.max(parts.coverage, Math.min(90, Math.round(50 + 5 * years))), seniority: 100 };
}

export function buildProfile(
  quiz: QuizAnswers,
  ai: Analysis,
  currentYear = new Date().getFullYear(),
): ProfileResult {
  const byId = new Map(quiz.experiences.map((e) => [e.id, e]));

  const declaredOf = (name: string) => quiz.skills.find((d) => findSkill(d.name, [{ name, level: 0, enjoyment: null }]));
  const skills: ScoredSkill[] = (ai.skills as LocalSkill[]).flatMap((s) => {
    // The AI points at experiences; only those our own patterns agree with count.
    // An ESCO skill (round 5, E4) carries the CV line that proves it: its experiences stand.
    const proof = proofFor(s.name);
    const claimed = s.evidenceExperienceIds.map((id) => byId.get(id)).filter((e) => e !== undefined);
    const linked = s.quote ? claimed : provenBy(proof, claimed);
    const declared = declaredOf(s.name) ?? (s.quote ? { selfRating: null } : undefined);
    if (isRecognition(s.name, quiz.experiences) || recognitionName(s.name) || !isSkillName(s.name)) return [];
    // An inferred skill with nothing to show for it is not a skill of this person.
    if (!linked.length && !declared) return [];
    const ledOrTaught = s.ledOrTaught && ledOn(proof, linked);
    const facts = collectFacts(linked, ledOrTaught, currentYear, s.category === "Leadership" || LEADS_PEOPLE.test(s.name), recognisedFor(proof, linked));
    const level = evidenceLevel(s.proposedLevel, facts, currentYear);
    const selfRating = declared?.selfRating ?? null;
    return [{
      name: s.name,
      category: s.category,
      level,
      selfRating,
      inferred: s.inferred && !declared,
      calibration: calibrate(selfRating, level),
      marketDemand: s.marketDemand,
      evidenceNote: s.quote ? `„${s.quote}”` : linked.length ? evidenceLine(linked) : NO_PROOF,
      experienceKeys: linked.map((e) => e.id),
    }];
  });

  capTop(skills, byId);

  const userSkills: UserSkill[] = skills.map((s) => {
    const joys = s.experienceKeys.map((k) => byId.get(k)!.enjoyment).filter((j): j is number => j !== null);
    return {
      name: s.name,
      level: s.level,
      enjoyment: joys.length ? joys.reduce((a, b) => a + b, 0) / joys.length : null,
    };
  });

  // Combination ideas (B10) join the AI's, scored the same way; the AI's own copy wins.
  const fromAi = new Set(ai.directions.map((d) => d.role));
  const combos = comboDirections(quiz, skills.map((s) => s.name)).filter((d) => !fromAi.has(d.role));
  // Adjacent roles (D5): next to a field the person works in. A role the AI or a combination already gave is not repeated.
  const taken = new Set([...ai.directions, ...combos].map((d) => d.role.toLowerCase()));
  const adjacent = adjacentDirections(quiz, skills.map((s) => s.name));
  const nearby = adjacent.directions.filter((d) => !taken.has(d.role.toLowerCase()));
  const scored: ScoredDirection[] = [...ai.directions, ...combos, ...nearby]
    // Hard filters: a role that breaks a limit never shows up.
    .filter((d) => !d.violatesLimits)
    .map((d) => {
      const requiredSkills = d.requiredSkills.map((r) => ({ ...r, minLevel: clamp(r.minLevel, 1, 10) }));
      const estimatedInterest = clamp(d.estimatedInterest, 1, 5);
      const fitParts = heldRole(computeFitParts(requiredSkills, userSkills, d.marketDemand, d.seniority), (d as LocalDirection).heldYears);
      return {
        role: d.role,
        domain: d.domain,
        seniority: d.seniority,
        why: d.why,
        missing: d.missing,
        keywords: d.keywords,
        requiredSkills,
        marketDemand: d.marketDemand,
        estimatedInterest,
        fitParts,
        fit: Math.min(100, fitScore(fitParts, estimatedInterest) + (adjacent.bonus.get(d.role) ?? 0)),
        // A combination (B10) or an adjacent role (D5) is unexpected by definition; the rest need 60%+ from another field.
        // An ESCO direction (P0) says itself whether it is a wild card: only with a bridge of 2+ skills from the CV.
        unexpected: (d as LocalDirection).wild ?? (combos.includes(d) || nearby.includes(d) || isUnexpected(d.outsideExperienceDomains, fitParts)),
        explore: isExploreRole(estimatedInterest, fitParts),
        learningPath: d.learningPath,
        monthsToLearn: Math.max(0, d.monthsToLearn),
      };
    })
    .sort((a, b) => b.fit - a.fit);
  // The best combinations always get a place: the rest of the list is the usual top.
  const comboKept = scored.filter((d) => isComboRole(d.role) && !fromAi.has(d.role)).slice(0, MAX_COMBOS);
  const kept = [
    ...comboKept,
    // D5: at most 3, only with 60%+ of their must-have skills and a fit of 60+, and never at the cost of the person's own top 4.
    ...scored
      .filter((d) => isAdjacentRole(d.role) && !taken.has(d.role.toLowerCase()) && (adjacent.coverage.get(d.role) ?? 0) >= MIN_COVERAGE_PCT && d.fit >= MIN_ADJACENT_FIT)
      .slice(0, Math.max(0, Math.min(MAX_ADJACENT, MAX_DIRECTIONS - MIN_MAIN - comboKept.length))),
  ];
  const dropped = new Set(scored.filter((d) => isAdjacentRole(d.role) && !taken.has(d.role.toLowerCase()) && !kept.includes(d)));
  const directions = [...scored.filter((d) => !kept.includes(d) && !dropped.has(d)).slice(0, MAX_DIRECTIONS - kept.length), ...kept].sort((a, b) => b.fit - a.fit);

  return {
    summary: ai.summary,
    strengths: ai.strengths.slice(0, 5),
    gaps: ai.gaps,
    cvVsReality: ai.cvVsReality,
    skills: skills.sort((a, b) => b.level - a.level),
    directions,
  };
}
