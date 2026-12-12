import type { ExperienceKind } from "@/lib/quiz/schema";
import { extractFacts } from "../facts";
import { skillsIn } from "@/lib/skills/catalog";
import { historyIssues, UNSURE } from "./confidence";
import { readEntries, type Knowledge } from "./entries";
import type { SourceEntry } from "../entry";
import { ungroup } from "./group";
import { guessPeriods, guessStages } from "./hints";
import { splitEntry } from "./split";
import { readLanguages, readSkills } from "./lists";
import { isSkillName } from "@/lib/skills/valid";
import { documentText, readFile, readText } from "./reader";
import { tagSections, type TaggedLine } from "./sections";
import { detectTemplate } from "./templates";
import { wordsMatcher } from "./text";
import { field, type CvDocument, type Field, type ParsedCv, type ParsedEntry } from "./types";
import PLACES from "./dictionaries/places.json";
import ESCO from "./dictionaries/esco-occupations.json";

/**
 * Reads a CV with rules only: no API key and no server call. Every field
 * carries a confidence; unsure fields are flagged or asked, not guessed.
 */

export type { CvDocument, Field, HistoryIssue, ParsedCv, ParsedEntry } from "./types";
export { readText } from "./reader";

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(?:\+40|\+373|\b0)[\s.\-()]*\d(?:[\s.\-()]*\d){7,10}/;
const hasCity = wordsMatcher([...PLACES.cities, ...PLACES.countries]);

