import { ledOn, proofFor, provenBy, recognisedFor } from "@/lib/analysis/proof";
import { LEADERSHIP_TITLE } from "@/lib/analysis/synonyms";
import type { Experience } from "@/lib/quiz/schema";
import { collectFacts, coveredYears, evidenceBand, evidenceLevel } from "@/lib/scoring/evidence";
import { cleanSkills } from "@/lib/skills/valid";
import { toAnswers, type Draft, type DraftSkill } from "./draft";

/**
 * The Skills step's list, kept honest whenever it is shown or loaded:
 * 1. fragments out (the same validator as the CV import and the analysis);
 * 2. one skill per main concept: "Kitchen leadership" and "Team leadership &
 *    training" are both mainly about leading a team, so they become one, in
 *    the CV's wording of the richer of the two;
 * 3. years from the evidence: the months the linked experiences cover, each
 *    month once, so a skill can never have more years than the career.
 */

/**
 * What a skill is mainly about: the first concept its name points to.
 * "Team leadership & training" is about leading, "Fine dining & tasting menus"
 * about fine dining, so it never swallows "Menu development". Broad ones
 * ("cooking" in general) never decide.
 */
export function mainConcept(name: string): string | null {
  let best: { id: string; at: number } | null = null;
  for (const k of proofFor(name).concepts) {
    if (k.broad) continue;
    const at = name.search(k.name_);
    if (at >= 0 && (!best || at < best.at)) best = { id: k.id, at };
  }
  return best?.id ?? null;
}

/** Richer wording: more concepts covered, then the longer name. */
const richer = (a: DraftSkill, b: DraftSkill) => {
  const [ca, cb] = [proofFor(a.name).concepts.length, proofFor(b.name).concepts.length];
  return ca !== cb ? ca > cb : a.name.length >= b.name.length;
};

/** Skills about the same main concept become one, in the richer wording; the rest stay as they are. */
export function mergeSkills(skills: DraftSkill[]): DraftSkill[] {
  const groups = new Map<string, DraftSkill[]>();
  for (const s of skills) {
    const key = mainConcept(s.name) ?? `name:${s.name.trim().toLowerCase()}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()].map((group) => {
    const best = group.reduce((a, b) => (richer(a, b) ? a : b));
    const rated = group.map((s) => s.selfRating).filter((r): r is number => r !== null);
    const typed = group.filter((s) => s.yearsEdited);
    return {
      ...best,
      // What the person said themselves survives the merge.
      selfRating: best.selfRating ?? (rated.length ? Math.max(...rated) : null),
      ...(typed.length && !best.yearsEdited ? { years: typed[0].years, yearsEdited: true } : {}),
    };
  });
}

const now = () => new Date().getFullYear();
const half = (n: number) => String(Math.round(n * 2) / 2);

/** Experiences that count as practice, as the analysis reads them. */
function practice(d: Draft): Experience[] {
  return toAnswers(d).experiences.filter((e) => e.kind !== "curs" && Number.isFinite(e.startYear) && e.startYear > 1900) as Experience[];
}

/** Years each skill has, from its evidence; capped by the career. A typed number is kept, but never above the career. */
export function skillYears(skills: DraftSkill[], d: Draft, year = now()): DraftSkill[] {
  const exps = practice(d);
  const career = coveredYears(exps, year);
  return skills.map((s) => {
    const evidence = provenBy(proofFor(s.name), exps);
    const typed = Number(s.years);
    if (s.yearsEdited && s.years !== "" && Number.isFinite(typed)) return { ...s, years: half(Math.min(typed, career)) };
    if (!evidence.length) return s.years !== "" && typed > career ? { ...s, years: half(career) } : s;
    return { ...s, years: half(Math.min(coveredYears(evidence, year), career)) };
  });
}

/** The whole pass: clean names, one skill per concept, years from evidence. */
export function tidySkills(d: Draft, year = now()): Draft {
  return { ...d, skills: skillYears(mergeSkills(cleanSkills(d.skills)), d, year) };
}

// ---------- the shelf (B3): one card per skill ----------

export interface SkillEvidence {
  /** "Head Chef · Barko, Sous Chef · Grano · 7,5 ani"; "" with nothing behind it. */
  line: string;
  /** What the evidence says on the person's 1–5 scale (the analysis' 1–10, halved); null with no evidence. */
  proposed: number | null;
}

const yearsWord = (y: number) => `${String(y).replace(".", ",")} ${y === 1 ? "an" : "ani"}`;

/**
 * What the experiences say about a skill, before the analysis: the same proof
 * and the same level rules (band, then adjustments), from the band's floor so
 * it never flatters. The shelf shows it as a ghost bar.
 */
export function skillEvidence(skill: DraftSkill, d: Draft, year = now()): SkillEvidence {
  const exps = practice(d);
  const proof = proofFor(skill.name);
  const linked = provenBy(proof, exps).sort((a, b) => (b.endYear ?? year + 1) - (a.endYear ?? year + 1) || b.startYear - a.startYear);
  if (!linked.length) return { line: "", proposed: null };
  const facts = collectFacts(linked, ledOn(proof, linked), year, LEADERSHIP_TITLE.test(skill.name) || /lead|conduc|team|echip|train|instru/i.test(skill.name), recognisedFor(proof, linked));
  const level = evidenceLevel(evidenceBand(facts)[0], facts, year);
  const who = linked.slice(0, 2).map((e) => [e.role.split(/\s*,\s*/)[0], e.organization.split(/\s*,\s*/)[0]].filter(Boolean).join(" · "));
  const more = linked.length > 2 ? ` +${linked.length - 2}` : "";
  const years = Number(skill.years);
  return { line: `${who.join(", ")}${more}${years > 0 ? ` · ${yearsWord(years)}` : ""}`, proposed: Math.min(5, Math.max(1, Math.round(level / 2))) };
}

/** "Am terminat": every skill not rated yet takes what its evidence says, marked as proposed. */
export function applyProposals(d: Draft, year = now()): Draft {
  return {
    ...d,
    skills: d.skills.map((s) => {
      if (s.selfRating !== null || !s.name.trim()) return s;
      const p = skillEvidence(s, d, year).proposed;
      return p === null ? s : { ...s, selfRating: p, proposed: true };
    }),
  };
}

/** Self-rating and evidence two steps apart or more: worth an example. */
export const farFromEvidence = (self: number | null, proposed: number | null) => self !== null && proposed !== null && Math.abs(self - proposed) >= 2;
