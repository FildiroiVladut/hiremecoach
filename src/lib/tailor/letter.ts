import { extractFacts, strongestFact, type Fact } from "@/lib/cv/facts";
import { factPhrase, factPhrases, ledTeam } from "./factPhrase";
import { jobLang, quotable } from "./lang";
import { fold } from "@/lib/cv/rules/text";
import type { JobMatch } from "@/lib/jobs/jobMatch";
import GENERIC from "./templates/letter.generic.json";
import HOSPITALITY from "./templates/letter.hospitality.json";
import IT from "./templates/letter.it.json";
import SALES from "./templates/letter.sales-pm.json";
import { yearsOfPeriods, yearsText } from "@/lib/cv/years";
import { roleOf, type CvDraft, type MasterProfile, type TailorJob } from "./cv";
import type { Lang } from "./lang";
import { proves } from "./select";

/**
 * A cover letter from templates: hook, two proofs with a fact, an honest gap
 * when one can be said truthfully, and a close. 120–220 words. Every claim
 * comes from the CV draft (the person's words); the templates add only the
 * frame around them.
 */

type Part = "salutation" | "opener" | "proof" | "gap" | "close" | "signoff";
/** r4 F6: the frames of the two list tones; "cald" is the letter above (hook, proofs in prose, honest gap). */
type ToneFrames = { direct: { opener: string; list: string; listOwn: string; close: string }; cifre: { opener: string; close: string } };
type Templates = Record<Lang, Record<Part, string[]>> & { tones: Record<Lang, ToneFrames> };
const TEMPLATES: Record<string, Templates> = { generic: GENERIC as unknown as Templates, hospitality: HOSPITALITY as unknown as Templates, it: IT as unknown as Templates, "sales-pm": SALES as unknown as Templates };

import type { LetterTone } from "./letterTone";
export { LETTER_TONES, withTone, type LetterTone } from "./letterTone";

export interface LetterParagraph {
  id: "opener" | "proof" | "gap" | "close";
  text: string;
  /** The other variants of the same paragraph, already filled: ↻ cycles them. */
  alternatives: string[];
  variant: number;
  state: "proposed" | "confirmed";
}

export interface Letter {
  lang: Lang;
  salutation: string;
  paragraphs: LetterParagraph[];
  signoff: string;
  name: string;
  words: number;
  /** r4 F6: the tone shown, and each tone's paragraphs (edits kept per tone). "cifre" is absent when the CV has no number. */
  tone?: LetterTone;
  tones?: Partial<Record<LetterTone, LetterParagraph[]>>;
}

export interface LetterOptions {
  /** The opener variant of this person's last letter: never twice in a row. */
  lastOpener?: number;
  availability?: string;
  relocate?: boolean;
}

export const MIN_WORDS = 120;
export const MAX_WORDS = 220;

