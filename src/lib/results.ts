import { recognitionsOf, type Recognition } from "@/lib/analysis/recognitions";
import { NO_PROOF } from "@/lib/analysis/build";
import { LEADERSHIP_TITLE, QUANTITY } from "@/lib/analysis/synonyms";
import { laneFor, laneName, OTHER_LANE } from "@/lib/cv/lanes";
import { extractFacts } from "@/lib/cv/facts";
import { factPhrases } from "@/lib/tailor/factPhrase";
import { quotable } from "@/lib/tailor/lang";
import { skillRo } from "@/lib/labels";
import { fold } from "@/lib/cv/rules/text";
import { CEFR_LEVELS } from "@/lib/quiz/about";
import type { Experience, QuizAnswers } from "@/lib/quiz/schema";
import { withoutDurations } from "@/lib/scoring/evidence";
import { packForDomain, yearsIn } from "@/lib/cv/years";
import { PACKS } from "@/data/packs";
import { tierOf, tiersFor, type TargetRole, type Tier } from "@/lib/jobs/tiers";
import { findSkill, fitScore, type FitParts } from "@/lib/scoring/fit";
import { catalogRole } from "@/lib/analysis/demo";
import { areasFromTitle, estimatePull, SPREAD_WHY, spreadFlat } from "@/lib/scoring/pull";

/**
 * The results page as data: every sentence on it comes from a rule here, so
 * the page reads the same with or without AI and can be tested.
 */

export interface ResultsInput {
  profile: {
    version: number;
    createdAt: Date;
    analyzedBy: string;
    quizAnswers: Pick<QuizAnswers, "domains" | "about" | "experiences" | "skills" | "goals" | "strength" | "groupings"> & { cv: { text: string } };
  };
  skills: { name: string; level: number; selfRating: number | null; calibration: string | null; evidenceNote: string; experienceKeys: string[] }[];
  directions: {
    id: number;
    role: string;
    domain: string;
    seniority: string;
    fit: number;
    interest: number | null;
    estimatedInterest: number;
    unexpected: boolean;
    why: string;
    missing: string;
    confirmed: boolean;
    explore: boolean;
    fitParts: FitParts;
    requiredSkills: { name: string; mandatory: boolean; minLevel: number }[];
  }[];
}

export type FixKind = "Subevaluează" | "Supraevaluează" | "Etichetat greșit" | "Titlu" | "Fără cifre";

export interface Results {
  version: number;
  analysedAt: Date;
  method: "rules" | "ai";
  archetype: string;
  seniority: string;
  years: number;
  city: string;
  lanes: { domain: string; label: string; roles: number }[];
  strength: number | null;
  honestPicture: { lead: string; muted: string; tail: string };
  recognitions: Recognition[];
  roles: {
    id: number;
    role: string;
    area: string;
    level: string;
    fit: number;
    pull: number;
    pullEstimated: boolean;
    /** One short line per term of the estimate: "Ales primul pe Dial", "Ți-a plăcut (5) la Barko". */
    pullWhy: string[];
    unexpected: boolean;
    why: string;
    gap: string;
    following: boolean;
    /** G1: Plan A, Plan B, or neither (lib/jobs/tiers.ts). */
    tier: Tier | null;
    /** Under 50% of what it asks: only intern and junior posts are searched for it. */
    explore: boolean;
    /** Everything but the pull, so the fit can follow a new pull the way the server computes it. */
    fitParts: FitParts;
  }[];
  /** `shown`: the name as the Romanian UI writes it (B4); `name` stays the source's. */
  skills: { name: string; shown: string; level: number; selfRating: number | null; evidence: string; experienceKeys: string[]; tag: "Subevaluat" | "Supraevaluat" | null }[];
  strengths: { title: string; detail: string }[];
  gaps: { title: string; detail: string }[];
  /** `target`: the experience to open in the Spec sheet; null opens the master profile. */
  cvFixes: { kind: FixKind; text: string; target: string | null; group?: { year: number; lead: string; members: string[] } }[];
}

// ---------- domains ----------

