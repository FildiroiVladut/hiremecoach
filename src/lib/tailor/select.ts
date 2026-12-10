import VERBS from "@/lib/cv/dictionaries/action-verbs.json";
import { extractFacts } from "@/lib/cv/facts";
import { fold } from "@/lib/cv/rules/text";
import { haveFor, type ResolvedProfile } from "@/lib/jobs/jobMatch";
import type { ParsedJob, Req } from "@/lib/jobs/parse";
import type { Pack } from "@/lib/jobs/pack";
import { jobLang } from "./lang";

/**
 * What goes on a tailored CV: which experiences matter for this job, and which
 * of their sentences become bullets. Rules only, and only the profile's own
 * words: a bullet is a sentence the person wrote, at most lightly reworded.
 */

export interface MasterExperience {
  id: string;
  kind: string;
  role: string;
  organization: string;
  startYear: number;
  endYear: number | null;
  startMonth?: number | null;
  endMonth?: number | null;
  handoverMonth?: number | null;
  description: string;
  result: string;
  recognitions?: string[];
  /** ISCO-4 of the role, when known. */
  isco4?: string;
  /** Measured facts from the profile (quiz), offered in "Add from profile". */
  facts?: { text: string }[];
}

export interface Candidate {
  text: string;
  reqIds: string[];
  hasFact: boolean;
  verb: boolean;
  score: number;
}

const PAID = new Set(["job", "freelance", "stagiu"]);
export const isPaid = (e: MasterExperience) => PAID.has(e.kind);

// ---------- which words prove a requirement ----------

/** The words that, in a sentence, show a requirement: its label, the ad's term, the profile skill that answers it and that skill's parts. */
export function termsFor(req: Req, profile: ResolvedProfile, packs: readonly Pack[] = []): string[] {
  const have = haveFor(req, profile);
  const parts = have ? [have.name, ...have.name.split(/\s*(?:&|,|\/|\+|\bși\b|\band\b)\s*/i)] : [];
  // Every word a pack knows for it: an English CV proves a Romanian ad's "furnizori" with "suppliers".
  const aliases = packs.flatMap((p) => Object.entries(p.skillAliases).filter(([, v]) => fold(v) === fold(req.label)).map(([k]) => k));
  return [...new Set([req.label, req.term ?? "", ...parts, ...aliases].map((t) => fold(t).trim()).filter((t) => t.length >= 3))];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function proves(sentence: string, terms: string[]): boolean {
  const f = fold(sentence);
  // Whole words, plurals allowed: "rest" is not "restaurant", "supplier" is "suppliers".
  return terms.some((t) => new RegExp(`(?:^|[^\\p{L}\\d])${escape(t)}(?:s|es|e|i|ii|uri|ul|a)?(?![\\p{L}\\d])`, "u").test(f));
}

// ---------- relevance ----------

export function endedYearsAgo(e: MasterExperience, now: Date): number {
  return e.endYear === null ? 0 : now.getFullYear() - e.endYear;
}

/** Σ weight of the reqs it proves + 2 in the job's ISCO group + 1 if it ended under 3 years ago. */
export function relevance(e: MasterExperience, reqs: Req[], terms: Map<string, string[]>, group: string | null, now: Date): number {
  const text = `${e.role} ${e.description} ${e.result}`;
  const proved = reqs.filter((r) => proves(text, terms.get(r.skillId) ?? [])).reduce((a, r) => a + r.weight, 0);
  return proved + (group && e.isco4?.startsWith(group) ? 2 : 0) + (endedYearsAgo(e, now) < 3 ? 1 : 0);
}

/** Newest first, as recruiters read: ongoing on top, then by end, then by start. */
export const byPeriod = (a: MasterExperience, b: MasterExperience) =>
  (b.endYear ?? 9999) - (a.endYear ?? 9999) || (b.endMonth ?? 12) - (a.endMonth ?? 12) || b.startYear - a.startYear || (b.startMonth ?? 1) - (a.startMonth ?? 1);

// ---------- bullets ----------

type VerbLang = { past: string[]; to_past: Record<string, string> };
const V = VERBS as unknown as { en: VerbLang; ro: VerbLang };
const MAX = 160;

/** Sentences of a description and result: "Rezultate:" blocks and line breaks split too. */
const CONNECTOR = /^(?:since then|then|also|later|afterwards|apoi|de asemenea|în plus|in plus|ulterior)[,:]?\s+/i;

export function sentencesOf(text: string): string[] {
  return text
    .replace(/\b(?:Rezultate|Results)\s*:\s*/gi, "\n")
    .split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}\d])/u)
    .map((s) => s.trim().replace(CONNECTOR, "").replace(/[.;,\s]+$/, ""))
    .filter((s) => s.split(/\s+/).length >= 4);
}

