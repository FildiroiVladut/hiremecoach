import { FIELDS, fieldById } from "@/data/esco/fields";
import { fold } from "./rules/text";
import KEYWORDS from "./dictionaries/domain-keywords.json";

/**
 * Every experience sits on one lane of the timeline: a work domain from the
 * dial. Keywords in the title weigh 2, in the organization or sector 1; the
 * highest total wins, and with no match the lane is "altele".
 */

export const OTHER_LANE = "altele";
/** Studies get their own lane, under the work. */
export const STUDY_LANE = "studii";

/** Lane names: the dial's short words, a little longer where one word says too little. */
const LANE_NAMES: Record<string, string> = {
  hospitality: "HoReCa",
  software: "Software",
  sales: "Vânzări · CRM",
  support: "Suport · CS",
  operations: "Operațiuni",
  [OTHER_LANE]: "Altele",
  [STUDY_LANE]: "Studii",
};

export const laneName = (id: string) => LANE_NAMES[id] ?? fieldById(id)?.short ?? id;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const RULES = Object.entries(KEYWORDS as Record<string, string[]>).map(([lane, words]) => ({
  lane,
  pattern: new RegExp(`(?<![\\p{L}\\d])(?:${[...words].sort((a, b) => b.length - a.length).map((w) => escape(fold(w))).join("|")})(?![\\p{L}\\d])`, "gu"),
}));

const hits = (text: string, pattern: RegExp) => (text ? (fold(text).match(pattern)?.length ?? 0) : 0);

/**
 * The lane an experience belongs on: its ESCO occupation's field when it has
 * one (round 5, E5), else keywords in its title, organization and sector.
 */
export function laneFor(e: { role: string; organization: string; sector?: string; occupation?: { field: string } | null }): string {
  if (e.occupation?.field) return e.occupation.field;
  let best = OTHER_LANE;
  let top = 0;
  for (const { lane, pattern } of RULES) {
    const score = 2 * hits(e.role, pattern) + hits(e.organization, pattern) + hits(e.sector ?? "", pattern);
    if (score > top) {
      top = score;
      best = lane;
    }
  }
  return best;
}

/**
 * Lanes in timeline order: the domains picked on the dial, in wheel order,
 * then the other lanes that hold experiences, "altele" last.
 */
export function laneOrder(picked: readonly string[], used: readonly string[]): string[] {
  const wheel = FIELDS.map((d) => d.id as string);
  const pickedInOrder = wheel.filter((id) => picked.includes(id));
  const others = wheel.filter((id) => !picked.includes(id) && used.includes(id));
  return [...pickedInOrder, ...others, ...[OTHER_LANE, STUDY_LANE].filter((l) => used.includes(l))];
}
