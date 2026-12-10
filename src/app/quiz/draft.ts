import type { ExperienceKind, QuizAnswers } from "@/lib/quiz/schema";
import type { CvImport, Field } from "@/lib/cv/rules";
import { NO_SALARY, parseLanguages, type About } from "@/lib/quiz/about";
import { DOMAINS, type DomainId } from "@/lib/quiz/domains";

/**
 * The form's working copy. Numbers stay strings while typing (an empty year
 * box is valid mid-edit); toAnswers() turns the draft into QuizAnswers.
 */

export interface DraftExperience {
  id: string;
  kind: ExperienceKind;
  role: string;
  organization: string;
  startYear: string;
  endYear: string;
  ongoing: boolean;
  description: string;
  result: string;
  enjoyment: number;
  /** Filled in from the CV and not yet checked by the person. */
  fromCv?: boolean;
  /** How sure the CV reading was, per field; a field leaves this once the person edits it. */
  check?: ExperienceCheck;
}

export interface ExperienceCheck {
  role?: Field;
  organization?: Field;
  period?: Field;
  description?: Field;
}

/** Questions about the history as a whole, from the CV reading. They point at experiences by id. */
export type DraftIssue =
  | { type: "gap"; from: string; to: string }
  | { type: "overlap"; a: string; b: string }
  | { type: "no-summary"; id: string };

export interface DraftSkill {
  name: string;
  years: string;
  selfRating: number;
}

export interface Draft {
  domains: string[];
  about: About;
  experiences: DraftExperience[];
  skills: DraftSkill[];
  goals: QuizAnswers["goals"];
  cv: { text: string; pdfName: string | null; pdfBase64: string | null };
  /** Open questions about the history read from the CV. */
  cvIssues: DraftIssue[];
  /** How the CV was read: "europass", "linkedin" or "generic". */
  cvSource: string | null;
}

export const STORAGE_KEY = "hiremecoach.quiz.v1";

/** The quiz's steps, in order. Steps are named so checks don't depend on their position. */
export const STEPS = [
  { key: "domenii", label: "Domenii" },
  { key: "despre", label: "Despre tine" },
  { key: "cv", label: "CV" },
  { key: "experiente", label: "Experiențe" },
  { key: "skilluri", label: "Skilluri" },
  { key: "obiective", label: "Obiective" },
] as const;
export type StepKey = (typeof STEPS)[number]["key"];

export const emptyExperience = (id: string): DraftExperience => ({
  id,
  kind: "job",
  role: "",
  organization: "",
  startYear: "",
  endYear: "",
  ongoing: false,
  description: "",
  result: "",
  enjoyment: 3,
});

export const emptyDraft = (): Draft => ({
  domains: [],
  about: {
    locations: [],
    relocate: false,
    needsAccommodation: false,
    languages: [],
    workModes: [],
    employmentTypes: [],
    minSalary: NO_SALARY,
    availability: "acum",
  },
  experiences: [emptyExperience("e1")],
  skills: [],
  goals: {
    mainGoal: "",
    interests: "",
    timeframe: "",
    energizers: "",
    drainers: "",
    dealBreakers: "",
    surpriseMe: true,
  },
  cv: { text: "", pdfName: null, pdfBase64: null },
  cvIssues: [],
  cvSource: null,
});

/** Example profile (the one from the mockup), so a visitor can try the app in one click. */
export const exampleDraft = (): Draft => ({
  domains: ["sales", "software", "design"],
  about: {
    locations: [
      { name: "Chișinău", countryCode: "MD", lat: 47.005, lng: 28.858, type: "city" },
      { name: "Remote", countryCode: "", lat: null, lng: null, type: "remote" },
    ],
    relocate: false,
    needsAccommodation: false,
    languages: [
      { code: "ro", level: "nativ" },
      { code: "en", level: "B2" },
      { code: "ru", level: "B1" },
    ],
    workModes: ["remote", "hibrid"],
    employmentTypes: ["full-time"],
    minSalary: { amount: 1800, currency: "EUR", period: "luna" },
    availability: "1-luna",
  },
  experiences: [
    {
      id: "e1",
      kind: "job",
      role: "Agent vânzări B2B",
      organization: "Firmă SaaS, Chișinău",
      startYear: "2022",
      endYear: "2024",
      ongoing: false,
      description:
        "Prospectare, demo-uri pentru clienți, negociere contracte. Am automatizat rapoartele săptămânale în Google Sheets.",
      result: "+38% vânzări în primul an",
      enjoyment: 4,
    },
    {
      id: "e2",
      kind: "proiect",
      role: "Bot Telegram pentru programări",
      organization: "Proiect personal",
      startYear: "2024",
      endYear: "",
      ongoing: true,
      description:
        "Am construit singur un bot care preia programările pentru un salon. Îl folosesc zilnic două angajate.",
      result: "120 de programări pe lună",
      enjoyment: 5,
    },
    {
      id: "e3",
      kind: "curs",
      role: "Curs online de design UI în Figma",
      organization: "",
      startYear: "2023",
      endYear: "2023",
      ongoing: false,
      description: "Am făcut machete pentru două aplicații de exercițiu.",
      result: "",
      enjoyment: 3,
    },
  ],
  skills: [
    { name: "Vânzări B2B", years: "2", selfRating: 4 },
    { name: "Negociere", years: "2", selfRating: 3 },
    { name: "Design UI", years: "1", selfRating: 4 },
  ],
  goals: {
    mainGoal: "Un rol care combină vânzările cu partea tehnică",
    interests: "Sales Engineer, automatizări, product",
    timeframe: "În 3 luni",
    energizers: "Să rezolv probleme reale pentru clienți, demo-urile",
    drainers: "Cold calling toată ziua",
    dealBreakers: "Program fix la birou, 9–18",
    surpriseMe: true,
  },
  cv: { text: "", pdfName: null, pdfBase64: null },
  cvIssues: [],
  cvSource: null,
});

