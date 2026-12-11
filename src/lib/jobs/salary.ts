import FX from "@/data/fx.json";

/**
 * D3: an ad's salary as one comparable number range: net, per month, in EUR.
 * Pages convert it to the person's currency. Rates are the hand-set table in
 * src/data/fx.json.
 */

export type Currency = keyof typeof FX.eurPer;
export const EUR_PER: Record<Currency, number> = FX.eurPer;
export const HOURS_PER_MONTH = 168;

/**
 * Romanian gross → net, 2026: CAS 25% and CASS 10% off the gross, then 10%
 * income tax on the rest (0.65 × 0.9). The personal deduction is left out, so
 * low salaries come out slightly under their real net: fine for a "~" range.
 */
export const NET_OF_BRUT_RO = 0.585;

export interface RawSalary {
  min?: number;
  max?: number;
  currency: string;
  period: "month" | "year" | "hour";
  net?: boolean;
}

export interface SalaryNorm {
  /** EUR per month. */
  min: number;
  max: number;
  currency: "EUR";
  period: "month";
  /** What the numbers are after normalising: net for every RO ad. */
  basis: "net" | "brut";
  /** The ad did not say net or brut: RO ads are taken as net. */
  assumed: boolean;
  /** A RO "brut" figure turned into net (× NET_OF_BRUT_RO). */
  converted: boolean;
}

const isCurrency = (c: string): c is Currency => c in EUR_PER;

/** A parsed salary to EUR net per month. `ro`: an ad in Romania (RO tax rules apply). Null when the figures are unusable. */
export function normSalary(s: RawSalary | undefined, ro: boolean): SalaryNorm | null {
  if (!s || !isCurrency(s.currency)) return null;
  const lo = s.min ?? s.max;
  const hi = s.max ?? s.min;
  if (!lo || !hi) return null;
  const perMonth = s.period === "year" ? 1 / 12 : s.period === "hour" ? HOURS_PER_MONTH : 1;
  const converted = ro && s.net === false;
  const assumed = s.net === undefined;
  const k = EUR_PER[s.currency] * perMonth * (converted ? NET_OF_BRUT_RO : 1);
  const [min, max] = [Math.round(Math.min(lo, hi) * k), Math.round(Math.max(lo, hi) * k)];
  // A monthly figure under €100 or over €100k is a misread number (a phone, a year, a sum), not a salary.
  if (min < 100 || max > 100_000) return null;
  return { min, max, currency: "EUR", period: "month", basis: ro || s.net ? "net" : "brut", assumed, converted };
}

/** EUR → another currency. */
export const fromEur = (eur: number, currency: Currency) => eur / EUR_PER[currency];
/** Another currency → EUR. */
export const toEur = (amount: number, currency: Currency) => amount * EUR_PER[currency];

/** Shown rounded: lei to 100, the others to 50. */
export const roundMoney = (n: number, currency: Currency) => {
  const step = currency === "RON" ? 100 : 50;
  return Math.round(n / step) * step;
};

/** "lei", "€", "$", "£". */
export const CURRENCY_WORD: Record<Currency, string> = { RON: "lei", EUR: "€", USD: "$", GBP: "£" };
