import { findAnyPoint, findPeriod, type PeriodHit } from "./rules/dates";
import { fold } from "./rules/text";
import type { SourceEntry } from "./entry";
import type { ExperienceKind } from "@/lib/quiz/schema";
import TITLES from "./dictionaries/titles-ro-en.json";
import PLACES from "./rules/dictionaries/places.json";
import KEYWORDS from "./dictionaries/domain-keywords.json";

/**
 * The command line: an experience told like to a friend becomes a block.
 * "analist și operator CRM la o firmă de fotovoltaice, 2023" →
 * title "CRM Analyst & Operator", no company name yet (sector "fotovoltaice"),
 * 2023. Items are separated by new lines or ";". Matching runs on folded text
 * (same length as the original), so what is kept is the person's own spelling.
 */

export type Lang = "ro" | "en";

interface Options {
  source: string;
  /** The language titles are written in: a CV in English gets English titles. */
  lang?: Lang;
  now?: Date;
  /** Numbering for ids, after the entries already in this source. */
  from?: number;
}

const placeSet = new Set([...PLACES.cities, ...PLACES.countries].map((p) => fold(p)));
const ROLE_WORDS = new Set([...Object.keys(TITLES), ...Object.values(KEYWORDS).flat()].map((w) => fold(w)));
const TITLE_KEYS = Object.keys(TITLES).sort((a, b) => b.split(" ").length - a.split(" ").length);

const BETWEEN = /(?:between|intre)\s+(.{0,16}?(?:19|20)\d{2})\s+(?:and|si)\s+(.{0,16}?(?:19|20)\d{2})/u;
const SINCE = /(?:^|\s)(?:din|since|incepand (?:cu|din)|de la)\s+((?:[a-z]+\.?\s+)?(?:19|20)\d{2})(?:\s+(?:incoace|pana acum|pana in prezent))?/u;
const DURATION = /(?:^|\s)(?:timp de\s+|for\s+)?(\d{1,2})\s*(ani|an|luni|luna|years?|yrs?|months?)(?![\p{L}])/u;
const LEAD_IN =
  /^(?:si\s+|and\s+|apoi\s+|then\s+)?(?:am fost angajat(?:a)? ca(?: si)?|am lucrat ca(?: si)?|am fost|lucram ca(?: si)?|lucrez ca(?: si)?|lucram|eram|sunt|i was an?|i was|i worked as an?|i worked as|worked as an?|worked as|i am an?|i am|as an?|ca si|ca)\s+/u;
const MARKER = /\s+(?:la firma|la compania|la|at|pentru|for)\s+|\s*@\s*/u;
const NO_NAME =
  /^(?:o|un|a|an|the)\s+(firma|firmă|companie|company|business|startup|agentie|agency|restaurant|hotel|magazin|shop|fabrica|factory)(?:\s+(?:de|din|in|of|cu|that does|from)\s+(?:domeniul\s+)?)?\s*(.*)$/u;
/**
 * A company named in the sentence, not just pointed at: "la o firmă ce se numește
 * Soare energy", "a company called Soare Energy", "compania Soare Energy".
 * Group 1 is where the name starts; the name runs to a comma, a period, " - ",
 * "din / from / în / in", or the end (the period is already cut out).
 */
const COMPANY_NOUN = "(?:firma|firmă|companie|compania|societate|societatea|company|firm|business|startup)";
const NAMED: [RegExp, number, boolean][] = [
  // "(la) o firmă ce se numește X"
  [new RegExp(`(?:^|\\s)(?:(?:la|at|pentru|for)\\s+)?(?:(?:o|un|a|an|the)\\s+)?${COMPANY_NOUN}\\s+(?:ce|care|that|which)\\s+(?:se\\s+)?(?:numeste|numea|chema|cheama|is called|was called|is named|was named)\\s+(?=\\S)`, "u"), 0.85, false],
  // "numită X", "called X"
  [new RegExp(`(?:^|\\s)(?:(?:la|at|pentru|for)\\s+)?(?:(?:o|un|a|an|the)\\s+)?(?:${COMPANY_NOUN}\\s+)?(?:numita|denumita|called|named)\\s+(?=\\S)`, "u"), 0.85, false],
  // "compania X", only when X starts with a capital letter in the original text
  [new RegExp(`(?:^|\\s)(?:(?:la|at|pentru|for)\\s+)?(?:firma|compania|societatea)\\s+(?=\\S)`, "u"), 0.85, true],
];
const NAME_END = /\s*(?:[,;]|\.(?:\s|$)|\s[-–—]\s|\s(?:din|from|in|în)\s)/u;

