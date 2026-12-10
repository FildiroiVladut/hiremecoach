import ACTIVITIES from "./dictionaries/activities.json";
import { fold } from "./rules/text";
import type { Lang } from "./freetext";

/**
 * "What you did" chips: keywords in the title, the company, the sector and the
 * person's own words point at short activity phrases. One phrase from each
 * matching group in turn, so "Analyst at a CRM job in solar" opens with one
 * CRM, one analysis and one solar phrase.
 */

interface Group {
  keys: string[];
  en: string[];
  ro: string[];
}
const GROUPS = (ACTIVITIES as { groups: Group[] }).groups.map((g) => ({
  ...g,
  re: new RegExp(`(?<![\\p{L}\\d])(?:${g.keys.map((k) => fold(k).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}])`, "gu"),
}));

/**
 * The groups a text points at. A group whose words only appear inside an
 * earlier, more specific match is left out: the "chef" in "private chef"
 * doesn't add line-cook phrases.
 */
function matching(text: string) {
  const taken: [number, number][] = [];
  const out: { group: (typeof GROUPS)[number]; word: string }[] = [];
  for (const g of GROUPS) {
    const hits = [...text.matchAll(g.re)].filter((m) => !taken.some(([a, b]) => m.index >= a && m.index + m[0].length <= b));
    if (!hits.length) continue;
    out.push({ group: g, word: hits[0][0] });
    for (const m of text.matchAll(g.re)) taken.push([m.index, m.index + m[0].length]);
  }
  return out;
}

export interface ActivitySource {
  role: string;
  organization: string;
  sector?: string;
  description?: string;
}

/** The words that matched, for the caption: Suggested from "analyst", "CRM" and "solar". */
export function activityHits(e: ActivitySource): string[] {
  return matching(textOf(e)).map((m) => m.word);
}

/**
 * What to match: the title, the company and the sector. The person's own words
 * count only when those say nothing: "went back to the kitchen" in an IT
 * project manager's description is not a kitchen job.
 */
function textOf(e: ActivitySource): string {
  const head = fold([e.role, e.organization, e.sector ?? ""].join(" "));
  return matching(head).length ? head : fold(`${head} ${e.description ?? ""}`);
}

/** Up to `limit` phrases, without those already picked. */
export function suggestActivities(e: ActivitySource, lang: Lang = "en", picked: string[] = [], limit = 5): string[] {
  const lists = matching(textOf(e)).map((m) => m.group[lang]);
  const have = new Set(picked.map((p) => fold(p)));
  const out: string[] = [];
  for (let i = 0; out.length < limit && lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      const p = l[i];
      if (p && !have.has(fold(p)) && !out.some((o) => fold(o) === fold(p))) out.push(p);
      if (out.length === limit) break;
    }
  }
  return out;
}

/** "CRM data entry & cleanup, sales reports & KPIs and solar offers & quotes." */
export function summaryFrom(activities: string[], lang: Lang = "en"): string {
  if (!activities.length) return "";
  const soft = activities.map((a, i) => (i === 0 || /^\p{Lu}{2}/u.test(a) ? a : a.charAt(0).toLowerCase() + a.slice(1)));
  const and = lang === "ro" ? " și " : " and ";
  const body = soft.length === 1 ? soft[0] : `${soft.slice(0, -1).join(", ")}${and}${soft[soft.length - 1]}`;
  return `${body}.`;
}

/** English or Romanian, from the most common small words of a CV or a sentence. */
export function langOf(text: string): Lang {
  const f = fold(text);
  const en = f.match(/\b(?:the|and|with|for|of|in|at|my|led|managed|built|worked)\b/g)?.length ?? 0;
  const ro = f.match(/\b(?:si|cu|pentru|de|la|am|in|din|pe|care|un|o)\b/g)?.length ?? 0;
  return en > ro ? "en" : "ro";
}
