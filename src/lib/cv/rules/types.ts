import type { ExperienceKind } from "@/lib/quiz/schema";

/** One line of the CV, with what the layout says about it. Text and Word files have no font data. */
export interface Line {
  text: string;
  /** In points. Text files: the body size. */
  fontSize: number;
  bold: boolean;
  allCaps: boolean;
  /** x of the first character, in points. */
  indent: number;
  /** Distance to the line above in the same column, in points (0 when unknown). */
  gapAbove: number;
  column: number;
  page: number;
  bullet: boolean;
  /** The heading of a column in a grid of side-by-side sections. */
  columnHead?: boolean;
}

export interface CvDocument {
  lines: Line[];
  /** True when fonts and positions are real (PDF); false for text and Word. */
  layout: boolean;
  bodySize: number;
  /** Typical distance between two body lines, in points. */
  lineHeight: number;
  scanned: boolean;
}

/** A value read from the CV, how sure the rules are of it, and the other options when they are not. */
export interface Field<T = string> {
  value: T;
  /** 0..1 */
  confidence: number;
  /** Other options, best first (max 4), offered as answers when unsure. */
  candidates: string[];
}

export type Section =
  | "experience"
  | "education"
  | "projects"
  | "volunteering"
  | "skills"
  | "languages"
  | "certifications"
  | "summary"
  | "other";

export interface ParsedEntry {
  kind: Field<ExperienceKind>;
  organization: Field;
  title: Field;
  location: Field;
  /** As written, e.g. "Mar 2021 – Present". */
  period: Field;
  /** "YYYY-MM" */
  start: string | null;
  /** "YYYY-MM"; null when ongoing or unknown (see `ongoing`). */
  end: string | null;
  ongoing: boolean;
  summary: Field;
  /** The best result with numbers, as written in the CV. */
  result: string;
  /** No month on either end: the period is whole years until the person refines it. */
  yearOnly: boolean;
  /** The description as written, before the summary was picked. */
  descriptionText: string;
  /** A more precise period the text suggests, for the person to confirm. */
  guess?: PeriodGuess;
  /** Stands for several jobs it couldn't be split into ("Fine-dining placements, Italy"): dropped once another source has them. */
  container?: boolean;
  /** Guides and awards listed under the entry (MICHELIN Guide, JRE…). */
  recognitions: string[];
  /** A secondment: the firm that sent the person ("sent over by Dumitrescu, Vlad & Asociații"). */
  secondedFrom?: string;
  /** Characters of description text found under the entry, before picking the summary. */
  descriptionLength: number;
  section: Section;
}

export type HistoryIssue =
  | { type: "gap"; from: string; to: string }
  | { type: "overlap"; a: number; b: number }
  | { type: "no-summary"; entry: number };

export interface ParsedCv {
  source: "europass" | "linkedin" | "generic";
  name: Field;
  email: string;
  phone: string;
  location: Field;
  languages: Field;
  skills: string[];
  /** The line under the name: "Avocat definitiv · Commercial Disputes & Arbitration Lawyer". */
  headline: string;
  /** The profile paragraph, as written. */
  summary: string;
  /** Each item of the skills section with the line it came from: proof that it is declared, never that it is proven. */
  declared: DeclaredSkill[];
  entries: ParsedEntry[];
  issues: HistoryIssue[];
  /** Image-only PDF: nothing could be read. */
  scanned: boolean;
  /** The CV as plain text. */
  text: string;
  /** What the person should know about how it was read. */
  notes: string[];
}

export interface DeclaredSkill {
  name: string;
  /** The CV line it was read from, ≤ 120 characters. */
  quote: string;
  /** Listed after "Tools:" / "Instrumente:". */
  tool?: boolean;
}

export const field = <T = string>(value: T, confidence: number, candidates: string[] = []): Field<T> => ({
  value,
  confidence,
  candidates,
});

/** A period read from clues ("until mid-2018", "6 months before the pandemic"), never applied without a yes. */
export interface PeriodGuess {
  /** "YYYY" or "YYYY-MM". */
  start: string;
  /** "YYYY" or "YYYY-MM"; null when ongoing. */
  end: string | null;
  /** In the person's words, what the guess comes from. */
  why: string;
}