/** The named company of an item: where its phrase starts, the name (title-cased) and its confidence. */
function namedCompany(rest: string): { at: number; name: string; sure: number } | null {
  const folded = fold(rest);
  for (const [re, sure, needsCapital] of NAMED) {
    const m = folded.match(re);
    if (m?.index === undefined) continue;
    const start = m.index + m[0].length;
    if (needsCapital && !/^\p{Lu}/u.test(rest.charAt(start))) continue;
    const tail = rest.slice(start);
    const end = fold(tail).search(NAME_END);
    const name = tidy(end < 0 ? tail : tail.slice(0, end));
    if (name) return { at: m.index, name: titleCase(name), sure };
  }
  return null;
}

const KIND_RULES: [RegExp, ExperienceKind][] = [
  [/\b(?:freelanc\w*|pfa|independent|colaborator)\b/u, "freelance"],
  [/\bvoluntar\w*|\bvolunteer\w*/u, "voluntariat"],
  [/\bstagi\w*|\binternship|\bintern\b|\bstage\b|\bpractica\b/u, "stagiu"],
  [/\bproiect\w*|\bproject\b|\bside project/u, "proiect"],
  [/\bcurs\b|\bcursuri|\bcourse\b|\bfacultate|\bmaster\b|\bbootcamp/u, "curs"],
];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const titleCase = (s: string) => s.replace(/(^|\s)(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase());
const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, "").trim();

/** Cuts [a, b) out of both the text and its folded twin. */
function cut(text: string, folded: string, a: number, b: number): [string, string] {
  return [text.slice(0, a) + " " + text.slice(b), folded.slice(0, a) + " " + folded.slice(b)];
}

/** The period of an item, and the item without it. */
function readPeriod(text: string, now: Date): { hit: PeriodHit | null; months?: number; rest: string } {
  const folded = fold(text);
  const between = folded.match(BETWEEN);
  if (between?.index !== undefined) {
    const hit = findPeriod(`${between[1]} - ${between[2]}`, now);
    if (hit) return { hit, rest: cut(text, folded, between.index, between.index + between[0].length)[0] };
  }
  const span = findPeriod(text, now);
  if (span) {
    // "din 2021 până în 2023": the "din" before the period goes with it.
    const before = folded.slice(0, span.index).match(/(?:^|\s)(?:din|from|in|în|pe|during|perioada)\s*$/u);
    const a = before?.index !== undefined ? before.index : span.index;
    return { hit: span, rest: cut(text, folded, a, span.index + span.text.length)[0] };
  }
  const since = folded.match(SINCE);
  if (since?.index !== undefined) {
    const point = findAnyPoint(since[1], now);
    if (point) return { hit: { ...point, end: null, ongoing: true, confidence: 0.6 }, rest: cut(text, folded, since.index, since.index + since[0].length)[0] };
  }
  const point = findAnyPoint(text, now);
  if (point) {
    const before = folded.slice(0, point.index).match(/(?:^|\s)(?:in|în|din|from|during|pe|anul)\s*$/u);
    const a = before?.index !== undefined ? before.index : point.index;
    return { hit: point, rest: cut(text, folded, a, point.index + point.text.length)[0] };
  }
  const d = folded.match(DURATION);
  if (d?.index !== undefined) {
    const n = Number(d[1]);
    const months = /^(?:an|ani|year|years|yr|yrs)$/.test(d[2]) ? n * 12 : n;
    return { hit: null, months, rest: cut(text, folded, d.index, d.index + d[0].length)[0] };
  }
  return { hit: null, rest: text };
}

/** "analist și operator CRM" → "CRM Analyst & Operator" in English, "Analist & operator CRM" in Romanian. */
export function formatTitle(raw: string, lang: Lang): string {
  const parts = raw.split(/\s+(?:si|și|and|&)\s+|\s*\/\s*/u).map(tidy).filter(Boolean);
  if (!parts.length) return "";
  if (lang === "ro") return capital(parts.join(" & "));
  const qualifiers: string[] = [];
  let anyKnown = false;
  const heads = parts.map((part) => {
    const words = part.split(/\s+/);
    const out: string[] = [];
    let known = false;
    for (let i = 0; i < words.length; ) {
      const key = TITLE_KEYS.find((k) => {
        const n = k.split(" ").length;
        return fold(words.slice(i, i + n).join(" ")) === k;
      });
      if (key) {
        out.push((TITLES as Record<string, string>)[key]);
        known = true;
        i += key.split(" ").length;
      } else {
        // Words around a known title say what kind: "operator CRM" → "CRM Operator".
        qualifiers.push(words[i]);
        i++;
      }
    }
    if (!known) {
      // Nothing to translate ("Sous Chef"): the part stays as written, and so do its words.
      qualifiers.splice(qualifiers.length - words.length, words.length);
      return titleCase(part);
    }
    anyKnown = true;
    return out.join(" ");
  });
  if (!anyKnown) return heads.join(" & ");
  const quals = [...new Set(qualifiers.filter((q) => !heads.some((h) => h.includes(titleCase(q)))))];
  return [quals.join(" "), heads.join(" & ")].filter(Boolean).join(" ");
}

