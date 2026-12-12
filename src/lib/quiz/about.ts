import { z } from "zod";
import FX from "@/data/fx.json";
import { PlaceSchema, type Place } from "@/lib/geo/types";

/**
 * Quiz step "Despre tine": every answer is picked, never typed, so job
 * matching and alerts can filter on it. Answers saved before this shape
 * (free-text location, languages and salary) are converted on read.
 */

export const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2", "nativ"] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];

export const WORK_MODES = ["birou", "hibrid", "remote", "sezonier", "contract"] as const;
export type WorkMode = (typeof WORK_MODES)[number];
export const WORK_MODE_LABELS: Record<WorkMode, string> = {
  birou: "La sediu",
  hibrid: "Hibrid",
  remote: "Remote",
  sezonier: "Sezonier",
  contract: "Contract pe proiect",
};

export const EMPLOYMENT_TYPES = ["full-time", "part-time", "freelance", "evenimente"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export const EMPLOYMENT_LABELS: Record<EmploymentType, string> = {
  "full-time": "Normă întreagă",
  "part-time": "Part-time",
  freelance: "Freelance",
  evenimente: "Evenimente",
};

export const AVAILABILITY = ["acum", "1-luna", "3-luni"] as const;
export type Availability = (typeof AVAILABILITY)[number];
export const AVAILABILITY_LABELS: Record<Availability, string> = {
  acum: "Acum",
  "1-luna": "În cel mult o lună",
  "3-luni": "În cel mult 3 luni",
};

/** Enrolled as a student now: "Working Student" and internship ads ask for it. */
export const STUDENT_STATUS = ["nu", "zi", "distanta"] as const;
export type StudentStatus = (typeof STUDENT_STATUS)[number];
export const STUDENT_LABELS: Record<StudentStatus, string> = { nu: "Nu", zi: "Da, la zi", distanta: "Da, la distanță / part-time" };

export const CURRENCIES = ["RON", "EUR", "USD", "GBP"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const SALARY_PERIODS = ["luna", "ora"] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

/**
 * Approximate value of one unit in EUR, set by hand in src/data/fx.json. Used
 * to compare and convert salaries, never shown as a rate.
 */
export const EUR_PER: Record<Currency, number> = FX.eurPer;
export const HOURS_PER_MONTH = 168;

/** Slider bounds per currency and period: max and step. */
export const SALARY_RANGE: Record<SalaryPeriod, Record<Currency, [max: number, step: number]>> = {
  luna: { RON: [30000, 250], EUR: [8000, 50], USD: [9000, 50], GBP: [7000, 50] },
  ora: { RON: [200, 1], EUR: [60, 0.5], USD: [70, 0.5], GBP: [50, 0.5] },
};

export const SalarySchema = z.object({
  /** 0 = no minimum. */
  amount: z.number().min(0).max(1_000_000),
  currency: z.enum(CURRENCIES),
  period: z.enum(SALARY_PERIODS),
});
export type Salary = z.infer<typeof SalarySchema>;
export const NO_SALARY: Salary = { amount: 0, currency: "EUR", period: "luna" };

/** A salary as EUR per month, for comparisons. */
export const monthlyEur = (s: Salary) => s.amount * EUR_PER[s.currency] * (s.period === "ora" ? HOURS_PER_MONTH : 1);

export const LanguageSchema = z.object({
  /** ISO 639-1. */
  code: z.string().min(2).max(3),
  level: z.enum(CEFR_LEVELS),
});
export type SpokenLanguage = z.infer<typeof LanguageSchema>;

export const AboutShape = z.object({
  /** Picked from the list; at least one is required when the quiz is sent. */
  locations: z.array(PlaceSchema).max(12).default([]),
  /** Willing to move for the job. */
  relocate: z.boolean().default(false),
  /** Only with `relocate`: the job must come with housing. */
  needsAccommodation: z.boolean().default(false),
  languages: z.array(LanguageSchema).max(15).default([]),
  /** Empty = any. */
  workModes: z.array(z.enum(WORK_MODES)).default([]),
  /** Empty = any. */
  employmentTypes: z.array(z.enum(EMPLOYMENT_TYPES)).default([]),
  minSalary: SalarySchema.default(NO_SALARY),
  availability: z.enum(AVAILABILITY).default("acum"),
  /** Unset in older answers: "Working Student" ads then ask before tailoring. */
  studentStatus: z.enum(STUDENT_STATUS).optional(),
  /** The free-text location of an older answer. Only a fallback for picking job sources. */
  legacyLocation: z.string().optional(),
});
export type About = z.infer<typeof AboutShape>;

// Languages ---------------------------------------------------------------

/** Code, Romanian name, and the other names a CV may use (folded). */
export const LANGUAGES: [code: string, name: string, aliases: string[]][] = [
  ["ro", "Română", ["romana", "romanian", "roumain", "rumano", "rumeno", "moldoveneasca"]],
  ["en", "Engleză", ["engleza", "english", "anglais", "ingles", "inglese"]],
  ["fr", "Franceză", ["franceza", "french", "francais", "frances", "francese"]],
  ["de", "Germană", ["germana", "german", "deutsch", "allemand", "aleman", "tedesco"]],
  ["it", "Italiană", ["italiana", "italian", "italiano", "italien"]],
  ["es", "Spaniolă", ["spaniola", "spanish", "espanol", "castellano", "espagnol", "spagnolo"]],
  ["pt", "Portugheză", ["portugheza", "portuguese", "portugues"]],
  ["ru", "Rusă", ["rusa", "russian", "russe", "ruso", "russo", "русский", "русскии", "russisch"]],
  ["uk", "Ucraineană", ["ucraineana", "ukrainian", "українська", "украинский"]],
  ["hu", "Maghiară", ["maghiara", "hungarian", "magyar", "ungara"]],
  ["bg", "Bulgară", ["bulgara", "bulgarian", "български"]],
  ["sr", "Sârbă", ["sarba", "serbian", "српски", "srpski"]],
  ["hr", "Croată", ["croata", "croatian"]],
  ["pl", "Poloneză", ["poloneza", "polish", "polski"]],
  ["cs", "Cehă", ["ceha", "czech"]],
  ["sk", "Slovacă", ["slovaca", "slovak"]],
  ["sl", "Slovenă", ["slovena", "slovenian", "slovene"]],
  ["nl", "Olandeză", ["olandeza", "dutch", "nederlands", "neerlandeza"]],
  ["sv", "Suedeză", ["suedeza", "swedish", "svenska"]],
  ["no", "Norvegiană", ["norvegiana", "norwegian", "norsk"]],
  ["da", "Daneză", ["daneza", "danish", "dansk"]],
  ["fi", "Finlandeză", ["finlandeza", "finnish", "suomi"]],
  ["el", "Greacă", ["greaca", "greek", "ελληνικά", "ελληνικα"]],
  ["tr", "Turcă", ["turca", "turkish", "turkce"]],
  ["ar", "Arabă", ["araba", "arabic"]],
  ["he", "Ebraică", ["ebraica", "hebrew"]],
  ["zh", "Chineză", ["chineza", "chinese", "mandarin"]],
  ["ja", "Japoneză", ["japoneza", "japanese"]],
  ["ko", "Coreeană", ["coreeana", "korean"]],
  ["hi", "Hindi", ["hindi"]],
  ["lt", "Lituaniană", ["lituaniana", "lithuanian"]],
  ["lv", "Letonă", ["letona", "latvian"]],
  ["et", "Estonă", ["estona", "estonian"]],
  ["sq", "Albaneză", ["albaneza", "albanian"]],
  ["mk", "Macedoneană", ["macedoneana", "macedonian"]],
  ["ka", "Georgiană", ["georgiana", "georgian"]],
  ["hy", "Armeană", ["armeana", "armenian"]],
  ["az", "Azeră", ["azera", "azerbaijani"]],
  ["sgn", "Limbaj mimico-gestual", ["limbaj mimico-gestual", "sign language", "limbajul semnelor"]],
];

export const languageName = (code: string) => LANGUAGES.find(([c]) => c === code)?.[1] ?? code;

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Words for a level, highest first, folded. Explicit CEFR codes win over them. */
const LEVEL_WORDS: [CefrLevel, RegExp][] = [
  ["nativ", /\b(?:nativ[ae]?|native|matern[aă]?|mother[- ]tongue|first language|limba materna|bilingual)\b/],
  ["C2", /\b(?:proficient|expert|perfect)\b/],
  ["C1", /\b(?:fluent|fluenta|avansat|advanced|excelent|excellent|very good|foarte bine|full professional)\b/],
  ["B2", /\b(?:upper[- ]intermediate|good|bine|professional working)\b/],
  ["B1", /\b(?:intermediate|intermediar|mediu|conversational|conversatie)\b/],
  ["A2", /\b(?:basic|elementary|elementar|beginner|incepator|de baza|notiuni|limited)\b/],
];

/**
 * Languages and levels in free text, as CVs and older answers write them:
 * "Romanian · Native, English · Fluent, Italian · A2", "engleză (B2)". The
 * level is the first one after the language, before the next language.
 */
export function parseLanguages(text: string): SpokenLanguage[] {
  const t = fold(text);
  const found: { code: string; at: number; end: number }[] = [];
  for (const [code, , aliases] of LANGUAGES) {
    for (const a of aliases) {
      const m = new RegExp(`(?:^|[^a-z])(${a.replace(/[-]/g, "[- ]")})(?![a-z])`).exec(t);
      if (m) {
        found.push({ code, at: m.index, end: m.index + m[0].length });
        break;
      }
    }
  }
  found.sort((a, b) => a.at - b.at);
  return found.map((f, i) => {
    const rest = t.slice(f.end, found[i + 1]?.at ?? t.length);
    const cefr = rest.match(/\b([abc][12])\b/);
    const word = LEVEL_WORDS.find(([, re]) => re.test(rest));
    const level: CefrLevel = cefr ? (cefr[1].toUpperCase() as CefrLevel) : (word?.[0] ?? "B1");
    return { code: f.code, level };
  });
}

// Salaries ----------------------------------------------------------------

const CURRENCY_WORDS: [Currency, RegExp][] = [
  ["EUR", /€|\beur\b|\beuro?s?\b/i],
  ["GBP", /£|\bgbp\b|\bpounds?\b|\blire sterline\b/i],
  ["USD", /\$|\busd\b|\bdollars?\b|\bdolari\b/i],
  ["RON", /\blei\b|\bron\b|\bleu\b/i],
];

/**
 * A salary as written ("1.800 € net", "25 lei/oră", "£30k a year", "3000-4000 RON").
 * `pick` chooses the low or the high end of a range. Yearly sums become monthly.
 */
export function parseSalary(text: string, pick: "low" | "high" = "low", fallback: Currency | null = null): Salary | null {
  const numbers = [...text.matchAll(/(\d{1,3}(?:[.,\s]\d{3})+|\d+(?:[.,]\d+)?)\s*(k\b)?/gi)].map((m) => {
    const raw = m[1];
    // "1.800" and "1,800" are thousands; "12,5" and "12.50" are decimals.
    const n = /^\d{1,3}([.,\s]\d{3})+$/.test(raw) ? Number(raw.replace(/[.,\s]/g, "")) : Number(raw.replace(",", "."));
    return m[2] ? n * 1000 : n;
  }).filter((n) => n > 0);
  if (!numbers.length) return null;
  const currency = CURRENCY_WORDS.find(([, re]) => re.test(text))?.[0] ?? fallback;
  if (!currency) return null;
  // Not \b after "ă": JavaScript doesn't count it as a letter.
  const hourly = /\/\s*(?:h|or[aă]|hr|hour)(?![a-z])|\bpe or[aă](?![a-z])|\bper hour\b|\bhourly\b/i.test(text);
  const yearly = /\b(?:year|yearly|annual|annum|pe an|anual|\/an)\b|\bp\.?a\.?\b/i.test(text);
  let amount = pick === "low" ? Math.min(...numbers) : Math.max(...numbers);
  if (yearly && !hourly) amount = Math.round(amount / 12);
  return { amount, currency, period: hourly ? "ora" : "luna" };
}

// Older answers -----------------------------------------------------------

const OLD_WORK_MODE: Record<string, WorkMode[]> = { remote: ["remote"], hibrid: ["hibrid"], birou: ["birou"], oricare: [] };

/** Converts an answer saved before this shape; a current one passes through. */
export function migrateAbout(raw: unknown, oldGoals?: { minSalary?: unknown }): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const a = raw as Record<string, unknown>;
  if (Array.isArray(a.locations)) return a;
  const location = typeof a.location === "string" ? a.location.trim() : "";
  const languages = typeof a.languages === "string" ? parseLanguages(a.languages) : [];
  const salaryText = typeof oldGoals?.minSalary === "string" ? oldGoals.minSalary : "";
  const remote = /remote/i.test(location) || a.workMode === "remote";
  return {
    locations: remote ? [{ name: "Remote", countryCode: "", lat: null, lng: null, type: "remote" } satisfies Place] : [],
    relocate: false,
    needsAccommodation: false,
    languages,
    workModes: OLD_WORK_MODE[String(a.workMode)] ?? [],
    employmentTypes: [],
    minSalary: parseSalary(salaryText) ?? NO_SALARY,
    availability: "acum",
    ...(location ? { legacyLocation: location } : {}),
  };
}

/** The "Despre tine" answers of a saved profile, whatever version saved them. */
export const readAbout = (quiz: { about: unknown; goals?: unknown }): About =>
  AboutShape.parse(migrateAbout(quiz.about, quiz.goals as { minSalary?: unknown }));
