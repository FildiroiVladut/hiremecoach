/**
 * Auto-apply only when every condition holds; otherwise the job becomes an
 * alert and waits for the user's "Aplică". Returns the first reason it can't
 * go out by itself, or null.
 */
export interface AutoApplyCheck {
  directionAutoApply: boolean;
  explore: boolean;
  score: number;
  autoThreshold: number;
  applyChannel: "email" | "link";
  sourceAllowsAutoApply: boolean;
  extraQuestions: boolean;
  sentToday: number;
  dailyLimit: number;
}

export function autoApplyBlocker(c: AutoApplyCheck): string | null {
  if (c.explore) return "Rolurile de explorat nu se aplică niciodată automat.";
  if (!c.directionAutoApply) return "Aplicarea automată nu e activată pentru direcția asta.";
  if (c.score < c.autoThreshold) return `Scorul e sub pragul tău de aplicare automată (${c.autoThreshold}).`;
  if (!c.sourceAllowsAutoApply) return "Sursa permite doar alertă: aplici tu din anunț.";
  if (c.applyChannel !== "email") return "Anunțul nu se aplică prin email.";
  if (c.extraQuestions) return "Anunțul cere răspunsuri la întrebări care nu sunt în profil.";
  if (c.sentToday >= c.dailyLimit) return `Ai atins limita zilnică (${c.dailyLimit}).`;
  return null;
}
