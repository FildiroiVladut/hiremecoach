import type { DraftExperience } from "./draft";

/**
 * One question queue (B6): what a block still asks, read the same way by the
 * timeline panel (step 3), the "De confirmat" queue (step 4) and the "sigure"
 * count. Answering anywhere removes the question everywhere, since every view
 * reads the block, not its own copy.
 */

/** Below this a field asks; at or above it, it is "probably" right. */
export const PROBABLY = 0.6;

export type Field = "role" | "organization" | "period";
export const FIELDS: readonly Field[] = ["role", "organization", "period"];

export interface OpenQuestion {
  id: string;
  /** The field it would settle; null for "same job as …?" and the like. */
  field: Field | null;
  from: "ask" | "unsure" | "missing";
}

export function openQuestions(e: DraftExperience): OpenQuestion[] {
  const out: OpenQuestion[] = (e.asks ?? []).map((a) => ({ id: a.id, field: a.type === "period" || a.type === "conflict" ? "period" : null, from: "ask" }));
  for (const f of FIELDS) {
    const c = e.check?.[f];
    if (c && c.confidence < PROBABLY && !out.some((q) => q.field === f)) out.push({ id: `unsure:${f}`, field: f, from: "unsure" });
  }
  // "Am înțeles așa. Corect?" (E3): one of the five proposals that ask.
  if (e.occupation?.ask && !e.occupation.confirmed) out.push({ id: "occupation", field: null, from: "ask" });
  if (!e.role.trim() && !out.some((q) => q.field === "role")) out.push({ id: "missing:role", field: "role", from: "missing" });
  if (!e.startYear && !out.some((q) => q.field === "period")) out.push({ id: "missing:period", field: "period", from: "missing" });
  return out;
}

/** "2 din 3 sigure · 1 întrebare": a field with an open question is not sure, whatever its confidence. */
export function sureOf(e: DraftExperience): { sure: number; questions: number } {
  const open = openQuestions(e);
  const sure = FIELDS.filter((f) => !open.some((q) => q.field === f)).length;
  return { sure, questions: open.length };
}

export const sureLine = (e: DraftExperience) => {
  const { sure, questions } = sureOf(e);
  return `${sure} din 3 sigure${questions ? ` · ${questions} ${questions === 1 ? "întrebare" : "întrebări"}` : ""}`;
};

/** Step 4's queue: a block typed as a sentence and never looked at, or one with something open. */
export const needsYes = (e: DraftExperience) => (e.state === "new" && !e.answered?.length) || openQuestions(e).length > 0;

/** After an answer: nothing open → the block is settled, wherever the answer came from. */
export const settled = (e: DraftExperience): DraftExperience["state"] =>
  (e.state === "check" || e.state === "new") && openQuestions(e).length === 0 ? "confirmed" : e.state;
