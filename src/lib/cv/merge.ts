import { fold } from "./rules/text";
import type { SourceEntry } from "./entry";
import { QUANTITY } from "@/lib/analysis/synonyms";
import { extractFacts, unionFacts } from "./facts";
import SYNONYMS from "./dictionaries/title-synonyms.json";

/**
 * Several sources tell the same job: the chef CV, the LinkedIn export, a
 * sentence on the command line. They become one block when the company and
 * the time agree; when only the title and time agree and one side has no
 * company, the person is asked. Each field of a block comes from the source
 * most sure of it, and the block remembers which, so removing a source can
 * rebuild it from the others.
 */

// ---------- similarity ----------

/** Jaro-Winkler similarity, 0..1. */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a ? 1 : 0;
  if (!a || !b) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aHit = new Array<boolean>(a.length).fill(false);
  const bHit = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - window); j < Math.min(b.length, i + window + 1); j++) {
      if (bHit[j] || a[i] !== b[j]) continue;
      aHit[i] = bHit[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let t = 0;
  for (let i = 0, j = 0; i < a.length; i++) {
    if (!aHit[i]) continue;
    while (!bHit[j]) j++;
    if (a[i] !== b[j]) t++;
    j++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

const LEGAL = /(?<![\p{L}\d])(?:s\.?r\.?l\.?|s\.?a\.?|ltd|gmbh|inc|llc|pfa|ii|sas|bv|plc)(?![\p{L}\d])/gu;
const GENERIC = /(?<![\p{L}\d])(?:restaurant|bistro|the|company|compania|firma|cafe|bar|hotel|club|group|grup)(?![\p{L}\d])/gu;

/**
 * "Grano Restaurant S.R.L., Bucharest" → "grano", "Barko · Râmnicu" → "barko".
 * The place after a comma or a "·" is not part of the name.
 */
export const normOrg = (s: string) =>
  fold(s.split(/\s*,\s*|\s+·\s+/)[0] ?? "")
    .replace(/[’'`´]/g, "")
    .replace(LEGAL, " ")
    .replace(GENERIC, " ")
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();

const tokens = (s: string) => new Set(s.split(" ").filter(Boolean));
const jaccard = (a: string, b: string) => {
  const x = tokens(a);
  const y = tokens(b);
  const both = [...x].filter((t) => y.has(t)).length;
  return both / (x.size + y.size - both || 1);
};

/** How alike two company names are; 0 when either is missing. */
export function orgScore(a: string, b: string): number {
  const x = normOrg(a);
  const y = normOrg(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  if (short.length >= 3 && ` ${long} `.includes(` ${short} `)) return 1;
  return Math.max(jaroWinkler(x, y), jaccard(x, y));
}

const CANON = new Map<string, string>();
for (const group of SYNONYMS as string[][]) for (const t of group) CANON.set(t, group[0]);

export const normTitle = (s: string) => {
  const t = fold(s).replace(/&/g, " ").replace(/[^\p{L}\d]+/gu, " ").replace(/\s+/g, " ").trim();
  return CANON.get(t) ?? t;
};

/** How alike two titles are, after synonyms ("Executive & Head Chef" ~ "Head Chef"). */
export function titleScore(a: string, b: string): number {
  const x = normTitle(a);
  const y = normTitle(b);
  if (!x || !y) return 0;
  return jaroWinkler(x, y);
}

interface Span {
  start: string | null;
  end: string | null;
  ongoing: boolean;
}

const month = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7) || 1) - 1;

/** Months [from, to] of a period, both included; a year-only start or end covers the whole year. */
export function monthsOf(p: Span, now = new Date()): [number, number] | null {
  if (!p.start) return null;
  const from = p.start.length === 4 ? Number(p.start) * 12 : month(p.start);
  const to = p.ongoing || !p.end ? now.getFullYear() * 12 + now.getMonth() : p.end.length === 4 ? Number(p.end) * 12 + 11 : month(p.end);
  return [from, Math.max(from, to)];
}

/** The shared time over the shorter of the two periods: 1 when one lies inside the other. */
export function overlap(a: Span, b: Span, now = new Date()): number {
  const x = monthsOf(a, now);
  const y = monthsOf(b, now);
  if (!x || !y) return 0;
  const shared = Math.min(x[1], y[1]) - Math.max(x[0], y[0]) + 1;
  return shared <= 0 ? 0 : shared / Math.min(x[1] - x[0] + 1, y[1] - y[0] + 1);
}

// ---------- decision ----------

export type Decision = "merge" | "ask" | "conflict" | "new";

type Comparable = Pick<SourceEntry, "role" | "organization" | "start" | "end" | "ongoing">;

/**
 * | condition                                                         | action   |
 * | org ≥ 0.88 and (overlap ≥ 0.5 or (title ≥ 0.85 and overlap > 0))    | merge    |
 * | one side has no organization, title ≥ 0.85, overlap ≥ 0.5           | ask      |
 * | org ≥ 0.88, title ≥ 0.85, both dated, no shared month               | conflict |
 * | anything else                                                       | new      |
 *
 * conflict: one job told with two periods ("Nion 2019–2020" and "Nion
 * 2022–2024"). It stays one block and the person picks a period, or says it
 * was two stints.
 */
export function decide(a: Comparable, b: Comparable, now = new Date()): Decision {
  const org = orgScore(a.organization, b.organization);
  const title = titleScore(a.role, b.role);
  const time = overlap(a, b, now);
  if (org >= 0.88 && (time >= 0.5 || (title >= 0.85 && time > 0))) return "merge";
  if ((!normOrg(a.organization) || !normOrg(b.organization)) && title >= 0.85 && time >= 0.5) return "ask";
  if (org >= 0.88 && title >= 0.85 && a.start && b.start && time === 0) return "conflict";
  return "new";
}

/** The best block for an entry among the candidates, and what to do with it. */
export function bestMatch<T extends Comparable & { blocked?: boolean }>(
  entry: Comparable,
  blocks: readonly T[],
  now = new Date(),
): { decision: Decision; index: number } {
  let best = { decision: "new" as Decision, index: -1, score: -1 };
  blocks.forEach((b, index) => {
    if (b.blocked) return;
    const decision = decide(b, entry, now);
    if (decision === "new") return;
    const score = (decision === "merge" ? 3 : decision === "conflict" ? 2 : 1) + orgScore(b.organization, entry.organization) + overlap(b, entry, now);
    if (score > best.score) best = { decision, index, score };
  });
  return { decision: best.decision, index: best.index };
}

// ---------- combining ----------

export type MergedField = "kind" | "role" | "organization" | "location" | "period" | "description";

export interface Combined extends Omit<SourceEntry, "id" | "source" | "roleOptions" | "orgOptions"> {
  roleOptions: string[];
  orgOptions: string[];
  /** The source each field was taken from. */
  from: Partial<Record<MergedField, string>>;
}

/**
 * How much a description says: facts with numbers count most, then sentences,
 * then length. Merged blocks keep the richest one whole, never a patchwork.
 */
export const richness = (s: string) =>
  (s.match(/\d+[\d.,%+–-]*/g)?.length ?? 0) * 3 + s.split(/(?<=[.!?;])\s+/).filter((x) => x.trim().length > 12).length * 2 + Math.min(s.length, 600) / 100;

/** A sentence or clause that measures the work: "Led a 15-person brigade", "100+ covers a day", "4.8+ ratings". */
const numbersIn = (s: string) => s.match(/\d+(?:[.,]\d+)?/g) ?? [];
const factsIn = (s: string) =>
  s
    .split(/(?<=[.!?])\s+|;\s*|\n+/)
    .map((t) => t.trim().replace(/[.;,\s]+$/, ""))
    .filter((t) => QUANTITY.test(t));

export const FACTS_LABEL = "Rezultate:";

/**
 * The kept description stays whole, but no measured fact is lost: one that
 * another source states, with a number the kept text doesn't have, is added
 * under "Rezultate:" ("up to 15 guests a day" from the other CV).
 */
export function withFacts(description: string, result: string, entries: SourceEntry[]): string {
  const kept = new Set(numbersIn(`${description} ${result}`));
  const extra: string[] = [];
  for (const e of entries) {
    for (const fact of factsIn(`${e.description}\n${e.result}`)) {
      const nums = numbersIn(fact);
      if (nums.every((n) => kept.has(n))) continue;
      extra.push(fact.charAt(0).toUpperCase() + fact.slice(1));
      for (const n of nums) kept.add(n);
    }
  }
  if (!extra.length) return description;
  const base = description.trim();
  return `${base}${base ? "\n\n" : ""}${FACTS_LABEL} ${extra.join("; ")}.`;
}

/** Picks the entry most sure of a field; on a tie the longer text, or the more precise period. */
function pick(entries: SourceEntry[], sure: (e: SourceEntry) => number, tie: (e: SourceEntry) => number): SourceEntry {
  return [...entries].sort((a, b) => sure(b) - sure(a) || tie(b) - tie(a))[0];
}

/** One block from all the entries that tell it. */
export function combine(entries: SourceEntry[]): Combined {
  const kind = pick(entries, (e) => e.kindSure, () => 0);
  const role = pick(entries, (e) => (e.role ? e.roleSure : -1), (e) => e.role.length);
  const org = pick(entries, (e) => (e.organization ? e.orgSure : -1), (e) => e.organization.length);
  const place = pick(entries, (e) => (e.location ? 1 : 0), (e) => e.location.length);
  // On a tie, months beat years, then the narrower period: "2019 – 2020" over a shared "2017 – 2020".
  const months = (e: SourceEntry) => monthsOf(e)?.reduce((a, b) => b - a) ?? 999;
  const period = pick(entries, (e) => (e.start ? e.periodSure : -1), (e) => (e.yearOnly ? 0 : 1000) - months(e));
  const sector = entries.find((e) => e.sector)?.sector ?? "";
  const richest = pick(entries, (e) => (e.description ? richness(e.description) : -1), (e) => e.description.length);
  const result = pick(entries, (e) => (e.result ? richness(e.result) : -1), () => 0).result;
  const description = withFacts(richest.description, result, entries);
  const container = entries.every((e) => e.container);
  // Every source's facts, the summary's cut or not; removing a source rebuilds them.
  const facts = unionFacts(entries.map((e) => (e.facts ?? extractFacts(`${e.description}\n${e.result}`, "")).map((f) => ({ ...f, from: e.source }))));
  return {
    kind: kind.kind,
    kindSure: kind.kindSure,
    role: role.role,
    roleSure: role.role ? role.roleSure : 0,
    roleOptions: [...new Set(entries.flatMap((e) => e.roleOptions))],
    organization: org.organization,
    orgSure: org.organization ? org.orgSure : 0,
    orgOptions: [...new Set(entries.flatMap((e) => e.orgOptions))],
    location: place.location,
    sector,
    start: period.start,
    end: period.end,
    ongoing: period.ongoing,
    yearOnly: period.yearOnly,
    periodSure: period.start ? period.periodSure : 0,
    description,
    result,
    container: container || undefined,
    secondedFrom: entries.find((e) => e.secondedFrom)?.secondedFrom,
    recognitions: [...new Set(entries.flatMap((e) => e.recognitions))],
    facts,
    guess: period.guess ?? entries.find((e) => e.guess)?.guess,
    months: entries.find((e) => e.months)?.months,
    from: {
      kind: kind.source,
      role: role.role ? role.source : undefined,
      organization: org.organization ? org.source : undefined,
      location: place.location ? place.source : undefined,
      period: period.start ? period.source : undefined,
      description: description ? richest.source : undefined,
    },
  };
}
