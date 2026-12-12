import type { Pack } from "./pack";
import { packForIsco, pickPacks } from "./pack";
import type { Esco } from "./esco";
import { FIELDS } from "@/data/esco/fields";
import { occupationOf } from "./parse";
import { adKey, pickDirections, TOP_ROLES } from "./queries";
import { rankScore } from "./plans";

/**
 * What the feed searches for and what it keeps close: the person's own
 * directions, not one title, and only jobs in their fields up front.
 */

/** Requirements an ad must name before a poor skills match counts as "low" (SPEC Phase 1). */
export const LOW_MIN_STATED = 3;

/** A job under this, or outside the person's fields, waits in "Prea departe". */
export const MAIN_MIN = 50;
export { TOP_ROLES } from "./queries";

export interface RoleLite {
  role: string;
  fit: number;
  following: boolean;
  /** A wild card (Surprinde-mă): searched only when followed, but always "near". */
  unexpected: boolean;
}

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

/** The top directions by fit, then every followed one; each title once. */
export function searchRoles(roles: readonly RoleLite[], max = TOP_ROLES): string[] {
  return pickDirections(roles, max).map((r) => r.role);
}

/** Company career boards (ATS) only make sense when the Dial has an office field. */
export const atsAllowed = (packs: readonly Pack[]) => packs.some((p) => p.id === "it" || p.id === "sales-pm");

export interface Gate {
  packs: Set<string>;
  /** ISCO 2-digit groups of the searched, followed and wild-card roles. */
  groups: Set<string>;
  /** ISCO codes of the fields picked on the Dial (lib/data/esco/fields): "261", "72", "1212"… */
  prefixes?: string[];
  /** The words of those roles' ESCO names, RO and EN, minus words any job has ("manager", "senior"…). */
  words?: Set<string>;
}

/** Words that say how senior or what kind of post, not what the job is: they link nothing. */
const GENERIC_WORDS = new Set(
  "manager head senior junior lead chief director officer specialist consultant assistant asistent technician tehnician worker operator engineer inginer agent executive coordinator coordonator sef principal staff expert adviser advisor consilier partner of de and the for in la si cu pe din al a".split(" "),
);
const wordsOf = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !GENERIC_WORDS.has(w));

const ACRONYMS: [string, string[]][] = [
  ["hr", ["human", "resources"]],
  ["pr", ["public", "relations"]],
  ["qa", ["quality", "assurance"]],
  ["it", ["information", "technology"]],
  ["ux", ["user", "experience"]],
];

/** The fields a job may come from and still be "near": the Dial, plus the roles the person searches, follows or got as wild cards. */
export function fieldGate(domains: readonly string[], roles: readonly RoleLite[], searched: readonly string[], allPacks: readonly Pack[], esco: Esco): Gate {
  const packs = new Set(pickPacks({ domains }, allPacks).map((p) => p.id).filter((id) => id !== "generic"));
  const groups = new Set<string>();
  const words = new Set<string>();
  // SPEC Phase 1: every field picked on the Dial counts, not only the ones with a hand pack (IT, sales, HoReCa).
  const prefixes = FIELDS.filter((f) => domains.includes(f.id)).flatMap((f) => f.isco);
  const titles = new Set([...searched, ...roles.filter((r) => r.following || r.unexpected).map((r) => r.role)]);
  for (const t of titles) {
    for (const w of wordsOf(t)) words.add(w);
    const occ = occupationOf(t, allPacks, esco).best;
    // Only a sure reading widens the gate: "Implementare software HoReCa" is no basketmaker, whatever a fuzzy match says.
    const o = occ && occ.confidence >= 0.6 ? esco.occupations.get(occ.escoId) : undefined;
    if (!o) continue;
    groups.add(o.isco4.slice(0, 2));
    for (const l of o.labels) for (const w of wordsOf(l)) words.add(w);
    const pack = packForIsco(o.isco4, allPacks);
    if (pack.id !== "generic") packs.add(pack.id);
  }
  // What titles write as letters: ESCO says "human resources", ads say "HR".
  for (const [short, long] of ACRONYMS) if (long.every((w) => words.has(w))) words.add(short);
  return { packs, groups, prefixes, words };
}

/**
 * A fetched job from outside the person's fields. A pasted job is never "too far": they chose it.
 * A job whose occupation the reader could not tell ("HR Business Partner") is judged by its title:
 * near when it shares a real word with the person's roles, too far otherwise.
 */
export function isTooFar(job: { source: string; packId: string; group: string | null; isco4?: string | null; title?: string }, gate: Gate): boolean {
  if (job.source === "paste") return false;
  const prefixes = gate.prefixes ?? [];
  if (!gate.packs.size && !gate.groups.size && !prefixes.length) return false;
  if (job.packId !== "generic" && gate.packs.has(job.packId)) return false;
  if (job.group && gate.groups.has(job.group)) return false;
  if (job.isco4 && prefixes.some((p) => job.isco4!.startsWith(p))) return false;
  if (!job.group) return !(job.title && wordsOf(job.title).some((w) => gate.words?.has(w)));
  return true;
}

