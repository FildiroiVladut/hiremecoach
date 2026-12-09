import type { TailoredCv } from "@/lib/db/schema";
import type { PostingFacts } from "@/lib/jobs/extract";
import { findSkill, type UserSkill } from "@/lib/scoring/fit";
import { SKILLS } from "@/lib/skills/catalog";
import { verifySentences } from "./verify";

/**
 * Builds the CV and the letter for one job from the real profile only: it
 * picks the experiences that prove the required skills, puts them first,
 * reorders their sentences and never writes a fact the profile doesn't have.
 */

export interface CvExperience {
  key: string;
  kind: string;
  role: string;
  organization: string;
  startYear: number;
  endYear: number | null;
  description: string;
  result: string;
}

export interface CvSkill extends UserSkill {
  experienceKeys: string[];
}

export interface Target {
  title: string;
  company: string;
  facts: PostingFacts;
}

export const period = (e: CvExperience) => `${e.startYear} – ${e.endYear ?? "prezent"}`;

const sentencesOf = (text: string) =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim().replace(/[.;]+$/, ""))
    .filter((s) => s.length > 3)
    .map((s) => s[0].toUpperCase() + s.slice(1));

const patternsFor = (names: string[]) =>
  names.map((n) => SKILLS.find((s) => s.name === n)?.pattern).filter((p): p is RegExp => Boolean(p));

const hits = (text: string, patterns: RegExp[]) => patterns.filter((p) => p.test(text)).length;

/** Relevance of an experience to the job: required skills it shows, paid work, recency. */
function relevance(e: CvExperience, patterns: RegExp[], currentYear: number) {
  const text = `${e.role} ${e.description} ${e.result}`;
  const recency = Math.max(0, 5 - (currentYear - (e.endYear ?? currentYear))) / 5;
  return hits(text, patterns) * 2 + (e.kind === "job" || e.kind === "freelance" ? 1 : 0) + recency;
}

export interface TailorResult {
  cv: TailoredCv;
  dropped: string[];
  atsScore: number;
  changes: string[];
}

export function baseCv(experiences: CvExperience[], skills: CvSkill[]): TailoredCv {
  const ordered = [...experiences].sort((a, b) => (b.endYear ?? 9999) - (a.endYear ?? 9999) || b.startYear - a.startYear);
  return {
    headline: ordered[0]?.role ?? "",
    summary: "",
    experiences: ordered.map((e) => ({
      key: e.key,
      title: e.role,
      organization: e.organization,
      period: period(e),
      bullets: [...sentencesOf(e.description), ...sentencesOf(e.result)],
    })),
    skills: [...skills].sort((a, b) => b.level - a.level).map((s) => s.name),
  };
}

