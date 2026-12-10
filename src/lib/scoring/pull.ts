import { DOMAINS, type DomainId } from "@/lib/quiz/domains";
import type { QuizAnswers } from "@/lib/quiz/schema";
import type { ProfileResult } from "@/lib/analysis/build";
import { fitScore, isExploreRole } from "./fit";
import { laneFor } from "@/lib/cv/lanes";
import { fold } from "@/lib/cv/rules/text";
import KEYWORDS from "@/lib/cv/dictionaries/domain-keywords.json";
import SYNONYMS from "@/lib/cv/dictionaries/title-synonyms.json";

/**
 * How much a role pulls before the person says (1–5, in halves), and why.
 *
 *   e      mean "liked it" of the experiences in the role's domain; 3 when none is rated
 *   dial   +0.75 picked on the Dial, +0.25 more when picked first
 *   goal   +0.5 the goal text names the role (or a synonym of its title)
 *   avoid  −1 "nu mai vreau / not again / no more / fără" within 5 words of a domain or role word
 *   cold   −0.5 no experience in that domain and not picked
 *   recent +0.25 the most recent experience is in this domain
 *   held   +0.5 the same title held in the last two years
 *   side   −0.5 a side door from the trade (consultant, instructor…), not a step on its ladder
 *
 * "held" and "side" go beyond the brief: without them a chef's top roles all
 * land on the same value and the map is a line again.
 */

export interface PullRole {
  role: string;
  /** Dial domains the role belongs to. */
  areas: readonly string[];
  adjacent?: boolean;
}

export type PullQuiz = Pick<QuizAnswers, "domains" | "experiences" | "goals">;

export interface PullEstimate {
  pull: number;
  why: string[];
}

