import { handoversOf, type Period } from "@/lib/dates/handover";
import { bucharestParts, fmtNumber } from "@/lib/dates";
import { packForIsco, type Pack } from "@/lib/jobs/pack";
import { laneFor } from "./lanes";

/**
 * Years of experience, one way everywhere: the union of the months worked
 * (parallel jobs counted once), a year-only start read as July and a
 * year-only end as June (the same mid-year a handover uses), a same-year
 * year-only role as six months, and "still there" up to this month in
 * Bucharest.
 */

export interface WorkPeriod extends Period {
  kind: string;
  role: string;
  organization: string;
  sector?: string;
  /** ISCO-4 of the role, when known: decides its field before the lane does. */
  isco4?: string;
}

/** `career`: all paid work. `field:<packId>`: paid work in that pack's field. */
export type YearsScope = "career" | `field:${string}`;

const PAID = new Set(["job", "freelance", "stagiu"]);

/**
 * The pack an experience belongs to: by its lane (what /profil shows), else by
 * ISCO when known. Lane first, so every screen puts a role in the same field.
 */
export function packOf(e: WorkPeriod, packs: readonly Pack[]): string {
  const lane = laneFor(e);
  const byLane = packs.find((p) => p.id !== "generic" && p.domains.some((d) => d === lane));
  if (byLane) return byLane.id;
  return e.isco4 ? packForIsco(e.isco4, packs).id : "generic";
}

/** The pack serving a Dial domain (a lane), if any. */
export const packForDomain = (domain: string | undefined, packs: readonly Pack[]) => packs.find((p) => p.id !== "generic" && !!domain && p.domains.some((d) => d === domain))?.id ?? null;

/** Months [from, to] (year × 12 + month − 1, both included) each period counts for. */
export function countedSpans(ps: readonly Period[], now: Date): [number, number][] {
  const hs = handoversOf([...ps]);
  const t = bucharestParts(now);
  const today = t.year * 12 + t.month - 1;
  return ps.map((p, i) => {
    const asFirst = hs.find((h) => h.first === i);
    const asNext = hs.filter((h) => h.next === i).sort((x, y) => y.month - x.month)[0];
    const yearOnly = !p.startMonth && p.endYear === p.startYear && !p.endMonth;
    if (yearOnly && !asFirst && !asNext) return [p.startYear * 12 + 3, Math.min(today, p.startYear * 12 + 8)] as [number, number];
    const from = p.startMonth ? p.startYear * 12 + p.startMonth - 1 : asNext ? asNext.year * 12 + asNext.month : p.startYear * 12 + 6;
    const to = p.endYear === null ? today : p.endMonth ? p.endYear * 12 + p.endMonth - 1 : asFirst ? asFirst.year * 12 + asFirst.month - 1 : p.endYear * 12 + 5;
    return [from, Math.max(from, to)] as [number, number];
  });
}

/** Months in scope, each counted once. */
export function monthsIn(exps: readonly WorkPeriod[], scope: YearsScope, packs: readonly Pack[], now: Date): number {
  const paid = exps.filter((e) => PAID.has(e.kind) && e.startYear);
  const picked = scope === "career" ? paid : paid.filter((e) => packOf(e, packs) === scope.slice("field:".length));
  const months = new Set<number>();
  for (const [a, b] of countedSpans(picked, now)) for (let m = a; m <= b; m++) months.add(m);
  return months.size;
}

/** Years in scope, unrounded. */
export const yearsIn = (exps: readonly WorkPeriod[], scope: YearsScope, packs: readonly Pack[], now: Date) => monthsIn(exps, scope, packs, now) / 12;

/** Every period given, whatever its kind: for "how long near this skill". */
export function yearsOfPeriods(ps: readonly Period[], now: Date): number {
  const months = new Set<number>();
  for (const [a, b] of countedSpans(ps, now)) for (let m = a; m <= b; m++) months.add(m);
  return months.size / 12;
}

/** Down to the half year: 10.9 → 10.5. What the card and the CV print. */
export const halfYears = (y: number) => Math.floor(y * 2) / 2;

/** "10,5 ani", "un an", "10.5 years": half years, never rounded up. */
export function yearsText(y: number, lang: "ro" | "en"): string {
  const h = Math.max(0.5, halfYears(y));
  if (lang === "en") return `${String(h)} ${h === 1 ? "year" : "years"}`;
  if (h === 1) return "un an";
  return `${fmtNumber(h)} ${h >= 20 && Number.isInteger(h) ? "de " : ""}ani`;
}
