import { ledOn, proofFor, provenBy, recognisedFor } from "@/lib/analysis/proof";
import { LEADERSHIP_TITLE } from "@/lib/analysis/synonyms";
import { laneFor } from "@/lib/cv/lanes";
import { pickPacks, type Pack } from "@/lib/jobs/pack";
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
  // The experience the person picked as proof counts even when its text doesn't name the skill.
  const picked = skill.from ? exps.find((e) => e.id === skill.from) : undefined;
  const linked = [...new Set([...(picked ? [picked] : []), ...provenBy(proof, exps)])].sort((a, b) => (b.endYear ?? year + 1) - (a.endYear ?? year + 1) || b.startYear - a.startYear);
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

/** How many "Poate și" suggestions the shelf shows (r4 E5). */
export const SUGGESTIONS = 5;
/** Suggestions from fields other than the one with the most work: at most this many. */
const OTHER_FIELDS_MAX = 2;

/**
 * "Poate și: Food cost · HACCP · …" under the shelf: skills from the packs of
 * the person's Dial fields, the field with the most paid work first, each
 * ranked by how many of their experiences already show it. A chef who also
 * did IT gets mostly kitchen skills and at most two IT ones. Skills already
 * on the list, by name or by main concept, are left out. Names stay as the
 * packs write them (the matcher's words); the shelf shows them in Romanian.
 */
export function suggestSkills(d: Draft, packs: readonly Pack[], year = now(), n = SUGGESTIONS): string[] {
  const exps = practice(d);
  const span = (e: Experience) => Math.max(1, (e.endYear ?? year) - e.startYear + 1);
  const inField = (p: Pack) => exps.filter((e) => (p.domains as readonly string[]).includes(laneFor(e)));
  const ranked = pickPacks({ domains: d.domains }, packs)
    .map((p) => ({ p, mine: inField(p), work: inField(p).reduce((t, e) => t + span(e), 0) }))
    .sort((a, b) => b.work - a.work);
  if (!ranked.length) return [];
  const main = ranked[0].p.id;
  const total = ranked.reduce((t, r) => t + r.work, 0) || 1;

  const taken = new Set(d.skills.flatMap((s) => [s.name.toLowerCase(), mainConcept(s.name)]).filter(Boolean));
  const scored: { name: string; pack: string; score: number }[] = [];
  for (const { p, mine, work } of ranked) {
    for (const name of new Set(Object.values(p.skillAliases))) {
      // Proof only from work in the pack's own fields: a kitchen line never proves "R".
      const evidence = provenBy(proofFor(name), mine).length;
      scored.push({ name, pack: p.id, score: evidence * 3 + (work / total) * 2 + (p.weightBoost?.[name] ? 0.5 : 0) });
    }
  }
  scored.sort((a, b) => b.score - a.score);

  const out: string[] = [];
  let others = 0;
  for (const c of scored) {
    if (out.length >= n) break;
    const concept = mainConcept(c.name);
    if (taken.has(c.name.toLowerCase()) || (concept && taken.has(concept))) continue;
    if (c.pack !== main && others >= OTHER_FIELDS_MAX) continue;
    if (c.pack !== main) others++;
    out.push(c.name);
    taken.add(c.name.toLowerCase());
    if (concept) taken.add(concept);
  }
  return out;
}
