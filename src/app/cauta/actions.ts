"use server";

import { z } from "zod";
import { moveApplication } from "@/lib/jobs/applications";
import { decide } from "@/lib/jobs/board";
import { getUserId } from "@/lib/session";

const Move = z.object({ jobId: z.number().int().positive(), to: z.enum(["saved", "applied", "skipped"]) });

/** Save, mark as applied (it lands in Aplicări with the follow-up dates), or skip for good. */
export async function moveJobAction(jobId: number, to: string): Promise<boolean> {
  const userId = await getUserId();
  if (!userId) return false;
  const m = Move.parse({ jobId, to });
  if (m.to !== "applied") return !!(await decide(userId, m.jobId, { status: m.to }));
  const row = await decide(userId, m.jobId, { status: "saved" });
  return !!(row && (await moveApplication(userId, row.id, "applied")));
}
