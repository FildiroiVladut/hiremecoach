import { extractFacts } from "../facts";
import PHRASES from "./dictionaries/phrases.json";
import type { ExperienceKind } from "@/lib/quiz/schema";
import { roleConfidence } from "./confidence";
import { recognitionsIn } from "./recognitions";
import { findPeriod, findSinglePoint, stripDuration, type PeriodHit } from "./dates";
import type { TaggedLine } from "./sections";
import { BULLET, countMatcher, fold, sentences, trimPunct } from "./text";
import { hasCompanyWord, hasProjectWord, hasRoleWord, hasSeniority, hasSuffix, isDegree, isInstitution, isKnownEmployer, isOnlyPlace, SELF } from "./signals";
import { splitTitleLine } from "./titleLine";
import { field, type CvDocument, type Field, type ParsedEntry, type Section } from "./types";

/**
 * Entries: every valid period anchors one. The short lines around it are its
 * header; the header splits into fragments, and each fragment is scored as a
 * company, a position or a location. The best assignment wins, and how clearly
 * it won is the field's confidence.
 */

export type Role = "company" | "title" | "location";
const ROLES_LIST: Role[] = ["company", "title", "location"];

/** What the rules know beyond the dictionaries: this person's corrections, and an occupations list (ESCO). */
export interface Knowledge {
  learned?: Map<string, Role>;
  isOccupation?: (folded: string) => boolean;
}

export const ENTRY_SECTIONS = new Set<Section>(["experience", "education", "projects", "volunteering", "certifications"]);
const SCHOOL_SECTIONS = new Set<Section>(["education", "certifications"]);

// ---------- dictionaries as matchers (signals.ts) ----------

export const fragmentKey = (s: string) => fold(trimPunct(s)).replace(/\s+/g, " ");

interface Fragment {
  text: string;
  /** Came right after "at", "@", "la", "în cadrul". */
  afterConnector: boolean;
  firstOfBlock: boolean;
  bold: boolean;
  order: number;
}

type Scores = Record<Role, number>;

function scoreFragment(f: Fragment, section: Section, know: Knowledge): Scores {
  const s: Scores = { company: 0, title: 0, location: 0 };
  const t = f.text;
  const school = SCHOOL_SECTIONS.has(section);
  if (hasSuffix(t)) s.company += 4;
  if (isKnownEmployer(t)) s.company += 3;
  if (f.afterConnector) s.company += 2;
  if (hasCompanyWord(t)) s.company += 1;
  if (SELF.test(t.trim())) s.company += 2;
  if (school && isInstitution(t) && !isDegree(t)) s.company += 4;
  if (school) {
    if (isDegree(t)) s.title += 4;
  } else {
    if (know.isOccupation?.(fold(t))) s.title += 4;
    else if (hasRoleWord(t)) s.title += 3;
    if (hasSeniority(t)) s.title += 1;
  }
  if (section === "projects" && hasProjectWord(t)) s.title += 2;
  // Only a fragment that is all places is a location: "Orange România" is a company.
  if (isOnlyPlace(t)) s.location += 4;
  if (f.bold && f.firstOfBlock) {
    s.company += 1;
    s.title += 1;
  }
  // A weak prior for the most common order, "Position — Company".
  if (f.order === 0) s.title += 0.5;
  if (f.order === 1) s.company += 0.5;
  const learned = know.learned?.get(fragmentKey(t));
  if (learned) s[learned] += 5;
  return s;
}

// Lowercase "la" only: "La Ripa" is a restaurant, "bucătar la Grano" a connector.
const CONNECTOR = /\s+(?:[Aa]t|AT|@|la|în cadrul|in cadrul)\s+/;
const DASH_SEP = /(\s+[—–\-/]\s+)/;

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
/** Venue words name a place, not a job: "South East Asian Kitchen" describes a restaurant. */
const VENUE = /\b(?:kitchen|bar|restaurant|bistro|cafe|café|hotel|club)\b/i;
const isRoleLike = (s: string) => hasRoleWord(s.replace(new RegExp(VENUE.source, "gi"), " "));

/**
 * Pieces between strong separators, except that a long description after a
 * dash stays with the name it describes: "Shanti – South East Asian Kitchen",
 * "DOF – Design of Frames". A role on either side keeps the dash a separator
 * ("Agent vânzări — Firma SRL").
 */
