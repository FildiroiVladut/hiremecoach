"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { SKIP_REASONS } from "@/lib/db/schema";
import { confirmAdjacent, decide, loadBoard, pasteJob, saveScope, type Board, type Card, type PasteOutcome } from "@/lib/jobs/board";
import { getUserId } from "@/lib/session";

async function requireUser() {
  const id = await getUserId();
  if (!id) throw new Error("Fă întâi quizul.");
  return id;
}

const ScopeSchema = z.object({ ro: z.literal(true), remote: z.boolean(), abroad: z.boolean(), countries: z.array(z.string().regex(/^[a-z]{2}$/)).max(10) });

async function who() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined, ua: h.get("user-agent") ?? undefined };
}

/** "Trage mai multe", or a new scope: the board drawn again (the cache keeps it cheap). */
export async function drawAction(scopeIn: unknown): Promise<Board | null> {
  const userId = await requireUser();
  const scope = ScopeSchema.parse(scopeIn);
  await saveScope(userId, scope);
  return loadBoard(userId, scope, await who());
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
