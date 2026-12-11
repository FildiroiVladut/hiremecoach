import { fold } from "@/lib/cv/rules/text";
import type { Pack } from "@/lib/jobs/pack";
import type { Req } from "@/lib/jobs/parse";
import { jobLang, type Lang } from "./lang";
import { sameLine } from "./lineKey";
import { proves, sentencesOf, withVerb, type MasterExperience } from "./select";

/**
 * "Ce cer ei" suggestions (r4 F4): for a requirement nothing on the page
 * covers, up to two lines built from the person's own sentences that come
 * closest to it (the requirement's words, then the pack's `near` words:
 * "food cost" ← suppliers, stock, waste). Three tones:
 *   exact      the sentence as the person wrote it;
 *   avantajos  an action verb first, and what it did for the requirement;
 *   îndrăzneț  the scope: "Owned … end to end".
 * Truth rule, every tone: nothing is added but framing words and the
 * requirement's own name. No employer, title, date, degree or number that
 * is not already in the sentence.
 */

export const TONES = ["exact", "avantajos", "indraznet"] as const;
export type Tone = (typeof TONES)[number];

export interface SuggestionItem {
  expId: string;
  /** The sentence it came from, as the person wrote it. */
  source: string;
  text: Record<Tone, string>;
  /** The sentence is already a line on the page: adding it reframes that line instead of repeating it. */
  onPage: boolean;
}
export interface ReqSuggestions {
  reqId: string;
  items: SuggestionItem[];
  /** The requirement is about a measure (cost, budget, sales…) and no offered line has a number. */
  noNumber: boolean;
}

const MEASURE = /\b(?:cost|costs|costuri|buget|budget|revenue|venit|vânzări|vanzari|sales|profit|marj|margin|kpi|target|ținte|tinte|volum|volume|conversie|conversion)\b|%/i;
const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const end = (s: string) => s.replace(/[\s.;,:]+$/, "");

/** The requirement in the sentence's language: Romanian takes the ad's own words (else the Romanian name), English the skill's name. */
export function reqWords(r: Pick<Req, "label" | "term">, roLabel: string, lang: Lang): string {
  // English: the ad's term when the skill's name holds it ("food cost" in "control of food costs"), else the name.
  if (lang === "en") return r.term && fold(r.label).includes(fold(r.term.trim())) ? r.term.trim().toLowerCase() : lowerFirst(r.label);
  return lowerFirst(r.term?.trim() || roLabel);
}



/** The three tones of one sentence. Only framing words are added; the sentence stays the person's. */
export function tonesOf(sentence: string, req: string, lang: Lang): Record<Tone, string> {
  const own = end(sentence.trim());
  const exact = `${own[0].toUpperCase()}${own.slice(1)}.`;
  const verbed = end(withVerb(own).text);
  if (lang === "ro")
    return {
      exact,
      avantajos: `${verbed}, cu efect direct pe ${req}.`,
      indraznet: `Am preluat ${req} cap-coadă: ${lowerFirst(verbed)}.`,
    };
  return {
    exact,
    avantajos: `${verbed}, with a direct effect on ${req}.`,
    indraznet: `Owned ${req} end to end: ${lowerFirst(verbed)}.`,
  };
}

/** The pack words that come close to this requirement (by its canonical name). */
export function nearTerms(r: Pick<Req, "label">, packs: readonly Pack[]): string[] {
  const key = fold(r.label);
  return [...new Set(packs.flatMap((p) => Object.entries(p.near ?? {}).filter(([k]) => fold(k) === key).flatMap(([, v]) => v)).map((t) => fold(t)))];
}

const hits = (sentence: string, terms: string[]) => terms.filter((t) => proves(sentence, [t])).length;

/**
 * Up to two sentences, from different experiences, closest to the requirement:
 * 3 points for the requirement's own words, 1 per near word. Ties go to the newer experience.
 */
export function suggestFor(
  r: Req,
  roLabel: string,
  exps: readonly MasterExperience[],
  terms: string[],
  packs: readonly Pack[],
  shown: readonly string[],
): ReqSuggestions {
  const near = nearTerms(r, packs);
  const onPage = (s: string) => shown.some((x) => sameLine(x, s));
  const scored = exps
    .filter((e) => e.kind !== "curs")
    .map((e) => {
      const best = sentencesOf(`${e.description}. ${e.result}`)
        // A clause after ";" is a line of its own: "…; managed suppliers, stock and daily operations".
        .flatMap((s) => s.split(/;\s+/))
        .map((s) => s.trim())
        .filter((s) => s.length >= 12)
        .map((s) => ({ s, score: 3 * Number(proves(s, terms)) + hits(s, near) }))
        .sort((a, b) => b.score - a.score || a.s.length - b.s.length)[0];
      return best && best.score > 0 ? { e, ...best } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort((a, b) => b.score - a.score || (b.e.endYear ?? 9999) - (a.e.endYear ?? 9999) || b.e.startYear - a.e.startYear)
    .slice(0, 2);
  const items = scored.map(({ e, s }) => {
    // Framed in the sentence's own language: an English line gets English framing on a Romanian CV.
    const l = jobLang(s);
    return { expId: e.id, source: s, text: tonesOf(s, reqWords(r, roLabel, l), l), onPage: onPage(s) };
  });
  return { reqId: r.skillId, items, noNumber: MEASURE.test(`${r.label} ${r.term ?? ""}`) && !items.some((i) => /\d/.test(i.source)) };
}

/** Every digit run in a text: the truth rule's check (a suggestion may only repeat its source's numbers). */
export const numbersIn = (s: string) => s.match(/\d+(?:[.,]\d+)?/g) ?? [];
