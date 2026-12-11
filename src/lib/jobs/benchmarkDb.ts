import "server-only";
import { isNotNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { PACKS } from "@/data/packs";
import { distanceKm, exactPlaces } from "@/lib/geo/places";
import type { Place } from "@/lib/geo/types";
import { benchmarkFrom, benchmarkLine, WINDOW_DAYS, type SalaryAd } from "./benchmark";
import { salaryOf, type ParsedJob } from "./parse";
import { normSalary, type Currency, type SalaryNorm } from "./salary";

/** "Ce câștigă" (D3): the salary ads of the last 90 days, read once per page. */
export async function salaryAds(now = new Date()): Promise<SalaryAd[]> {
  const db = await getDb();
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const rows = await db
    .select({ title: schema.jobs.title, postedAt: schema.jobs.postedAt, fetchedAt: schema.jobs.fetchedAt, raw: schema.jobs.raw, parsed: schema.jobs.parsed })
    .from(schema.jobs)
    .where(sql`coalesce(${schema.jobs.postedAt}, ${schema.jobs.fetchedAt}) >= ${since} and (${or(isNotNull(sql`${schema.jobs.parsed}->'salary'`), isNotNull(sql`${schema.jobs.raw}->>'salaryText'`))})`);
  const out: SalaryAd[] = [];
  for (const r of rows) {
    const n = r.parsed ? normOf(r.parsed, r.raw) : null;
    if (n) out.push({ title: r.title, city: r.parsed!.place.city ?? null, ro: n.ro, at: r.postedAt ?? r.fetchedAt, norm: n.norm });
  }
  return out;
}

/** A stored job's salary, normalised. Jobs parsed before D3 have no salaryNorm and never read the source's own salary field. */
export function normOf(p: ParsedJob, raw: { salaryText?: string }): { norm: SalaryNorm; ro: boolean } | null {
  const salary = p.salary ?? (raw.salaryText ? salaryOf(raw.salaryText) : undefined);
  const ro = p.place.country === "RO" || salary?.currency === "RON";
  const norm = p.salaryNorm ?? normSalary(salary, ro);
  return norm ? { norm, ro } : null;
}

const roCity = (name: string): Place | undefined => exactPlaces(name).find((p) => p.countryCode === "RO" && p.type === "city");

/** The person's city when it is in Romania (the figures are Romanian); else null. */
export const romanianCity = (city: string | null | undefined) => (city && roCity(city) ? roCity(city)!.name : null);

/** The same city, or within 40 km of it (the county, roughly: the geo list has no counties). */
export function nearCity(adCity: string, city: string): boolean {
  const [a, b] = [roCity(adCity), roCity(city)];
  if (!a || !b) return adCity.trim().toLowerCase() === city.trim().toLowerCase();
  const d = distanceKm(a, b);
  return a.name === b.name || (d !== null && d <= 40);
}

/** The currency the person thinks in: their minimum salary's, else lei. */
export const currencyOf = (min: { amount: number; currency: Currency } | undefined): Currency => (min && min.amount > 0 ? min.currency : "RON");

/** One line per direction, or nothing for a direction no pack knows. */
export function benchmarkLines(ads: readonly SalaryAd[], roles: readonly string[], city: string | null, currency: Currency, now = new Date()): Map<string, string> {
  const where = romanianCity(city);
  const out = new Map<string, string>();
  for (const role of roles) {
    const b = benchmarkFrom(ads, role, where, PACKS, now, nearCity);
    if (b) out.set(role, benchmarkLine(b, role, currency));
  }
  return out;
}
