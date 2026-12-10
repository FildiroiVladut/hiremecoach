import PLACES from "@/lib/cv/rules/dictionaries/places.json";
import SECTIONS from "@/lib/cv/rules/dictionaries/sections.json";
import { fold } from "@/lib/cv/rules/text";

/**
 * Is this a skill, or a fragment that landed in a skills list? A sidebar of a
 * two-column CV, an AI reading the raw PDF or an older reader can hand over
 * places ("Bucharest"), numbers ("000+ guests"), headings ("RANGE OF
 * EXPERIENCE"), single events ("Wedding") or awards ("MICHELIN Guide").
 * One check, used wherever a skill name enters: CV import, a saved draft,
 * and the analysis' own list.
 */

const placeSet = new Set([...PLACES.cities, ...PLACES.countries, ...PLACES.remote].map(fold));
const headingSet = new Set(
  Object.entries(SECTIONS)
    .filter(([k]) => k !== "_note")
    .flatMap(([, v]) => v as string[])
    .map(fold),
);
// Headings a CV sidebar uses that are not sections the reader splits on.
const SIDEBAR = /^(?:range of experience|areas? of expertise|key (?:skills|strengths|achievements)|core (?:skills|competenc(?:e|ies))|highlights|at a glance|personal (?:details|info(?:rmation)?)|details|references?|contact(?: me)?|hobbies|interests|about me|profile|summary)$/;
/** One event is something that happened, not a skill: "Banqueting & large events" is, "Wedding" isn't. */
const EVENT = /^(?:weddings?|nunt[aăi]|botez(?:uri)?|party|parties|petreceri?|gala|galas|conferences?|conferint[aăe]|festivals?|festival(?:uri)?|brunch(?:es)?|banquet)$/;
const AWARD = /michelin|gambero rosso|\bjre\b|jeunes restaurateurs|gault\s*&?\s*millau|50 best|bib gourmand|\btoques?\b|world'?s best|\baward|\bpremi(?:u|at)/i;
const CONTACT = /@|https?:|www\.|\.(?:com|ro|net|org)\b|\+?\d[\d\s().-]{7,}/i;

/** Words a list item never starts or ends with: what's left of a sentence cut in two. */
const FUNCTION = "a|an|the|by|to|in|into|of|for|from|at|on|with|and|or|as|other|some|per|via|si|cu|de|la|in|din|pe|pentru|sau|alte|un|o";
const CUT_START = new RegExp(`^(?:${FUNCTION})\\s`, "i");
const CUT_END = new RegExp(`\\s(?:${FUNCTION}|\\d[\\d.,]*\\+?)$`, "i");
/** Places and crowds, not skills: "high-end night clubs", "cities", "a 600-guest…". */
const VENUE = /(?:^|\s)(?:night ?clubs?|clubs|bars|pubs|hotels|resorts|venues|villas|yachts|restaurants|cities|countries|towns|guests|clients|customers|places|locations|ora[sș]e|[tț][aă]ri|clien[tț]i|localuri)$/i;
const CROWD = /\d[\d.,]*\+?[-\s]?(?:guests?|people|persons?|pax|covers?|staff|cooks?|seats?|invita[tț]i|persoane|oameni|locuri)\b/i;

export type SkillProblem = "empty" | "too-long" | "number" | "place" | "heading" | "event" | "award" | "contact" | "fragment" | "venue";

/** Why a name is not a skill, or null when it is one. */
export function skillProblem(raw: string): SkillProblem | null {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < 2 || !/\p{L}/u.test(name)) return "empty";
  if (name.length > 60 || name.split(" ").length > 8) return "too-long";
  if (CONTACT.test(name)) return "contact";
  // "000+ guests", "50–60 covers", "15 staff": a measure, not a skill. "3D modelling" and "C++" stay.
  if (/^\W*\d[\d.,]*\s*(?:\+|%|[-–]\s*\d)/.test(name) || /^\d{2,}\b/.test(name)) return "number";
  if (CROWD.test(name)) return "number";
  if (AWARD.test(name)) return "award";
  // A sentence cut in two by a sidebar or a line break: "a weekend", "Menus and team training in other".
  if (CUT_START.test(name) || CUT_END.test(name)) return "fragment";
  const f = fold(name).replace(/[.:]+$/, "");
  if (placeSet.has(f) || f.split(/\s*,\s*/).every((p) => placeSet.has(p))) return "place";
  if (headingSet.has(f) || SIDEBAR.test(f)) return "heading";
  // A heading in capitals: "RANGE OF EXPERIENCE". Short acronyms (SQL, HACCP, UI/UX) stay.
  if (name.length > 6 && /\s/.test(name) && name === name.toUpperCase() && /\p{Lu}{3}/u.test(name)) return "heading";
  if (EVENT.test(f)) return "event";
  if (VENUE.test(f)) return "venue";
  // "by referral": how work came, not a skill.
  if (/^(?:by|through|prin|via) /.test(f) || /^(?:by )?referrals?$/.test(f)) return "fragment";
  return null;
}

export const isSkillName = (name: string) => skillProblem(name) === null;

/** A list of skills without the fragments, each name once (case and spacing ignored). */
export function cleanSkills<T extends { name: string }>(skills: T[]): T[] {
  const seen = new Set<string>();
  return skills.filter((s) => {
    const key = fold(s.name.replace(/\s+/g, " ").trim());
    if (!isSkillName(s.name) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
