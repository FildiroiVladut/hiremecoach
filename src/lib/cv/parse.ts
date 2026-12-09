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
  by: "demo" | "claude";
}

type Section = "experience" | "projects" | "education" | "volunteer" | "skills" | "languages" | "other";

const SECTIONS: [Section, RegExp][] = [
  ["experience", /^(experien[țţt][ăa]( profesional[ăa]| de munc[ăa])?|(work |professional )?experience|employment( history)?|work history|istoric profesional|activitate profesional[ăa])$/],
  ["projects", /^(proiecte( personale)?|(personal |side )?projects|portofoliu|portfolio)$/],
  ["education", /^(educa[țţt]ie( [șşs]i formare)?|studii|education|formare( profesional[ăa])?|cursuri|courses|certific[ăa]ri|certifications|training)$/],
  ["volunteer", /^(voluntariat|volunteering|volunteer( experience| work)?|activit[ăa][țţt]i extra[- ]?curriculare)$/],
  ["skills", /^((technical |hard |soft |key )?skills|competen[țţt]e( tehnice| digitale| cheie)?|abilit[ăa][țţt]i|aptitudini|tehnologii|technologies|tools|instrumente)$/],
  ["languages", /^(limbi( str[ăa]ine| vorbite)?|languages?|cuno[șşs]tin[țţt]e lingvistice)$/],
  ["other", /^(profil|profile|summary|despre mine|about( me)?|rezumat|obiectiv|objective|interese|interests|hobby|hobbies|referin[țţt]e|references|contact|date personale|personal (details|information|data))$/],
];

const PRESENT = "prezent|present|current|curent|acum|now|azi|today|[îi]n prezent|ongoing";
const BEFORE_YEAR = "(?:[A-Za-zăâîșşțţĂÂÎȘŞȚŢ]{3,10}\\.?\\s+|\\d{1,2}\\s*[./]\\s*)?";
const RANGE = new RegExp(
  `${BEFORE_YEAR}((?:19|20)\\d{2})\\s*(?:-|–|—|to|p[âa]n[ăa] (?:[îi]n|la))\\s*(?:${BEFORE_YEAR}((?:19|20)\\d{2})|(${PRESENT}))`,
  "i",
);
const LONE_YEAR = /^\(?(?:[A-Za-zăâîșțĂÂÎȘȚ]{3,10}\.?\s+)?((?:19|20)\d{2})\)?$/;
const BULLET = /^[•\-–*▪●◦·○■►✓]\s*/;
const ORG_HINT = /\b(s\.?r\.?l|s\.?a\.?|ltd|llc|inc|gmbh|corp|company|compania|group|grup|universit|academi|liceu|colegiu|[șs]coal|school|institut|agen[țt]ia|ministerul|bank|banca)\b/i;
const RESULT_HINT = /%|\+\s?\d|\b\d+\s?x\b|clien[țt]i|v[âa]nz[ăa]ri|sales|revenue|venit|cifr[ăa] de afaceri|lei|€|\$|eur|usd|utilizatori|users|comenzi|orders|proiecte livrate|economi|saved|reduc|cre[șs]t|grew|increase/i;

