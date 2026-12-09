import { findSkill, type UserSkill } from "@/lib/scoring/fit";
import { skillsIn } from "@/lib/skills/catalog";

/**
 * "Fără invenții în CV": every sentence must lead back to the profile. Whoever
 * wrote it (the rules or Claude), a sentence is dropped when it has a number
 * the source doesn't have, or names a skill the profile doesn't have.
 */

const numbersIn = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", "."));

export function unsupportedReason(sentence: string, source: string, skills: UserSkill[]): string | null {
  const sourceNumbers = new Set(numbersIn(source));
  const invented = numbersIn(sentence).find((n) => !sourceNumbers.has(n));
  if (invented) return `cifra ${invented} nu apare în experiență`;

  for (const skill of skillsIn(sentence)) {
    if (!findSkill(skill.name, skills) && !skill.pattern.test(source)) return `skillul „${skill.name}” nu e în profil`;
  }
  return null;
}

/** Verifies a list of sentences; returns what stays and what was dropped (with the reason). */
export function verifySentences(items: { text: string; source: string }[], skills: UserSkill[]) {
  const kept: string[] = [];
  const dropped: string[] = [];
  const droppedTexts = new Set<string>();
  for (const { text, source } of items) {
    const reason = unsupportedReason(text, source, skills);
    if (reason) {
      dropped.push(`„${text}” (${reason})`);
      droppedTexts.add(text);
    } else kept.push(text);
  }
  return { kept, dropped, droppedTexts };
}
