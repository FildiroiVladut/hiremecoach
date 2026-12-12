import { fold } from "@/lib/cv/rules/text";
import { normSalary, type SalaryNorm } from "./salary";
import { jaroWinkler } from "@/lib/cv/merge";
import PLACES from "@/lib/cv/rules/dictionaries/places.json";
import SYNONYMS from "@/lib/cv/dictionaries/title-synonyms.json";
import { packForIsco, type Pack } from "./pack";
import type { Esco, EscoOccupation } from "./esco";

/**
 * Reading a job ad with local rules: one ESCO occupation, a weighted list of
 * skills and a few hard facts. Pure: no network, no AI. Skills come only from
 * dictionaries (ESCO labels, pack aliases), never from n-grams of the ad.
 */

export type Seniority = "intern" | "junior" | "mid" | "senior" | "lead";
export type ReqKind = "must" | "nice" | "inferred";

export interface Req {
  skillId: string;
  label: string;
  weight: number;
  kind: ReqKind;
  quote?: string;
  /** The words the ad used for it, as written ("paste proaspete" for fresh pasta). */
  term?: string;
}

export interface Occupation {
  escoId: string;
  label: string;
  isco4: string;
  confidence: number;
}

export interface ParsedJob {
  occupation: Occupation | null;
  /** The best three when the occupation is unsure (confidence under 0.6): the person picks one. */
  alternatives: Occupation[];
  packId: string;
  seniority: Seniority | null;
  minYears: number | null;
  languages: { lang: string; level?: string; must: boolean }[];
  place: { city?: string; country?: string; remote: "yes" | "hybrid" | "no" | null };
  salary?: { min?: number; max?: number; currency: string; period: "month" | "year" | "hour"; net?: boolean };
  /** D3: the salary as EUR net per month (RO brut converted, RO unstated taken as net). Missing on jobs parsed before D3. */
  salaryNorm?: SalaryNorm;
  certificates: string[];
  reqs: Req[];
}

export interface RawJob {
  title: string;
  text: string;
  location?: string;
  /** A source's own salary field (Jooble's `salary`): read before the text. */
  salaryText?: string;
}

export interface ParseOptions {
  /** Titles the person already placed: folded title → ESCO occupation id (localStorage hmc.jobs.learned). */
  learned?: Record<string, string>;
}

// ---------- normalising ----------