/** Starts with an action verb, in the past: "Leading a team…" → "Led a team…". The rest stays the person's words. */
export function withVerb(sentence: string): { text: string; verb: boolean } {
  // A short sentence has few small words to tell its language: both lists, the likelier first.
  const first = jobLang(sentence);
  const dicts = [V[first], V[first === "ro" ? "en" : "ro"]];
  const f = fold(sentence);
  for (const dict of dicts) {
    if (dict.past.some((p) => f.startsWith(`${fold(p)} `))) return { text: sentence[0].toUpperCase() + sentence.slice(1), verb: true };
  }
  for (const dict of dicts) {
    const k = Object.keys(dict.to_past).sort((a, b) => b.length - a.length).find((key) => f.startsWith(`${key} `));
    if (k) return { text: `${dict.to_past[k]}${sentence.slice(k.length)}`, verb: true };
  }
  return { text: sentence[0].toUpperCase() + sentence.slice(1), verb: false };
}

/** At most 160 characters, cut at a clause and never before the fact. */
export function shorten(sentence: string, factAt = -1): string {
  if (sentence.length <= MAX) return sentence;
  const cuts = [...sentence.matchAll(/[;,—–]\s|\s(?:and|și|plus|while|including)\s/g)].map((m) => m.index!).filter((i) => i <= MAX && i > factAt && i > 40);
  if (cuts.length) return sentence.slice(0, cuts.at(-1)).trim();
  const words = sentence.slice(0, MAX).replace(/\s+\S*$/, "");
  return words;
}

const FACT_RE = /\d/;

export function candidatesOf(e: MasterExperience, reqs: Req[], terms: Map<string, string[]>): Candidate[] {
  const seen = new Set<string>();
  const factsSeen = new Set<string>();
  const out: Candidate[] = [];
  for (const raw of [...sentencesOf(e.result), ...sentencesOf(e.description)]) {
    const facts = extractFacts(raw, e.id).filter((f) => f.kind !== "time");
    const factAt = facts.length ? raw.search(FACT_RE) : -1;
    const { text: verbed, verb } = withVerb(raw);
    const text = shorten(verbed, factAt + (verbed.length - raw.length));
    const key = fold(text).replace(/[^\p{L}\d]+/gu, " ").trim();
    // The same sentence in the result and the description, or one inside another: once.
    if (seen.has(key) || [...seen].some((s) => s.includes(key) || key.includes(s))) continue;
    seen.add(key);
    const reqIds = reqs.filter((r) => proves(text, terms.get(r.skillId) ?? [])).map((r) => r.skillId);
    const kept = extractFacts(text, e.id).filter((f) => f.kind !== "time");
    const hasFact = kept.length > 0;
    // The same number said twice ("200+ covers a night" in the result and the description): once.
    const sig = kept.map((f) => `${f.value}|${f.kind}`);
    if (sig.length && sig.every((x) => factsSeen.has(x))) continue;
    sig.forEach((x) => factsSeen.add(x));
    out.push({ text, reqIds, hasFact, verb, score: 3 * reqIds.length + (hasFact ? 2 : 0) + (verb ? 1 : 0) });
  }
  // Stable: equal scores keep the person's order.
  return out.map((c, i) => ({ c, i })).sort((a, b) => b.c.score - a.c.score || a.i - b.i).map(({ c }) => c);
}

export type JobReqs = ParsedJob["reqs"];
