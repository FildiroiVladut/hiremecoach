import type { ExperienceKind, QuizAnswers } from "@/lib/quiz/schema";
import type { OccupationGuess, ProvenSkill, SkillSource } from "@/lib/esco/title";
import type { Fact } from "@/lib/cv/facts";
import type { Field } from "@/lib/cv/rules";
import type { Source } from "@/lib/cv/entry";
import { NO_SALARY, type About } from "@/lib/quiz/about";
import { fieldById, isFieldId } from "@/data/esco/fields";
import { profileStrength } from "./strength";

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
  /** 1–5; null until the person says. Never preselected. */
  enjoyment: number | null;
  /** "No name": freelance or an own project, so the company is done without one. */
  noOrg?: boolean;
  /** Blocks this one ran alongside, by the person's own "yes, in parallel": never asked again. */
  parallelWith?: string[];
  /** The description was written from the picked chips, not by the person: it follows the chips. */
  descriptionAuto?: boolean;
  /** What was done, as short picked phrases ("CRM data entry & cleanup"). */
  activities?: string[];
  /** Filled in from the CV and not yet checked by the person. */
  fromCv?: boolean;
  /** How sure the CV reading was, per field; a field leaves this once the person edits it. */
  check?: ExperienceCheck;
  // ---- the timeline (Profil complet) ----
  /** Months (1–12) when known; a year-only period has none. */
  startMonth?: number | null;
  endMonth?: number | null;
  /** Year-only end shared with the next block's year-only start: the month the person says they changed jobs (unset: June is proposed). */
  handoverMonth?: number | null;
  location?: string;
  /** What kind of firm, when its name isn't known yet: "fotovoltaice". */
  sector?: string;
  /** The domain lane on the timeline; laneLocked when the person moved it. */
  lane?: string;
  laneLocked?: boolean;
  /** Source ids, and the source entries this block was built from (several when merged). */
  sources?: string[];
  mergedFrom?: string[];
  /** new: from a sentence, not looked at yet · check: something to confirm · confirmed. */
  state?: "new" | "check" | "confirmed";
  recognitions?: string[];
  /** Measured facts from every source of this block (see cv/facts.ts). */
  facts?: Fact[];
  /** The metric (result) was proposed from the strongest fact and the person hasn't confirmed or edited it yet. */
  metricProposed?: boolean;
  /** Fields the person set: they win over every source. */
  edited?: EditedField[];
  /** The source each field came from. */
  from?: Partial<Record<EditedField, string>>;
  /** Yes/no questions: a period read from clues, a stage, the same job as another block. */
  asks?: Ask[];
  /** Questions already answered, so a rebuild doesn't ask again. */
  answered?: string[];
  /** Stands for several jobs ("Earlier career"): dropped once other blocks hold them. */
  container?: boolean;
  /** A secondment: the firm that sent the person ("Dumitrescu, Vlad & Asociații"). */
  secondedFrom?: string;
  /** The ESCO occupation (round 5, E2), from understandCv or the person's answer. */
  occupation?: OccupationGuess;
}

export type EditedField = "kind" | "role" | "organization" | "location" | "period" | "description";

export interface Ask {
  id: string;
  type: "period" | "kind" | "same" | "conflict";
  question: string;
  /** The words in the CV the question comes from. */
  why?: string;
  yes?: Partial<DraftExperience>;
  no?: Partial<DraftExperience>;
  /** For "same": the other block. */
  other?: string;
  /** For "conflict": the entry telling the job with the other period. */
  entry?: string;
  /** For "conflict": the two periods, as shown. */
  periods?: [string, string];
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
  /** Starts empty: the person rates it, nothing is preselected. */
  selfRating: number | null;
  /** The person typed the years: kept (never above the career), not recomputed from the evidence. */
  yearsEdited?: boolean;
  /** The rating came from "aplică propunerile", not from the person (B3). */
  proposed?: boolean;
  /** One line the person added when their rating and the evidence were far apart (B3). */
  example?: string;
  /** The experience the person says proves it (its draft id), picked in the shelf's editor (r4 E5). */
  from?: string;
  /** Added from the CV's skills (E4): where it came from and the line that shows it. */
  source?: SkillSource;
  quote?: string;
}

export interface Draft {
  /** Skills read from the CV, each with its quote (round 5, E4): suggestions until the person adds them. */
  escoSkills?: ProvenSkill[];
  /** ESCO skills the person dismissed from the suggestions. */
  escoDismissed?: string[];
  /** The step the person was on (its key), so a reload comes back to it (C1). */
  step?: string;
  domains: string[];
  /** Fields the person added to the Dial (W2), at most 4. */
  wheelExtra?: string[];
  /** An occupation picked in the add-domain search, per field: the hub says "JURIDIC · AVOCAT" (W3). */
  wheelSeeds?: Record<string, string>;
  /** Fields the CV proposed and the person said NU to (W4). */
  wheelDismissed?: string[];
  /** Everything loaded on the timeline: CVs, LinkedIn exports, sentences. */
  sources: Source[];
  /** Gaps the person said were nothing to add ("from|to" in months). */
  dismissedGaps: string[];
  about: About;
  experiences: DraftExperience[];
  skills: DraftSkill[];
  goals: QuizAnswers["goals"];
  cv: { text: string; pdfName: string | null; pdfBase64: string | null } & Partial<Pick<QuizAnswers["cv"], "fileId" | "headline" | "summary" | "declared">>;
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
  { key: "profil", label: "Profil complet" },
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
  enjoyment: null,
});

