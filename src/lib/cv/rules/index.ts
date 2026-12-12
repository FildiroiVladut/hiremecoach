import type { ExperienceKind } from "@/lib/quiz/schema";
import { extractFacts } from "../facts";
import { skillsIn } from "@/lib/skills/catalog";
import { historyIssues, UNSURE } from "./confidence";
import { readEntries, type Knowledge } from "./entries";
import type { SourceEntry } from "../entry";
import { ungroup } from "./group";
import { guessPeriods, guessStages } from "./hints";
import { splitEntry } from "./split";
import { declaredSkills, LANGUAGE_LINE, readLanguages, readSkills, skillLines } from "./lists";
import { findAnyPoint } from "./dates";
import { isOnlyPlace } from "./signals";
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
  const cityLine = pool.find((t) => hasCity(t.line.text) && t.line.text.length < 120);
  // In a contact line split by "|", "·" or ",", the first part that is a place ("București, RO" → București).
  const parts = cityLine ? cityLine.line.text.split(/\s*[|·•]\s*/).map((p) => p.trim()) : [];
  const place = parts.map((p) => p.replace(/,\s*[A-Z]{2}$/, "").trim()).find((p) => p && !EMAIL.test(p) && isOnlyPlace(p.split(/\s*,\s*/)[0]));
  const city = place ? place.split(/\s*,\s*/)[0] : "";
  // The line right under the name, before the contacts: what the person calls themselves.
  const at = biggest ? pool.indexOf(biggest) : -1;
  const next = at >= 0 ? pool[at + 1] : undefined;
  const contact = (s: string) => EMAIL.test(s) || PHONE.test(s) || /linkedin|https?:|www\./i.test(s) || (hasCity(s) && /[|·]/.test(s) && s.length < 120 && isOnlyPlace(s.split(/\s*[|·,]\s*/)[0]));
  const headline = next && !contact(next.line.text) && next.line.text.length <= 140 ? next.line.text.trim() : "";
  return {
    name,
    email: text.match(EMAIL)?.[0] ?? "",
    phone: text.match(PHONE)?.[0]?.trim() ?? "",
    location: city ? field(city, 0.8) : cityLine ? field(cityLine.line.text.replace(EMAIL, "").replace(PHONE, "").replace(/[|·•,]\s*$/, "").trim(), 0.6) : field("", 0),
    headline,
  };
}

/**
 * Certification lines that are not entries ("Mediator autorizat — Consiliul de
 * Mediere, 2020.", "ICF ACC (2023) · Formator ANC (2010)"): one course each,
 * with its year. Items without a year ("SQE2 in progress", "Permis B") are not entries.
 */