/** One word per domain for the archetype, and how the headline says it. */
const NOUNS: Record<string, { noun: string; plural: string; place: string }> = {
  hospitality: { noun: "Chef", plural: "bucătari", place: "bucătării" },
  software: { noun: "Constructor", plural: "programatori", place: "software" },
  sales: { noun: "Negociator", plural: "oameni de vânzări", place: "vânzări" },
  data: { noun: "Analist", plural: "analiști", place: "date" },
  design: { noun: "Creator", plural: "designeri", place: "design" },
  operations: { noun: "Operator", plural: "oameni de operațiuni", place: "operațiuni" },
  people: { noun: "Coach", plural: "oameni de HR", place: "oameni" },
  education: { noun: "Profesor", plural: "profesori", place: "educație" },
  support: { noun: "Ghid", plural: "oameni de suport", place: "suport" },
  marketing: { noun: "Povestitor", plural: "marketeri", place: "marketing" },
  legal: { noun: "Jurist", plural: "juriști", place: "drept" },
  health: { noun: "Vindecător", plural: "oameni din sănătate", place: "sănătate" },
  construction: { noun: "Ziditor", plural: "constructori", place: "construcții" },
  engineering: { noun: "Inginer", plural: "ingineri", place: "inginerie" },
  transport: { noun: "Pilot", plural: "oameni din transport", place: "transport" },
  wellness: { noun: "Atlet", plural: "sportivi", place: "sport" },
  media: { noun: "Povestitor", plural: "oameni din media", place: "media" },
  finance: { noun: "Strateg", plural: "financiari", place: "finanțe" },
};
const nounOf = (lane: string) => NOUNS[lane] ?? { noun: laneName(lane), plural: "oameni din domeniu", place: laneName(lane).toLowerCase() };

const MANAGEMENT = /management|project|proiect|operations|operațiuni|coordon|planning|planificare/i;

/** The latest paid title in the main lane names the person better than the lane does ("IT Project Manager" is no "Constructor"). */
const TITLE_NOUNS: [RegExp, string][] = [
  [/\b(?:project|program|product|delivery)\s+manager\b|manager de (?:proiect|produs)|\bscrum master\b/i, "Coordonator"],
  [/\banal[iy]st\b|\banalist\b/i, "Analist"],
  [/\b(?:developer|programator|dezvoltator|engineer|inginer software)\b/i, "Dezvoltator"],
  [/\b(?:system|sistem)\w*\s+admin|sysadmin|devops|administrator de sistem/i, "Administrator"],
];
function titleNoun(exps: Experience[], lane: string): string | null {
  const latest = exps
    .filter((e) => paid(e) && laneFor(e) === lane)
    .sort((a, b) => Number(b.endYear === null) - Number(a.endYear === null) || (b.endYear ?? 9999) - (a.endYear ?? 9999) || b.startYear - a.startYear)[0];
  return latest ? (TITLE_NOUNS.find(([re]) => re.test(latest.role))?.[1] ?? null) : null;
}

const PAID = new Set(["job", "freelance", "stagiu"]);
const paid = (e: Experience) => PAID.has(e.kind);
const orgOf = (e: Experience) => e.organization.split(/\s*,\s*/)[0];
const titleOf = (e: Experience) => e.role.split(/\s*,\s*/)[0];

/**
 * Paid experiences per lane, the main one first: the most years of work
 * (round 5, E5), then the most roles; "Altele" never leads while another lane
 * has work.
 */
export function lanesOf(exps: Experience[], now = new Date().getFullYear()): Results["lanes"] {
  const counts = new Map<string, { roles: number; years: number }>();
  for (const e of exps.filter(paid)) {
    const lane = laneFor(e);
    const c = counts.get(lane) ?? { roles: 0, years: 0 };
    c.roles++;
    c.years += Math.max(0.5, (e.endYear ?? now) - e.startYear);
    counts.set(lane, c);
  }
  return [...counts]
    .sort((a, b) => Number(a[0] === OTHER_LANE) - Number(b[0] === OTHER_LANE) || b[1].years - a[1].years || b[1].roles - a[1].roles)
    .map(([domain, c]) => ({ domain, label: laneName(domain), roles: c.roles }));
}

