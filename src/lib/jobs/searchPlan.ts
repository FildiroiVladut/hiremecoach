import type { Pack } from "./pack";
import type { QuizAnswers } from "@/lib/quiz/schema";
import { fieldById } from "@/data/esco/fields";
import type { RoleLite } from "./feed";
import { searchRoles } from "./feed";
import { buildPlanQueries, planNames, planRoles } from "./plans";
import { buildQueries, type QueryLang, type SearchQuery } from "./queries";
import { tiersFor, type Tier } from "./tiers";
import { titleHalves } from "./titleFit";

/** The person's paid titles, latest first, as directions to search ("Analyst & System Administrator" → one query). */
export function ownTitles(exps: readonly { kind: string; role: string; startYear: number; endYear: number | null }[]): RoleLite[] {
  const titles = [...exps]
    .filter((e) => e.kind === "job" || e.kind === "freelance")
    .sort((a, b) => (b.endYear ?? 9999) - (a.endYear ?? 9999) || b.startYear - a.startYear)
    .map((e) => e.role.split(/\s*[,·|]\s*/)[0].trim())
    .filter(Boolean);
  return [...new Set(titles)].slice(0, 3).map((role, i) => ({ role, fit: 60 - i, following: false, unexpected: false }));
}

/**
 * What /jobs searches when the analysis gave no directions, in order:
 * the person's paid titles, any title at all (stage, course), the CV headline,
 * the roles typed as goals, the fields on the Dial. Never nothing.
 */
export function fallbackRoles(quiz: Pick<QuizAnswers, "experiences" | "domains"> & { cv?: { headline?: string }; goals?: { interests?: string } }): RoleLite[] {
  const lite = (role: string, i: number): RoleLite => ({ role, fit: 50 - i, following: false, unexpected: false });
  const paid = ownTitles(quiz.experiences);
  if (paid.length) return paid;
  const any = ownTitles(quiz.experiences.map((e) => ({ ...e, kind: "job" })));
  if (any.length) return any;
  const typed = [quiz.cv?.headline?.split(/\s*[·|,]\s*/)[0], ...(quiz.goals?.interests ?? "").split(/\s*[,;]\s*/)]
    .map((s) => s?.trim() ?? "")
    .filter((s) => s.length >= 3 && s.length <= 80);
  if (typed.length) return [...new Set(typed)].slice(0, 3).map(lite);
  return quiz.domains.flatMap((d) => fieldById(d)?.short ?? []).slice(0, 3).map(lite);
}

export type PlanQueries = Record<Tier, Record<QueryLang, SearchQuery[]>>;

/**
 * Plan A / Plan B queries per language: exactly what /jobs asks the sources.
 * Pure (no DB), so the CV → jobs test runs the same code as the page.
 * Invariant: Plan A always has at least one query in each language.
 */
export function searchPlanOf(quiz: Pick<QuizAnswers, "experiences" | "domains" | "goals"> & { cv?: { headline?: string } }, roles: readonly RoleLite[], packs: readonly Pack[]) {
  const tiers = tiersFor(quiz.goals.targetRoles, roles, packs);
  const planA = planRoles(roles, tiers, "A", packs);
  const planB = planRoles(roles, tiers, "B", packs);
  const fallback = roles.length ? roles : fallbackRoles(quiz);
  const own = fallbackRoles(quiz);
  const planQ = (plan: Tier, lang: QueryLang) => {
    if (plan === "B") return buildPlanQueries(roles, packs, { tiers, plan, lang });
    const q = planA.length ? buildPlanQueries(roles, packs, { tiers, plan, lang }) : buildQueries(fallback, packs, undefined, lang);
    // A role no pack knows may build no query: search the person's own words then.
    return q.length ? q : buildQueries(own, packs, undefined, lang);
  };
  const queries: PlanQueries = { A: { ro: planQ("A", "ro"), en: planQ("A", "en") }, B: { ro: planQ("B", "ro"), en: planQ("B", "en") } };
  const plans = { A: planA.length ? planNames(planA) : searchRoles(fallback), B: planNames(planB) };
  if (!plans.A.length) plans.A = searchRoles(own);
  return { tiers, planA, planB, queries, plans };
}

/** What the board's ads are ranked against (G4): every searched title, both plans and languages, and the person's own titles in halves. */
export function targetsOf(p: { plans: Record<Tier, string[]>; queries: PlanQueries }, experiences: readonly { kind: string; role: string }[]): string[] {
  const searched = (["A", "B"] as const).flatMap((t) => [...p.queries[t].ro, ...p.queries[t].en].map((q) => q.keywords));
  return [...new Set([...p.plans.A, ...p.plans.B, ...searched, ...titleHalves(experiences.filter((e) => e.kind !== "curs").map((e) => e.role))])];
}