function piecesOf(part: string): string[] {
  const out: string[] = [];
  for (const chunk of part.split(/\s*[|·]\s*/)) {
    const bits = chunk.split(DASH_SEP);
    let cur = bits[0];
    for (let i = 1; i < bits.length; i += 2) {
      const next = bits[i + 1] ?? "";
      const describes =
        words(next.split(",")[0]) >= 3 &&
        !isRoleLike(next) &&
        !isRoleLike(cur) &&
        !isOnlyPlace(next) &&
        !isDegree(next) &&
        !isDegree(cur) &&
        !isInstitution(cur) &&
        !isInstitution(next);
      if (describes) cur += bits[i] + next;
      else {
        out.push(cur);
        cur = next;
      }
    }
    out.push(cur);
  }
  return out;
}

/**
 * Comma parts of an "organization, place" segment. Names before the place stay
 * one company ("Sunday Morning, Stejarii Country Club"), and short names just
 * before the place join it ("La Ripa, Vieste, Puglia" → "Vieste, Puglia"),
 * unless the segment opens with a role ("Vânzător, Dedeman, Cluj").
 */
function regroupCommas(parts: string[]): string[] {
  if (hasRoleWord(parts[0])) return parts;
  let lastPlace = -1;
  parts.forEach((c, i) => {
    if (isOnlyPlace(c)) lastPlace = i;
  });
  if (lastPlace <= 0) return parts;
  let locStart = lastPlace;
  while (locStart - 1 > 0 && words(parts[locStart - 1]) <= 2 && !hasSuffix(parts[locStart - 1]) && !isKnownEmployer(parts[locStart - 1]) && !hasCompanyWord(parts[locStart - 1])) locStart--;
  const org = parts.slice(0, locStart).filter((c) => !hasSuffix(c) && !isKnownEmployer(c));
  // A company with a legal suffix or a known name stands on its own.
  if (org.length !== locStart) return parts;
  return [org.join(", "), parts.slice(locStart, lastPlace + 1).join(", "), ...parts.slice(lastPlace + 1)];
}

/** A header segment → fragments. Commas split only around a place or a company ("Grano, Bucharest"). */
function splitSegment(segment: string, base: Omit<Fragment, "text" | "afterConnector" | "order">): Omit<Fragment, "order">[] {
  const out: Omit<Fragment, "order">[] = [];
  const connected = segment.split(CONNECTOR);
  connected.forEach((part, ci) => {
    for (const piece of piecesOf(part)) {
      const p = trimPunct(piece);
      if (!p) continue;
      const commaParts = p.split(/\s*,\s+/).map(trimPunct).filter(Boolean);
      const splitsOnComma =
        commaParts.length > 1 && commaParts.slice(1).some((c) => isOnlyPlace(c) || hasSuffix(c) || isKnownEmployer(c));
      const parts = splitsOnComma ? regroupCommas(commaParts) : [p];
      parts.forEach((text, k) =>
        out.push({ ...base, text, afterConnector: ci > 0 && k === 0 && out.filter((o) => o.afterConnector).length === 0 }),
      );
    }
  });
  return out;
}

interface Assignment {
  company: number | null;
  title: number | null;
  location: number | null;
  total: number;
}

/** Tries every mapping of fragments to {company, position, location, none} (there are at most ~6). */
function bestAssignment(scores: Scores[]): Assignment {
  const n = Math.min(scores.length, 6);
  let best: Assignment = { company: null, title: null, location: null, total: -1 };
  const choice: (Role | null)[] = new Array(n).fill(null);
  const walk = (i: number) => {
    if (i === n) {
      let total = 0;
      const a: Assignment = { company: null, title: null, location: null, total: 0 };
      choice.forEach((r, k) => {
        if (!r) return;
        a[r] = k;
        total += scores[k][r];
      });
      a.total = total;
      if (total > best.total) best = a;
      return;
    }
    for (const r of [null, ...ROLES_LIST]) {
      if (r && choice.slice(0, i).includes(r)) continue;
      choice[i] = r;
      walk(i + 1);
    }
    choice[i] = null;
  };
  walk(0);
  return best;
}

export interface HeaderFields {
  organization: Field;
  title: Field;
  location: Field;
}

const topTwo = (s: Scores) => Object.values(s).sort((a, b) => b - a);