const AVAILABILITY: Record<string, Record<Lang, string>> = {
  acum: { ro: "imediat", en: "right away" },
  "1-luna": { ro: "în cel mult o lună", en: "within a month" },
  "3-luni": { ro: "în cel mult trei luni", en: "within three months" },
};

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const lower = (s: string) => (/^[\p{Lu}][\p{Ll}]/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const fill = (t: string, slots: Record<string, string>) =>
  t.replace(/\{(\w+)\}/g, (_, k: string) => slots[k] ?? "").replace(/\s+([.,;:])/g, "$1").replace(/:\s*\./g, ".").replace(/\s{2,}/g, " ").trim();

const NAMES = /\b(?:cuisine|bucătărie|restaurant|hotel|product|produs|platform|platformă|software|payments?|plăți|banks?|bănci|clients?|clienți|market|piață|brand|quality|calitate|sustainab\w*|sustenab\w*|local|seasonal|sezonier\w*|premium|fine dining|startup|team|echipă)\b/i;

const HIRING = /,?\s*(?<![\p{L}])(?:angajează|angajeaza|angajam|angajăm|caută|cauta|căutăm|cautam|recrutează|recruteaza|is hiring|is looking|are looking|we are looking|seeks|is seeking)(?![\p{L}])/iu;

/** One concrete detail from the ad's intro or "about us": at most 20 words, naming a product, cuisine, market or value. */
export function hookOf(text: string): string {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const about = lines.findIndex((l) => /^(?:about us|despre noi|cine suntem|who we are|about)\b/i.test(l));
  const pool = about >= 0 ? lines.slice(about + 1, about + 4) : lines.slice(0, 2);
  for (const l of pool) {
    if (/^[-•*]/.test(l) || /:\s*$/.test(l)) continue;
    // Their words about themselves, not the hiring line: "…, 80 de locuri, angajează bucătar-șef" stops before "angajează".
    const sentence = l.split(/(?<=[.!?])\s+/)[0].replace(/[.!?]+$/, "").split(HIRING)[0].replace(/[,;:\s]+$/, "");
    const n = words(sentence);
    if (n >= 4 && n <= 20 && NAMES.test(sentence)) return sentence;
  }
  return "";
}

/** A proof in the letter's language: the person's own line when it is in that language, else its facts retold ("am condus o brigadă de 15 oameni"), else "". */
export function proofOf(text: string, lang: Lang): string {
  if (quotable(text, lang)) return lower(text);
  const facts: Fact[] = extractFacts(text, "letter");
  return factPhrases(facts, lang)
    .map((p, i) => {
      const fact = facts.find((f) => factPhrase(f, lang) === p);
      if (fact && ledTeam(fact)) return lang === "ro" ? `am condus ${p}` : `led ${p}`;
      if (fact?.kind === "people") return lang === "ro" ? `am lucrat pentru ${p}` : `worked for ${p}`;
      return i === 0 ? (lang === "ro" ? `am lucrat cu ${p}` : `worked with ${p}`) : lang === "ro" ? `cu ${p}` : `at ${p}`;
    })
    .join(", ");
}


export function writeLetter(master: MasterProfile, cv: CvDraft, job: TailorJob, match: JobMatch, opts: LetterOptions = {}, now = new Date()): Letter {
  const lang = cv.lang;
  const T = (TEMPLATES[job.parsed.packId] ?? TEMPLATES.generic)[lang];
  const company = job.company.trim();
  // In another language than the ad's, the role is the CV's headline title, not the ad's words.
  const role = lang === jobLang(`${job.title}\n${job.text}`) ? roleOf(job.title) || job.title : cv.headline.split(" · ")[0] || roleOf(job.title);

  // Two proofs from two experiences: those the "why you" lines name first, then the most relevant; a bullet with a fact first.
  const whyRank = (e: CvDraft["experiences"][number]) => {
    const i = match.why.findIndex((w) => w.includes(` · ${e.title} · `) && w.endsWith(` · ${e.org}`));
    return i < 0 ? 99 : i;
  };
  const order = cv.experiences.filter((e) => e.bullets.length).sort((a, b) => whyRank(a) - whyRank(b) || b.relevance - a.relevance);
  const bestOf = (e: (typeof order)[number]) => [...e.bullets].sort((x, y) => Number(y.hasFact) - Number(x.hasFact) || y.reqIds.length - x.reqIds.length)[0];
  // Relevant first (in the job's field or proving what they ask); a fact decides among those, never over them.
  const relevant = order.filter((e) => e.relevance >= 2);
  const pool = relevant.length >= 2 ? relevant : [...relevant, ...order.filter((e) => !relevant.includes(e))];
  const head = pool.slice(0, 4);
  const withFact = head.filter((e) => bestOf(e).hasFact);
  const chosen = [...withFact, ...pool.filter((e) => !withFact.includes(e))].slice(0, 2);
  const picked = chosen.map((e) => ({ e, b: bestOf(e) }));
  const ranked = order.flatMap((e) => e.bullets.map((b) => ({ e, b })));
  const [p1, p2] = [picked[0], picked[1] ?? picked[0]];

  const years = cv.years;
  const domain = cv.domain;
  // With no line to quote, the period says when: "Ca Sous Chef la Grano (2025 – 2026)."
  const at = (e: (typeof order)[number] | undefined) => {
    if (!e) return "";
    const where = /^freelance$/i.test(e.org) || e.kind === "freelance" ? (lang === "ro" ? "pe cont propriu" : "as a freelancer") : lang === "ro" ? `la ${e.org}` : `at ${e.org}`;
    const b = picked.find((p) => p.e === e)?.b;
    return b && !proofOf(b.text, lang) && e.period ? `${where} (${e.period})` : where;
  };
  const best = strongestFact(picked.flatMap((p) => extractFacts(p.b.text, "letter")));
  // The job's city as the ad writes it ("Cluj-Napoca"), and only a promise the person made: moving needs "relocate".
  const jobCity = job.location?.split(/[,(]/)[0].trim() || job.parsed.place.city;
  const home = master.city;
  const away = !!jobCity && !!home && !fold(jobCity).includes(fold(home)) && !fold(home).includes(fold(jobCity)) && job.parsed.place.remote !== "yes";
  const place =
    lang === "ro"
      ? away && opts.relocate ? `mă pot muta la ${jobCity}` : `locuiesc în ${home ?? jobCity ?? "zonă"}`
      : away && opts.relocate ? `can relocate to ${jobCity}` : `live in ${home ?? jobCity ?? "the area"}`;

  // The honest gap: a must-have they ask for, with a skill the person confirmed they have nearby.
  const gapItem = match.missing.find((m) => m.must && m.maybe);
  let gapYears = "";
  if (gapItem) {
    const near = master.experiences.filter((e) => proves(`${e.role} ${e.description} ${e.result}`, [fold(gapItem.maybe!)]));
    gapYears = yearsText(yearsOfPeriods(near, now), lang);
  }

  const slots: Record<string, string> = {
    company: company || (lang === "ro" ? "dumneavoastră" : "your company"),
    role,
    hook: (() => {
      const h = hookOf(job.text);
      if (!h) return "";
      return lang === "ro" ? ` Mi-a plăcut ce scrieți: „${h}”.` : ` I liked what you wrote: \u201c${h}\u201d.`;
    })(),
    years: yearsText(years, lang),
    domain,
    title1: p1?.e.title ?? "",
    at1: at(p1?.e),
    proof1: p1 ? proofOf(p1.b.text, lang) : "",
    title2: p2?.e.title ?? "",
    at2: at(p2?.e),
    proof2: p2 ? proofOf(p2.b.text, lang) : "",
    fact: best ? (factPhrases([best], lang)[0] ?? "") : "",
    gap: gapItem?.label ?? "",
    adjacent: gapItem?.maybe ?? "",
    gapYears,
    availability: (AVAILABILITY[opts.availability ?? "acum"] ?? AVAILABILITY.acum)[lang],
    place,
    city: home ?? "",
  };

  const seed = hash(`${company}|${role}`);
  const variants = (part: Part) => T[part].map((t) => fill(t, slots));
  const choose = (part: Part, avoid?: number) => {
    let i = seed % T[part].length;
    if (avoid !== undefined && i === avoid && T[part].length > 1) i = (i + 1) % T[part].length;
    return i;
  };
  const para = (id: LetterParagraph["id"], avoid?: number): LetterParagraph => {
    const v = variants(id);
    const i = choose(id, avoid);
    return { id, text: v[i], alternatives: v.filter((_, k) => k !== i), variant: i, state: "proposed" };
  };

  // Same company and person: the same proof shouldn't name one experience twice.

  const paragraphs = [para("opener", opts.lastOpener), para("proof"), ...(gapItem ? [para("gap")] : []), para("close")];
  if (p1 && p2 && p1.e.expId === p2.e.expId) {
    const one = (lang === "ro" ? `Ca ${slots.title1} ${slots.at1}: ${slots.proof1}.` : `As ${slots.title1} ${slots.at1}: ${slots.proof1}.`).replace(/:\s*\./g, ".");
    paragraphs[1] = { ...paragraphs[1], text: one.trim(), alternatives: [] };
  }

  const salutation = fill(T.salutation[company ? 0 : 1], slots);
  const signoff = T.signoff[seed % T.signoff.length];
  const name = master.name ?? "";
  let letter: Letter = { lang, salutation, paragraphs, signoff, name, words: 0 };
  letter = { ...letter, words: countWords(letter) };

  // Too long: the gap goes first, then the proofs keep their first clause.
  if (letter.words > MAX_WORDS && gapItem) letter = { ...letter, paragraphs: letter.paragraphs.filter((p) => p.id !== "gap") };
  letter = { ...letter, words: countWords(letter) };
  // Too short: more of the person's own lines, facts first. A line that can't be said in the letter's language adds nothing, so up to three are added.
  const extras = [...ranked.filter((r) => r.b.hasFact), ...ranked.filter((r) => !r.b.hasFact)].filter((r) => r.b !== p1?.b && r.b !== p2?.b);
  const said = new Set([slots.proof1, slots.proof2]);
  // Each experience once: "Și ca Private Chef" twice reads like a list, not a letter.
  const named = new Set([p1?.e.title, p2?.e.title]);
  for (const extra of extras) {
    if (letter.words >= MIN_WORDS || said.size >= 5) break;
    const proof = proofOf(extra.b.text, lang);
    if (!proof || said.has(proof) || named.has(extra.e.title)) continue;
    said.add(proof);
    named.add(extra.e.title);
    const i = letter.paragraphs.findIndex((p) => p.id === "proof");
    const add = lang === "ro" ? ` Și ca ${extra.e.title}: ${proof}.` : ` And as ${extra.e.title}: ${proof}.`;
    letter.paragraphs[i] = { ...letter.paragraphs[i], text: letter.paragraphs[i].text + add, alternatives: letter.paragraphs[i].alternatives.map((a) => a + add) };
    letter = { ...letter, words: countWords(letter) };
  }

  // ---- r4 F6: the two list tones, from the same draft. Only the frames are the template's; every line is the person's. ----
  const F = (TEMPLATES[job.parsed.packId] ?? TEMPLATES.generic).tones[lang];
  const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t);
  const where = (e: (typeof order)[number]) => (/^freelance$/i.test(e.org) || e.kind === "freelance" ? (lang === "ro" ? "pe cont propriu" : "freelance") : e.org);
  const plain = (id: LetterParagraph["id"], text: string): LetterParagraph => ({ id, text, alternatives: [], variant: 0, state: "proposed" });
  // Direct: each must-have a line on the page proves, in the letter's language (the panel's labels are Romanian).
  const reqName = (reqId: string, ro: string) => (lang === "ro" ? ro : (job.parsed.reqs.find((r) => r.skillId === reqId)?.label ?? ro));
  const usedLines = new Set<string>();
  // The person's line when it can be said in the letter's language; else only where it was done (its numbers would prove something else).
  const asRole = (e: (typeof order)[number]) => (lang === "ro" ? `ca ${e.title} ${at(e)}` : `as ${e.title} ${at(e)}`);
  const directLines = cv.coverage
    .flatMap((c) => {
      const [expId, i] = c.coveredBy?.split(":") ?? [];
      const e = cv.experiences.find((x) => x.expId === expId);
      const b = e?.bullets[Number(i)];
      if (!e || !b || usedLines.has(b.text)) return [];
      usedLines.add(b.text);
      const said = quotable(b.text, lang) ? `${lower(b.text).replace(/[.\s]+$/, "")} (${where(e)})` : asRole(e);
      return [`- ${cap(reqName(c.reqId, c.label))}: ${said}.`];
    })
    .slice(0, 3);
  // Nothing they ask is proven on the page: no "what you ask for", only what was done, from the letter's own proofs.
  const own = picked.filter((p, k) => proofOf(p.b.text, lang) && picked.findIndex((x) => x.e.expId === p.e.expId) === k).map((p) => `- ${cap(proofOf(p.b.text, lang))} (${where(p.e)}).`);
  const direct = [
    plain("opener", fill(F.direct.opener, slots)),
    plain("proof", directLines.length ? [F.direct.list, ...directLines].join("\n") : [F.direct.listOwn, ...own].join("\n")),
    plain("close", fill(F.direct.close, slots)),
  ];
  // Cu cifre: up to four of the person's lines that carry a number, one per experience first.
  const numbered = ranked.filter((r) => r.b.hasFact && proofOf(r.b.text, lang));
  const firstPerExp = numbered.filter((r, k) => numbered.findIndex((x) => x.e.expId === r.e.expId) === k);
  const figures = [...firstPerExp, ...numbered.filter((r) => !firstPerExp.includes(r))].slice(0, 4);
  const cifre = figures.length
    ? [plain("opener", fill(F.cifre.opener, slots)), plain("proof", figures.map((r) => `- ${cap(proofOf(r.b.text, lang))} (${where(r.e)}).`).join("\n")), plain("close", fill(F.cifre.close, slots))]
    : undefined;
  return { ...letter, tone: "cald", tones: { direct, cald: letter.paragraphs, ...(cifre ? { cifre } : {}) } };
}


export const countWords = (l: Pick<Letter, "salutation" | "paragraphs" | "signoff" | "name">) => words([l.salutation, ...l.paragraphs.map((p) => p.text), l.signoff, l.name].join(" "));

export const letterText = (l: Letter) => [l.salutation, "", ...l.paragraphs.map((p) => p.text).flatMap((t) => [t, ""]), l.signoff, l.name].join("\n").trim();
