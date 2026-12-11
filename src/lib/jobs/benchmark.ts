import type { Pack } from "./pack";
import { fold, resolveRole } from "./queries";
import { CURRENCY_WORD, fromEur, roundMoney, toEur, type Currency, type SalaryNorm } from "./salary";

/**
 * D3: what a role pays, from the ads we have already fetched: the last 90
 * days, the person's city (or within 40 km), else all of Romania, else the
 * pack's starting range. Pure: benchmarkDb.ts reads the jobs table.
 */

/** Fewer ads than this is no benchmark: the starting range is shown instead. */
export const MIN_ADS = 5;
export const WINDOW_DAYS = 90;
/** The big cities: `mare` in a pack's salarySeed. */
export const CITY_TIER = new Set(["bucuresti", "cluj napoca", "timisoara", "iasi", "brasov", "constanta"]);

/** One fetched ad with a usable salary. */
export interface SalaryAd {
  title: string;
  city: string | null;
  /** In Romania: only these count, and only these have net figures. */
  ro: boolean;
  at: Date;
  norm: SalaryNorm;
}

export interface Benchmark {
  /** Where the figures come from. */
  scope: "city" | "ro" | "seed";
  /** The place named in the line: the person's city, or "România". */
  place: string;
  /** Ads counted; 0 for the seed. */
  n: number;
  /** EUR net per month. The seed has no median. */
  median: number | null;
  low: number;
  high: number;
}

/**
 * The pack role an ad's title names: the longest alias or title in it, as
 * whole words. Unlike a direction, an ad title is long ("Bucatar Sef -
 * Restaurant Italian Sector 1"), so there is no share-of-the-text rule.
 */
export function titleRole(title: string, packs: readonly Pack[]): string | null {
  const hay = ` ${fold(title)} `;
  let best: string | null = null;
  let len = 0;
  for (const pack of packs) {
    const roles = pack.roles ?? {};
    const names: [string, string][] = [
      ...Object.entries(pack.titleAliases).map(([a, canon]) => [a, fold(canon).replace(/ /g, "-")] as [string, string]),
      ...Object.entries(roles).flatMap(([id, r]) => [...r.titles.ro, ...r.titles.en].map((t) => [t, id] as [string, string])),
    ];
    for (const [name, id] of names) {
      const n = fold(name);
      if (roles[id] && n.length > len && hay.includes(` ${n} `)) [best, len] = [`${pack.id}/${id}`, n.length];
    }
  }
  return best;
}

/** Linear-interpolated quantile of sorted numbers. */
export function quantile(sorted: readonly number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (i - lo);
}

const statsOf = (ads: readonly SalaryAd[]) => {
  const mids = ads.map((a) => (a.norm.min + a.norm.max) / 2).sort((a, b) => a - b);
  return { n: mids.length, median: quantile(mids, 0.5), low: quantile(mids, 0.25), high: quantile(mids, 0.75) };
};

/**
 * The benchmark for a direction (its text, as the profile names it) in a city.
 * `city`: the person's city only when it is in Romania (the figures are Romanian); else null.
 * `near` says whether an ad's city counts as the person's (same city or close).
 */
export function benchmarkFrom(
  ads: readonly SalaryAd[],
  role: string,
  city: string | null,
  packs: readonly Pack[],
  now: Date,
  near: (adCity: string, city: string) => boolean = (a, b) => fold(a) === fold(b),
): Benchmark | null {
  const r = resolveRole(role, packs);
  return r ? benchmarkForKey(ads, `${r.pack.id}/${r.id}`, city, packs, now, near) : null;
}

/** The same, for a pack role key ("hospitality/head-chef"): an ad's own role (D4's estimate). */
export function benchmarkForKey(
  ads: readonly SalaryAd[],
  key: string,
  city: string | null,
  packs: readonly Pack[],
  now: Date,
  near: (adCity: string, city: string) => boolean = (a, b) => fold(a) === fold(b),
): Benchmark | null {
  const [packId, id] = key.split("/");
  const pack = packs.find((p) => p.id === packId);
  if (!pack?.roles?.[id]) return null;
  const since = now.getTime() - WINDOW_DAYS * 86_400_000;
  const mine = ads.filter((a) => a.ro && a.norm.basis === "net" && a.at.getTime() >= since && titleRole(a.title, packs) === key);
  const here = city ? mine.filter((a) => a.city && near(a.city, city)) : [];
  if (city && here.length >= MIN_ADS) return { scope: "city", place: city, ...statsOf(here) };
  if (mine.length >= MIN_ADS) return { scope: "ro", place: "România", ...statsOf(mine) };
  const seed = pack.salarySeed?.[id];
  if (!seed) return null;
  const [lo, hi] = city && CITY_TIER.has(fold(city)) ? seed.mare : seed.mic;
  return { scope: "seed", place: city ?? "România", n: 0, median: null, low: toEur(lo, "RON"), high: toEur(hi, "RON") };
}

/**
 * "Head Chef · București · median 7.000 lei net · 5.500–8.500 (25–75%) · din 14 anunțuri";
 * the seed: "Head Chef · București · 5.000–9.000 lei net · sursă: estimare inițială".
 */
export function benchmarkLine(b: Benchmark, role: string, currency: Currency): string {
  const money = (eur: number) => new Intl.NumberFormat("ro-RO").format(roundMoney(fromEur(eur, currency), currency));
  const unit = `${CURRENCY_WORD[currency]} net`;
  if (b.scope === "seed") return `${role} · ${b.place} · ${money(b.low)}–${money(b.high)} ${unit} · sursă: estimare inițială`;
  return `${role} · ${b.place} · median ${money(b.median!)} ${unit} · ${money(b.low)}–${money(b.high)} (25–75%) · din ${b.n} anunțuri`;
}