export const emptyDraft = (): Draft => ({
  domains: [],
  sources: [],
  dismissedGaps: [],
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
  sources: [],
  dismissedGaps: [],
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
  if (step === "profil" && d.experiences.length === 0) return "Pune cel puțin o experiență pe linie: încarcă un CV sau scrie una în linia de comandă.";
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

/** "Analyst & System Administrator ·" → without the separator a CV line left at either end. */
export const tidy = (s: string) => s.replace(/^[\s·•|,;:–—-]+|[\s·•|,;:–—-]+$/g, "").replace(/\s+/g, " ");

export function toAnswers(d: Draft): QuizAnswers {
  return {
    domains: d.domains.filter(isFieldId),
    ...(d.wheelExtra?.length ? { wheelExtra: d.wheelExtra.filter(isFieldId).slice(0, 4) } : {}),
    about: d.about,
    experiences: d.experiences.map((e) => ({
      id: e.id,
      kind: e.kind,
      role: tidy(e.role),
      // The place goes with the name, as CVs write it ("Grano, Bucharest").
      organization: [tidy(e.organization), e.location?.trim() && !e.organization.includes(e.location.trim()) ? tidy(e.location) : ""].filter(Boolean).join(", "),
      startYear: Number(e.startYear),
      endYear: e.ongoing ? null : Number(e.endYear),
      startMonth: e.startMonth ?? null,
      endMonth: e.ongoing ? null : (e.endMonth ?? null),
      ...(e.handoverMonth ? { handoverMonth: e.handoverMonth } : {}),
      // The guides and awards a kitchen carries are evidence too: they go to the analysis with the description.
      description: e.description.trim(),
      recognitions: e.recognitions ?? [],
      result: e.result.trim(),
      ...(e.facts?.length ? { facts: e.facts } : {}),
      ...(e.metricProposed ? { metricProposed: true } : {}),
      ...(e.secondedFrom ? { secondedFrom: e.secondedFrom } : {}),
      ...(e.occupation ? { occupation: e.occupation } : {}),
      enjoyment: e.enjoyment,
      ...(d.sources?.length ? { inCv: inCvFile(d, e) } : {}),
    })),
    strength: profileStrength(d).percent,
    skills: d.skills
      .filter((s) => s.name.trim())
      .map((s) => ({ name: s.name.trim(), years: Number(s.years) || 0, selfRating: s.proposed ? null : s.selfRating, ...(s.example?.trim() ? { example: s.example.trim().slice(0, 300) } : {}) })),
    goals: d.goals,
    ...(d.escoSkills?.length ? { escoSkills: d.escoSkills.filter((s) => !d.escoDismissed?.includes(s.id)) } : {}),
    cv: {
      text: d.cv.text,
      pdfBase64: d.cv.pdfBase64,
      pdfName: d.cv.pdfName,
      ...(d.cv.fileId ? { fileId: d.cv.fileId } : {}),
      ...(d.cv.headline ? { headline: d.cv.headline } : {}),
      ...(d.cv.summary ? { summary: d.cv.summary } : {}),
      ...(d.cv.declared?.length ? { declared: d.cv.declared } : {}),
    },
  };
}

/** Some CV or LinkedIn file read this block (the person's own sentences don't count). */
function inCvFile(d: Draft, e: DraftExperience): boolean {
  const files = new Set((d.sources ?? []).filter((s) => s.kind === "cv" || s.kind === "linkedin").map((s) => s.id));
  return !!e.fromCv || (e.mergedFrom ?? []).some((id) => files.has(id.split(":")[0]));
}

export const isBlank = (e: DraftExperience) => !e.role.trim() && !e.description.trim() && !e.organization.trim();

/** True when the draft already has filled-in experiences, so importing should ask before replacing them. */
export const hasExperiences = (d: Draft) => d.experiences.some((e) => !isBlank(e));

/**
 * Arriving from the landing Dial (`/quiz?domeniu=<id>`): that field is picked
 * and the quiz opens on its first step so more can be added. An unknown id
 * changes nothing, and a field already picked is not added twice.
 */
export function withLandingDomain(draft: Draft, id: string | null): { draft: Draft; step: StepKey | null } {
  if (!id || !isFieldId(id)) return { draft, step: null };
  const domains = draft.domains.includes(id) ? draft.domains : [...draft.domains, id];
  // A field that is not on the wheel by default comes with its slice (W3).
  const core = fieldById(id)?.core;
  const wheelExtra = core || draft.wheelExtra?.includes(id) ? draft.wheelExtra : [...(draft.wheelExtra ?? []), id].slice(-4);
  return { draft: { ...draft, domains, ...(wheelExtra ? { wheelExtra } : {}) }, step: "domenii" };
}
