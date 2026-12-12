import { fold } from "./text";

/**
 * Periods in CVs: point + separator + (point | now), in Romanian and English.
 * A point is a year, a month and year in any usual spelling ("03/2021",
 * "2021-03", "mar. 2021", "martie 2021") or a full date ("01/03/2021").
 * Everything is matched on folded text (lowercase, no diacritics), which has
 * the same length as the original, so positions carry over.
 */

const MONTHS: [string, number][] = [
  ["ianuarie", 1], ["january", 1], ["ian", 1], ["jan", 1],
  ["februarie", 2], ["february", 2], ["feb", 2],
  ["martie", 3], ["march", 3], ["mar", 3],
  ["aprilie", 4], ["april", 4], ["apr", 4],
  ["mai", 5], ["may", 5],
  ["iunie", 6], ["june", 6], ["iun", 6], ["jun", 6],
  ["iulie", 7], ["july", 7], ["iul", 7], ["jul", 7],
  ["august", 8], ["aug", 8],
  ["septembrie", 9], ["september", 9], ["sept", 9], ["sep", 9],
  ["octombrie", 10], ["october", 10], ["oct", 10],
  ["noiembrie", 11], ["november", 11], ["noi", 11], ["nov", 11],
  ["decembrie", 12], ["december", 12], ["dec", 12],
  // German: "Okt. 2016 – Jan. 2018" (mai, jan, feb, apr, aug, sep, nov are shared above).
  ["januar", 1], ["februar", 2], ["marz", 3], ["mrz", 3], ["juni", 6], ["juli", 7], ["oktober", 10], ["okt", 10], ["dezember", 12], ["dez", 12],
];
const MONTH_NUM = new Map(MONTHS);
const MON = MONTHS.map(([m]) => m)
  .sort((a, b) => b.length - a.length)
  .join("|");

const YEAR = "(?:19|20)\\d{2}(?!\\d)";
const POINT =
  `(?:(?<![\\p{L}])(?:${MON})\\.?\\s*,?\\s*${YEAR}` + // mar. 2021, martie 2021
  `|(?<![\\p{L}])(?:${MON})\\.?\\s*['’]\\d{2}(?!\\d)` + // Sep '17
  `|(?<!\\d)(?:\\d{1,2}[./])?\\d{1,2}[./]\\s?${YEAR}` + // 03/2021, 3.2021, 01/03/2021
  `|(?<!\\d)${YEAR}[-./](?:0[1-9]|1[0-2])(?!\\d)` + // 2021-03
  `|(?<!\\d)${YEAR})`;
const NOW =
  "(?:p[aâ]na in prezent|pana acum|in prezent|prezent|present|currently|current|now|today|ongoing|actual|curent|azi|acum)(?![\\p{L}])";
const SEP = "(?:-|–|—|→|>|\\bto\\b|until|till|pana la|pana in|pana)";

