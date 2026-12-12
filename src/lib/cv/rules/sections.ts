import SECTIONS from "./dictionaries/sections.json";
import { findPeriod, findSinglePoint } from "./dates";
import { fold, isAllCaps, words } from "./text";
import type { CvDocument, Line, Section } from "./types";

const DICT = new Map<string, Section>();
for (const [section, names] of Object.entries(SECTIONS)) {
  if (section.startsWith("_")) continue;
  for (const n of names as string[]) DICT.set(fold(n), section as Section);
}

/** The heading's words, folded, without bullets, numbering or a trailing colon. */
const headingKey = (text: string) =>
  fold(text)
    .replace(/^[#\s•\-–*▪●■►\d.)]+/, "")
    .replace(/[:\s.]+$/, "")
    // "Experience (continued)", "Experiență (continuare)": the same section on the next page.
    .replace(/\s*\((?:continued|cont\.?|continuare|continuat)\)$/, "")
    .replace(/\s+/g, " ")
    .replace(/\s*&\s*/g, " and ")
    .replace(/\s+si\s+/g, " si ");

/**
 * A heading may hold two languages: "EDUCAȚIE / EDUCATION", "Skills | Competențe",
 * "PROFIL · PROFILE". Either half names the section; the whole line is tried first.
 */
export const sectionOf = (text: string): Section | null => {
  const whole = DICT.get(headingKey(text));
  if (whole) return whole;
  const halves = text.split(/\s+\/\s+|\s*\|\s*|\s+·\s+/).filter((h) => h.trim());
  if (halves.length < 2) return null;
  for (const h of halves) {
    const s = DICT.get(headingKey(h));
    if (s) return s;
  }
  return null;
};

export interface HeadingScore {
  score: number;
  section: Section | null;
}

/**
 * How much a line looks like a section heading:
 * dictionary +3, larger font +2, bold or capitals +1, short without digits +1,
 * space above +1, a date or a full stop −3.
 */
export function scoreHeading(line: Line, doc: CvDocument): HeadingScore {
  const text = line.text.trim();
  const section = text.length <= 48 ? sectionOf(text) : null;
  let score = section ? 3 : 0;
  if (doc.layout && line.fontSize > doc.bodySize + 0.5) score += 2;
  if (line.bold || line.allCaps) score += 1;
  if (words(text).length <= 4 && !/\d/.test(text)) score += 1;
  if (doc.layout && line.gapAbove > 1.5 * doc.lineHeight) score += 1;
  if (findPeriod(text) || findSinglePoint(text) || /[.]$/.test(text)) score -= 3;
  return { score, section };
}

/**
 * Whether a line is a heading, and of which section. A dictionary heading
 * needs a score of 3. A heading the dictionary doesn't know ("KITCHENS
 * RECOGNISED BY") needs 4 and ends the section before it: without that bar a
 * bold company name with space above would pass.
 */
export function headingOf(line: Line, doc: CvDocument, style?: Set<number>): Section | null {
  const { score, section } = scoreHeading(line, doc);
  if (section) return score >= 3 ? section : null;
  const text = line.text.trim();
  if (text.length > 48 || line.bullet) return null;
  if (line.columnHead && isAllCaps(text)) return "other";
  // Same look as this CV's known headings (often small capitals): a heading too.
  if (style?.has(Math.round(line.fontSize * 10)) && line.allCaps && words(text).length <= 5 && !/\d/.test(text)) return "other";
  if (doc.layout) return score >= 4 && (line.allCaps || line.fontSize > doc.bodySize + 0.5) ? "other" : null;
  // Text without fonts: a line in capitals, 7+ characters, no digits.
  return text.length >= 7 && isAllCaps(text) && !/\d/.test(text) ? "other" : null;
}

export interface TaggedLine {
  line: Line;
  index: number;
  /** "header" = before the first known heading (name, contact). */
  section: Section | "header";
  heading: boolean;
}

/** Tags every line with its section. A CV without any known heading is read as one experience section. */
export function tagSections(doc: CvDocument): TaggedLine[] {
  // The style of the headings the dictionary knows: capitals at a given size.
  const style = new Set<number>();
  if (doc.layout) {
    for (const l of doc.lines) if (l.allCaps && headingOf(l, doc)) style.add(Math.round(l.fontSize * 10));
  }
  const headings = doc.lines.map((l) => headingOf(l, doc, style));
  const anyKnown = headings.some((h) => h && h !== "other");
  let current: Section | "header" = anyKnown ? "header" : "experience";
  return doc.lines.map((line, index) => {
    const h = headings[index];
    if (h && (anyKnown || h !== "other")) {
      // Before the first known heading an unknown capitals line is just the name.
      if (current === "header" && h === "other") return { line, index, section: current, heading: false };
      current = h;
      return { line, index, section: h, heading: true };
    }
    return { line, index, section: current, heading: false };
  });
}
