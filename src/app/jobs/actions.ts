"use server";

import { z } from "zod";
import { SKIP_REASONS } from "@/lib/db/schema";
import { boardShell, confirmAdjacent, decide, pasteJob, saveOutreach, saveScope, type Board, type Card, type PasteOutcome } from "@/lib/jobs/board";
import { getUserId } from "@/lib/session";

async function requireUser() {
  const id = await getUserId();
  if (!id) throw new Error("Fă întâi quizul.");
  return id;
}

const ScopeSchema = z.object({ ro: z.literal(true), remote: z.boolean(), abroad: z.boolean(), countries: z.array(z.string().regex(/^[a-z]{2}$/)).max(10), off: z.array(z.string().max(40)).max(20).optional() });


/** "Trage mai multe", or a new scope: the board's shell again; the page then asks each source. */
export async function drawAction(scopeIn: unknown): Promise<Board | null> {
  const userId = await requireUser();
  const scope = ScopeSchema.parse(scopeIn);
  await saveScope(userId, scope);
  return boardShell(userId, scope);
}


export async function pasteAction(input: string): Promise<PasteOutcome> {
  const userId = await requireUser();
  return pasteJob(userId, z.string().max(60_000).parse(input));
}

const Move = z.object({
  jobId: z.number().int().positive(),
  status: z.enum(["saved", "skipped"]),
  reason: z.enum(SKIP_REASONS).optional(),
  score: z.number().int().min(0).max(100).optional(),
  pull: z.number().min(1).max(5).optional(),
});

export async function decideAction(move: unknown): Promise<void> {
  const userId = await requireUser();
  const m = Move.parse(move);
  await decide(userId, m.jobId, { ...m, pull: m.pull === undefined ? undefined : Math.round(m.pull) });
}

export async function confirmAction(jobId: number, label: string, from: string): Promise<Card | null> {
  const userId = await requireUser();
  return confirmAdjacent(userId, z.number().int().positive().parse(jobId), z.string().min(1).max(80).parse(label), z.string().min(1).max(80).parse(from));
}

/** "Salvează în Aplicări" from Piața ascunsă (D6): a card in Salvat. Nothing is sent. */
export async function saveOutreachAction(employer: string, message: string): Promise<boolean> {
  const userId = await getUserId();
  const input = z.object({ employer: z.string().min(1).max(200), message: z.string().min(1).max(4000) }).safeParse({ employer, message });
  if (!userId || !input.success) return false;
  return !!(await saveOutreach(userId, input.data.employer, input.data.message));
}