const norm = (s: string) =>
  fold(s)
    .replace(/[‐-―-]+/g, " ")
    .replace(/[^\p{L}\d+#./&\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const GENDER = /\(\s*[mfwdxh](?:\s*\/\s*(?:[mfwdxh]|div))+\s*\)|\b[mfwdxh]\s*\/\s*[mfwdxh](?:\s*\/\s*(?:[mfwdxh]|div))?\b/gi;

const GENERIC_SENIORITY: Record<Seniority, string[]> = {
  intern: ["intern", "internship", "stagiar", "stagiu", "practica", "trainee"],
  junior: ["junior", "jr", "entry level", "debutant", "incepator", "graduate"],
  mid: ["mid", "medior", "mid level", "intermediate"],
  senior: ["senior", "sr", "experimentat", "staff", "principal"],
  lead: ["lead", "head of", "team lead", "tech lead", "sef", "coordonator", "director"],
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phrase = (p: string) => new RegExp(`(?:^|[^\\p{L}\\d])${escape(p)}(?=$|[^\\p{L}\\d+#])`, "u");

// ---------- occupation ----------

/** "Senior Software Engineer (m/f/d)" → "software engineer". */
export function bareTitle(title: string, pack?: Pack): string {
  let t = ` ${norm(title.replace(GENDER, " "))} `;
  const words = [...Object.values(GENERIC_SENIORITY).flat(), ...(pack ? Object.values(pack.seniority).flat().map(norm) : [])]
    // Words that are a title on their own stay: "head chef", "sous chef", "manager".
    .filter((w) => !/chef|manager|director|sef|coordonator/.test(w) || w === "head of");
  for (const w of words.sort((a, b) => b.length - a.length)) t = t.replace(new RegExp(` ${escape(w)}(?= )`, "g"), " ");
  return t.replace(/\s+/g, " ").trim();
}

const SYNONYM_HEAD = new Map<string, string>();
for (const g of SYNONYMS as string[][]) for (const t of g) if (!SYNONYM_HEAD.has(norm(t))) SYNONYM_HEAD.set(norm(t), norm(g[0]));

/** The ESCO occupation a title names; with confidence under 0.6, `best` is only the first of the alternatives. */
export function occupationOf(title: string, packs: readonly Pack[], esco: Esco, opts: ParseOptions = {}): { best: Occupation | null; alternatives: Occupation[] } {
  const bare = bareTitle(title);
  const out = (o: EscoOccupation, confidence: number): Occupation => ({ escoId: o.id, label: o.labels[0], isco4: o.isco4, confidence: Math.round(confidence * 100) / 100 });
  const learned = opts.learned?.[bare] ?? opts.learned?.[norm(title)];
  if (learned && esco.occupations.has(learned)) return { best: out(esco.occupations.get(learned)!, 1), alternatives: [] };

  const aliases = new Map<string, string>();
  for (const p of packs) for (const [k, v] of Object.entries(p.titleAliases)) aliases.set(norm(k), norm(v));
  const toLabel = (t: string) => aliases.get(t) ?? SYNONYM_HEAD.get(t) ?? t;

  // Exact: the bare title, an alias, a synonym group, or the title minus a trailing qualifier ("bucatar sef restaurant italian").
  const words = bare.split(" ");
  for (let n = words.length; n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const part = words.slice(i, i + n).join(" ");
      // A pack alias says what the title means in that field; it goes before ESCO's own reading of the same words.
      for (const cand of [aliases.get(part), SYNONYM_HEAD.get(part) && (aliases.get(SYNONYM_HEAD.get(part)!) ?? SYNONYM_HEAD.get(part)), part]) {
        const o = cand && esco.occupationByLabel.get(cand);
        if (o) return { best: out(o, n === words.length ? 1 : 0.6 + 0.35 * (n / words.length)), alternatives: [] };
      }
    }
  }
  // Fuzzy: Jaro-Winkler over every ESCO label.
  const scored: { o: EscoOccupation; s: number }[] = [];
  const target = toLabel(bare);
  for (const [label, o] of esco.occupationByLabel) {
    if (Math.abs(label.length - target.length) > 8) continue;
    const s = jaroWinkler(label, target);
    if (s >= 0.8) scored.push({ o, s });
  }
  scored.sort((a, b) => b.s - a.s);
  const seen = new Set<string>();
  const top = scored.filter(({ o }) => !seen.has(o.id) && seen.add(o.id)).slice(0, 3);
  if (top.length && top[0].s >= 0.9) return { best: out(top[0].o, top[0].s), alternatives: [] };
  const alternatives = top.map(({ o, s }) => out(o, s * 0.6));
  return { best: alternatives[0] ?? null, alternatives };
}

// ---------- sections ----------

type Section = "must" | "nice" | "none" | "skip";
const MUST_HEADS = ["requirements", "cerinte", "must have", "must haves", "ce asteptam", "ce asteptam de la tine", "profilul candidatului", "profil candidat", "qualifications", "what you need", "what we are looking for", "what we're looking for", "you have", "your profile", "cerinte obligatorii", "conditii", "required skills"];
const NICE_HEADS = ["nice to have", "constituie avantaj", "constituie un avantaj", "bonus", "bonus points", "preferred", "plus", "un plus", "avantaje", "preferred qualifications", "it would be great if"];
const SKIP_HEADS = ["what we offer", "oferim", "ce oferim", "beneficii", "benefits", "perks", "about us", "despre noi", "pachet salarial", "salary", "salariu"];
const OTHER_HEADS = ["responsibilities", "responsabilitati", "what you'll do", "what you will do", "descriere", "description", "the role", "rolul", "despre rol", "activitati", "sarcini"];
const MUST_CUE = /\b(?:required|requirement|obligatoriu|obligatorie|obligatorii|minim|minimum|must|experience with|experienta cu|experienta in|at least|cel putin|necesar|necesara)\b/;

function headingOf(line: string, pack: Pack): Section | null {
  const l = norm(line).replace(/[:.]+$/, "").trim();
  if (!l || l.split(" ").length > 6) return null;
  const is = (list: string[]) => list.some((h) => l === h || l.startsWith(`${h} `));
  if (is(SKIP_HEADS)) return "skip";
  if (is(NICE_HEADS)) return "nice";
  if (is([...MUST_HEADS, ...(pack.mustHaveCues ?? []).map(norm)])) return "must";
  if (is(OTHER_HEADS) || /:\s*$/.test(line.trim())) return "none";
  return null;
}

/** The ad's lines with their section; a "Heading: text" line opens the section and keeps its text. */
function linesOf(text: string, pack: Pack): { line: string; section: Section }[] {
  const out: { line: string; section: Section }[] = [];
  let section: Section = "none";
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const inline = line.match(/^([^:]{3,40}):\s*(.+)$/);
    const head = headingOf(inline ? inline[1] : line, pack);
    if (head) {
      section = head;
      if (inline) out.push({ line: inline[2], section });
      continue;
    }
    out.push({ line, section });
  }
  return out;
}

const kindIn = (section: Section, line: string): "must" | "nice" => (section === "must" ? "must" : section === "nice" ? "nice" : MUST_CUE.test(norm(line)) ? "must" : "nice");

// ---------- skills ----------

/** Where a folded key sits in the raw line: folding keeps Romanian letters one character each. */
function termIn(line: string, key: string): { term?: string } {
  const at = fold(line).indexOf(norm(key));
  return at >= 0 ? { term: line.slice(at, at + norm(key).length) } : {};
}

/** Short aliases ("R", "Go", "JS") are only read as written in a stack: upper case, or Go next to a comma or slash. */
function shortHit(key: string, line: string): boolean {
  if (key === "go") return /(?:^|[,/(]\s*)Go(?=\s*(?:[,/)]|$|lang))/.test(line) || /\bGolang\b/i.test(line);
  return new RegExp(`(?:^|[^\\p{L}\\d])${escape(key.toUpperCase())}(?=$|[^\\p{L}\\d])`, "u").test(line);
}

function skillsIn(lines: { line: string; section: Section }[], pack: Pack, aliasPacks: readonly Pack[], esco: Esco): Req[] {
  const aliases = new Map<string, string>();
  for (const p of aliasPacks) for (const [k, v] of Object.entries(p.skillAliases)) if (!aliases.has(k)) aliases.set(k, v);
  const aliasList = [...aliases.entries()].sort((a, b) => b[0].length - a[0].length);
  const found = new Map<string, Req>();
  const add = (label: string, kind: "must" | "nice", quote: string, key?: string) => {
    const esc = esco.skillByLabel.get(norm(label));
    const skillId = esc ? esc.id : `alias:${norm(label)}`;
    const boost = pack.weightBoost?.[label] ?? 1;
    const weight = Math.round((kind === "must" ? 3 : 1) * boost * 10) / 10;
    const had = found.get(skillId);
    // A skill both required and "nice" is required.
    if (!had || (had.kind === "nice" && kind === "must")) found.set(skillId, { skillId, label, weight, kind, quote: quote.slice(0, 160), ...termIn(quote, key ?? label) });
  };
  for (const { line, section } of lines) {
    if (section === "skip") continue;
    const kind = kindIn(section, line);
    let text = ` ${norm(line)} `;
    for (const [key, label] of aliasList) {
      const k = norm(key);
      if (!k) continue;
      const hit = k.replace(/[^\p{L}]/gu, "").length <= 2 && !/[#+.]/.test(k) ? shortHit(key, line) : phrase(k).test(text);
      if (hit) {
        add(label, kind, line, key);
        // A matched phrase is used up: "spring boot" doesn't also count "spring".
        text = text.replace(phrase(k), " ");
      }
    }
    // ESCO labels of two words or more, as written: "food safety", "project management".
    const w = text.trim().split(" ");
    for (let n = 5; n >= 2; n--) {
      for (let i = 0; i + n <= w.length; i++) {
        const s = esco.skillByLabel.get(w.slice(i, i + n).join(" "));
        if (s && !s.transversal) add(s.labels[0], kind, line);
      }
    }
  }
  return [...found.values()];
}

// ---------- facts ----------

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, unu: 1, un: 1, doi: 2, doua: 2, trei: 3, patru: 4, cinci: 5, sase: 6, sapte: 7, opt: 8, noua: 9, zece: 10 };
const NUM = `(\\d{1,2}|${Object.keys(NUMBER_WORDS).join("|")})`;
const YEARS = [
  new RegExp(`\\b${NUM}\\s*\\+?\\s*(?:years?|yrs?|ani|an)\\b`),
  new RegExp(`\\b(?:min\\.?|minim|minimum|at least|cel putin)\\s*${NUM}\\s*(?:years?|yrs?|ani|an)\\b`),
  new RegExp(`\\b(?:experienta|experience)\\s*(?:de\\s*)?(?:minim(?:a|um)?|min\\.?)?\\s*${NUM}\\s*(?:years?|ani|an)\\b`),
];

function minYearsOf(lines: { line: string; section: Section }[]): number | null {
  const all: number[] = [];
  for (const { line, section } of lines) {
    if (section === "skip") continue;
    const l = norm(line);
    for (const re of YEARS) {
      const m = l.match(re);
      if (m) {
        const n = /\d/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1]];
        if (n > 0 && n <= 20) all.push(n);
      }
    }
  }
  return all.length ? Math.max(...all) : null;
}