/**
 * "Chef-operator": the main domain's noun, then a second one when it is earned:
 * a management or project skill at 6+ gives "operator"; otherwise the second
 * lane, if it has 2+ roles or 2+ skills at 5+.
 */
export function archetypeOf(lanes: Results["lanes"], skills: ResultsInput["skills"], exps: Experience[]): string {
  if (!lanes.length) return "Profil în lucru";
  const main = titleNoun(exps, lanes[0].domain) ?? nounOf(lanes[0].domain).noun;
  let second: string | null = null;
  if (skills.some((s) => s.level >= 6 && MANAGEMENT.test(s.name)) && lanes[0].domain !== "operations") second = "operator";
  else if (lanes[1]) {
    const lane = lanes[1].domain;
    const inLane = new Set(exps.filter((e) => paid(e) && laneFor(e) === lane).map((e) => e.id));
    const strong = skills.filter((s) => s.level >= 5 && s.experienceKeys.some((k) => inLane.has(k))).length;
    if (lanes[1].roles >= 2 || strong >= 2) second = nounOf(lane).noun.toLowerCase();
  }
  return second ? `${main}-${second}` : main;
}

/**
 * The first title that leads people in the main lane, and when that lane
 * started: a chef's "IT Project Manager" year says nothing about the kitchen.
 */
function firstSenior(exps: Experience[]) {
  const main = lanesOf(exps)[0]?.domain;
  const work = exps.filter((e) => paid(e) && laneFor(e) === main).sort((a, b) => a.startYear - b.startYear);
  const start = work[0]?.startYear ?? null;
  const senior = work.find((e) => LEADERSHIP_TITLE.test(e.role)) ?? null;
  return { start, senior, first: work[0] ?? null };
}

function seniorityOf(exps: Experience[], years: number): string {
  if (firstSenior(exps).senior || years >= 6) return "Senior";
  return years >= 2 ? "Mid" : "Junior";
}