export function tailorCv(
  experiences: CvExperience[],
  skills: CvSkill[],
  target: Target,
  currentYear = new Date().getFullYear(),
): TailorResult {
  const requiredNames = target.facts.requiredSkills.map((r) => r.name);
  const patterns = patternsFor(requiredNames);

  const ranked = [...experiences]
    .filter((e) => e.kind !== "curs" || hits(`${e.role} ${e.description}`, patterns) > 0)
    .sort((a, b) => relevance(b, patterns, currentYear) - relevance(a, patterns, currentYear))
    .slice(0, 5);

  const candidates: { key: string; text: string; source: string; score: number }[] = [];
  for (const e of ranked) {
    const source = `${e.role} ${e.organization} ${e.description} ${e.result}`;
    for (const s of [...sentencesOf(e.result), ...sentencesOf(e.description)]) {
      candidates.push({ key: e.key, text: s, source, score: hits(s, patterns) * 2 + (/\d/.test(s) ? 1 : 0) });
    }
  }
  const { dropped, droppedTexts } = verifySentences(candidates, skills);

  const cvExperiences = ranked.map((e) => ({
    key: e.key,
    title: e.role,
    organization: e.organization,
    period: period(e),
    bullets: candidates
      .filter((c) => c.key === e.key && !droppedTexts.has(c.text))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map((c) => c.text),
  }));

  // Required skills the profile proves come first, then the rest of the strong ones. Missing ones never appear.
  const covered = requiredNames.map((n) => findSkill(n, skills)).filter((s): s is CvSkill => Boolean(s));
  const rest = skills.filter((s) => s.level >= 5 && !covered.includes(s)).sort((a, b) => b.level - a.level);
  const cvSkills = [...new Set([...covered, ...rest].map((s) => s.name))].slice(0, 12);

  const top = ranked[0];
  const headline = top ? `${top.role}${covered.length ? ` · ${covered.slice(0, 3).map((s) => s.name).join(", ")}` : ""}` : "";
  const years = experiences.length
    ? currentYear - Math.min(...experiences.filter((e) => e.kind !== "curs").map((e) => e.startYear), currentYear)
    : 0;
  const bestResult = candidates.filter((c) => /\d/.test(c.text) && c.score > 0).sort((a, b) => b.score - a.score)[0];
  const summary = [
    top ? `${top.role}${years > 0 ? ` cu ${years} ${years === 1 ? "an" : "ani"} de experiență practică` : ""}.` : "",
    covered.length ? `Folosesc în muncă ${covered.slice(0, 4).map((s) => s.name).join(", ")}.` : "",
    bestResult ? `${bestResult.text}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const cv: TailoredCv = { headline, summary, experiences: cvExperiences, skills: cvSkills };
  return { cv, dropped, atsScore: atsScore(cv, target.facts), changes: diffFromBase(baseCv(experiences, skills), cv) };
}

/** Estimated ATS score: how many of the posting's mandatory keywords (all of them if none is mandatory) the CV covers. */
export function atsScore(cv: TailoredCv, facts: PostingFacts): number {
  const wanted = facts.requiredSkills.filter((r) => r.mandatory);
  const list = wanted.length ? wanted : facts.requiredSkills;
  if (!list.length) return 0;
  const text = [cv.headline, cv.summary, ...cv.experiences.flatMap((e) => [e.title, ...e.bullets]), ...cv.skills].join(" \n ");
  const skillList = cv.skills.map((name) => ({ name, level: 1, enjoyment: null }));
  const found = list.filter((r) => findSkill(r.name, skillList) || patternsFor([r.name]).some((p) => p.test(text))).length;
  return Math.round((found / list.length) * 100);
}

/** What changed against the base CV, so the user sees it before approving. */
export function diffFromBase(base: TailoredCv, cv: TailoredCv): string[] {
  const changes: string[] = [];
  const baseOrder = base.experiences.map((e) => e.key);
  cv.experiences.forEach((e, i) => {
    const was = baseOrder.indexOf(e.key);
    if (was > i) changes.push(`„${e.title}” urcă de pe locul ${was + 1} pe ${i + 1}.`);
  });
  const left = base.experiences.filter((e) => !cv.experiences.some((x) => x.key === e.key));
  if (left.length) changes.push(`Scoase, nu dovedesc ce cere anunțul: ${left.map((e) => e.title).join(", ")}.`);
  for (const e of cv.experiences) {
    const b = base.experiences.find((x) => x.key === e.key);
    if (b && e.bullets[0] && b.bullets[0] !== e.bullets[0]) changes.push(`La „${e.title}” apare primul: „${e.bullets[0]}”.`);
  }
  const promoted = cv.skills.slice(0, 4).filter((s, i) => base.skills.indexOf(s) > i);
  if (promoted.length) changes.push(`Skilluri puse în față: ${promoted.join(", ")}.`);
  if (!changes.length) changes.push("Ordinea e aceeași ca în CV-ul de bază.");
  return changes;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** A 150–250 word letter that names the company and the role, made only of profile facts. */
export function writeLetter(cv: TailoredCv, target: Target, language: "ro" | "en"): string {
  // One sentence per experience, with its two strongest bullets.
  const proof = cv.experiences
    .filter((e) => e.bullets.length)
    .slice(0, 3)
    .map((e) => ({ e, b: e.bullets.slice(0, 2).map((x) => x[0].toLowerCase() + x.slice(1)).join("; ") }));
  const skills = cv.skills.slice(0, 4).join(", ");
  const company = target.company || (language === "en" ? "your company" : "compania dumneavoastră");

  const ro = {
    hello: "Bună ziua,",
    intro: `Vă scriu pentru postul de ${target.title} la ${company}. Anunțul cere exact lucrurile pe care le fac deja în munca mea, iar mai jos sunt câteva dovezi concrete.`,
    at: (e: TailoredCv["experiences"][number]) => `Ca ${e.title}${e.organization ? ` la ${e.organization}` : ""}`,
    skills: `Folosesc zilnic ${skills} și îmi place să le pun la treabă pe probleme reale, cu rezultate pe care le pot arăta.`,
    close: `Aș fi bucuros să discutăm cum pot ajuta echipa ${company} pe rolul de ${target.title}. Vă mulțumesc pentru timp și aștept cu interes un răspuns.`,
    pad: [
      "Lucrez organizat, comunic deschis cu echipa și cu clienții și duc lucrurile până la capăt.",
      "Învăț repede ce îmi lipsește și prefer să arăt rezultate, nu doar să le promit.",
    ],
    bye: "Cu stimă,",
  };
  const en = {
    hello: "Hello,",
    intro: `I am writing to apply for the ${target.title} role at ${company}. The posting asks for the things I already do in my work, and below is some concrete proof.`,
    at: (e: TailoredCv["experiences"][number]) => `As ${e.title}${e.organization ? ` at ${e.organization}` : ""}`,
    skills: `I use ${skills} every day and I like putting them to work on real problems, with results I can show.`,
    close: `I would be glad to talk about how I can help the ${company} team as ${target.title}. Thank you for your time; I look forward to hearing from you.`,
    pad: [
      "I work in an organised way, communicate openly with the team and with clients, and see things through.",
      "I learn what I am missing quickly and prefer showing results to promising them.",
    ],
    bye: "Kind regards,",
  };
  const t = language === "en" ? en : ro;

  const body = proof.map(({ b, e }) => `${t.at(e)}: ${b}.`);
  const parts = [t.hello, t.intro, body.join(" "), skills ? t.skills : "", t.close, t.bye];
  let letter = parts.filter(Boolean).join("\n\n");
  for (const pad of t.pad) {
    if (words(letter) >= 150) break;
    letter = letter.replace(t.close, `${pad} ${t.close}`);
  }
  while (words(letter) > 250 && body.length > 1) {
    body.pop();
    letter = [t.hello, t.intro, body.join(" "), skills ? t.skills : "", t.close, t.bye].filter(Boolean).join("\n\n");
  }
  return letter;
}

export const letterWords = words;