const LANGS: [RegExp, string][] = [
  [/\b(?:engleza|english|limba engleza)\b/, "en"], [/\b(?:germana|german|deutsch)\b/, "de"], [/\b(?:franceza|french|francais)\b/, "fr"],
  [/\b(?:italiana|italian|italiano)\b/, "it"], [/\b(?:spaniola|spanish|espanol)\b/, "es"], [/\b(?:maghiara|hungarian)\b/, "hu"],
  [/\b(?:olandeza|dutch)\b/, "nl"], [/\b(?:romana|romanian)\b/, "ro"], [/\b(?:rusa|russian)\b/, "ru"], [/\b(?:polona|polish)\b/, "pl"],
];
const LEVEL_WORDS: [RegExp, string][] = [
  [/\b(?:nativ|native|mother tongue)\b/, "nativ"], [/\b(?:fluent|fluenta|avansat|advanced|proficient|excelent)\b/, "C1"],
  [/\b(?:conversational|conversational|conversatie|mediu|intermediate|bun|good)\b/, "B1"], [/\b(?:basic|incepator|elementar|de baza)\b/, "A2"],
];

const LANGUAGE_CONTEXT = /\b(?:limba|limbi|limbii|language|languages|fluent|fluenta|vorbit|vorbita|spoken|written|scris|nivel|level|nativ|native|avansat|advanced|conversational|conversational|intermediate|mediu|proficient|de baza|basic|cunostinte de limba)\b/;

