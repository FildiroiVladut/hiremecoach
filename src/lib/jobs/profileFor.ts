import { yearsIn } from "@/lib/cv/years";
import { fold } from "@/lib/cv/rules/text";
import type { QuizAnswers } from "@/lib/quiz/schema";
import type { Pack } from "./pack";
import type { Esco } from "./esco";
import { occupationOf, type Seniority } from "./parse";
import type { JobProfile } from "./jobMatch";

/**
 * The stored profile in the shape matchJob reads. Pure: the caller passes the
 * rows it loaded (latest quiz answers, skills, directions).
 */

type Quiz = Omit<QuizAnswers, "cv">;
interface SkillRow { name: string; level: number }
interface DirectionRow { role: string; interest: number | null; estimatedInterest: number }

const PAID = new Set(["job", "freelance", "stagiu"]);
const LEAD = /\b(?:head|executive|lead|sef|manager|director|coordonator|coordinator|owner|founder)\b/;

/** An experience proves a skill when its text names the skill, or a part of a cluster ("Supplier & stock control"). */
function proves(text: string, name: string): boolean {
  const parts = [name, ...name.split(/\s*(?:&|,|\/|\+|\bși\b|\band\b)\s*/i)].map((p) => fold(p).trim()).filter((p) => p.length > 3);
  return parts.some((p) => new RegExp(`(?:^|[^\\p{L}])${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(text));
}

export function monthsOf(e: Quiz["experiences"][number], now = new Date()): number {
  const end = e.endYear === null ? now.getFullYear() * 12 + now.getMonth() + 1 : e.endYear * 12 + (e.endMonth ?? 12);
  const start = e.startYear * 12 + (e.startMonth ?? 1);
  return Math.max(1, end - start + 1);
}

export function seniorityOfProfile(q: Quiz, now = new Date()): Seniority | null {
  const paid = q.experiences.filter((e) => PAID.has(e.kind));
  if (!paid.length) return null;
  const recent = paid.filter((e) => (e.endYear ?? now.getFullYear()) >= now.getFullYear() - 5);
  if (recent.some((e) => LEAD.test(fold(e.role)))) return "lead";
  // Each month once: a year-only handover ("2023 – 2025 · 2025 – prezent") or two jobs at once don't add up.
  const years = yearsIn(paid, "career", [], now);
  return years >= 6 ? "senior" : years >= 3 ? "mid" : years >= 1 ? "junior" : "intern";
}

export function jobProfileOf(
  data: { quiz: Quiz; skills: SkillRow[]; directions: DirectionRow[] },
  packs: readonly Pack[],
  esco: Esco,
  now = new Date(),
): JobProfile {
  const { quiz, skills, directions } = data;
  const home = quiz.about.locations.find((l) => l.type !== "remote");
  const pulls: Record<string, number> = {};
  for (const d of directions) {
    const o = occupationOf(d.role, packs, esco).best;
    if (!o) continue;
    const pull = d.interest ?? d.estimatedInterest;
    pulls[o.escoId] ??= pull;
    pulls[o.isco4] ??= pull;
    pulls[o.isco4.slice(0, 2)] ??= pull;
  }
  const names = skills.map((s) => s.name);
  return {
    seniority: seniorityOfProfile(quiz, now),
    languages: quiz.about.languages.map((l) => ({ lang: l.code, level: l.level })),
    place: {
      city: home?.name,
      country: home?.countryCode || undefined,
      relocate: quiz.about.relocate,
      remote: quiz.about.locations.some((l) => l.type === "remote") || quiz.about.workModes.includes("remote"),
    },
    dealBreakers: quiz.goals.dealBreakers.split(/[,;\n]+/).map((t) => t.trim()).filter((t) => t.length >= 4),
    pulls,
    skills: skills.map((s) => ({ name: s.name, level: s.level })),
    cvText: quiz.experiences.map((e) => [e.role, e.organization, e.description, e.result, ...(e.recognitions ?? [])].join(" ")).join("\n"),
    experiences: quiz.experiences
      .filter((e) => PAID.has(e.kind))
      .map((e) => {
        const text = fold(`${e.role} ${e.description} ${e.result}`);
        // The occupation the CV reader settled on (from the role and its firm) beats a reading of the title alone:
        // "Senior Associate" at a law firm is a lawyer, not the doctor ESCO's labels would say.
        const isco4 = e.occupation ? esco.occupations.get(e.occupation.id)?.isco4 : undefined;
        return {
          ...(isco4 ? { isco4, escoId: e.occupation!.id } : {}),
          yearsSince: e.endYear === null ? 0 : Math.max(0, now.getFullYear() - e.endYear),
          title: e.role.split(/\s*,\s*/)[0],
          org: e.organization.split(/\s*,\s*/)[0],
          months: monthsOf(e, now),
          // The skills this experience proves: the ones it names.
          skills: names.filter((n) => proves(text, n)),
          ...(e.result ? { result: e.result.split(/(?<=[.!?])\s/)[0].slice(0, 160) } : {}),
        };
      }),
  };
}