/** "a, b și c" */
const listOf = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} și ${xs[xs.length - 1]}`);
const after = (k: number) => (k <= 0 ? "din primul an" : `după ${k === 1 ? "un an" : `${k} ani`}`);
const YEAR_WORDS = ["zero", "un", "doi", "trei", "patru", "cinci", "șase", "șapte", "opt", "nouă", "zece"];
const yearsWord = (n: number) => (n === 1 ? "Un an" : `${n <= 10 ? YEAR_WORDS[n][0].toUpperCase() + YEAR_WORDS[n].slice(1) : n}${n >= 20 ? " de" : ""} ani`);

export function honestPicture(exps: Experience[], lanes: Results["lanes"], years: number, topSkill: string | null): Results["honestPicture"] {
  if (!lanes.length) return { lead: "Încă nu avem destule experiențe.", muted: "", tail: "Adaugă-le în quiz și revino." };
  const main = nounOf(lanes[0].domain);
  // Whole years only: 10.6 is "ten years", not eleven.
  const n = Math.max(1, Math.floor(years));
  const lead = `${yearsWord(n)} în ${main.place}.`;
  const { start, senior } = firstSenior(exps);
  const muted = senior && start !== null ? `${titleOf(senior)} ${after(senior.startYear - start)}.` : "";
  const others = lanes.slice(1).flatMap((l) => l.label.split(" · ")).map((w) => (/^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase()));
  const tail = others.length
    ? `Și o a doua viață, discretă, în ${listOf(others)}, pe care puțini ${main.plural} o au.`
    : topSkill
      ? `Cea mai solidă dovadă: ${topSkill}.`
      : "";
  return { lead, muted, tail };
}

// ---------- strengths, gaps, fixes ----------

const FROM_ZERO = /\b(?:founded|opened|launched|from (?:zero|scratch)|built (?:it )?from|am deschis|am [iî]nfiin[tț]at|de la zero|am lansat|am pornit)\b/i;

export function strengthsOf(exps: Experience[], lanes: Results["lanes"]): Results["strengths"] {
  const out: Results["strengths"] = [];
  const { start, senior, first } = firstSenior(exps);
  if (senior && start !== null && first) {
    const k = senior.startYear - start;
    out.push({
      title: `${titleOf(senior)} ${after(k)}`,
      detail: `De la ${titleOf(first)} în ${start} la ${titleOf(senior)}${orgOf(senior) ? ` la ${orgOf(senior)}` : ""} în ${senior.startYear}.`,
    });
  }
  const zero = exps.find((e) => FROM_ZERO.test(`${e.description} ${e.result}`));
  if (zero) {
    const sentence = (`${zero.description} ${zero.result}`.split(/(?<=[.!?;])\s+/).find((t) => FROM_ZERO.test(t)) ?? "").trim().replace(/\.$/, "");
    // Never an English sentence inside the Romanian page (A4): a Romanian one as it is, else its facts retold, else the role alone.
    const own = factPhrases(extractFacts(sentence, ""), "ro");
    const facts = own.length ? own : factPhrases(extractFacts(`${zero.description}\n${zero.result}`, ""), "ro");
    const what = sentence && quotable(sentence, "ro") ? sentence : facts.join(", ");
    const where = orgOf(zero) || titleOf(zero);
    out.push({ title: "Construit de la zero", detail: what ? `${where}: ${what}.` : `${titleOf(zero)}${orgOf(zero) ? ` · ${orgOf(zero)}` : ""}.` });
  }
  if (lanes.length >= 2) {
    const [a, ...rest] = lanes;
    const roles = exps.filter((e) => paid(e) && rest.some((l) => l.domain === laneFor(e)));
    out.push({
      title: [a, ...rest].map((l) => l.label.split(" · ")[0]).join(" + "),
      detail: `${roles.slice(0, 2).map((e) => `${titleOf(e)}${orgOf(e) ? ` la ${orgOf(e)}` : ""}`).join(" și ")}. O combinație rară pentru un ${nounOf(a.domain).noun.toLowerCase()}.`,
    });
  }
  return out.slice(0, 3);
}

/** The main language of a country, for "a top role's region needs it". */
const COUNTRY_LANGUAGE: Record<string, [code: string, name: string]> = {
  IT: ["it", "Italiană"], FR: ["fr", "Franceză"], ES: ["es", "Spaniolă"], DE: ["de", "Germană"], AT: ["de", "Germană"], CH: ["de", "Germană"],
  PT: ["pt", "Portugheză"], NL: ["nl", "Olandeză"], GB: ["en", "Engleză"], IE: ["en", "Engleză"], US: ["en", "Engleză"], HU: ["hu", "Maghiară"],
};
const below = (lvl: string | undefined, min: string) => !lvl || (lvl !== "nativ" && CEFR_LEVELS.indexOf(lvl as never) < CEFR_LEVELS.indexOf(min as never));

/** The block has facts (from any of its sources) or a metric: a number in the result, or one that measures the work anywhere in it. Durations and years don't count. */
export const measured = (e: Pick<Experience, "description" | "result" | "facts">) =>
  (e.facts?.length ?? 0) > 0 || /\d/.test(withoutDurations(e.result)) || QUANTITY.test(`${e.description} ${e.result}`) || extractFacts(`${e.description}\n${e.result}`, "").length > 0;

export function gapsOf(input: ResultsInput): Results["gaps"] {
  const { quizAnswers: q } = input.profile;
  const out: Results["gaps"] = [];
  // Numbers anywhere in the block count (a merged block keeps them under "Rezultate:").
  // Only a CV that mostly lacks them gets the warning: most stages in a tasting-menu kitchen have none to give.
  const work = q.experiences.filter(paid);
  const bare = work.filter((e) => !measured(e));
  if (work.length && bare.length * 2 > work.length) {
    const lane = lanesOf(q.experiences)[0]?.domain;
    out.push({
      title: lane === "hospitality" ? "Fără cifre la bucătăriile tale" : `Fără cifre la ${bare.length} experiențe`,
      detail:
        lane === "hospitality"
          ? "Porții pe seară, food cost %, mărimea echipei. Adaugă 3 și CV-ul devine de două ori mai concret."
          : "Clienți, volume, procente, mărimea echipei. Trei cifre fac CV-ul de două ori mai concret.",
    });
  }
  // The key skill most of the top five roles ask for and the profile doesn't prove.
  const have = input.skills.map((s) => ({ name: s.name, level: s.level, enjoyment: null }));
  const missing = new Map<string, number>();
  for (const d of input.directions.slice(0, 5)) {
    for (const r of d.requiredSkills) {
      const s = findSkill(r.name, have);
      if (!s || s.level < r.minLevel) missing.set(r.name, (missing.get(r.name) ?? 0) + (r.mandatory ? 2 : 1));
    }
  }
  const [key] = [...missing].sort((a, b) => b[1] - a[1]);
  if (key) {
    const asks = input.directions.slice(0, 5).filter((d) => d.requiredSkills.some((r) => r.name === key[0])).length;
    out.push({ title: `${skillRo(key[0], PACKS)}: dovadă subțire`, detail: `${asks === 1 ? "Îl cere unul" : `Îl cer ${asks}`} din primele 5 roluri. Spune-l acolo unde l-ai făcut, cu un exemplu.` });
  }
  for (const place of q.about.locations) {
    const need = COUNTRY_LANGUAGE[place.countryCode];
    if (!need || place.countryCode === "RO") continue;
    const level = q.about.languages.find((l) => l.code === need[0])?.level;
    if (below(level, "B1")) {
      out.push({ title: `${need[1]} ${level ?? "lipsă"}`, detail: `B1 deschide joburile din ${place.name}, unde vrei să lucrezi.` });
      break;
    }
  }
  return out.slice(0, 3);
}

const SKILLS_HEADING = /^(?:skills?|competen[tț]e|abilit[aă][tț]i|key skills|core skills|aptitudini)\b/i;
const HEADING = /^[A-ZĂÂÎȘȚ][A-ZĂÂÎȘȚ &/]{3,}$/;

/** Recognitions written in the CV's skills section. */
function awardsInSkills(cv: string): string[] {
  const out: string[] = [];
  let inSkills = false;
  for (const line of cv.split(/\n/).map((l) => l.trim())) {
    if (SKILLS_HEADING.test(line)) inSkills = true;
    else if (HEADING.test(line)) inSkills = false;
    else if (inSkills)
      for (const m of fold(line).matchAll(/michelin|gambero rosso|\bjre\b|gault|50 best|forbes|relais/g)) out.push(m[0]);
  }
  return [...new Set(out)];
}

const SHOW: Record<string, string> = { michelin: "MICHELIN", "gambero rosso": "Gambero Rosso", jre: "JRE", gault: "Gault&Millau", "50 best": "50 Best", forbes: "Forbes", relais: "Relais & Châteaux" };
const span = (e: Experience) => (e.endYear && e.endYear !== e.startYear ? `${e.startYear}–${e.endYear}` : e.endYear === null ? `${e.startYear}–prezent` : `${e.startYear}`);

const OTHERS: Record<number, string> = { 1: "celălalt grupat", 2: "celelalte două grupate", 3: "celelalte trei grupate", 4: "celelalte patru grupate", 5: "celelalte cinci grupate" };
/** "În 2026 ai 4 roluri scurte. Propunem: Private Chef ca rol principal, celelalte trei grupate sub el." Short = all begun that year. */
export function busyYearText(y: number, roles: readonly Experience[], lead: Experience): string {
  const short = roles.every((e) => e.startYear === y) ? " scurte" : "";
  const rest = OTHERS[roles.length - 1] ?? `celelalte ${roles.length - 1} grupate`;
  return `În ${y} ai ${roles.length} roluri${short}. Propunem: ${titleOf(lead)} ca rol principal, ${rest} sub el.`;
}

export function cvFixesOf(input: ResultsInput, now = new Date()): Results["cvFixes"] {
  const { quizAnswers: q } = input.profile;
  const out: Results["cvFixes"] = [];
  // Typed by hand but written in the uploaded CV (the reader missed it): not "missing from the CV".
  const cvText = fold(q.cv.text ?? "");
  const inText = (e: Experience) => {
    const org = fold(orgOf(e)).trim();
    const role = fold(titleOf(e)).trim();
    return (org.length >= 3 && cvText.includes(org)) || (role.length >= 6 && cvText.includes(role));
  };
  for (const e of q.experiences.filter((x) => x.inCv === false && x.kind !== "curs" && !inText(x))) {
    out.push({ kind: "Subevaluează", text: `${titleOf(e)}${orgOf(e) ? ` la ${orgOf(e)}` : ""} (${span(e)}) lipsește din CV.`, target: e.id });
  }
  const awards = awardsInSkills(q.cv.text);
  if (awards.length) {
    out.push({ kind: "Etichetat greșit", text: `${awards.map((a) => SHOW[a] ?? a).join(", ")} ${awards.length > 1 ? "erau trecute" : "era trecut"} la skilluri. Acum sunt recunoașteri.`, target: null });
  }
  // A year with three roles or more: the headline has to choose. Once the person answered for that year, it's done.
  const year = now.getFullYear();
  for (let y = year; y >= year - 15; y--) {
    const roles = q.experiences.filter((e) => paid(e) && e.startYear <= y && (e.endYear ?? year) >= y);
    if (roles.length >= 3) {
      if (q.groupings?.some((g) => g.year === y)) break;
      const lead = [...roles].sort((a, b) => Number(b.endYear === null) - Number(a.endYear === null) || b.startYear - a.startYear)[0];
      out.push({ kind: "Titlu", text: busyYearText(y, roles, lead), target: lead.id, group: { year: y, lead: lead.id, members: roles.filter((e) => e !== lead).map((e) => e.id) } });
      break;
    }
  }
  for (const s of input.skills.filter((x) => x.evidenceNote === NO_PROOF).slice(0, 2)) {
    out.push({ kind: "Supraevaluează", text: `${s.name} e trecut la skilluri, dar nicio experiență nu-l arată.`, target: null });
  }
  return out;
}

// ---------- strength fallback ----------

/** For profiles sent before the strength travelled with the answers: the same four terms, from what was stored. */
function strengthFrom(q: ResultsInput["profile"]["quizAnswers"]): number {
  const exps = q.experiences;
  if (!exps.length) return 0;
  const done = (e: Experience) => [e.role, e.organization, e.startYear, e.description, e.enjoyment !== null].filter(Boolean).length + 1;
  const completeness = exps.reduce((a, e) => a + done(e) / 6, 0) / exps.length;
  const metrics = exps.filter((e) => /\d/.test(e.result)).length / exps.length;
  const sources = q.cv.text.trim() ? 1 / 3 : 0;
  return Math.round(100 * (0.55 * completeness + 0.15 * metrics + 0.15 * sources + 0.15));
}

/** A degree alone is not a judgement on the person: level 3 at most, and the tile says where it comes from. */
export const STUDIES_MAX = 3;
export function studiesOnly(s: { level: number; evidenceNote: string; experienceKeys: string[] }, exps: Experience[]): { level: number; evidence: string } {
  const linked = exps.filter((e) => s.experienceKeys.includes(e.id));
  if (!linked.length || linked.some((e) => e.kind !== "curs")) return { level: s.level, evidence: s.evidenceNote };
  return { level: Math.min(s.level, STUDIES_MAX), evidence: /^din studii/i.test(s.evidenceNote) ? s.evidenceNote : `din studii · ${s.evidenceNote}` };
}

// ---------- a flat map ----------

const dialRank = (areas: readonly string[], domains: readonly string[]) => {
  const ranks = areas.map((a) => domains.indexOf(a as never)).filter((i) => i >= 0);
  return ranks.length ? Math.min(...ranks) : -1;
};

/** Most estimated pulls equal: spread them by Dial rank and fit (B2), and the fit follows the new pull. */
function flatToRanks<R extends { id: number; pull: number; pullEstimated: boolean; pullWhy: string[]; fit: number; unexpected: boolean; dialRank: number; fitParts: FitParts }>(roles: R[]): Omit<R, "dialRank">[] {
  const spread = spreadFlat(roles.map((r) => ({ id: r.id, pull: r.pull, estimated: r.pullEstimated, fit: r.fit, dialRank: r.dialRank, unexpected: r.unexpected })));
  return roles.map((full) => {
    const { dialRank, ...r } = full;
    void dialRank;
    const pull = spread?.get(r.id);
    return pull === undefined ? r : { ...r, pull, pullWhy: [SPREAD_WHY, ...r.pullWhy], fit: fitScore(r.fitParts, pull) };
  });
}

// ---------- all of it ----------

/** G1: each direction's tier, the person's own or the default (top direction A, the next four B). */
function withTiers<R extends { role: string; fit: number; following: boolean; unexpected: boolean }>(roles: R[], stored: readonly TargetRole[] | undefined): (R & { tier: Tier | null })[] {
  const tiers = tiersFor(stored, roles, PACKS);
  return roles.map((r) => ({ ...r, tier: tierOf(r.role, tiers, PACKS) }));
}

export function buildResults(input: ResultsInput, now = new Date()): Results {
  const { profile } = input;
  const q = profile.quizAnswers;
  const exps = q.experiences;
  const lanes = lanesOf(exps);
  // The archetype's field, counted the one way every screen counts (yearsIn); career when the lane has no pack.
  const career = yearsIn(exps, "career", PACKS, now);
  const pack = packForDomain(lanes[0]?.domain, PACKS);
  const years = pack ? yearsIn(exps, `field:${pack}`, PACKS, now) : career;
  const skills = [...input.skills].sort((a, b) => b.level - a.level);
  return {
    version: profile.version,
    analysedAt: profile.createdAt,
    method: profile.analyzedBy === "claude" ? "ai" : "rules",
    archetype: archetypeOf(lanes, skills, exps),
    seniority: seniorityOf(exps, career),
    years,
    city: q.about.locations.find((p) => p.type !== "remote" && p.type !== "eu")?.name ?? q.about.legacyLocation ?? "",
    lanes,
    strength: q.strength ?? strengthFrom(q),
    honestPicture: honestPicture(exps, lanes, years, skills[0]?.name ?? null),
    recognitions: recognitionsOf(exps),
    roles: withTiers(flatToRanks(input.directions.map((d) => {
      // Until the person sets it, the pull is estimated from the answers, in halves, with its reasons.
      const est = d.interest === null ? estimatePull({ role: d.role, ...(catalogRole(d.role) ?? { areas: areasFromTitle(d.role, d.domain) }) }, q, now.getFullYear()) : null;
      const pull = d.interest ?? est!.pull;
      return {
      id: d.id,
      role: d.role,
      area: d.domain,
      level: d.seniority,
      fit: est ? fitScore(d.fitParts, pull) : d.fit,
      pull,
      pullWhy: est ? est.why : ["Setat de tine"],
      pullEstimated: d.interest === null,
      unexpected: d.unexpected,
      why: d.why,
      gap: d.missing,
      following: d.confirmed,
      explore: d.explore,
      fitParts: d.fitParts,
      dialRank: dialRank(catalogRole(d.role)?.areas ?? areasFromTitle(d.role, d.domain), q.domains),
      };
    })), q.goals.targetRoles),
    skills: skills.map((s) => ({
      name: s.name,
      shown: skillRo(s.name, PACKS),
      ...studiesOnly(s, exps),
      selfRating: s.selfRating,
      experienceKeys: s.experienceKeys,
      tag: s.calibration === "subevaluat" ? "Subevaluat" : s.calibration === "supraevaluat" ? "Supraevaluat" : null,
    })),
    strengths: strengthsOf(exps, lanes),
    gaps: gapsOf(input),
    cvFixes: cvFixesOf(input, now),
  };
}