const headingOf = (line: string): Section | null => {
  const t = line
    .replace(/^[#\s•\-–*▪●■►]+/, "")
    .replace(/[:\s]+$/, "")
    .toLowerCase();
  if (!t || t.length > 40) return null;
  return SECTIONS.find(([, re]) => re.test(t))?.[0] ?? null;
};

const kindFor = (section: Section, header: string): ExperienceKind => {
  if (/volunt/i.test(header)) return "voluntariat";
  if (/freelanc|self[- ]employed|independent|\bpfa\b|contractor/i.test(header)) return "freelance";
  if (section === "projects") return "proiect";
  if (section === "education") return "curs";
  if (section === "volunteer") return "voluntariat";
  return "job";
};

/** "Agent vânzări — Firma X", "Agent vânzări at Firma X", "Agent vânzări, Firma X" → role, organization. */
function splitHeader(lines: string[]): { role: string; organization: string } {
  const clean = lines.map((l) => l.replace(/[|,–—\-·:\s]+$/, "").replace(/^[|,–—\-·:\s]+/, "").trim()).filter(Boolean);
  if (clean.length >= 2) {
    const [a, b] = clean;
    return ORG_HINT.test(a) && !ORG_HINT.test(b) ? { role: b, organization: a } : { role: a, organization: b };
  }
  const one = clean[0] ?? "";
  const parts = one.split(/\s+(?:—|–|-|\||@|at|la)\s+|\s*\|\s*|,\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const [a, b] = parts;
    return ORG_HINT.test(a) && !ORG_HINT.test(b) ? { role: b, organization: a } : { role: a, organization: parts.slice(1).join(", ") };
  }
  return { role: one, organization: "" };
}

const isShort = (l: string) => l.length <= 80 && !/[.;]$/.test(l);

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
  const body = d.body.map((l) => l.replace(BULLET, "").trim()).filter(Boolean);
  // A result is a line with a number that isn't a year; lines that also sound like a result win.
  const counted = (l: string) => /\d/.test(l.replace(/\b(19|20)\d{2}\b/g, ""));
  const hinted = body.findIndex((l) => counted(l) && RESULT_HINT.test(l));
  const resultIdx = hinted >= 0 ? hinted : body.findIndex(counted);
  const result = resultIdx >= 0 ? body[resultIdx] : "";
  const description = body.filter((_, i) => i !== resultIdx).join("\n");
  return {
    kind: kindFor(d.section, `${d.headerLines.join(" ")} ${description}`),
    role: role.slice(0, 120),
    organization: organization.slice(0, 120),
    startYear: d.start,
    endYear: d.ongoing ? "" : d.end,
    ongoing: d.ongoing,
    description: description.slice(0, 1500),
    result: result.slice(0, 200),
  };
}

const LEVEL = "avansat|mediu|[îi]ncep[ăa]tor|advanced|intermediate|beginner|expert|nativ|native|[abc][12]";
const splitList = (line: string) =>
  line
    .replace(/^[^:]{2,30}:\s*/, "") // "Tehnic: Python, SQL"
    .replace(new RegExp(`\\s*[-–:]\\s*(${LEVEL})\\b`, "gi"), "") // "Python - mediu"
    .split(/\s*[,;•·|▪●]\s*|\s+-\s+/)
    .map((s) => s.replace(BULLET, "").replace(/\s*[(\[].*?[)\]]\s*/g, "").replace(/\s*[-–:]\s*(avansat|mediu|[îi]ncep[ăa]tor|advanced|intermediate|beginner|expert|nativ|native|[abc][12]).*$/i, "").trim())
    .filter((s) => s.length >= 2 && s.length <= 40 && !/^\d+$/.test(s) && !new RegExp(`^(${LEVEL})$`, "i").test(s));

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
  const skillNames: string[] = [];
  const languages: string[] = [];
  let current: Draft | null = null;
  let pending: string[] = []; // lines seen since the last entry that no entry has claimed yet
  let dateFirst = false; // some CVs put the period above the title instead of below it

  const close = () => {
    if (current) {
      current.body.push(...pending);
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
      skillNames.push(...splitList(line));
      continue;
    }
    if (section === "languages") {
      languages.push(line.replace(BULLET, ""));
      continue;
    }
    if (section === "other") continue;

    const range = line.match(RANGE);
    const lone = !range && section === "education" ? line.match(LONE_YEAR) : null;
    if (range || lone) {
      const rest = line.replace(range ? range[0] : lone![0], "").replace(/^[\s|,–—\-·:()]+|[\s|,–—\-·:()]+$/g, "");
      // Short lines just above the date are this entry's title; the rest belongs to the entry before.
      // When the title is on the date line itself, only an organization name above it is taken.
      let header: string[] = [];
      const takes = (l: string) => isShort(l) && !BULLET.test(l) && (!rest || ORG_HINT.test(l));
      while (!dateFirst && pending.length && header.length < (rest ? 1 : 2) && takes(pending[pending.length - 1])) {
        header.unshift(pending.pop()!);
      }
      close();
      if (rest) header = [...header, rest].slice(-2);
      if (!entries.length && !header.length && !rest) dateFirst = true;
      const start = range ? range[1] : lone![1];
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

  // Skills: only what the CV lists. Skills used but not listed are the analysis's job
  // (it infers them from the experiences), not something to declare on the person's behalf.
  const seen = new Set<string>();
  const skills: CvImport["skills"] = [];
  const add = (name: string, years: string) => {
    const key = name.toLowerCase();
    if (seen.has(key) || skills.length >= 25) return;
    seen.add(key);
    skills.push({ name, years });
  };
  const yearsFor = (pattern: RegExp) => {
    const total = entries
      .filter((e) => e.kind !== "curs" && pattern.test(`${e.role} ${e.description} ${e.result}`))
      .reduce((sum, e) => sum + yearsBetween(e, now), 0);
    return total ? String(Math.min(40, Math.round(total * 2) / 2)) : "";
  };
  for (const name of skillNames) {
    const known = skillsIn(name)[0];
    add(name, known ? yearsFor(known.pattern) : "");
  }

  return { experiences: entries.slice(0, 15), skills, languages: languages.join(", ").slice(0, 200), text: text.trim(), by: "demo" };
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
  return {
    ...data,
    experiences: data.experiences
      .filter((e) => e.role.trim())
      .map((e) => ({
        ...e,
        startYear: okYear(e.startYear),
        endYear: e.ongoing ? "" : okYear(e.endYear),
        result: okNumbers(e.result) ? e.result : "",
      })),
  };
}
