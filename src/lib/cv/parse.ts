import type { ExperienceKind } from "@/lib/quiz/schema";
import { skillsIn } from "@/lib/skills/catalog";

/**
 * Reads a CV's text into quiz fields, without AI. CVs have no fixed format, so
 * this leans on what almost all of them share: section headings ("Experiență",
 * "Educație", "Skills") and a period on every entry ("2019 – 2022",
 * "03/2021 - prezent"). Whatever it fills in, the person checks and edits.
 */

export interface ImportedExperience {
  kind: ExperienceKind;
  role: string;
  organization: string;
  startYear: string;
  endYear: string;
  ongoing: boolean;
  description: string;
  result: string;
}

export interface CvImport {
  experiences: ImportedExperience[];
  skills: { name: string; years: string }[];
  languages: string;
  /** The CV as plain text, for the quiz's CV step. */
  text: string;
  /** What the person should know about how it was read. */
  notes: string[];
  by: "demo" | "claude";
}

type Section = "experience" | "projects" | "education" | "volunteer" | "skills" | "languages" | "other";

const SECTIONS: [Section, RegExp][] = [
  ["experience", /^(experien[țţt][ăa]( profesional[ăa]| de munc[ăa])?|(work |professional )?experience|employment( history)?|work history|istoric profesional|activitate profesional[ăa])$/],
  ["projects", /^(proiecte( personale)?|(personal |side )?projects|portofoliu|portfolio)$/],
  ["education", /^(educa[țţt]ie( [șşs]i formare)?|studii|education|formare( profesional[ăa])?|cursuri|courses|certific[ăa]ri|certifications|training)$/],
  ["volunteer", /^(voluntariat|volunteering|volunteer( experience| work)?|activit[ăa][țţt]i extra[- ]?curriculare)$/],
  ["skills", /^((technical |hard |soft |key |core )?skills|competen[țţt]e( tehnice| digitale| cheie)?|abilit[ăa][țţt]i|aptitudini|tehnologii|technologies|tools|instrumente)$/],
  ["languages", /^(limbi( str[ăa]ine| vorbite)?|languages?|cuno[șşs]tin[țţt]e lingvistice)$/],
  ["other", /^(profil|profile|summary|despre mine|about( me)?|rezumat|obiectiv|objective|interese|interests|hobby|hobbies|referin[țţt]e|references|contact|date personale|personal (details|information|data))$/],
];

const PRESENT = "prezent|present|current|curent|acum|now|azi|today|[îi]n prezent|ongoing";
// Only real month names may stand before a year: "Bucharest 2025" is a place, not a date.
const MONTHS =
  "ian(?:uarie)?|feb(?:ruarie|ruary)?|mar(?:tie|ch)?|apr(?:ilie|il)?|mai|may|iun(?:ie)?|june?|iul(?:ie)?|july?|aug(?:ust)?|sep(?:t(?:embrie|ember)?)?|oct(?:ombrie|ober)?|noi(?:embrie)?|nov(?:ember)?|dec(?:embrie|ember)?|jan(?:uary)?";
const BEFORE_YEAR = `(?:\\b(?:${MONTHS})\\.?\\s+|\\b\\d{1,2}\\s*[./]\\s*)?`;
const RANGE = new RegExp(
  `${BEFORE_YEAR}((?:19|20)\\d{2})\\s*(?:-|–|—|to|p[âa]n[ăa] (?:[îi]n|la))\\s*(?:${BEFORE_YEAR}((?:19|20)\\d{2})|(${PRESENT}))`,
  "i",
);
/** A title line that ends in one year: "Chef de Partie · Italy 2026 · 3 months", "Universitatea X, 2018". */
const YEAR_AT_END = new RegExp(`${BEFORE_YEAR}((?:19|20)\\d{2})(?:\\s*[·,(–-]\\s*\\d+\\s*(?:months?|luni|years?|ani)\\)?)?\\)?$`, "i");
const BULLET = /^[•\-–*▪●◦·○■►✓]\s*/;
const ORG_HINT = /\b(s\.?r\.?l|s\.?a\.?|ltd|llc|inc|gmbh|corp|company|compania|group|grup|universit\w*|academi\w*|liceu\w*|colegiu\w*|[șs]coal\w*|school|institut\w*|agen[țt]ia|ministerul|bank|banca)\b/i;
const RESULT_HINT = /%|\+|\b\d+\s?x\b|clien[țt]i|v[âa]nz[ăa]ri|sales|revenue|venit|cifr[ăa] de afaceri|lei|€|\$|eur|usd|utilizatori|users|comenzi|orders|covers|guests|invita[țt]i|porții|staff|team|echip|led|condus|coordon|economi|saved|reduc|cre[șs]t|grew|increase|rating/i;