function languagesOf(lines: { line: string; section: Section }[]) {
  const out = new Map<string, { lang: string; level?: string; must: boolean }>();
  for (const { line, section } of lines) {
    if (section === "skip") continue;
    const l = norm(line);
    // "Bucătărie italiană" is a cuisine: a language counts only where the line speaks of languages.
    if (!LANGUAGE_CONTEXT.test(l) && !/\b[ABC][12]\b/.test(line)) continue;
    for (const [re, lang] of LANGS) {
      if (!re.test(l)) continue;
      const cefr = line.match(/\b([ABC][12])\b/)?.[1];
      const level = cefr ?? LEVEL_WORDS.find(([w]) => w.test(l))?.[1];
      const must = kindIn(section, line) === "must";
      const had = out.get(lang);
      if (!had || (must && !had.must)) out.set(lang, { lang, ...(level ? { level } : {}), must });
    }
  }
  // "Romanian" in a Romanian ad is the ad's language, not a requirement, unless a level is asked.
  const ro = out.get("ro");
  if (ro && !ro.level) out.delete("ro");
  return [...out.values()];
}

/**
 * A language the title asks for ("HR Business Partner (German speaker)", "Scrum Master with French",
 * "Talent Acquisition Partner - German Market") is a must, at a working level (C1), whatever the text says.
 */
const TITLE_LANGUAGE = /\b(?:with|speaker|speaking|vorbitor|cu limba)\b|\b(?:speaker|speaking|market)\b/;
function withTitleLanguages(found: { lang: string; level?: string; must: boolean }[], title: string) {
  const t = norm(title);
  if (!TITLE_LANGUAGE.test(t)) return found;
  const out = [...found];
  for (const [re, lang] of LANGS) {
    if (lang === "ro" || lang === "en" || !re.test(t)) continue;
    const at = out.findIndex((l) => l.lang === lang);
    const asked = { lang, level: out[at]?.level ?? "C1", must: true };
    if (at >= 0) out[at] = asked;
    else out.push(asked);
  }
  return out;
}

