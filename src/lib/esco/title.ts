import type { FieldId } from "@/data/esco/fields";
import { fold } from "@/lib/cv/rules/text";

/**
 * Job titles, cleaned for the ESCO lookup, and the shape of a guess (round 5,
 * E2). Client-safe: no ESCO data here, so the quiz can tell when a role was
 * edited and needs a new guess (understand.ts is the server side).
 */

export interface OccupationGuess {
  id: string;
  /** Romanian label, as shown. */
  label: string;
  field: FieldId;
  confidence: number;
  alternatives: { id: string; label: string; field: FieldId }[];
  /** 2–4 words or short quotes from the CV that decided it. */
  why: string[];
  seniority?: string;
  trainee: boolean;
  specialty?: string;
  /** The title as looked up: corrections are remembered per cleaned title. */
  cleaned: string;
  source: "auto" | "user";
  confirmed: boolean;
  /** One of the (at most 5) proposals asked in the question queue (E3). */
  ask?: boolean;
}

export type SkillSource = "cv" | "declared" | "studies";

/** A skill from the CV with the line that proves it (E4). */
export interface ProvenSkill {
  /** ESCO skill id, or `cv:<name>` for a declared item ESCO does not list. */
  id: string;
  /** Romanian label (as ESCO writes it), or the CV's own words. */
  name: string;
  level: 2 | 3 | 4;
  source: SkillSource;
  /** The line that proves or declares it, ≤ 120 characters, cut at a word. */
  quote: string;
  /** The experiences that prove it (draft ids). */
  experiences: string[];
}

export const SOURCE_CHIP: Record<SkillSource, string> = { cv: "DIN CV", declared: "DECLARAT", studies: "DIN STUDII" };

export interface UnderstandInput {
  headline?: string;
  experiences: { id: string; kind: string; role: string; organization: string; description?: string; result?: string; occupation?: OccupationGuess | null }[];
}

/** The confidence bands of § E2.5. */
export const SURE = 0.75;
export const UNSURE = 0.4;

const SENIORITY = /(?<![\p{L}])(senior|junior|lead|principal|definitiv[ăa]?|expert|chief|sr\.?|jr\.?|i{1,3}|iv)(?![\p{L}])/giu;
const TRAINEE = /(?<![\p{L}])(stagiar[ăa]?|trainee|intern|internship|ucenic|apprentice|practicant[ăa]?|stagiu|stagiul|practic[ăa](?:\s+de\s+var[ăa])?|erasmus|vacation scheme|vacation placement|summer associate)(?![\p{L}])/giu;
/** Words that say what kind of experience it was, not what job: "Volunteer adviser" is an adviser. */
const KIND_WORDS = /(?<![\p{L}])(volunteer|voluntar[ăa]?|pro bono)(?![\p{L}])/giu;
const NOISE = /(?<![\p{L}])(freelance|freelancer|part[- ]time|full[- ]time|remote|interim|independent|pfa)(?![\p{L}])|\([^)]*\)/giu;
/** Language pairs ("EN/RO/RU"): case matters, so apart from NOISE. */
const LANG_PAIRS = /\b[A-Z]{2}(?:\/[A-Z]{2})+\b/gu;
/** Titles that say what level, not what job: the context decides. */
export const GENERIC = new Set(
  "associate asociat consultant specialist manager officer analyst analist assistant asistent executive partner coordinator coordonator team echipa staff member membru head director responsabil sef lead adviser advisor consilier expert professional profesionist generalist".split(
    " ",
  ),
);

/**
 * Titles that ESCO does not list, or lists under another occupation's name
 * ("HR" is not a label anywhere; there is no racing driver): folded title →
 * the English preferred label of the closest ESCO occupation. Kept short, and
 * only for titles a real CV of ours carried.
 */
const ALIASES = new Map<string, string>([
  ["hr director", "human resources manager"],
  ["hr manager", "human resources manager"],
  ["head of people", "human resources manager"],
  ["people director", "human resources manager"],
  ["director resurse umane", "human resources manager"],
  ["hr business partner", "human resources officer"],
  ["hrbp", "human resources officer"],
  ["hr generalist", "human resources officer"],
  ["hr specialist", "human resources officer"],
  ["asistent hr", "human resources assistant"],
  ["hr assistant", "human resources assistant"],
  ["specialist resurse umane", "human resources officer"],
  ["recruiter", "recruitment consultant"],
  ["racing driver", "professional athlete"],
  ["professional racing driver", "professional athlete"],
  ["pilot de curse", "professional athlete"],
  ["sim racing driver", "professional athlete"],
  ["sim racing driver streamer", "professional athlete"],
  ["simulator development driver", "automotive test driver"],
  ["development driver", "automotive test driver"],
  ["test driver", "automotive test driver"],
  ["driving coach", "driving instructor"],
  ["instructor pilotaj", "driving instructor"],
  ["mecanic auto", "vehicle technician"],
  ["kfz-mechatroniker", "vehicle technician"],
  ["kfz mechatroniker", "vehicle technician"],
  ["mecanic ajutor", "vehicle maintenance attendant"],
  ["vanzator", "sales assistant"],
]);

export interface CleanTitle {
  cleaned: string;
  /** Lookup forms (after the alias table). */
  candidates: string[];
  /** The title's own words, before the alias table. */
  words: string[];
  seniority?: string;
  trainee: boolean;
  specialty?: string;
}

/** "Senior Associate, Disputes & Investigations" → "associate" (+ seniority, specialty); "Șef de șantier / Site Manager" → two candidates. */
export function cleanTitle(role: string): CleanTitle {
  let t = role.replace(LANG_PAIRS, " ").replace(NOISE, " ");
  const specialtyAt = t.indexOf(",");
  const specialty = specialtyAt > 0 ? t.slice(specialtyAt + 1).trim() : undefined;
  if (specialtyAt > 0) t = t.slice(0, specialtyAt);
  const trainee = new RegExp(TRAINEE.source, "iu").test(t);
  t = t.replace(TRAINEE, " ").replace(KIND_WORDS, " ");
  const sen = [...t.matchAll(SENIORITY)].map((m) => m[1].toLowerCase());
  t = t.replace(SENIORITY, " ");
  const candidates = t
    .split(/\s+\/\s+|\s*→\s*/)
    .map((c) => fold(c).replace(/[^\p{L}\d\s-]/gu, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return { cleaned: candidates.join(" / "), candidates: candidates.map((c) => ALIASES.get(c) ?? c), words: candidates, seniority: sen[0], trainee, specialty: specialty || undefined };
}

