import type { Benchmark } from "./benchmark";
import { CURRENCY_WORD, fromEur, roundMoney, type Currency, type SalaryNorm } from "./salary";

/**
 * D4: an ad's salary against the person's minimum (Despre tine), and an
 * estimate for ads that say nothing. Pure; amounts are EUR net per month.
 */

/** Within this share under the minimum, an ad stays, with a chip. */
export const NEAR_SHARE = 0.1;

export type FloorFit = "below" | "near" | "ok";

/**
 * The top of the ad's range against the minimum: under 90% → "below" (the
 * drawer, "salariu sub minimul tău"); 90–100% → "near" (stays, with a chip).
 * No minimum, or no salary in the ad → null: nothing to say.
 */
export function floorFit(norm: SalaryNorm | null | undefined, floorEur: number): FloorFit | null {
  if (!norm || floorEur <= 0) return null;
  if (norm.max >= floorEur) return "ok";
  return norm.max >= floorEur * (1 - NEAR_SHARE) ? "near" : "below";
}

const money = (eur: number, c: Currency) => new Intl.NumberFormat("ro-RO").format(roundMoney(fromEur(eur, c), c));

export interface Estimate {
  /** "~6.000–8.000 lei net · estimat" */
  text: string;
  /** "Din 14 anunțuri similare. Anunțul nu spune salariul." */
  title: string;
  /** The estimate's top is under the minimum: the card sorts lower. Never filtered out. */
  sink: boolean;
}

/** An ad with no salary: the benchmark of its role and place, its 25–75% (or the starting range). */
export function estimateOf(b: Benchmark | null, currency: Currency, floorEur: number): Estimate | null {
  if (!b) return null;
  return {
    text: `~${money(b.low, currency)}–${money(b.high, currency)} ${CURRENCY_WORD[currency]} net · estimat`,
    title: `${b.scope === "seed" ? "Din estimarea inițială pentru rol" : `Din ${b.n} anunțuri similare`}. Anunțul nu spune salariul.`,
    sink: floorEur > 0 && b.high < floorEur,
  };
}

/**
 * The minimum is above what three in four public ads for the lead role pay:
 * one honest line. HoReCa names hotels; every field gets direct contact (D6).
 */
export function floorNote(b: Benchmark | null, floorEur: number, currency: Currency, hospitality: boolean): string | null {
  if (!b || floorEur <= 0 || floorEur <= b.high) return null;
  const where = hospitality ? "Hotelurile și contactul direct (mai jos) au șanse mai bune." : "Contactul direct (mai jos) are șanse mai bune.";
  return `Peste ${money(floorEur, currency)} ${CURRENCY_WORD[currency]} net apar puține anunțuri publice. ${where}`;
}