const CURRENCY: [RegExp, string][] = [[/\b(?:ron|lei|leu)\b/, "RON"], [/(?:\beur\b|€|euro)/, "EUR"], [/(?:\bgbp\b|£)/, "GBP"], [/(?:\busd\b|\$)/, "USD"]];
const amount = (s: string) => Number(s.replace(/[.,\s](?=\d{3}\b)/g, "").replace(",", "."));

export function salaryOf(text: string): ParsedJob["salary"] {
  for (const raw of text.split(/\n+/)) {
    const l = fold(raw);
    const currency = CURRENCY.find(([re]) => re.test(l))?.[1];
    if (!currency) continue;
    const m = l.match(/(\d{1,3}(?:[.,\s]\d{3})+|\d{3,6})(?:\s*(?:-|–|—|to|pana la)\s*(\d{1,3}(?:[.,\s]\d{3})+|\d{3,6}))?/);
    if (!m) continue;
    const [min, max] = [amount(m[1]), m[2] ? amount(m[2]) : undefined];
    if (min < 100) continue;
    const period = /\b(?:an|year|annual|anual|pe an|per year|\/an|\/year)\b/.test(l) ? "year" : /\b(?:ora|hour|hourly|\/ora|\/h)\b/.test(l) ? "hour" : "month";
    const net = /\bnet\b/.test(l) ? true : /\b(?:brut|gross)\b/.test(l) ? false : undefined;
    return { min, ...(max ? { max } : {}), currency, period, ...(net === undefined ? {} : { net }) };
  }
  return undefined;
}

const DRIVING = /\bpermis(?:ul)?(?:\s+de\s+conducere)?(?:\s+(?:auto|categoria|categoriile|cat\.?))*\s+((?:b|be|c|ce|c1|c1e|d|de|d1)(?:\s*(?:,|si|\+|\/)\s*(?:b|be|c|ce|c1|c1e|d|de|d1))*)\b/;
const GENERIC_CERTS: [RegExp, string][] = [
  [/\bhaccp\b/, "HACCP"], [/\badr\b/, "ADR"], [/\batestat(?:ul)? profesional\b/, "atestat profesional"], [/\bcard(?:ul)? (?:de )?tahograf\b/, "card tahograf"],
  [/\bcarnet de sanatate\b/, "carnet de sănătate"], [/\bpmp\b/, "PMP"], [/\bprince2\b/, "PRINCE2"], [/\bistqb\b/, "ISTQB"],
];

function certificatesOf(text: string, packs: readonly Pack[]): string[] {
  const l = norm(text);
  const out = new Set<string>();
  const d = l.match(DRIVING);
  if (d) for (const c of d[1].split(/\s*(?:,|si|\+|\/)\s*/)) out.add(`permis ${c.toUpperCase()}`);
  for (const [re, name] of GENERIC_CERTS) if (re.test(l)) out.add(name);
  for (const p of packs) for (const c of p.certificates ?? []) if (!/^permis/i.test(c) && phrase(norm(c)).test(` ${l} `)) out.add(c);
  return [...out];
}

function placeOf(job: RawJob): ParsedJob["place"] {
  const where = norm(`${job.location ?? ""} ${job.title}`);
  const all = norm(`${job.location ?? ""}\n${job.text}`);
  const cities = (PLACES as { cities: string[] }).cities;
  const city = [...cities].sort((a, b) => b.length - a.length).find((c) => phrase(c).test(` ${where} `)) ?? cities.find((c) => c.length > 3 && phrase(c).test(` ${all} `));
  const remote = /\b(?:hybrid|hibrid)\b/.test(all) ? "hybrid" : /\b(?:remote|fully remote|la distanta|de acasa|work from home)\b/.test(all) ? "yes" : /\b(?:on site|onsite|la birou|la sediu)\b/.test(all) ? "no" : null;
  const country = /\b(?:romania|romaniei)\b/.test(all) || (city && !/abruzzo|sicily|sicilia|milano|london|berlin|paris|wien|vienna/.test(city)) ? "RO" : undefined;
  return { ...(city ? { city: city.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) } : {}), ...(country ? { country } : {}), remote };
}