/** Header lines → organization, position and location, each with a confidence and alternatives. */
export function classifyHeader(
  lines: { text: string; bold: boolean }[],
  section: Section,
  know: Knowledge = {},
): HeaderFields {
  const school = SCHOOL_SECTIONS.has(section);
  // Education: the degree often wraps over lines above the institution, so those lines form one segment.
  let segments = lines.map((l) => ({ text: l.text, bold: l.bold }));
  if (school && segments.length >= 2) {
    const inst = segments.findIndex((s) => isInstitution(s.text) || hasSuffix(s.text));
    if (inst >= 0) {
      // Lines after the institution that are neither a place nor a degree are its wrapped end ("… Economic / Studies").
      let end = inst + 1;
      while (end < segments.length && !isOnlyPlace(segments[end].text) && !isDegree(segments[end].text)) end++;
      const institution = { text: segments.slice(inst, end).map((s) => s.text).join(" "), bold: segments[inst].bold };
      const degree = inst > 1 ? [{ text: segments.slice(0, inst).map((s) => s.text).join(" "), bold: segments[0].bold }] : segments.slice(0, inst);
      segments = [...degree, institution, ...segments.slice(end)];
    }
  }
  const frags: Fragment[] = segments
    .flatMap((seg, i) => splitSegment(seg.text, { firstOfBlock: i === 0, bold: seg.bold }))
    .map((f, order) => ({ ...f, order }));
  const empty = { organization: field("", 0), title: field("", 0), location: field("", 0) };
  if (!frags.length) return empty;

  const scores = frags.map((f) => scoreFragment(f, section, know));
  const a = bestAssignment(scores);
  const conf: Record<Role, number> = { company: 0, title: 0, location: 0 };
  for (const r of ROLES_LIST) {
    const k = a[r];
    if (k === null) continue;
    const [b1, b2] = topTwo(scores[k]);
    conf[r] = scores[k][r] === b1 ? roleConfidence(b1, b2) : roleConfidence(scores[k][r], b1);
  }

  const used = () => new Set([a.company, a.title, a.location].filter((x): x is number => x !== null));
  // Every entry has a position: a lone fragment that isn't a company or a place is the position.
  if (frags.length === 1 && scores[0].company < 4 && scores[0].location < 4) {
    a.title = 0;
    a.company = null;
    a.location = null;
    conf.title = Math.max(conf.title, section === "projects" ? 0.85 : 0.7);
  }
  if (a.title === null) {
    const free = frags.map((_, k) => k).filter((k) => !used().has(k));
    if (free.length) {
      const k = free.sort((x, y) => scores[y].title - scores[x].title)[0];
      if (a.company === k) a.company = null;
      a.title = k;
      conf.title = roleConfidence(scores[k].title, 0);
    }
  }
  // By elimination: a fairly sure position next to one unexplained fragment makes that fragment the company.
  const unexplained = frags.map((_, k) => k).filter((k) => k !== a.title && k !== a.location && (a.company !== k || conf.company < 0.5));
  if (conf.company < 0.5 && unexplained.length === 1 && conf.title >= 0.5) {
    a.company = unexplained[0];
    conf.company = 0.6;
  } else if (a.company === null && unexplained.length) {
    a.company = unexplained.sort((x, y) => scores[y].company - scores[x].company)[0];
    conf.company = roleConfidence(scores[a.company].company, 0);
  }
  if (a.title !== null && conf.company >= 0.8 && conf.title < 0.6 && frags.length === 2) conf.title = 0.6;

  const make = (r: Role): Field => {
    const k = a[r];
    const others = frags
      .map((f, i) => ({ f, i }))
      .filter(({ i }) => i !== k)
      .sort((x, y) => scores[y.i][r] - scores[x.i][r])
      .map(({ f }) => f.text)
      .slice(0, 4);
    return field(k === null ? "" : frags[k].text, k === null ? 0 : Math.round(conf[r] * 100) / 100, others);
  };
  return { organization: make("company"), title: make("title"), location: make("location") };
}

/** Header lines wrapped inside a bracket or after "&" / "," are one line: "… SRL (service autorizat VW" + "Group), Pitești". */
export function joinWrapped(lines: string[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    const open = last !== undefined && (last.match(/\(/g)?.length ?? 0) > (last.match(/\)/g)?.length ?? 0);
    if (last !== undefined && (open || /[&,]$/.test(last.trim()))) out[out.length - 1] = `${last} ${l.trim()}`;
    else out.push(l);
  }
  return out;
}

