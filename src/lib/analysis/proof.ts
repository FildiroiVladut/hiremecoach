import { PAID_KINDS, type Experience } from "@/lib/quiz/schema";
import { findSkill } from "@/lib/scoring/fit";
import { SKILLS, type SkillDef } from "@/lib/skills/catalog";
import { conceptsFor, RECOGNITION, wordsPattern, type Concept } from "./synonyms";

/**
 * What proves a skill, decided by the code and not by whoever names the skill:
 * the no-AI analysis links experiences with these patterns, and the AI's own
 * links are kept only when the same patterns agree.
 */

export const textOf = (e: Experience) => `${e.role} ${e.organization} ${e.description} ${e.result}`;

/** The clauses of what someone did: split at sentence ends, commas, semicolons and dashes. */
export const clauses = (e: Experience) => `${e.description}. ${e.result}`.split(/[.!?;,:]\s+|\s[–—-]\s|\n+/);

/** Led, taught or trained people. Never glued to a hyphen: "fish-led menu" and "Italian-trained chef" lead nobody; "brigade" alone is where you work, not whom you lead. */
export const LED = /(?<![\p{L}-])(?:condus|coordonat|predat|mentorat|instruit|led|trained|taught|hired|mentored|coached)(?![\p{L}-])/iu;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface Proof {
  def?: SkillDef;
  concepts: Concept[];
  patterns: RegExp[];
  /** A soft skill anyone can claim: one passing mention doesn't prove it. */
  generic: boolean;
}

/** The catalog's own pattern, every concept the name points to, and when neither exists, the name's distinctive words. */
export function proofFor(name: string, given?: { def?: SkillDef; concepts?: Concept[] }): Proof {
  const def = given ? given.def : SKILLS.find((s) => findSkill(name, [{ name: s.name, level: 0, enjoyment: null }]));
  let concepts = given?.concepts;
  if (!concepts) {
    concepts = conceptsFor(name);
    // "Asian-fusion cuisine" is about fusion, not about cooking in general.
    if (concepts.length > 1) concepts = concepts.filter((k) => !k.broad);
  }
  const patterns = [def?.pattern, ...concepts.map((k) => k.evidence)].filter((x): x is RegExp => !!x);
  if (!patterns.length) patterns.push(wordsPattern(name) ?? new RegExp(escape(name), "i"));
  return { def, concepts, patterns, generic: concepts.length > 0 && concepts.every((k) => k.generic) };
}

/** The experiences that prove it, from a list of candidates. */
export function provenBy(proof: Proof, candidates: Experience[]): Experience[] {
  const linked = candidates.filter((e) => proof.patterns.some((re) => re.test(textOf(e))));
  return proof.generic && linked.length < 2 ? [] : linked;
}

/** Led or taught this skill: one clause of a paid job says both, "trained 4 cooks in fresh pasta". */
export const ledOn = (proof: Proof, linked: Experience[]) =>
  linked.some((e) => PAID_KINDS.includes(e.kind) && clauses(e).some((t) => LED.test(t) && proof.patterns.some((re) => re.test(t))));

/** Kitchen guides and awards: they recognise the cooking, not the website or the sales. */
const CULINARY_AWARD = /michelin|gambero|\bjre\b|jeunes restaurateurs|gault|50 best|bib gourmand|toque/i;

/** What a job's recognitions say: the listed ones, plus sentences that name an award. */
export const awardsOf = (e: Experience) => [...(e.recognitions ?? []), ...clauses(e).filter((t) => RECOGNITION.test(t))];

/**
 * A recognition counts for a skill when the award names it, or when it is a
 * kitchen award and the skill is part of the cooking craft. "MICHELIN Guide"
 * on a job says nothing about the website built in the same years.
 */
export function recognisedFor(proof: Proof, linked: Experience[]): boolean {
  const craft = proof.concepts.some((k) => k.family === "culinary" && k.category === "Creativ");
  return linked.some((e) => awardsOf(e).some((t) => proof.patterns.some((re) => re.test(t)) || (craft && CULINARY_AWARD.test(t))));
}

/** A recognition offered as a skill ("MICHELIN Guide", "Gambero Rosso"): not one. */
export const isRecognition = (name: string, exps: Experience[]) =>
  RECOGNITION.test(name) || CULINARY_AWARD.test(name) || exps.some((e) => (e.recognitions ?? []).some((r) => r.toLowerCase() === name.trim().toLowerCase()));