const headingOf = (line: string): Section | null => {
  const t = line
    .replace(/^[#\s•\-–*▪●■►]+/, "")
    .replace(/[:\s]+$/, "")
    .toLowerCase();
  if (!t || t.length > 40) return null;
  const known = SECTIONS.find(([, re]) => re.test(t))?.[0];
  if (known) return known;
  // Any other heading in capitals ("KITCHENS RECOGNISED BY") ends the section before it.
  const raw = line.trim();
  return raw.length >= 7 && raw === raw.toUpperCase() && /\p{Lu}/u.test(raw) && !/\d/.test(raw) ? "other" : null;
};

const kindFor = (section: Section, header: string): ExperienceKind => {
  if (/volunt/i.test(header)) return "voluntariat";
  if (/freelanc|self[- ]employed|independent|\bpfa\b|contractor/i.test(header)) return "freelance";
  if (section === "projects") return "proiect";
  if (section === "education") return "curs";
  if (section === "volunteer") return "voluntariat";
  return "job";
};

const trimPunct = (s: string) => s.replace(/^[|,–—\-·:\s]+|[|,–—\-·:\s]+$/g, "").trim();

/** "Agent — Firma X", "Head Chef · Barko, Râmnicu Vâlcea", or the title over several lines → role, organization. */
function splitHeader(lines: string[]): { role: string; organization: string } {
  const clean = lines.map((l) => l.trim()).filter((l) => trimPunct(l));
  if (clean.length >= 2) {
    const org = clean.findIndex((l) => ORG_HINT.test(l));
    if (org > 0) return { role: trimPunct(clean.slice(0, org).join(" ")), organization: trimPunct(clean.slice(org).join(" ")) };
    if (org === 0 && clean.length === 2) return { role: clean[1], organization: clean[0] };
    return { role: clean[0], organization: trimPunct(clean.slice(1).join(" ")) };
  }
  const one = trimPunct(clean[0] ?? "");
  let parts = one.split(/\s+·\s+|\s+(?:—|–|-|@|at)\s+|\s*\|\s*/).map(trimPunct).filter(Boolean);
  if (parts.length < 2) parts = one.split(/,\s+/).map(trimPunct).filter(Boolean);
  if (parts.length >= 2) {
    const [a, b] = parts;
    return ORG_HINT.test(a) && !ORG_HINT.test(b) ? { role: b, organization: a } : { role: a, organization: parts.slice(1).join(" · ") };
  }
  return { role: one, organization: "" };
}

const isShort = (l: string) => l.length <= 80 && !/[.;]$/.test(l);

/**
 * PDFs break paragraphs into lines. A line continues the one above when that
 * one doesn't end a sentence and is long (a wrapped line) or this one starts
 * in lower case. Bullets always start a new paragraph.
 */
function paragraphs(lines: string[]): string[] {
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
const sentencesOf = (p: string) => p.split(/(?<=[.!?])\s+(?=[\p{Lu}\d])|;\s+/u).map((s) => s.trim()).filter(Boolean);

interface Draft {
  section: Section;
  headerLines: string[];
  needsHeader: boolean;
  start: string;
  end: string;
  ongoing: boolean;
  body: string[];
}

function finish(d: Draft): ImportedExperience | null {
  const { role, organization } = splitHeader(d.headerLines);
  if (!role) return null;
  const paras = paragraphs(d.body);
  // The result is the first sentence with a number that isn't a year; one that sounds like a result wins.
  const counted = (s: string) => /\d/.test(s.replace(/\b(19|20)\d{2}\b/g, ""));
  const sentences = paras.flatMap(sentencesOf);
  const result = (sentences.find((s) => counted(s) && RESULT_HINT.test(s)) ?? sentences.find(counted) ?? "").replace(/[.;]$/, "");
  // A bullet that is exactly the result moves out of the description, unless it is all there is.
  const rest = paras.filter((p) => p.replace(/[.;]$/, "") !== result);
  const description = (rest.length ? rest : paras).join("\n");
  const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, s.lastIndexOf(" ", n - 1))}…`);
  return {
    kind: kindFor(d.section, `${d.headerLines.join(" ")} ${description}`),
    role: cut(role, 120),
    organization: cut(organization, 120),
    startYear: d.start,
    endYear: d.ongoing ? "" : d.end,
    ongoing: d.ongoing,
    description: cut(description, 1500),
    result: cut(result, 200),
  };
}

const LEVEL = "avansat|mediu|[îi]ncep[ăa]tor|advanced|intermediate|beginner|expert|nativ|native|fluent|[abc][12]";

/** One skills line → names. "·", "•" and "|" lists are split only on those, so "Allergens, special diets" stays whole. */
const splitList = (line: string) => {
  const body = line
    .replace(/^[^:]{2,30}:\s*/, "") // "Tehnic: Python, SQL"
    .replace(new RegExp(`\\s*[-–:]\\s*(${LEVEL})\\b`, "gi"), ""); // "Python - mediu"
  const parts = /[·•|▪●]/.test(body) ? body.split(/\s*[·•|▪●]\s*/) : body.split(/\s*[,;]\s*|\s+-\s+/);
  return parts
    .map((s) => s.replace(BULLET, "").replace(/\s*[(\[].*?[)\]]\s*/g, " ").trim())
    .filter((s) => s.length >= 2 && s.length <= 50 && !/^\d+$/.test(s) && !new RegExp(`^(${LEVEL})$`, "i").test(s));
};

const hasListMark = (l: string) => /[·•|▪●,;]/.test(l);

/** A skills section: joins wrapped lines, skips group labels ("Cuisine" above a list), splits the rest. */
function readSkills(lines: string[]): string[] {
  const joined: string[] = [];
  for (const line of lines) {
    const last = joined[joined.length - 1];
    if (last !== undefined && (/[&,\-–/]$/.test(last) || /^\p{Ll}/u.test(line))) {
      joined[joined.length - 1] = last.endsWith("-") ? last + line : `${last} ${line}`;
    } else joined.push(line);
  }
  return joined.flatMap((line, i) => {
    const next = joined[i + 1];
    const isLabel = !hasListMark(line) && next !== undefined && hasListMark(next) && line.length <= 30;
    return isLabel ? [] : splitList(line);
  });
}

/** A languages section: a line with a level or a separator starts a language, others continue it. */
function readLanguages(lines: string[]): string {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(BULLET, "").trim();
    const starts = !out.length || /[·:–\-(|]/.test(line) || new RegExp(`\\b(${LEVEL})\\b`, "i").test(line);
    if (starts) out.push(line);
    else out[out.length - 1] += ` ${line}`;
  }
  return out.join(", ").slice(0, 200);
}

const yearsBetween = (e: ImportedExperience, now: number) => {
  const start = Number(e.startYear);
  if (!start) return 0;
  const end = e.ongoing ? now : Number(e.endYear) || start;
  return Math.max(0.5, end - start);
};

export function parseCvText(raw: string, now = new Date().getFullYear()): CvImport {
  const text = raw.replace(/\r/g, "").replace(/[ \t ]+/g, " ");
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  const hasHeadings = lines.some((l) => headingOf(l) && headingOf(l) !== "other");
  let section: Section = hasHeadings ? "other" : "experience";
  const entries: ImportedExperience[] = [];
  const skillLines: string[] = [];
  const languageLines: string[] = [];
  const notes: string[] = [];
  let current: Draft | null = null;
  let pending: string[] = []; // lines seen since the last entry that no entry has claimed yet
  let dateFirst = false; // some CVs put the period above the title instead of below it

  const close = () => {
    if (current) {
      // Education rarely has a description; what follows it is usually another column of the page.
      if (current.section !== "education") current.body.push(...pending);
      const done = finish(current);
      if (done) entries.push(done);
    }
    current = null;
    pending = [];
  };

  for (const line of lines) {
    const heading = headingOf(line);
    if (heading) {
      close();
      section = heading;
      continue;
    }
    if (section === "skills") {
      skillLines.push(line);
      continue;
    }
    if (section === "languages") {
      languageLines.push(line);
      continue;
    }
    if (section === "other") continue;

    const range = line.match(RANGE);
    let single: RegExpMatchArray | null = null;
    if (!range && line.length <= 110 && !/[.;]$/.test(line)) {
      const m = line.match(YEAR_AT_END);
      const before = m ? line.slice(0, m.index).trim() : "";
      // In education a year alone or "…, 2018" is an entry; elsewhere the title must look like one ("Role · Place").
      if (m && (section === "education" || (before && /\s·\s|\s[—–|]\s/.test(before)))) single = m;
    }
    const hit = range ?? single;
    if (hit) {
      const rest = trimPunct(line.replace(hit[0], "").replace(/[(]\s*$/, ""));
      // Short lines just above the date are this entry's title; the rest belongs to the entry before.
      // When the title is on the date line itself, only an organization name above it is taken.
      const max = section === "education" ? 4 : rest ? 1 : 2;
      const takes = (l: string) => isShort(l) && !BULLET.test(l) && (section === "education" || !rest || ORG_HINT.test(l));
      let header: string[] = [];
      while (!dateFirst && pending.length && header.length < max && takes(pending[pending.length - 1])) {
        header.unshift(pending.pop()!);
      }
      close();
      if (rest) header = [...header, rest];
      if (!entries.length && !header.length) dateFirst = true;
      const start = hit[1];
      current = {
        section,
        headerLines: header,
        needsHeader: header.length === 0,
        start,
        end: range?.[2] ?? start,
        ongoing: Boolean(range?.[3]),
        body: [],
      };
      continue;
    }

    if (current?.needsHeader && !BULLET.test(line) && isShort(line) && current.headerLines.length < 2 && current.body.length === 0) {
      current.headerLines.push(line);
      if (current.headerLines.length === 2) current.needsHeader = false;
      continue;
    }
    if (current) current.needsHeader = false;
    if (current && BULLET.test(line)) {
      current.body.push(...pending, line);
      pending = [];
    } else pending.push(line);
  }
  close();

  // Two-column CVs come out as every title first, then every description: they can't be matched
  // to their job without reading the layout, so they're left out rather than put in the wrong place.
  const work = entries.filter((e) => e.kind !== "curs");
  const bare = work.filter((e) => !e.description).length;
  if (work.length >= 3 && bare >= work.length - 2) {
    const lump = work.find((e) => e.description.length > 500);
    if (lump) {
      lump.description = "";
      lump.result = "";
      notes.push("CV-ul pare așezat pe două coloane, așa că descrierile n-au putut fi legate de joburi. Completează „Ce ai făcut efectiv” de mână.");
    }
  }

  // Skills: only what the CV lists. Skills used but not listed are the analysis's job
  // (it infers them from the experiences), not something to declare on the person's behalf.
  const seen = new Set<string>();
  const skills: CvImport["skills"] = [];
  const yearsFor = (pattern: RegExp) => {
    const total = entries
      .filter((e) => e.kind !== "curs" && pattern.test(`${e.role} ${e.description} ${e.result}`))
      .reduce((sum, e) => sum + yearsBetween(e, now), 0);
    return total ? String(Math.min(40, Math.round(total * 2) / 2)) : "";
  };
  for (const name of readSkills(skillLines)) {
    const key = name.toLowerCase();
    if (seen.has(key) || skills.length >= 25) continue;
    seen.add(key);
    const known = skillsIn(name)[0];
    skills.push({ name, years: known ? yearsFor(known.pattern) : "" });
  }

  return {
    experiences: entries.slice(0, 15),
    skills,
    languages: readLanguages(languageLines),
    text: text.trim(),
    notes,
    by: "demo",
  };
}

const numbersIn = (s: string) => s.match(/\d+(?:[.,]\d+)?/g) ?? [];

/**
 * "AI judges, code decides": whoever read the CV, a result is kept only if
 * every number in it is in the CV, and a year only if it is a real year.
 */
export function checkImport(data: CvImport, sourceText: string, now = new Date().getFullYear()): CvImport {
  const source = new Set(numbersIn(sourceText).map((n) => n.replace(",", ".")));
  const okNumbers = (s: string) => !sourceText.trim() || numbersIn(s).every((n) => source.has(n.replace(",", ".")));
  const okYear = (y: string) => (/^\d{4}$/.test(y) && Number(y) >= 1950 && Number(y) <= now ? y : "");
  const experiences = data.experiences
    .filter((e) => e.role.trim())
    .map((e) => ({
      ...e,
      startYear: okYear(e.startYear),
      endYear: e.ongoing ? "" : okYear(e.endYear),
      result: okNumbers(e.result) ? e.result : "",
    }));
  const dropped = data.experiences.filter((e) => e.role.trim() && e.result && !okNumbers(e.result)).length;
  const notes = dropped
    ? [...data.notes, `Am scos ${dropped === 1 ? "un rezultat" : `${dropped} rezultate`} cu cifre care nu apar în CV.`]
    : data.notes;
  return { ...data, experiences, notes };
}
