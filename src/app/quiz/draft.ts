import type { ExperienceKind, QuizAnswers } from "@/lib/quiz/schema";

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
}

export interface DraftSkill {
  name: string;
  years: string;
  selfRating: number;
}

export interface Draft {
  about: QuizAnswers["about"];
  experiences: DraftExperience[];
  skills: DraftSkill[];
  goals: QuizAnswers["goals"];
  cv: { text: string; pdfName: string | null; pdfBase64: string | null };
}

export const STORAGE_KEY = "hiremecoach.quiz.v1";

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
  about: { location: "", languages: "", workMode: "oricare", resultsLanguage: "ro" },
  experiences: [emptyExperience("e1")],
  skills: [],
  goals: {
    mainGoal: "",
    interests: "",
    timeframe: "",
    minSalary: "",
    energizers: "",
    drainers: "",
    dealBreakers: "",
    surpriseMe: true,
  },
  cv: { text: "", pdfName: null, pdfBase64: null },
});

/** Example profile (the one from the mockup), so a visitor can try the app in one click. */
export const exampleDraft = (): Draft => ({
  about: {
    location: "Chișinău sau remote",
    languages: "Română (nativ), engleză (B2), rusă (B1)",
    workMode: "remote",
    resultsLanguage: "ro",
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
    minSalary: "1.800 € net",
    energizers: "Să rezolv probleme reale pentru clienți, demo-urile",
    drainers: "Cold calling toată ziua",
    dealBreakers: "Program fix la birou, 9–18",
    surpriseMe: true,
  },
  cv: { text: "", pdfName: null, pdfBase64: null },
});

const toYear = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** Problems that block moving past a step, in the user's words. */
export function stepError(step: number, d: Draft): string | null {
  const now = new Date().getFullYear();
  if (step === 0 && !d.about.location.trim()) return "Scrie unde vrei să lucrezi.";
  if (step === 1) {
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
  if (step === 2) {
    const bad = d.skills.find((s) => s.name.trim() && !(Number(s.years) >= 0));
    if (bad) return `${bad.name}: scrie câți ani.`;
  }
  return null;
}

export function toAnswers(d: Draft): QuizAnswers {
  return {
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
