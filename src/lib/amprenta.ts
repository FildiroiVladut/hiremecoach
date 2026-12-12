import type { Experience } from "@/lib/quiz/schema";
import { fold } from "@/lib/cv/rules/text";

/**
 * "Amprenta ta" (round 5, replaces the old tile grid): each skill with the proof
 * behind its level as separate items, and the person's own marks on it
 * (confirmed, a corrected level, hidden, a proof that does not apply). Pure:
 * the page builds it on the server, the radar edits it on the client.
 */

export type EvidenceKind = "EXP" | "CERT" | "CV" | "TEXT";

export interface Evidence {
  /** Stable within a skill: the experience id, or kind + title. */
  key: string;
  kind: EvidenceKind;
  title: string;
  detail: string;
  experienceId?: string;
  excluded?: boolean;
  /** Added by the person with "+ Dovadă". */
  own?: boolean;
  /** A role whose text names the skill, found here and not by the rater. */
  named?: boolean;
}

export interface SkillRating {
  id: string;
  name: string;
  /** 1–10 from evidence, after the person's exclusions. */
  level: number;
  /** The level the rules proposed before any exclusion. */
  proposed: number;
  selfRating: number | null;
  evidence: Evidence[];
  confirmed: boolean;
  userLevel: number | null;
  hidden: boolean;
}

export interface SkillMark {
  skillId: string;
  confirmed: boolean;
  userLevel: number | null;
  hidden: boolean;
  excluded: string[];
  added: { kind: EvidenceKind; title: string; detail: string }[];
}

export const SOURCE_LABEL: Record<EvidenceKind, string> = { EXP: "Rol", CERT: "Diplomă", CV: "CV", TEXT: "Textul tău" };
export const RADAR_MIN = 5;
export const RADAR_MAX = 16;