const PERIOD = new RegExp(`(${POINT})\\s*${SEP}\\s*(${POINT}|${NOW})`, "u");
const SINGLE_AT_END = new RegExp(`(${POINT})\\s*$`, "u");
/** "2026 Chef de Partie · La Ripa": a year that opens the line, followed by words. */
const SINGLE_AT_START = new RegExp(`^\\s*(${POINT})(?=\\s+\\p{L})`, "u");
/** "(2 ani 3 luni)", "(3 years 9 months)", "· 3 months", "1 yr 4 mos". */
const DURATION =
  /\s*[(·,–-]?\s*\(?\s*(?:\d+\+?\s*(?:ani|an|luni|lun[aă]|years?|yrs?|months?|mos?)(?![\p{L}])\.?\s*){1,2}\)?\s*$/iu;

export interface PeriodHit {
  /** The period as written. */
  text: string;
  index: number;
  start: string;
  /** null when ongoing. */
  end: string | null;
  ongoing: boolean;
  /** No month on either end. */
  yearOnly: boolean;
  confidence: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A two-digit year: 20yy up to this year's yy, 19yy above it ("Sep '17" → 2017, "'98" → 1998). */
const fullYear = (yy: number, now = new Date()) => (yy <= now.getFullYear() % 100 ? 2000 + yy : 1900 + yy);

/** One folded point → year and month (null when only the year is written). */
function readPoint(p: string): { y: number; m: number | null } | null {
  const year = p.match(/(?:19|20)\d{2}/);
  const short = year ? null : p.match(/['’](\d{2})$/);
  if (!year && !short) return null;
  const y = year ? Number(year[0]) : fullYear(Number(short![1]));
  const name = p.match(new RegExp(`^(${MON})`, "u"));
  if (name) return { y, m: MONTH_NUM.get(name[1]) ?? null };
  const iso = p.match(/^\d{4}[-./](\d{2})/);
  if (iso) return { y, m: Number(iso[1]) };
  const num = p.match(/^(?:(\d{1,2})[./])?(\d{1,2})[./]/);
  if (num) {
    const m = Number(num[2]);
    return m >= 1 && m <= 12 ? { y, m } : null;
  }
  return { y, m: null };
}

const ym = (p: { y: number; m: number | null }, end: boolean) => `${p.y}-${pad(p.m ?? (end ? 12 : 1))}`;

const nowYm = (now: Date) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;

/** Removes a trailing duration ("(3 years 9 months)"), which is not a date. */
export const stripDuration = (s: string) => s.replace(DURATION, "");

/**
 * Shorter forms of a period, each read into start and end months:
 * "iul–aug 2013" (months share the year after them), "vara 2011" (June–August),
 * "2014/15" (an academic year, September–June), "2012–14" (a short end year).
 */
const SHORT_FORMS: { re: RegExp; read: (m: RegExpMatchArray, now: Date) => { start: string; end: string; yearOnly: boolean } | null }[] = [
  {
    re: new RegExp(`(?<![\\p{L}])(${MON})\\.?\\s*[-–—]\\s*(${MON})\\.?\\s*,?\\s*(${YEAR})`, "u"),
    read: (m) => {
      const y = Number(m[3]);
      const [a, b] = [MONTH_NUM.get(m[1])!, MONTH_NUM.get(m[2])!];
      return b >= a ? { start: `${y}-${pad(a)}`, end: `${y}-${pad(b)}`, yearOnly: false } : null;
    },
  },
  {
    re: new RegExp(`(?<![\\p{L}])(?:vara|in vara|summer|vacanta de vara)\\s+(?:lui\\s+|of\\s+)?(${YEAR})`, "u"),
    read: (m) => ({ start: `${m[1]}-06`, end: `${m[1]}-08`, yearOnly: false }),
  },
  {
    re: new RegExp(`(?<!\\d)(${YEAR})\\s*/\\s*((?:19|20)?\\d{2})(?!\\d)`, "u"),
    read: (m) => {
      const a = Number(m[1]);
      const b = m[2].length === 2 ? Math.floor(a / 100) * 100 + Number(m[2]) : Number(m[2]);
      return b === a + 1 ? { start: `${a}-09`, end: `${b}-06`, yearOnly: false } : null;
    },
  },
  {
    re: new RegExp(`(?<!\\d)(${YEAR})\\s*[-–—]\\s*(\\d{2})(?![\\d./])`, "u"),
    read: (m) => {
      const a = Number(m[1]);
      const b = Math.floor(a / 100) * 100 + Number(m[2]);
      return b > a ? { start: `${a}-01`, end: `${b}-12`, yearOnly: true } : null;
    },
  },
];

function shortForm(line: string, folded: string, now: Date): PeriodHit | null {
  let best: PeriodHit | null = null;
  for (const { re, read } of SHORT_FORMS) {
    const m = folded.match(re);
    if (!m || m.index === undefined || (best && best.index <= m.index)) continue;
    const r = read(m, now);
    if (!r || r.start > nowYm(now) || Number(r.start.slice(0, 4)) < 1970) continue;
    best = { text: line.slice(m.index, m.index + m[0].length), index: m.index, start: r.start, end: r.end, ongoing: false, yearOnly: r.yearOnly, confidence: r.yearOnly ? 0.7 : 0.9 };
  }
  return best;
}

/** A period in a line, if there is a valid one: the first one written, in any of the forms above. */
export function findPeriod(line: string, now = new Date()): PeriodHit | null {
  const folded = fold(line);
  const long = fullPeriod(line, folded, now);
  const short = shortForm(line, folded, now);
  if (long && short) return short.index < long.index ? short : long;
  return long ?? short;
}

function fullPeriod(line: string, folded: string, now: Date): PeriodHit | null {
  const m = folded.match(PERIOD);
  if (!m || m.index === undefined) return null;
  const a = readPoint(m[1]);
  if (!a) return null;
  const ongoing = !/\d/.test(m[2]);
  const b = ongoing ? null : readPoint(m[2]);
  if (!ongoing && !b) return null;
  const start = ym(a, false);
  const end = b ? ym(b, true) : null;
  if (a.y < 1970 || start > nowYm(now)) return null;
  if (end && (end < start || b!.y > now.getFullYear() + 6)) return null;
  const yearOnly = a.m === null && (b === null || b.m === null);
  return {
    text: line.slice(m.index, m.index + m[0].length),
    index: m.index,
    start,
    end,
    ongoing,
    yearOnly,
    confidence: yearOnly ? 0.7 : 0.95,
  };
}

/** A single point at the end of a line: "Universitatea X, 2018", "Chef · Italy 2026 · 3 months". */
export function findSinglePoint(line: string, now = new Date()): PeriodHit | null {
  const body = stripDuration(line);
  const folded = fold(body);
  const m = folded.match(SINGLE_AT_END) ?? folded.match(SINGLE_AT_START);
  if (!m || m.index === undefined) return null;
  const p = readPoint(m[1]);
  if (!p || p.y < 1970 || ym(p, false) > nowYm(now)) return null;
  return {
    text: body.slice(m.index, m.index + m[0].length),
    index: m.index,
    start: ym(p, false),
    end: ym(p, true),
    ongoing: false,
    yearOnly: p.m === null,
    confidence: p.m === null ? 0.7 : 0.9,
  };
}

const ANY_POINT = new RegExp(`(${POINT})`, "u");

/** The first date anywhere in a sentence ("în 2023", "in martie 2021"), as a one-point period. */
export function findAnyPoint(line: string, now = new Date()): PeriodHit | null {
  const folded = fold(line);
  const m = folded.match(ANY_POINT);
  if (!m || m.index === undefined) return null;
  const p = readPoint(m[1]);
  if (!p || p.y < 1970 || ym(p, false) > nowYm(now)) return null;
  return {
    text: line.slice(m.index, m.index + m[0].length),
    index: m.index,
    start: ym(p, false),
    end: ym(p, true),
    ongoing: false,
    yearOnly: p.m === null,
    confidence: p.m === null ? 0.7 : 0.9,
  };
}

/** Months from a to b ("YYYY-MM"). */
export const monthsBetween = (a: string, b: string) => {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
};

export const currentYm = nowYm;

const MONTH_LABEL = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "noi", "dec"];
/** "2019-08" → "aug 2019" */
export const ymLabel = (s: string) => {
  const [y, m] = s.split("-").map(Number);
  return `${MONTH_LABEL[m - 1]} ${y}`;
};

/**
 * Blanks every date, period and duration in a line with spaces of the same
 * length, so the numbers left are counts: "2019–2021", "03/2020", "3 years",
 * "6 luni" never read as facts. Positions stay where they were.
 */
const MASKS = [
  /\b(?:\d{1,2}[./])?(?:19|20)\d{2}\b(?:\s*[-–—/]\s*(?:(?:\d{1,2}[./])?(?:19|20)\d{2}\b|prezent|present|now|azi|today))?/giu,
  /\b\d+\+?\s*(?:-\s*)?(?:ani|an|luni|lun[aă]|years?|yrs?|months?|mos?|weeks?|s[aă]pt[aă]m[aâ]ni|zile|days?)(?![\p{L}])(?:[\s-]*(?:old|established|long|vechime))?/giu,
];
export const maskDates = (s: string) => MASKS.reduce((t, re) => t.replace(re, (m) => " ".repeat(m.length)), s);
