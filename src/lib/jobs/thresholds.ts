/**
 * The user's thresholds. Defaults 75 / 85 / 10; the limits keep the app from
 * turning into spam: auto-apply never below 70, never more than 25 a day, and
 * always above the alert threshold.
 */
export interface Thresholds {
  alert: number;
  auto: number;
  dailyLimit: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = { alert: 75, auto: 85, dailyLimit: 10 };
export const LIMITS = { autoMin: 70, dailyMax: 25, digestFloor: 60 } as const;

/** Problems with a thresholds choice, in the user's words; empty when it's valid. */
export function thresholdErrors(t: Thresholds): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(t.alert) || t.alert < LIMITS.digestFloor || t.alert > 99)
    errors.push(`Pragul de alertă trebuie să fie între ${LIMITS.digestFloor} și 99.`);
  if (!Number.isInteger(t.auto) || t.auto < LIMITS.autoMin || t.auto > 100)
    errors.push(`Aplicarea automată nu poate coborî sub ${LIMITS.autoMin}.`);
  if (t.auto <= t.alert) errors.push("Pragul de aplicare automată trebuie să fie peste cel de alertă.");
  if (!Number.isInteger(t.dailyLimit) || t.dailyLimit < 0 || t.dailyLimit > LIMITS.dailyMax)
    errors.push(`Limita zilnică e între 0 și ${LIMITS.dailyMax} aplicări.`);
  return errors;
}

export type Decision = "alerta" | "rezumat" | "ignorat";

/** 75–100 alertă imediată · 60–74 rezumat zilnic · sub 60 ignorat (kept for stats). */
export function decide(score: number, t: Thresholds): Decision {
  if (score >= t.alert) return "alerta";
  if (score >= LIMITS.digestFloor) return "rezumat";
  return "ignorat";
}
