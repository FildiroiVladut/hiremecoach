import { SKILLS, skillsIn } from "@/lib/skills/catalog";
import type { RequiredSkill, Seniority } from "@/lib/scoring/fit";

/**
 * Reads a posting without AI: required vs nice-to-have skills, seniority,
 * language, whether it's applied to by email, and whether it asks extra
 * questions. The Claude path returns the same shape.
 */
export interface PostingFacts {
  requiredSkills: RequiredSkill[];
  seniority: Seniority;
  language: "ro" | "en" | "alta";
  applyEmail: string | null;
  extraQuestions: boolean;
  keywords: string[];
}

const MIN_LEVEL: Record<Seniority, number> = { intern: 2, junior: 4, mid: 6, senior: 8 };

/** Sentences that state a requirement rather than a perk or a description. */
const MUST = /\b(must|required|requirement|you have|you bring|experience (with|in)|proficien|strong|obligatori|cerin[țt]|necesar|trebuie|experien[țt][aă] (cu|[iî]n))/i;
const NICE = /\b(nice to have|bonus|a plus|plus\b|preferably|ideally|constituie un avantaj|de preferat)/i;

export function detectSeniority(text: string): Seniority {
  if (/\b(intern|internship|stagiar|practic[aă])\b/i.test(text)) return "intern";
  if (/\b(senior|lead|principal|staff|head of)\b/i.test(text)) return "senior";
  if (/\b(junior|entry|graduate|absolvent|f[aă]r[aă] experien)/i.test(text)) return "junior";
  return "mid";
}

export function detectLanguage(text: string): PostingFacts["language"] {
  const ro = (text.match(/\b(și|pentru|care|experiență|echipă|cerințe|oferim|să)\b/gi) ?? []).length;
  const en = (text.match(/\b(the|and|with|you|our|team|experience|we)\b/gi) ?? []).length;
  if (ro === 0 && en === 0) return "alta";
  return ro >= en ? "ro" : "en";
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
/** An email counts as the apply channel only when the text says to send the application there. */
const APPLY_BY_EMAIL = /(send|email|mail|trimite|aplic|cv)[^.\n]{0,80}@|@[^.\n]{0,4}\S+\s*\(?(cv|aplic)/i;

export function detectApplyEmail(text: string): string | null {
  if (!APPLY_BY_EMAIL.test(text)) return null;
  return text.match(EMAIL)?.[0].toLowerCase() ?? null;
}

const QUESTIONS = /\b(answer the following|please answer|questionnaire|screening questions|r[aă]spunde la (urm[aă]toarele )?[iî]ntreb|chestionar|test (tehnic|practic)|take-home|assignment)\b/i;

export function extractPosting(title: string, description: string): PostingFacts {
  const text = `${title}\n${description}`;
  const seniority = detectSeniority(title) === "mid" ? detectSeniority(text) : detectSeniority(title);
  const sentences = text.split(/(?<=[.!?;\n])\s+|\n|•|·/).map((s) => s.trim()).filter(Boolean);

  const required: RequiredSkill[] = [];
  for (const skill of skillsIn(text)) {
    const where = sentences.filter((s) => skill.pattern.test(s));
    const inTitle = skill.pattern.test(title);
    const nice = where.length > 0 && where.every((s) => NICE.test(s));
    const must = inTitle || where.some((s) => MUST.test(s) && !NICE.test(s));
    required.push({
      name: skill.name,
      mandatory: must && !nice,
      minLevel: nice ? Math.max(2, MIN_LEVEL[seniority] - 2) : MIN_LEVEL[seniority],
    });
  }
  // Mandatory first, then the order the catalog lists them in.
  required.sort((a, b) => Number(b.mandatory) - Number(a.mandatory) || SKILLS.findIndex((s) => s.name === a.name) - SKILLS.findIndex((s) => s.name === b.name));

  const keywords = [
    ...new Set([
      ...title.split(/[\s/,()|-]+/).filter((w) => w.length > 2 && !/^(and|the|for|m\/w\/d|w\/m\/d)$/i.test(w)),
      ...required.map((r) => r.name),
    ]),
  ].slice(0, 12);

  return {
    requiredSkills: required.slice(0, 10),
    seniority,
    language: detectLanguage(description),
    applyEmail: detectApplyEmail(description),
    extraQuestions: QUESTIONS.test(description),
    keywords,
  };
}