function seniorityOf(title: string, pack: Pack, minYears: number | null): Seniority | null {
  const t = ` ${norm(title)} `;
  const has = (ws: string[]) => ws.some((w) => phrase(norm(w)).test(t));
  if (has(GENERIC_SENIORITY.intern)) return "intern";
  if (has([...GENERIC_SENIORITY.lead, ...pack.seniority.lead])) return "lead";
  if (has([...GENERIC_SENIORITY.senior, ...pack.seniority.senior])) return "senior";
  if (has([...GENERIC_SENIORITY.junior, ...pack.seniority.junior])) return "junior";
  if (has([...GENERIC_SENIORITY.mid, ...pack.seniority.mid])) return "mid";
  if (minYears === null) return null;
  return minYears >= 6 ? "senior" : minYears >= 3 ? "mid" : "junior";
}

// ---------- all of it ----------

/** At most this many ESCO essentials are added to a thin ad, as "inferred". */
const INFERRED_MAX = 8;

const SKILL_RANK = (isco4: string) => ({ "1": 4, "2": 4, "3": 3, "9": 1 } as Record<string, number>)[isco4[0]] ?? 2;

/**
 * A title that names two posts ("Bucătar / Ajutor bucătar mic dejun") is the higher one of
 * the two a sure reading gives: the person applies for the cook's post, the help is the floor.
 */
function titleOccupation(title: string, packs: readonly Pack[], esco: Esco, opts: ParseOptions) {
  const whole = occupationOf(title, packs, esco, opts);
  const parts = title.split(/\s+\/\s*|\s*\/\s+/).map((t) => t.trim()).filter((t) => t.length > 2);
  if (parts.length < 2) return whole;
  const sure = parts.map((t) => occupationOf(t, packs, esco, opts).best).filter((o): o is Occupation => !!o && o.confidence >= 0.6);
  if (!sure.length) return whole;
  const top = sure.reduce((a, o) => (SKILL_RANK(o.isco4) > SKILL_RANK(a.isco4) ? o : a));
  return whole.best && SKILL_RANK(whole.best.isco4) >= SKILL_RANK(top.isco4) && whole.best.confidence >= 0.6 ? whole : { best: top, alternatives: [] };
}

export function parseJob(job: RawJob, packs: readonly Pack[], esco: Esco, opts: ParseOptions = {}): ParsedJob {
  const { best, alternatives } = titleOccupation(job.title, packs, esco, opts);
  const occ = best ? esco.occupations.get(best.escoId)! : null;
  const pack = occ ? packForIsco(occ.isco4, packs) : packs.find((p) => p.id === "generic") ?? packs[0];
  const lines = linesOf(job.text, pack);
  // The job's own pack reads the skills; with none, every pack's aliases do.
  const reqs = skillsIn(lines, pack, pack.id === "generic" ? packs : [pack, ...packs.filter((p) => p !== pack && p.id !== "generic")], esco);
  if (reqs.length < 4 && occ) {
    const have = new Set(reqs.map((r) => r.skillId));
    for (const id of occ.essential) {
      if (reqs.filter((r) => r.kind === "inferred").length >= INFERRED_MAX) break;
      const s = esco.skills.get(id);
      if (!s || s.transversal || have.has(id)) continue;
      reqs.push({ skillId: id, label: s.labels[0], weight: 2, kind: "inferred" });
    }
  }
  const minYears = minYearsOf(lines);
  const place = placeOf(job);
  const salary = salaryOf([job.salaryText, job.text].filter(Boolean).join("\n"));
  const salaryNorm = normSalary(salary, place.country === "RO" || salary?.currency === "RON");
  return {
    occupation: best && best.confidence >= 0.6 ? best : null,
    alternatives: best && best.confidence >= 0.6 ? [] : alternatives,
    packId: pack.id,
    seniority: seniorityOf(job.title, pack, minYears),
    minYears,
    languages: withTitleLanguages(languagesOf(lines), job.title),
    place,
    salary,
    ...(salaryNorm ? { salaryNorm } : {}),
    certificates: certificatesOf(`${job.title}\n${job.text}`, packs),
    reqs,
  };
}