const toYear = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** Problems that block moving past a step, in the user's words. */
export function stepError(step: StepKey, d: Draft): string | null {
  const now = new Date().getFullYear();
  if (step === "domenii" && d.domains.length === 0) return "Alege cel puțin un domeniu pe roată.";
  if (step === "despre" && d.about.locations.length === 0) return "Alege din listă cel puțin un loc unde vrei să lucrezi.";
  if (step === "experiente") {
    if (d.experiences.length === 0) return "Adaugă cel puțin o experiență.";
    for (const [i, e] of d.experiences.entries()) {
      const label = e.role.trim() || `Experiența ${i + 1}`;
      if (!e.role.trim()) return `${label}: scrie rolul sau titlul.`;
      const start = toYear(e.startYear);
      if (!Number.isInteger(start) || start < 1950 || start > now) return `${label}: anul de început nu e valid.`;
      if (!e.ongoing) {
        const end = toYear(e.endYear);
        if (!Number.isInteger(end) || end < start || end > now) return `${label}: anul de final nu e valid.`;
      }
    }
  }
  if (step === "skilluri") {
    const bad = d.skills.find((s) => s.name.trim() && !(Number(s.years) >= 0));
    if (bad) return `${bad.name}: scrie câți ani.`;
  }
  return null;
}

export function toAnswers(d: Draft): QuizAnswers {
  return {
    domains: d.domains.filter((x): x is DomainId => DOMAINS.some((dom) => dom.id === x)),
    about: d.about,
    experiences: d.experiences.map((e) => ({
      id: e.id,
      kind: e.kind,
      role: e.role.trim(),
      organization: e.organization.trim(),
      startYear: Number(e.startYear),
      endYear: e.ongoing ? null : Number(e.endYear),
      description: e.description.trim(),
      result: e.result.trim(),
      enjoyment: e.enjoyment,
    })),
    skills: d.skills
      .filter((s) => s.name.trim())
      .map((s) => ({ name: s.name.trim(), years: Number(s.years) || 0, selfRating: s.selfRating })),
    goals: d.goals,
    cv: { text: d.cv.text, pdfBase64: d.cv.pdfBase64, pdfName: d.cv.pdfName },
  };
}

const isBlank = (e: DraftExperience) => !e.role.trim() && !e.description.trim() && !e.organization.trim();

/**
 * Puts what was read from a CV into the draft. "replace" swaps the experiences,
 * "add" keeps the ones already written. Skills are only ever added, the
 * languages only fill an empty field: nothing the person typed is lost.
 */
export function applyCvImport(
  d: Draft,
  data: CvImport,
  mode: "replace" | "add",
  pdf: { name: string; base64: string } | null,
): Draft {
  const kept = mode === "add" ? d.experiences.filter((e) => !isBlank(e)) : [];
  let n = Math.max(0, ...d.experiences.map((e) => Number(e.id.slice(1)) || 0));
  const imported: DraftExperience[] = data.experiences.map(({ check, ...e }) => ({
    ...emptyExperience(`e${++n}`),
    ...e,
    fromCv: true,
    check,
  }));
  const idOf = (i: number) => imported[i]?.id;
  const cvIssues: DraftIssue[] = data.issues.flatMap((issue): DraftIssue[] => {
    if (issue.type === "gap") return [issue];
    if (issue.type === "overlap") return idOf(issue.a) && idOf(issue.b) ? [{ type: "overlap", a: idOf(issue.a)!, b: idOf(issue.b)! }] : [];
    return idOf(issue.entry) ? [{ type: "no-summary", id: idOf(issue.entry)! }] : [];
  });
  const have = new Set(d.skills.map((s) => s.name.trim().toLowerCase()));
  const newSkills = data.skills
    .filter((s) => !have.has(s.name.trim().toLowerCase()))
    .map((s) => ({ name: s.name, years: s.years, selfRating: 3 }));
  return {
    ...d,
    // Languages from the CV only fill an empty list: what the person picked stays.
    about: { ...d.about, languages: d.about.languages.length ? d.about.languages : parseLanguages(data.languages) },
    experiences: imported.length ? [...kept, ...imported] : d.experiences,
    skills: [...d.skills, ...newSkills],
    cv: pdf
      ? { ...d.cv, pdfName: pdf.name, pdfBase64: pdf.base64 }
      : { ...d.cv, text: d.cv.text.trim() || data.text },
    cvIssues: imported.length ? (mode === "add" ? [...d.cvIssues, ...cvIssues] : cvIssues) : d.cvIssues,
    cvSource: data.source,
  };
}

/** True when the draft already has filled-in experiences, so importing should ask before replacing them. */
export const hasExperiences = (d: Draft) => d.experiences.some((e) => !isBlank(e));