function kindOf(folded: string): ExperienceKind {
  return KIND_RULES.find(([re]) => re.test(folded))?.[1] ?? "job";
}

const isRole = (s: string) =>
  fold(s)
    .split(/\s+/)
    .some((w, i, all) => ROLE_WORDS.has(w) || ROLE_WORDS.has(`${w} ${all[i + 1] ?? ""}`));

/** One item ("ospătar la Hilton, 2019") → one entry. */
function readItem(item: string, opts: Required<Omit<Options, "from">>, id: string): SourceEntry | null {
  const original = tidy(item);
  if (!original) return null;
  const period = readPeriod(original, opts.now);
  const rest = tidy(period.rest.replace(/\s{2,}/g, " "));
  const kind = kindOf(fold(original));

  let role = rest;
  let organization = "";
  let sector = "";
  let location = "";
  let orgSure = 0.8;
  const folded = fold(rest);
  const named = namedCompany(rest);
  const m = named ? null : folded.match(MARKER);
  if (named) {
    // "Analist - la o firmă ce se numește X": the title is what comes before.
    role = rest.slice(0, named.at);
    organization = named.name;
    orgSure = named.sure;
  } else if (m?.index !== undefined && m.index > 0) {
    role = rest.slice(0, m.index);
    const after = rest.slice(m.index + m[0].length);
    const [orgPart, ...tail] = after.split(/\s*[,;]\s*|\.\s+/);
    const generic = fold(orgPart).match(NO_NAME);
    if (generic) {
      const noun = generic[1];
      const what = tidy(orgPart.slice(orgPart.length - generic[2].length));
      sector = /^(firma|companie|company|business|startup|agentie|agency)$/.test(noun) ? what : tidy(`${orgPart.split(/\s+/)[1]} ${what}`);
    } else organization = tidy(orgPart);
    const place = tail.map(tidy).find((t) => placeSet.has(fold(t)));
    if (place) location = place;
  } else if (m?.index === 0) {
    role = "";
    organization = tidy(rest.slice(m[0].length).split(/\s*[,;]\s*/)[0]);
  }
  role = tidy(role);
  for (let f = fold(role), n = 0; n < 3 && LEAD_IN.test(f); n++, f = fold(role)) role = tidy(role.slice(f.match(LEAD_IN)![0].length));
  // "freelance designer": the kind of work is not part of the title.
  const kindWord = fold(role).match(/^(?:freelancer?|pfa|independent)\s+/u);
  if (kindWord && role.length > kindWord[0].length) role = tidy(role.slice(kindWord[0].length));
  // "am lucrat la Hilton": no title written.
  if (/^(?:am lucrat|lucram|lucrez|i worked|worked)$/u.test(fold(role))) role = "";
  const title = formatTitle(role, opts.lang);

  const hit = period.hit;
  return {
    id,
    source: opts.source,
    kind,
    // A job with a known title ("analist") is surely a job; with an unknown one, maybe.
    kindSure: kind === "job" ? (title && isRole(role) ? 0.85 : 0.7) : 0.85,
    role: title,
    roleSure: !title ? 0 : isRole(role) ? 0.85 : 0.6,
    roleOptions: [],
    organization,
    orgSure: organization ? orgSure : 0,
    orgOptions: [],
    location,
    sector,
    start: hit?.start ?? null,
    end: hit?.end ?? null,
    ongoing: hit?.ongoing ?? false,
    yearOnly: hit?.yearOnly ?? true,
    periodSure: hit ? hit.confidence : 0,
    description: original,
    result: "",
    recognitions: [],
    months: period.months,
  };
}

/** Every item of a command-line text, as entries of one source. */
export function readFreeText(text: string, { source, lang = "ro", now = new Date(), from = 0 }: Options): SourceEntry[] {
  return text
    .split(/\n|;/)
    .map((item, i) => readItem(item, { source, lang, now }, `${source}:${from + i}`))
    .filter((e): e is SourceEntry => e !== null);
}

const EN = /\b(?:the|and|with|for|of|in|at|my|i|led|managed|built|worked)\b/g;
const RO = /\b(?:si|cu|pentru|de|la|am|in|din|pe|care|un|o)\b/g;

/** The language a CV is written in, from its most common small words. */
export function textLanguage(text: string): Lang {
  const f = fold(text);
  return (f.match(EN)?.length ?? 0) > (f.match(RO)?.length ?? 0) ? "en" : "ro";
}

