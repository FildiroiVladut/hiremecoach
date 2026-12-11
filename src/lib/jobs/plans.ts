import type { Pack } from "./pack";
import type { RoleLite } from "./feed";
import { buildQueries, fold, MAX_QUERIES, queriesFor, resolveRole, type QueryLang, type SearchQuery } from "./queries";
import { roleKey, roleLabel, tierOf, type TargetRole, type Tier } from "./tiers";

/**
 * G2: Plan A first, Plan B when Plan A is thin. The search asks for Plan A's
 * roles; if the deck then has fewer than PLAN_B_MIN_GOOD jobs at fit ≥
 * PLAN_B_FIT, the same build asks for Plan B too and tags those jobs. The
 * person can always force B in (`AB`) or keep it out (`A`). Pure, no AI.
 */

/** Fewer good Plan A jobs than this: Plan B joins the deck by itself. */
export const PLAN_B_MIN_GOOD = 8;
/** What counts as a good job for that count. */
export const PLAN_B_FIT = 60;
/** A Plan B job sorts as if it scored this much less: under Plan A jobs of similar fit, above much weaker ones. */
export const PLAN_B_BAND = 5;

export type PlanMode = "auto" | "A" | "AB";

/**
 * The directions one plan searches, best fit first. A role picked in the
 * Obiective step that the analysis did not propose is searched too, under the
 * name it was picked by. A direction the person follows but put in no plan
 * stays in Plan A: "Caută joburi →" promised to search it.
 */
export function planRoles(roles: readonly RoleLite[], tiers: readonly TargetRole[], plan: Tier, packs: readonly Pack[]): RoleLite[] {
  const inPlan = roles.filter((r) => {
    const t = tierOf(r.role, tiers, packs);
    return t === plan || (plan === "A" && t === null && r.following);
  });
  const known = new Set(roles.map((r) => roleKey(r.role, packs)));
  const extra = tiers
    .filter((t) => t.tier === plan && !known.has(roleKey(t.roleId, packs)))
    .map((t): RoleLite => ({ role: roleLabel(t.roleId, packs), fit: 0, following: true, unexpected: false }));
  // Every role of the plan is searched, not only the top three by fit.
  return [...inPlan, ...extra].map((r) => ({ ...r, following: true })).sort((a, b) => b.fit - a.fit);
}

/** D1's queries for one plan (G2): only that plan's roles, the same titles, neighbours and budget. */
export const buildPlanQueries = (roles: readonly RoleLite[], packs: readonly Pack[], opts: { tiers: readonly TargetRole[]; plan: Tier; lang?: QueryLang }, max = MAX_QUERIES): SearchQuery[] =>
  buildQueries(planRoles(roles, opts.tiers, opts.plan, packs), packs, max, opts.lang);

/** The names a plan is shown by: "Private Chef", "Data Analyst". */
export const planNames = (roles: readonly RoleLite[]) => [...new Set(roles.map((r) => r.role))];

interface Countable {
  source: string;
  tooFar: boolean;
  stale?: boolean;
  floor?: string | null;
  match: { score: number };
}

/** The good jobs a deck holds: from the sources (not pasted), near, fresh, paying enough, fit ≥ PLAN_B_FIT. */
export const goodJobs = (cards: readonly Countable[]) =>
  cards.filter((c) => c.source !== "paste" && !c.tooFar && !c.stale && c.floor !== "below" && c.match.score >= PLAN_B_FIT).length;

/** Whether the build asks for Plan B: forced, never, or when Plan A came back thin. Nothing to ask when B is empty. */
export function wantsPlanB(mode: PlanMode, planACards: readonly Countable[], planBRoles: number): boolean {
  if (!planBRoles || mode === "A") return false;
  return mode === "AB" || goodJobs(planACards) < PLAN_B_MIN_GOOD;
}

/** The order a card takes in the deck: its score, a band lower for Plan B. */
export const rankScore = (c: { plan?: Tier; match: { score: number } }) => c.match.score - (c.plan === "B" ? PLAN_B_BAND : 0);

/** "de Private Chef", "de Private Chef și Head Chef". */
const joined = (names: readonly string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} și ${names.at(-1)}` : (names[0] ?? ""));

/** The header line when Plan B was added by itself. */
export function planBLine(a: readonly string[], b: readonly string[]): string {
  const lead = a.length ? `Am găsit puține joburi de ${joined(a)}` : "Am găsit puține joburi";
  return `${lead}, așa că am adăugat și Plan B: ${b.join(", ")}.`;
}

/** A role's title for a job site's search box: the pack's Romanian title for Romanian sites, the English one abroad. */
export function siteTitle(role: string, packs: readonly Pack[], scope: "ro" | "abroad"): string {
  const r = resolveRole(role, packs);
  const t = r ? (scope === "ro" ? r.role.titles.ro[0] : r.role.titles.en[0]) : null;
  return t ?? role.replace(/\([^)]*\)/g, " ").split("/")[0].replace(/\s+/g, " ").trim();
}

/** Same role twice (by folded name) once. */
export const uniqueRoles = (names: readonly string[]) => names.filter((n, i) => names.findIndex((m) => fold(m) === fold(n)) === i);

/**
 * The Plan B queries one source gets in the same build: D1's budget applied to
 * Plan A and Plan B together, minus what Plan A already asked. Jooble keeps
 * its 6 calls a build; the company boards (no keywords) ran with Plan A.
 */
export function planBQueries(sourceId: string, a: readonly SearchQuery[], b: readonly SearchQuery[], opts: { joobleLeft: number; abroadCountries: number }): SearchQuery[] {
  const asked = new Set(queriesFor(sourceId, a, opts).map((q) => fold(q.keywords)));
  return queriesFor(sourceId, [...a, ...b], opts).filter((q) => !asked.has(fold(q.keywords)) && b.some((x) => x.keywords === q.keywords));
}
