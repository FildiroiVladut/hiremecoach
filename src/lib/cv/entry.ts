import type { ExperienceKind } from "@/lib/quiz/schema";
import type { PeriodGuess } from "./rules/types";
import type { Fact } from "./facts";

/**
 * One experience as one source tells it: a CV, a LinkedIn export or a
 * sentence typed on the command line. Blocks on the timeline are built from
 * these, one or several (merged), so removing a source can rebuild them.
 */
export interface SourceEntry {
  /** `<source id>:<n>` */
  id: string;
  source: string;
  kind: ExperienceKind;
  kindSure: number;
  role: string;
  roleSure: number;
  roleOptions: string[];
  organization: string;
  orgSure: number;
  orgOptions: string[];
  location: string;
  /** What kind of firm, when the name isn't known: "fotovoltaice". */
  sector: string;
  /** "YYYY-MM"; a year-only period runs from January to December. */
  start: string | null;
  end: string | null;
  ongoing: boolean;
  yearOnly: boolean;
  periodSure: number;
  description: string;
  result: string;
  recognitions: string[];
  /** A more precise period the source hints at, to confirm. */
  guess?: PeriodGuess;
  /** "2 ani", with no dates: the length in months. */
  months?: number;
  /** Measured facts read from the source's whole text, not only the picked summary. `from` is set when merged. */
  facts?: Fact[];
  /** Stands for several jobs ("Earlier career", "placements"): dropped once other blocks hold them. */
  container?: boolean;
  /** A secondment: the firm that sent the person there. */
  secondedFrom?: string;
}

/** "saved": what was already in the profile before sources existed. */
export type SourceKind = "cv" | "linkedin" | "text" | "saved";

export interface Source {
  id: string;
  kind: SourceKind;
  label: string;
  fileName?: string;
  addedAt: number;
  entries: SourceEntry[];
}

/** "CV", "LI", "TXT": the source line printed on a block. */
export const SOURCE_TAG: Record<SourceKind, string> = { cv: "CV", linkedin: "LI", text: "TXT", saved: "SALVAT" };
