import type { Pack } from "./pack";
import { packForIsco, pickPacks } from "./pack";
import type { Esco } from "./esco";
import { occupationOf } from "./parse";
import { adKey, pickDirections, TOP_ROLES } from "./queries";
import { rankScore } from "./plans";

/**
 * What the feed searches for and what it keeps close: the person's own
 * directions, not one title, and only jobs in their fields up front.
 */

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
}

/** The fields a job may come from and still be "near": the Dial, plus the roles the person searches, follows or got as wild cards. */
export function fieldGate(domains: readonly string[], roles: readonly RoleLite[], searched: readonly string[], allPacks: readonly Pack[], esco: Esco): Gate {
  const packs = new Set(pickPacks({ domains }, allPacks).map((p) => p.id).filter((id) => id !== "generic"));
  const groups = new Set<string>();
  const titles = new Set([...searched, ...roles.filter((r) => r.following || r.unexpected).map((r) => r.role)]);
  for (const t of titles) {
    const occ = occupationOf(t, allPacks, esco).best;
    const isco4 = occ ? esco.occupations.get(occ.escoId)?.isco4 : undefined;
    if (!isco4) continue;
    groups.add(isco4.slice(0, 2));
    const pack = packForIsco(isco4, allPacks);
    if (pack.id !== "generic") packs.add(pack.id);
  }
  return { packs, groups };
}

/** A fetched job from outside the person's fields. A pasted job is never "too far": they chose it. */
export function isTooFar(job: { source: string; packId: string; group: string | null }, gate: Gate): boolean {
  if (job.source === "paste") return false;
  if (!gate.packs.size && !gate.groups.size) return false;
  if (job.packId !== "generic" && gate.packs.has(job.packId)) return false;
  return !(job.group && gate.groups.has(job.group));
}

/**
 * The deck up front, everything else in the drawer. Older than 45 days ("vechi", D2) or a salary
 * under the person's minimum (D4) → the drawer. An estimate under the minimum only sorts lower. "Low" = the ad names
 * requirements and none is the person's: only counted. An ad too short to
 * name any (skills only inferred) is listed, not counted as low.
 */
export function splitDeck<C extends { source: string; tooFar: boolean; stale?: boolean; floor?: string | null; stated: number; match: { score: number; parts: { skills: number } } }>(cards: readonly C[], lowSkills: number) {
  const main: C[] = [];
  const far: C[] = [];
  const low: C[] = [];
  for (const c of cards) {
    const below = c.floor === "below";
    if (c.source === "paste" || (c.match.score >= MAIN_MIN && !c.tooFar && !c.stale && !below)) main.push(c);
    // An old ad (D2), or one paying under the minimum (D4), waits with the far ones, whatever its skills.
    else if (c.stale || below) far.push(c);
    else if (c.stated > 0 && c.match.parts.skills < lowSkills) low.push(c);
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