/** Name, email, phone and city from the lines before the first section. */
function readHeader(doc: CvDocument, tagged: TaggedLine[]) {
  const top = tagged.filter((t) => t.section === "header").slice(0, 12);
  const pool = top.length ? top : tagged.slice(0, 6);
  const text = pool.map((t) => t.line.text).join("\n");
  const nameLike = (s: string) => /^(\p{Lu}[\p{L}'’-]+\.?\s*){1,4}$/u.test(s.trim()) && !/@|\d/.test(s);
  const candidates = pool.filter((t) => nameLike(t.line.text.replace(/\s+/g, " ")));
  const biggest = doc.layout ? [...candidates].sort((a, b) => b.line.fontSize - a.line.fontSize)[0] : candidates[0];
  const name = biggest
    ? field(biggest.line.text.trim(), doc.layout && (biggest.line.bold || biggest.line.fontSize > doc.bodySize + 1) ? 0.9 : 0.7)
    : field("", 0);
  const cityLine = pool.find((t) => hasCity(t.line.text) && t.line.text.length < 80);
  return {
    name,
    email: text.match(EMAIL)?.[0] ?? "",
    phone: text.match(PHONE)?.[0]?.trim() ?? "",
    location: cityLine ? field(cityLine.line.text.replace(EMAIL, "").replace(PHONE, "").replace(/[|·•,]\s*$/, "").trim(), 0.6) : field("", 0),
  };
}

/** Plain text of a two-column page read without layout: titles first, then every description in one lump. */
function lumpNote(entries: ParsedEntry[], doc: CvDocument): string | null {
  if (doc.layout) return null;
  const work = entries.filter((e) => e.kind.value !== "curs");
  const bare = work.filter((e) => !e.summary.value).length;
  if (work.length < 3 || bare < work.length - 2) return null;
  const lump = work.find((e) => e.descriptionLength > 500);
  if (!lump) return null;
  lump.summary = field("", 0);
  lump.result = "";
  return "CV-ul pare așezat pe două coloane, așa că descrierile n-au putut fi legate de joburi. Completează „Ce ai făcut efectiv” de mână.";
}

/**
 * ESCO occupation labels (built by `npm run cv:esco`), when present: a header
 * fragment that is an occupation, or contains one of 2+ words, is a position.
 */
const occupations = new Set(ESCO as string[]);
const isOccupation = (folded: string) => {
  if (!occupations.size) return false;
  const words = folded.replace(/[^\p{L}\d ]+/gu, " ").split(/\s+/).filter(Boolean);
  if (occupations.has(words.join(" "))) return true;
  for (let n = Math.min(5, words.length); n >= 2; n--) {
    for (let i = 0; i + n <= words.length; i++) if (occupations.has(words.slice(i, i + n).join(" "))) return true;
  }
  return false;
};

export function parseDocument(doc: CvDocument, know: Knowledge = {}, now = new Date()): ParsedCv {
  know = { isOccupation, ...know };
  const text = documentText(doc);
  const empty: ParsedCv = {
    source: "generic",
    name: field("", 0),
    email: "",
    phone: "",
    location: field("", 0),
    languages: field("", 0),
    skills: [],
    entries: [],
    issues: [],
    scanned: doc.scanned,
    text,
    notes: [],
  };
  if (doc.scanned) return { ...empty, notes: ["PDF-ul e o poză scanată: nu are text de citit. Completează experiențele de mână."] };

  const tagged = tagSections(doc);
  const template = detectTemplate(doc, tagged, now);
  const read = (template ? template.entries : readEntries(doc, tagged, know, now)).flatMap((e) => splitEntry(ungroup(e)));
  const entries = guessStages(guessPeriods(read, documentText(doc)));
  const notes: string[] = [];
  const lump = lumpNote(entries, doc);
  if (lump) notes.push(lump);
  const linesOf = (s: string) => tagged.filter((t) => !t.heading && t.section === s).map((t) => t.line.text);
  // Group labels in a skills list: set smaller than the skill below them ("Cuisine" over "Fresh pasta").
  const skillTagged = tagged.filter((t) => !t.heading && t.section === "skills");
  const labels = new Set(
    skillTagged
      .filter((t, k) => doc.layout && skillTagged[k + 1] && skillTagged[k + 1].line.fontSize - t.line.fontSize > 0.3 && !/[·•|,;]/.test(t.line.text))
      .map((t) => t.line.text),
  );
  const languages = readLanguages(linesOf("languages"));
  return {
    ...empty,
    ...readHeader(doc, tagged),
    source: template?.source ?? "generic",
    languages: field(languages, languages ? 0.8 : 0),
    skills: readSkills([...linesOf("skills"), ...(template?.skills ?? [])], labels),
    entries,
    issues: historyIssues(entries, now),
    notes,
  };
}

/** A pasted or typed CV. */
export const parseCvText = (raw: string, know: Knowledge = {}, now = new Date()) => parseDocument(readText(raw), know, now);

/** A CV file (PDF, Word or text), read in the browser. */
export async function parseCvFile(file: File, know: Knowledge = {}, now = new Date()): Promise<ParsedCv> {
  return parseDocument(await readFile(file), know, now);
}

// ---------- into the quiz ----------

export interface ImportedExperience {
  kind: ExperienceKind;
  role: string;
  organization: string;
  startYear: string;
  endYear: string;
  ongoing: boolean;
  description: string;
  result: string;
  /** How sure the reading is, per field the person can check. Not sent anywhere. */
  check?: {
    role: Field;
    organization: Field;
    period: Field;
    description: Field;
  };
}

export interface CvImport {
  experiences: ImportedExperience[];
  /** The same experiences, whole (months, place, badges, suggested periods), for the timeline. Ids are set when the source is added. */
  entries: Omit<SourceEntry, "id" | "source">[];
  skills: { name: string; years: string }[];
  languages: string;
  text: string;
  notes: string[];
  by: "rules";
  source: ParsedCv["source"];
  issues: ParsedCv["issues"];
  scanned: boolean;
}

const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

/** A field shown to the person: an unsure one stays empty and offers its options instead. */
const shown = (f: Field): Field =>
  f.confidence >= UNSURE ? f : field("", f.confidence, uniq([f.value, ...f.candidates]).slice(0, 4));

export function toCvImport(cv: ParsedCv, now = new Date()): CvImport {
  const year = now.getFullYear();
  const experiences = cv.entries.map((e): ImportedExperience => {
    const org = shown(e.organization);
    const place = e.location.confidence >= UNSURE ? e.location.value : "";
    const orgValue = [org.value, place].filter(Boolean).join(", ");
    const organization = field(orgValue, org.value ? org.confidence : place ? e.location.confidence : org.confidence, org.candidates);
    const role = shown(e.title);
    return {
      kind: e.kind.value,
      role: role.value,
      organization: organization.value,
      startYear: e.start?.slice(0, 4) ?? "",
      endYear: e.ongoing ? "" : (e.end?.slice(0, 4) ?? ""),
      ongoing: e.ongoing,
      description: e.summary.value,
      result: e.result,
      // The quiz keeps years only, which a year-only period gives for sure.
      check: { role, organization, period: field(e.period.value, !e.start ? 0 : e.period.confidence < 0.6 ? e.period.confidence : 0.95), description: e.summary },
    };
  });
  const yearsFor = (pattern: RegExp) => {
    const total = experiences
      .filter((e) => e.kind !== "curs" && pattern.test(`${e.role} ${e.description} ${e.result}`))
      .reduce((sum, e) => {
        const start = Number(e.startYear);
        if (!start) return sum;
        const end = e.ongoing ? year : Number(e.endYear) || start;
        return sum + Math.max(0.5, end - start);
      }, 0);
    return total ? String(Math.min(40, Math.round(total * 2) / 2)) : "";
  };
  const entries = cv.entries.map((e): Omit<SourceEntry, "id" | "source"> => ({
    kind: e.kind.value,
    kindSure: e.kind.confidence,
    role: e.title.value,
    roleSure: e.title.confidence,
    roleOptions: uniq([e.title.value, ...e.title.candidates]).slice(0, 4),
    organization: e.organization.value,
    orgSure: e.organization.confidence,
    orgOptions: uniq([e.organization.value, ...e.organization.candidates]).slice(0, 4),
    location: e.location.confidence >= UNSURE ? e.location.value : "",
    sector: "",
    start: e.start,
    end: e.ongoing ? null : e.end,
    ongoing: e.ongoing,
    yearOnly: e.yearOnly,
    periodSure: e.start ? e.period.confidence : 0,
    description: e.summary.value,
    result: e.result,
    recognitions: e.recognitions,
    guess: e.guess,
    container: e.container,
    ...(e.secondedFrom ? { secondedFrom: e.secondedFrom } : {}),
    facts: extractFacts(`${e.descriptionText}\n${e.result}`, ""),
  }));
  return {
    experiences,
    entries,
    skills: cv.skills.filter(isSkillName).map((name) => {
      const known = skillsIn(name)[0];
      return { name, years: known ? yearsFor(known.pattern) : "" };
    }),
    languages: cv.languages.value,
    text: cv.text,
    notes: cv.notes,
    by: "rules",
    source: cv.source,
    issues: cv.issues,
    scanned: cv.scanned,
  };
}