const words = (s: string) => fold(s).split(/[^\p{L}\d+#]+/u).filter(Boolean);
const has = (text: string, phrase: string) => new RegExp(`(?:^|[^\\p{L}\\d])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^\\p{L}\\d])`, "u").test(text);

const NEGATION = /\b(?:nu mai vreau|nu mai|not again|no more|never again|fara|without)\b/g;

/** The words that name a domain: its keywords and its names on the Dial. */
function domainWords(areas: readonly string[]): string[] {
  const out: string[] = [];
  for (const a of areas) {
    out.push(...((KEYWORDS as Record<string, string[]>)[a] ?? []).map(fold));
    const d = DOMAINS.find((x) => x.id === a);
    if (d) out.push(...words(`${d.short} ${d.name}`).filter((w) => w.length > 3 && !["si", "și"].includes(w)));
  }
  return [...new Set(out)];
}

/** "Head Chef" → its synonym group ("chef", "executive chef", "bucatar sef"…), and its own longer words. */
function roleNames(role: string): string[] {
  const r = fold(role).replace(/\s*\(.*\)\s*/g, " ").trim();
  const group = (SYNONYMS as string[][]).find((g) => g.some((t) => fold(t) === r));
  return [...new Set([r, ...(group ?? []).map(fold).filter((t) => t.length >= 3)])];
}

/**
 * The negations and up to 5 words after them, in the same clause: "nu mai
 * vreau în IT, vreau bucătărie" avoids IT, not the kitchen. "Not again" and
 * "never again" look back instead: "Head chef? Never again."
 */
const CLAUSE_END = /[,.;!?]|\s(?:dar|ci|but|vreau|want|prefer|ci doar)\s/;
function avoided(text: string, terms: string[]): boolean {
  const near = (window: string) => terms.some((t) => t && has(window, t));
  for (const m of text.matchAll(NEGATION)) {
    const rest = ` ${text.slice(m.index! + m[0].length)}`;
    const cut = rest.search(CLAUSE_END);
    if (near((cut < 0 ? rest : rest.slice(0, cut)).split(/\s+/).filter(Boolean).slice(0, 5).join(" "))) return true;
    if (/again/.test(m[0]) && near(text.slice(0, m.index).split(/[.;!?]/).pop()!.split(/\s+/).slice(-5).join(" "))) return true;
  }
  return false;
}

const half = (n: number) => Math.round(n * 2) / 2;

export function estimatePull(r: PullRole, quiz: PullQuiz, now = new Date().getFullYear()): PullEstimate {
  const why: string[] = [];
  const work = quiz.experiences.filter((e) => e.kind !== "curs");
  const inDomain = work.filter((e) => r.areas.includes(laneFor(e)));

  const rated = inDomain.filter((e) => e.enjoyment !== null);
  let pull = 3;
  if (rated.length) {
    pull = rated.reduce((a, e) => a + e.enjoyment!, 0) / rated.length;
    const top = [...rated].sort((a, b) => b.enjoyment! - a.enjoyment!)[0];
    why.push(`${pull >= 3.5 ? "Ți-a plăcut" : pull <= 2.5 ? "Nu prea ți-a plăcut" : "Așa și așa"} (${Math.round(pull * 10) / 10}) la ${top.organization || top.role}`);
  }

  const ranks = r.areas.map((a) => quiz.domains.indexOf(a as DomainId)).filter((i) => i >= 0);
  if (ranks.length) {
    const first = Math.min(...ranks) === 0;
    pull += first ? 1 : 0.75;
    why.push(first ? "Ales primul pe Dial" : "Ales pe Dial");
  } else if (!inDomain.length) {
    pull -= 0.5;
    why.push("Domeniu nou, neales pe Dial");
  }

  const goal = fold(`${quiz.goals.mainGoal} ${quiz.goals.interests}`);
  const names = roleNames(r.role);
  if (goal.trim() && names.some((n) => has(goal, n))) {
    pull += 0.5;
    why.push("Se potrivește cu obiectivul tău");
  }
  const said = fold([quiz.goals.mainGoal, quiz.goals.interests, quiz.goals.drainers, quiz.goals.dealBreakers].join(" . "));
  if (avoided(said, [...domainWords(r.areas), ...names, ...words(r.role).filter((w) => w.length > 3)])) {
    pull -= 1;
    why.push("Ai scris că nu mai vrei asta");
  }

  const latest = [...work].sort((a, b) => (b.endYear ?? now + 1) - (a.endYear ?? now + 1) || b.startYear - a.startYear)[0];
  if (latest && r.areas.includes(laneFor(latest))) {
    pull += 0.25;
    why.push("Cea mai recentă experiență e aici");
  }

  const title = fold(r.role);
  const held = inDomain.some((e) => (e.endYear ?? now) >= now - 2 && fold(e.role).split(/\s*[&/,]\s*/).some((t) => t === title || `${t} chef` === title || t.endsWith(` ${title}`)));
  if (held) {
    pull += 0.5;
    why.push("Ai avut titlul ăsta în ultimii 2 ani");
  }
  if (r.adjacent) {
    pull -= 0.5;
    why.push("Ușă laterală din meserie, nu o treaptă");
  }

  return { pull: Math.min(5, Math.max(1, half(pull))), why };
}

/** The Dial domains of a role the catalog doesn't hold: the lane its title and area read as. */
export const areasFromTitle = (role: string, area: string): string[] => [laneFor({ role, organization: area })];

type NewDirection = ProfileResult["directions"][number];

/** The direction with the person's own pull from the last version, when they set one for the same role. */
export function keepPull(d: NewDirection, previous: { role: string; interest: number | null }[]): NewDirection & { interest?: number } {
  const own = previous.find((p) => p.interest !== null && p.role.trim().toLowerCase() === d.role.trim().toLowerCase())?.interest;
  if (own === undefined || own === null) return d;
  return { ...d, interest: own, fit: fitScore(d.fitParts, own), explore: isExploreRole(own, d.fitParts) };
}


/** More than this share of estimated roles on one pull: the map is flat and says nothing. */
export const FLAT_SHARE = 0.7;
export const SPREAD_WHY = "Estimat după Dial și potrivire";

/**
 * A flat map (B2): when most estimated pulls are equal, they are spread by rank
 * instead. The top Dial field starts at 5, the second at 4, wild cards and the
 * rest at 3; inside each start the best third by fit keeps it, the middle third
 * gets half a point less, the last third a point less. Pulls the person set
 * never move. Returns the new pull per id, or null when the map isn't flat.
 */
export function spreadFlat(roles: readonly { id: number; pull: number; estimated: boolean; fit: number; dialRank: number; unexpected: boolean }[]): Map<number, number> | null {
  const est = roles.filter((r) => r.estimated);
  if (est.length < 4) return null;
  const counts = new Map<number, number>();
  for (const r of est) counts.set(r.pull, (counts.get(r.pull) ?? 0) + 1);
  if (Math.max(...counts.values()) <= FLAT_SHARE * est.length) return null;
  const base = (r: (typeof est)[number]) => (r.unexpected ? 3 : r.dialRank === 0 ? 5 : r.dialRank === 1 ? 4 : 3);
  const out = new Map<number, number>();
  for (const b of [5, 4, 3]) {
    const group = est.filter((r) => base(r) === b).sort((x, y) => y.fit - x.fit || x.id - y.id);
    group.forEach((r, i) => out.set(r.id, Math.max(1, b - (i < group.length / 3 ? 0 : i < (2 * group.length) / 3 ? 0.5 : 1))));
  }
  return out;
}