export const skillId = (name: string) => fold(name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const shownLevel = (s: Pick<SkillRating, "level" | "userLevel">) => s.userLevel ?? s.level;
/** Evidence beats the self-rating by 3 or more: "+n te subestimezi". */
export const underBy = (s: Pick<SkillRating, "level" | "userLevel" | "selfRating">) => (s.selfRating ? shownLevel(s) - s.selfRating * 2 : 0);
export const isUnder = (s: Pick<SkillRating, "level" | "userLevel" | "selfRating">) => underBy(s) >= 3;
export const tierOf = (level: number) => (level >= 9 ? "Arma de bază" : level >= 7 ? "Solid" : "În creștere");

const titleOf = (e: Experience) => [e.role.split(/\s*,\s*/)[0], e.organization.split(/\s*,\s*/)[0]].filter(Boolean).join(" · ");
const span = (e: Experience) => (e.endYear === null ? `${e.startYear}–prezent` : e.endYear !== e.startYear ? `${e.startYear}–${e.endYear}` : `${e.startYear}`);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The line of an experience that best shows it: a measured fact, its first sentence, or its years. */
function detailOf(e: Experience, skill: string): string {
  const words = fold(skill).split(/\W+/).filter((w) => w.length > 3);
  const said = (t: string) => words.some((w) => fold(t).includes(w.slice(0, 6)));
  const sentences = e.description.split(/(?<=[.;])\s+|\n+/).map((t) => t.replace(/^[-•·*]\s*/, "").trim()).filter((t) => t.length > 8);
  const fact = e.facts?.find((f) => said(f.text))?.text ?? sentences.find(said) ?? e.facts?.[0]?.text ?? sentences[0];
  return fact ? cut(fact, 90) : span(e);
}

const SKILLS_HEADING = /^(?:skills?|competen[tț]e|abilit[aă][tț]i|key skills|core skills|aptitudini)\b/i;
const HEADING = /^[A-ZĂÂÎȘȚ][A-ZĂÂÎȘȚ &/]{3,}$/;

/** True when the CV's skills section names the skill. */
export function listedInCv(cv: string, name: string): boolean {
  const want = fold(name).split(/\W+/).filter((w) => w.length > 2);
  if (!want.length) return false;
  let inSkills = false;
  for (const line of cv.split(/\n/).map((l) => l.trim())) {
    if (SKILLS_HEADING.test(line)) inSkills = true;
    else if (HEADING.test(line)) inSkills = false;
    else if (inSkills && want.every((w) => fold(line).includes(w))) return true;
  }
  return false;
}

/**
 * The proof of one skill as separate items: each linked role (a course or
 * diploma is CERT, a role the person wrote and the CV lacks is TEXT), the CV
 * line that names it, the skills section, and the self-rating with nothing else.
 */
export function evidenceOf(
  skill: { name: string; evidence: string; experienceKeys: string[]; selfRating: number | null },
  exps: readonly Experience[],
  cv: string,
): Evidence[] {
  const byId = new Map(exps.map((e) => [e.id, e]));
  const out: Evidence[] = [];
  for (const id of skill.experienceKeys) {
    const e = byId.get(id);
    if (!e) continue;
    const kind: EvidenceKind = e.kind === "curs" ? "CERT" : e.inCv === false ? "TEXT" : "EXP";
    out.push({ key: `x:${id}`, kind, title: titleOf(e) || e.role, detail: detailOf(e, skill.name), ...(kind === "EXP" ? { experienceId: id } : {}) });
  }
  // A role the rules did not link but whose text names the skill by its root ("arbitraj" ~ "ICC arbitrations").
  const root = fold(skill.name).split(/[^a-z0-9]+/)[0] ?? "";
  if (root.length >= 6)
    for (const e of exps) {
      if (e.kind === "curs" || skill.experienceKeys.includes(e.id) || !new RegExp(`(?<![a-z])${root.slice(0, 6)}`).test(fold(e.description))) continue;
      out.push({ key: `x:${e.id}`, kind: e.inCv === false ? "TEXT" : "EXP", title: titleOf(e) || e.role, detail: detailOf(e, skill.name), named: true, ...(e.inCv === false ? {} : { experienceId: e.id }) });
    }
  const quote = skill.evidence.match(/„([^”]+)”/)?.[1];
  if (quote) out.push({ key: "cv:rand", kind: "CV", title: "Rând din CV", detail: cut(quote, 110) });
  if (listedInCv(cv, skill.name)) out.push({ key: "cv:competente", kind: "CV", title: "Secțiunea Competențe", detail: "Listat explicit" });
  if (!out.length && skill.selfRating) out.push({ key: "text:quiz", kind: "TEXT", title: "Din textul tău", detail: `Te-ai notat ${skill.selfRating}/5 în quiz` });
  return out;
}

const WEIGHT: Record<EvidenceKind, number> = { EXP: 2, CERT: 1.5, CV: 1, TEXT: 1 };
const weight = (items: readonly Evidence[]) => items.reduce((a, e) => a + WEIGHT[e.kind], 0);

/**
 * The level with some proof excluded or added: the proposed level scaled by
 * the weight of what is left (a role counts 2, a diploma 1.5, a line 1). The
 * rules' own level is the ceiling for their own proof; a proof the person
 * added can lift it by 1 at most.
 */
export function relevel(proposed: number, evidence: readonly Evidence[]): number {
  const rules = evidence.filter((e) => !e.own);
  const all = weight(rules);
  if (!all) return proposed;
  const kept = weight(rules.filter((e) => !e.excluded));
  const added = evidence.some((e) => e.own && !e.excluded) ? 1 : 0;
  return Math.max(1, Math.min(10, Math.round((proposed * kept) / all) + added));
}

/** Applies the person's marks to the rated skills (matched by skill id, so they survive a re-analysis). */
export function withMarks(skills: readonly Omit<SkillRating, "confirmed" | "userLevel" | "hidden">[], marks: readonly SkillMark[]): SkillRating[] {
  const byId = new Map(marks.map((m) => [m.skillId, m]));
  return skills.map((s) => {
    const m = byId.get(s.id);
    if (!m) return { ...s, confirmed: false, userLevel: null, hidden: false };
    const evidence = [
      ...s.evidence.map((e) => (m.excluded.includes(e.key) ? { ...e, excluded: true } : e)),
      ...m.added.map((a, i) => ({ ...a, key: `own:${i}`, own: true, ...(m.excluded.includes(`own:${i}`) ? { excluded: true } : {}) })),
    ];
    return { ...s, evidence, level: relevel(s.proposed, evidence), confirmed: m.confirmed, userLevel: m.userLevel, hidden: m.hidden };
  });
}

/** A skill's marks as stored (what `withMarks` reads back). */
export function markOf(s: SkillRating): SkillMark {
  return {
    skillId: s.id,
    confirmed: s.confirmed,
    userLevel: s.userLevel,
    hidden: s.hidden,
    excluded: s.evidence.filter((e) => e.excluded).map((e) => e.key),
    added: s.evidence.filter((e) => e.own).map(({ kind, title, detail }) => ({ kind, title, detail })),
  };
}

/**
 * What the radar draws: the visible skills by level, highest first, at most
 * 16 spokes (the rest live only in the strip, "în afara amprentei"); fewer
 * than 5 and there is no radar, only the strip.
 */
export function radarOf(skills: readonly SkillRating[]): { spokes: SkillRating[]; outside: SkillRating[]; hidden: SkillRating[]; radar: boolean } {
  const visible = skills.filter((s) => !s.hidden).sort((a, b) => shownLevel(b) - shownLevel(a) || a.name.localeCompare(b.name));
  return {
    spokes: visible.slice(0, RADAR_MAX),
    outside: visible.slice(RADAR_MAX),
    hidden: skills.filter((s) => s.hidden),
    radar: visible.length >= RADAR_MIN,
  };
}

/** The rated skills of a profile, before the person's marks. */
export function ratingsOf(
  skills: readonly { name: string; shown: string; level: number; selfRating: number | null; evidence: string; experienceKeys: string[] }[],
  exps: readonly Experience[],
  cv: string,
): Omit<SkillRating, "confirmed" | "userLevel" | "hidden">[] {
  const seen = new Set<string>();
  return skills.flatMap((s) => {
    const id = skillId(s.name);
    if (!id || seen.has(id)) return [];
    seen.add(id);
    const evidence = evidenceOf(s, exps, cv);
    // A role that names the skill shows it at 4 + 1 per such role, + 1 with a diploma (≤ 8); never lower than the rater said.
    const named = evidence.filter((e) => e.named).length;
    const level = named ? Math.max(s.level, Math.min(8, 4 + named + (evidence.some((e) => e.kind === "CERT") ? 1 : 0))) : s.level;
    return [{ id, name: s.shown, level, proposed: level, selfRating: s.selfRating, evidence }];
  });
}