/**
 * The deck up front, everything else in the drawer. Older than 45 days ("vechi", D2) or a salary
 * under the person's minimum (D4) → the drawer. An estimate under the minimum only sorts lower. "Low" = the ad names
 * requirements and none is the person's: only counted. An ad too short to
 * name any (skills only inferred) is listed, not counted as low.
 */
export function splitDeck<C extends { source: string; tooFar: boolean; stale?: boolean; floor?: string | null; stated: number; relation?: { almost: boolean } | null; match: { score: number; parts: { skills: number } } }>(cards: readonly C[], lowSkills: number) {
  const main: C[] = [];
  const far: C[] = [];
  const low: C[] = [];
  for (const c of cards) {
    const below = c.floor === "below";
    // SPEC D3: far below the person's rung, or another kind of place: "Aproape potrivite", with its reason.
    const almost = !!c.relation?.almost;
    if (c.source === "paste" || (c.match.score >= MAIN_MIN && !c.tooFar && !c.stale && !below && !almost)) main.push(c);
    // An old ad (D2), one paying under the minimum (D4), or an "almost" one waits with the far ones, whatever its skills.
    else if (c.stale || below || almost) far.push(c);
    // "Low" only when the ad names enough requirements to judge: a short ad naming one or two is no proof of a mismatch.
    else if (c.stated >= LOW_MIN_STATED && c.match.parts.skills < lowSkills) low.push(c);
    else far.push(c);
  }
  // In the drawer, jobs from the person's own fields come first (each group keeps its score order).
  far.sort((a, b) => Number(a.tooFar) - Number(b.tooFar));
  return { main, far, low };
}

/** "Jooble, 5 site-uri de firme": what was asked, for the empty deck. */
export function searchedSources(ran: readonly string[], names: ReadonlyMap<string, string>, atsBoards: number): string {
  const parts = [...new Set(ran)].filter((id) => id !== "ats").map((id) => names.get(id) ?? id);
  if (ran.includes("ats") && atsBoards) parts.push(`${atsBoards} ${atsBoards === 1 ? "site de firmă" : "site-uri de firme"}`);
  return [...new Set(parts)].join(", ");
}

/** The sources a board asks, before asking: in scope, with their keys, company boards only for office fields. */
export function askedSources<S extends { id: string; scope: "ro" | "remote" | "abroad"; needsKey?: string[] }>(
  sources: readonly S[],
  scope: { remote: boolean; abroad: boolean; off?: readonly string[] },
  env: Record<string, string | undefined>,
  ats: boolean,
): S[] {
  return sources.filter((s) => (s.scope === "ro" || (s.scope === "remote" ? scope.remote : scope.abroad)) && !s.needsKey?.some((k) => !env[k]) && (s.id !== "ats" || ats) && !scope.off?.includes(s.id));
}

export type SourceState = "wait" | "ok" | "error";

/** "Jooble ✓ · Site-uri de firme …": one line while the feed fills. */
export function statusLine(states: readonly { name: string; state: SourceState }[]): string {
  return states.map((s) => `${s.name} ${s.state === "ok" ? "✓" : s.state === "wait" ? "…" : "nu răspunde"}`).join(" · ");
}

/**
 * Cards from a source join the board: each job once (the newer card wins), best
 * score first. The same ad from a second source (title + company + city) is
 * dropped: the card already on the board stays.
 */
export function mergeCards<C extends { jobId: number; title: string; company: string; location: string; salaryEst?: { sink: boolean } | null; plan?: "A" | "B"; match: { score: number } }>(had: readonly C[], incoming: readonly C[]): C[] {
  const by = new Map(had.map((c) => [c.jobId, c]));
  const ads = new Map(had.filter((c) => c.company).map((c) => [adKey(c), c.jobId]));
  for (const c of incoming) {
    const twin = c.company ? ads.get(adKey(c)) : undefined;
    if (twin !== undefined && twin !== c.jobId) continue;
    by.set(c.jobId, c);
    if (c.company) ads.set(adKey(c), c.jobId);
  }
  // D4: an estimated salary under the minimum never hides a job; it only goes after the others.
  const sink = (c: C) => Number(!!c.salaryEst?.sink);
  // G2: a Plan B job sorts a band lower (rankScore): under Plan A jobs of similar fit.
  return [...by.values()].sort((a, b) => sink(a) - sink(b) || rankScore(b) - rankScore(a));
}

/**
 * "Remote · 26 țări" for a remote job's long country list; `full` keeps every
 * name for the title attribute. An office address ("Str. X, nr. 5, Sector 1,
 * București") is not a country list and stays as it is.
 */
export function placeLine(location: string, remote: boolean): { text: string; full?: string } {
  const parts = location.split(/\s*[,;|]\s*/).filter(Boolean);
  if (parts.length <= 3 || !(remote || /remote/i.test(location))) return { text: location };
  return { text: `Remote · ${parts.filter((p) => !/^remote$/i.test(p)).length} țări`, full: location };
}

/** /jobs?roles=<id> from "Caută joburi →": that role leads the header line. */
export const firstRole = (roles: readonly string[], lead?: string) =>
  lead ? [...roles.filter((r) => fold(r) === fold(lead)), ...roles.filter((r) => fold(r) !== fold(lead))] : [...roles];