/**
 * The forms of titleLine.ts, for a header that is one line. A fragment the
 * person corrected before keeps the scoring path, which reads their answers.
 */
function titleLineHeader(lines: string[], section: Section, know: Knowledge): HeaderFields | null {
  const joined = joinWrapped(lines);
  if (joined.length !== 1) return null;
  const t = splitTitleLine(joined[0], SCHOOL_SECTIONS.has(section));
  if (!t) return null;
  if (know.learned?.size && [t.title, t.organization, t.location].some((x) => x && know.learned!.has(fragmentKey(x)))) return null;
  return {
    title: field(t.title, t.titleSure),
    organization: field(t.organization, t.orgSure),
    location: field(t.location, t.location ? 0.8 : 0),
  };
}

// ---------- summary and result ----------

/**
 * PDFs break paragraphs into lines. A line continues the one above when that
 * one doesn't end a sentence and is long (a wrapped line) or this one starts
 * in lower case. Bullets always start a new paragraph.
 */
export function paragraphs(lines: string[]): string[] {
  const out: string[] = [];
  let prevWasLong = false;
  for (const raw of lines) {
    const bullet = BULLET.test(raw);
    const line = raw.replace(BULLET, "").trim();
    if (!line) continue;
    const last = out[out.length - 1];
    const continues = !bullet && last !== undefined && !/[.!?:]$/.test(last) && (prevWasLong || /^[\p{Ll}\d(&]/u.test(line));
    if (continues) out[out.length - 1] = last.endsWith("-") ? last + line : `${last} ${line}`;
    else out.push(line);
    prevWasLong = raw.length >= 60;
  }
  return out;
}

/** Sentences, and the clauses after a ";", so a result is one fact rather than a whole paragraph. */
const sentencesOf = (p: string) => sentences(p, { clauses: true });

const RESULT_HINT =
  /%|\+|\b\d+\s?x\b|clien[țt]i|v[âa]nz[ăa]ri|sales|revenue|venit|cifr[ăa] de afaceri|lei|ron|€|\$|eur|usd|utilizatori|users|comenzi|orders|covers|guests|invita[țt]i|porții|staff|team|echip|led|condus|coordon|economi|saved|reduc|cre[șs]t|grew|increase|rating/i;
const ACTION_START = new RegExp(
  `^(?:${[...PHRASES.actionVerbs].map(fold).sort((x, y) => y.length - x.length).join("|")})(?![\\p{L}])`,
  "u",
);
const genericCount = countMatcher(PHRASES.generic);
const SKILL_HINT = /excel|sql|python|javascript|react|figma|crm|sap|autocad|photoshop|negoci|haccp|pos\b|b2b|seo|google ads|power bi|tableau/i;

/** The best result with numbers (not years), as written. */
function pickResult(sentences: string[]): string {
  const counted = (s: string) => /\d/.test(s.replace(/\b(19|20)\d{2}\b/g, ""));
  return (sentences.find((s) => counted(s) && RESULT_HINT.test(s)) ?? sentences.find(counted) ?? "").replace(/[.;]$/, "");
}

/**
 * The 2–3 sentences that best say what was done there, in their order, up to
 * 420 characters. A sentence holding a measured fact scores +5 and is never
 * cut: the limit grows to fit up to two of them.
 */
function pickSummary(sentences: string[]): string {
  const scored = sentences.map((s, i) => {
    const f = fold(s);
    const fact = extractFacts(s, "").length > 0;
    let score = fact ? 5 : 0;
    if (ACTION_START.test(f.replace(/^[^\p{L}]+/u, ""))) score += 2;
    if (/\d|%|lei|ron|€|\$/i.test(s.replace(/\b(19|20)\d{2}\b/g, ""))) score += 2;
    if (SKILL_HINT.test(s)) score += 1;
    score -= 2 * genericCount(s);
    return { s, i, score, fact };
  });
  const chosen: typeof scored = [];
  let length = 0;
  let limit = 420;
  let facts = 0;
  for (const c of [...scored].sort((a, b) => b.score - a.score || a.i - b.i)) {
    if (chosen.length >= 3) break;
    if (c.score < -1 && chosen.length) continue;
    const grows = c.fact && facts < 2;
    if (length + c.s.length > limit && chosen.length && !grows) continue;
    if (grows) {
      facts++;
      limit = Math.max(limit, length + c.s.length + 1);
    }
    chosen.push(c);
    length += c.s.length + 1;
  }
  const text = chosen
    .sort((a, b) => a.i - b.i)
    .map((c) => c.s)
    .join(" ");
  return text.length <= limit ? text : `${text.slice(0, text.lastIndexOf(" ", limit - 2))}…`;
}

// ---------- kinds ----------

/**
 * Stages: a placement, stage, internship, traineeship or a season in someone
 * else's kitchen. Romanian "intern" after a noun is an adjective ("training
 * intern", "audit intern"): only "intern" as the role word itself counts.
 */
const STAGE_WORDS =
  /\bplacements?\b|\bstag(?:e|iu|iul|ii)\b|\bstagiar|\binternship|^intern\b|[—–|,·:]\s*intern\b|\bintern\s+(?:la|at|@)\s|\bstage in\b|summer season|sezonul de var|\btrainee(?:ship)?\b|vacation (?:scheme|placement)|summer associate|\bclerkship|\bpractic[aă](?![\p{L}])|\bucenic|\bapprentice/iu;
const NOT_STAGE = /medic rezident|resident (?:doctor|physician)|\brezident\b/i;
const SECONDMENT = /\bsecondment\b|\bseconded\b|\bdeta[sș]are(?![\p{L}])|\bdeta[sș]at[ăa]?(?![\p{L}])|\bsent over by\b|\btrimis[ăa]? de\b/iu;
const SECONDED_FROM = /(?:sent over by|seconded (?:from|by)|on secondment from|trimis[ăa]? de(?: la)?|deta[sș]at[ăa]? de la|deta[sș]are de la)\s+(.+?)(?=\s+(?:under|pe|for|to|în|in|as|ca|la|unde|where)\b|[.;(]|$)/iu;

/** The firm a secondment came from, when the text names it. */
export function secondedFrom(text: string): string | undefined {
  if (!SECONDMENT.test(text)) return undefined;
  const m = text.match(SECONDED_FROM);
  return m ? trimPunct(m[1]) : "";
}

/** The kind, from the title line only (role + organization): a bullet saying "training intern" never makes a stage. */
export function kindFor(section: Section, header: string): Field<ExperienceKind> {
  if (/volunt/i.test(header)) return field("voluntariat", 0.85);
  if (STAGE_WORDS.test(header) && !NOT_STAGE.test(header)) return field("stagiu", 0.8);
  if (/freelanc|self[- ]employed|independent|\bpfa\b|contractor|colaborator/i.test(header)) return field("freelance", 0.85);
  if (section === "projects") return field("proiect", 0.9);
  if (section === "education" || section === "certifications") return field("curs", 0.9);
  if (section === "volunteering") return field("voluntariat", 0.9);
  return field("job", 0.8);
}

// ---------- entries ----------

interface Anchor {
  at: number;
  hit: PeriodHit;
  section: Section;
  rest: string;
  above: number[];
  below: number[];
}

const isShortLine = (t: string) => t.length < 90 && !/[.;]$/.test(t);

/** Drops an empty "()" and a bracket left open or closed alone at the end once the period is cut out. */
function balance(s: string): string {
  let t = s.replace(/\(\s*\)/g, " ").trim();
  const open = (t.match(/\(/g) ?? []).length;
  const close = (t.match(/\)/g) ?? []).length;
  if (open > close) t = t.replace(/\(\s*$/, "");
  if (close > open) t = t.replace(/\)\s*$/, "");
  return t;
}

/** A line that names a traineeship first: "Stagiu clinic: Spitalul X (vara 2013)." is an entry of its own. */
export const STAGE_START = /^[•\-–*\s]*(?:stagiu|stagiul|practic[aă]|internship|erasmus internship|vacation scheme|summer internship|traineeship)(?![\p{L}])/iu;

/**
 * A period that belongs to the sentence around it, not a header: in brackets
 * ("Paralegal, Cabinet X (2012–14) — …"), or in the middle of a bullet or of a
 * long line ("… zero zile de grevă în 2023–2024."). Those are read by the
 * container split (split.ts), never as anchors of their own.
 */
function insideText(text: string, hit: PeriodHit): boolean {
  if (STAGE_START.test(text) && !BULLET.test(text)) return false;
  const before = text.slice(0, hit.index);
  const after = trimPunct(text.slice(hit.index + hit.text.length).replace(/^\s*\)/, ""));
  const inBrackets = (before.match(/\(/g)?.length ?? 0) > (before.match(/\)/g)?.length ?? 0);
  // "Licență, Marketing · (2014 - 2017)": brackets closing a short header line are still the header's period.
  if (inBrackets && (after.length > 0 || BULLET.test(text) || text.length >= 90)) return true;
  const mid = before.replace(BULLET, "").trim().length > 0 && after.length > 0;
  const bullet = BULLET.test(text) && before.replace(BULLET, "").trim().length > 0;
  // A wrapped line of a paragraph ("hotelului; vara 2005 la BRV Bank …") starts in lower case or holds a ";" before the period.
  const continued = mid && (/^\p{Ll}/u.test(text.trim()) || before.includes(";"));
  return bullet || continued || (mid && text.length >= 90 && /[.;]\s*$/.test(text)) || /[.;]\s*$/.test(text) && before.replace(BULLET, "").trim().split(/\s+/).length > 6;
}

/** Builds entries from tagged lines. */
export function readEntries(doc: CvDocument, tagged: TaggedLine[], know: Knowledge = {}, now = new Date()): ParsedEntry[] {
  const isEntryLine = (t: TaggedLine) => !t.heading && t.section !== "header" && ENTRY_SECTIONS.has(t.section);
  const anchors: Anchor[] = [];
  // Some CVs put the period above the title; each section decides for itself, on its first entry.
  const dateFirstIn = new Map<Section, boolean>();

  for (const t of tagged) {
    if (!isEntryLine(t)) continue;
    const section = t.section as Section;
    const text = t.line.text;
    let hit = findPeriod(text, now);
    if (!hit && text.length <= 110 && !/[.;]$/.test(text)) {
      const single = findSinglePoint(text, now);
      // The title around the year, before it ("Role · Place 2026") or after it ("2026 Role · Place").
      const around = single ? stripDuration(text).replace(single.text, " ").trim() : "";
      // In education a year alone or "…, 2018" is an entry; elsewhere the title must look like one ("Role · Place").
      const titleSized = doc.layout && t.line.fontSize > doc.bodySize + 0.5;
      if (single && (SCHOOL_SECTIONS.has(section) || titleSized || (around && /\s?·\s|\s[—–|]\s/.test(around)))) hit = single;
    }
    if (!hit) continue;
    if (insideText(text, hit)) continue;
    const restRaw = trimPunct(balance(stripDuration(text.slice(0, hit.index) + " " + text.slice(hit.index + hit.text.length))));
    // "2019–2021 (part-time)": a note about the period, not a header.
    const rest = /^\([^()]*\)$/.test(restRaw) ? "" : restRaw;
    anchors.push({ at: t.index, hit, section, rest, above: [], below: [] });
  }

  const usedLines = new Set<number>(anchors.map((a) => a.at));
  // Same section, and on the same page the same column: a description never runs into the sidebar.
  const sameBlock = (i: number, a: Anchor) => {
    const l = tagged[i].line;
    const at = tagged[a.at].line;
    return isEntryLine(tagged[i]) && tagged[i].section === a.section && (l.page !== at.page || l.column === at.column);
  };

  anchors.forEach((a, n) => {
    const prevEnd = n > 0 ? Math.max(anchors[n - 1].at, ...anchors[n - 1].below) : -1;
    const school = SCHOOL_SECTIONS.has(a.section);
    if (!dateFirstIn.has(a.section)) {
      const prev = tagged[a.at - 1];
      dateFirstIn.set(a.section, !a.rest && (!prev || !sameBlock(a.at - 1, a) || prev.heading));
    }
    if (!dateFirstIn.get(a.section) || a.rest) {
      const max = school ? 4 : a.rest ? 1 : 2;
      for (let i = a.at - 1; i > prevEnd && a.above.length < max; i--) {
        if (!sameBlock(i, a) || usedLines.has(i)) break;
        const l = tagged[i].line;
        if (l.bullet || !isShortLine(l.text)) break;
        // Space between this line and the header below it: it belongs to something else.
        if (doc.layout && a.above.length && tagged[a.above[0]].line.gapAbove > 2.2 * doc.lineHeight) break;
        const strong = doc.layout && (l.bold || l.fontSize > doc.bodySize + 0.5 || l.allCaps);
        const orgLike = hasSuffix(l.text) || isKnownEmployer(l.text) || hasCompanyWord(l.text) || isInstitution(l.text);
        if (!(school || !a.rest || strong || orgLike)) break;
        a.above.unshift(i);
      }
    }
    const headerCount = a.above.length + (a.rest ? 1 : 0);
    const maxBelow = headerCount === 0 ? 2 : headerCount === 1 && doc.layout ? 1 : 0;
    for (let i = a.at + 1; a.below.length < maxBelow && i < tagged.length; i++) {
      if (!sameBlock(i, a) || anchors.some((x) => x.at === i)) break;
      const l = tagged[i].line;
      if (l.bullet || !isShortLine(l.text)) break;
      if (headerCount > 0 && !(l.bold || l.fontSize > doc.bodySize + 0.5)) break;
      a.below.push(i);
    }
    a.above.forEach((i) => usedLines.add(i));
    a.below.forEach((i) => usedLines.add(i));
  });

  const entries: ParsedEntry[] = [];
  anchors.forEach((a, n) => {
    const next = anchors[n + 1];
    const from = Math.max(a.at, ...a.below) + 1;
    const to = next ? Math.min(next.at, ...next.above) : tagged.length;
    const descLines: string[] = [];
    const recognitions: string[] = [];
    for (let i = from; i < to; i++) {
      if (!sameBlock(i, a)) break;
      // A line of guides and awards is a badge, not a sentence of the description.
      const badges = recognitionsIn(tagged[i].line.text);
      if (badges) recognitions.push(...badges);
      else descLines.push(tagged[i].line.text);
    }
    // Plain text of a two-column page runs the next column into education; it is not a description.
    const desc = SCHOOL_SECTIONS.has(a.section) && !doc.layout ? [] : descLines;

    const headerLines = [
      ...a.above.map((i) => tagged[i].line),
      ...(a.rest ? [{ ...tagged[a.at].line, text: a.rest }] : []),
      ...a.below.map((i) => tagged[i].line),
    ];
    // A title set larger than the body text counts as emphasised, like bold.
    const emphasised = headerLines.map((l) => ({ text: l.text, bold: l.bold || (doc.layout && l.fontSize > doc.bodySize + 0.5) }));
    const header = titleLineHeader(headerLines.map((l) => l.text), a.section, know) ?? classifyHeader(emphasised, a.section, know);
    if (!header.title.value && !header.organization.value) return;
    const paras = paragraphs(desc);
    const sentences = paras.flatMap(sentencesOf);
    const result = pickResult(sentences);
    const rest = sentences.filter((s) => s.replace(/[.;]$/, "") !== result);
    const summary = pickSummary(rest.length ? rest : sentences);
    const titleLine = headerLines.map((l) => l.text).join(" ");
    let kind = kindFor(a.section, titleLine);
    // The one stage signal read from the description: a season in someone else's kitchen (chef CVs, round 4).
    if (kind.value === "job" && /summer season|sezonul de var/i.test(desc.join(" "))) kind = field("stagiu", 0.8);
    // A secondment is a job at the host firm, sent by the employer: never a stage.
    const seconded = secondedFrom(`${titleLine} ${desc.join(" ")}`);
    if (seconded !== undefined && kind.value === "stagiu") kind = field("job", 0.75);
    entries.push({
      kind,
      organization: header.organization,
      title: header.title,
      location: header.location,
      period: field(a.hit.text.trim(), a.hit.confidence),
      start: a.hit.start,
      end: a.hit.ongoing ? null : a.hit.end,
      ongoing: a.hit.ongoing,
      summary: field(summary, summary ? 0.9 : 0),
      result: result.length <= 200 ? result : `${result.slice(0, result.lastIndexOf(" ", 198))}…`,
      descriptionLength: desc.join(" ").length,
      descriptionText: desc.join(" "),
      yearOnly: a.hit.yearOnly,
      recognitions: [...new Set(recognitions)],
      ...(seconded ? { secondedFrom: seconded } : {}),
      section: a.section,
    });
  });
  return entries.slice(0, 15);
}