function certificationEntries(lines: string[], now: Date): ParsedEntry[] {
  const text = lines.join(" ").replace(/\s+/g, " ");
  const items = text.split(/\s+·\s+|;\s+|(?<=\.)\s+(?=\p{Lu})/u).map((s) => s.replace(/[.\s]+$/, "").trim()).filter(Boolean);
  const out: ParsedEntry[] = [];
  for (const item of items) {
    const hit = findAnyPoint(item.replace(/\(([^)]*)\)/g, (m, inner) => (/\d{4}/.test(inner) && !/^\d{4}$/.test(inner.trim()) ? " ".repeat(m.length) : m)), now) ?? findAnyPoint(item, now);
    if (!hit || /in curs|în curs|in progress/i.test(item)) continue;
    const head = item.slice(0, hit.index).replace(/[\s(—–,-]+$|passed\s*$|promovat\s*$|din\s*$/giu, "").replace(/[\s(—–,-]+$/u, "").trim();
    const [title, org] = head.split(/\s+[—–]\s+/);
    if (!title || title.length > 120) continue;
    const orgOk = org && /^[\p{Lu}„"“]/u.test(org) && !/^\d/.test(org);
    out.push({
      kind: field("curs", 0.85),
      organization: field(orgOk ? org.replace(/,\s*$/, "").trim() : "", orgOk ? 0.75 : 0),
      title: field(title.trim(), 0.8),
      location: field("", 0),
      period: field(hit.text, 0.7),
      start: hit.start,
      end: hit.end,
      ongoing: false,
      summary: field("", 0),
      result: "",
      yearOnly: hit.yearOnly,
      descriptionText: "",
      recognitions: [],
      descriptionLength: 0,
      section: "certifications",
    });
  }
  return out.slice(0, 8);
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
    headline: "",
    summary: "",
    declared: [],
    entries: [],
    issues: [],
    scanned: doc.scanned,
    text,
    notes: [],
  };
  if (doc.scanned) return { ...empty, notes: ["PDF-ul e o poză scanată: nu are text de citit. Completează experiențele de mână."] };

  const tagged = tagSections(doc);
  const template = detectTemplate(doc, tagged, now);
  const raw = template ? template.entries : readEntries(doc, tagged, know, now);
  // Certification lines with a year and no period of their own become courses (U7.5).
  const certLines = tagged.filter((t) => !t.heading && t.section === "certifications").map((t) => t.line.text);
  const certs = raw.some((e) => e.section === "certifications") ? [] : certificationEntries(certLines, now);
  const read = [...raw, ...certs].flatMap((e) => splitEntry(ungroup(e)));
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
  // A "Limbi: …" line can sit in the skills section or under "Altele".
  const languageLines = [...linesOf("languages"), ...[...linesOf("skills"), ...linesOf("other")].filter((l) => LANGUAGE_LINE.test(l)).map((l) => l.replace(LANGUAGE_LINE, ""))];
  const languages = readLanguages(languageLines);
  const summary = paragraphsText(linesOf("summary"));
  return {
    ...empty,
    ...readHeader(doc, tagged),
    source: template?.source ?? "generic",
    languages: field(languages, languages ? 0.8 : 0),
    skills: readSkills(skillLines([...linesOf("skills"), ...(template?.skills ?? [])]), labels),
    declared: declaredSkills(linesOf("skills").filter((l) => !labels.has(l))),
    summary,
    entries,
    issues: historyIssues(entries, now),
    notes,
  };
}

/** A paragraph's lines as one text, wrapped lines joined. */
const paragraphsText = (lines: string[]) =>
  lines
    .map((l) => l.trim())
    .filter(Boolean)
    .reduce((acc, l) => (!acc ? l : acc.endsWith("-") ? acc + l : `${acc} ${l}`), "")
    .slice(0, 1200);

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
  /** The line under the name, the profile paragraph, the skills section with quotes (U7). */
  headline: string;
  summary: string;
  declared: ParsedCv["declared"];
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

/** What a row without a readable title is proposed as, by kind: the person confirms or corrects it, never starts from nothing. */
const KIND_TITLE: Record<string, string> = { curs: "Curs / studii", stagiu: "Stagiu", voluntariat: "Voluntariat", freelance: "Freelance", job: "Angajat" };
/** A title that is only a year, a number or punctuation ("2023", "–") is no title. */
const noTitle = (t: string) => !/\p{L}{2,}/u.test(t);

/**
 * Rows the quiz could not take as they are: an empty one (no title, firm or
 * text) is dropped; a row with no title gets one proposed from its kind, unsure,
 * so the timeline asks to confirm it instead of blocking on "scrie rolul".
 */
export function withTitles(entries: ParsedCv["entries"]): ParsedCv["entries"] {
  return entries
    .filter((e) => !(noTitle(e.title.value) && !e.organization.value.trim() && !e.summary.value.trim()))
    .map((e) => (noTitle(e.title.value) ? { ...e, title: { ...e.title, value: KIND_TITLE[e.kind.value] ?? "Experiență", confidence: Math.min(e.title.confidence, 0.4) } } : e));
}

export function toCvImport(parsed: ParsedCv, now = new Date()): CvImport {
  const cv = { ...parsed, entries: withTitles(parsed.entries) };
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
    headline: cv.headline,
    summary: cv.summary,
    declared: cv.declared,
    notes: cv.notes,
    by: "rules",
    source: cv.source,
    issues: cv.issues,
    scanned: cv.scanned,
  };
}
