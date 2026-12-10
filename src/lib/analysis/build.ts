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
import type { Analysis, SKILL_CATEGORIES } from "./schema";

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

export const NO_PROOF = "Declarat, fără o experiență care să-l dovedească";

/** Skills about leading people: the only ones a leader's title says something about. */
const LEADS_PEOPLE = /leader|leading|conduc|management (?:de )?echip|team manag|kitchen manag|hiring|recrut|training|instru|mentor|formare|supervi|coordonare echip/i;

export function buildProfile(
  quiz: QuizAnswers,
  ai: Analysis,
  currentYear = new Date().getFullYear(),
): ProfileResult {
  const byId = new Map(quiz.experiences.map((e) => [e.id, e]));

  const declaredOf = (name: string) => quiz.skills.find((d) => findSkill(d.name, [{ name, level: 0, enjoyment: null }]));
  const skills: ScoredSkill[] = ai.skills.flatMap((s) => {
    // The AI points at experiences; only those our own patterns agree with count.
    const proof = proofFor(s.name);
    const claimed = s.evidenceExperienceIds.map((id) => byId.get(id)).filter((e) => e !== undefined);
    const linked = provenBy(proof, claimed);
    const declared = declaredOf(s.name);
    if (isRecognition(s.name, quiz.experiences) || !isSkillName(s.name)) return [];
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
      evidenceNote: linked.length ? s.evidenceNote : NO_PROOF,
      experienceKeys: linked.map((e) => e.id),
    }];
  });

  const userSkills: UserSkill[] = skills.map((s) => {
    const joys = s.experienceKeys.map((k) => byId.get(k)!.enjoyment).filter((j): j is number => j !== null);
    return {
      name: s.name,
      level: s.level,
      enjoyment: joys.length ? joys.reduce((a, b) => a + b, 0) / joys.length : null,
    };
  });

  const directions: ScoredDirection[] = ai.directions
    // Hard filters: a role that breaks a limit never shows up.
    .filter((d) => !d.violatesLimits)
    .map((d) => {
      const requiredSkills = d.requiredSkills.map((r) => ({ ...r, minLevel: clamp(r.minLevel, 1, 10) }));
      const estimatedInterest = clamp(d.estimatedInterest, 1, 5);
      const fitParts = computeFitParts(requiredSkills, userSkills, d.marketDemand, d.seniority);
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
        fit: fitScore(fitParts, estimatedInterest),
        unexpected: isUnexpected(d.outsideExperienceDomains, fitParts),
        explore: isExploreRole(estimatedInterest, fitParts),
        learningPath: d.learningPath,
        monthsToLearn: Math.max(0, d.monthsToLearn),
      };
    })
    .sort((a, b) => b.fit - a.fit)
    .slice(0, MAX_DIRECTIONS);

  return {
    summary: ai.summary,
    strengths: ai.strengths.slice(0, 5),
    gaps: ai.gaps,
    cvVsReality: ai.cvVsReality,
    skills: skills.sort((a, b) => b.level - a.level),
    directions,
  };
}
