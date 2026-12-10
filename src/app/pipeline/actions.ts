"use server";

import { z } from "zod";
import { PIPELINE } from "@/lib/db/schema";
import { answerGhost, markFollowUp, moveApplication } from "@/lib/jobs/applications";
import { fromBucharest } from "@/lib/jobs/followup";
import { getUserId } from "@/lib/session";

const Id = z.number().int().positive();
const Local = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

export async function moveAction(id: number, status: string, interviewLocal?: string): Promise<{ at: string } | null> {
  const userId = await getUserId();
  if (!userId) return null;
  const interviewAt = interviewLocal ? fromBucharest(Local.parse(interviewLocal)) : null;
  const row = await moveApplication(userId, Id.parse(id), z.enum(PIPELINE).parse(status), { interviewAt });
  return row ? { at: row.history.at(-1)!.at } : null;
}

export async function followUpSentAction(id: number): Promise<boolean> {
  const userId = await getUserId();
  return !!userId && !!(await markFollowUp(userId, Id.parse(id)));
}

export async function ghostAction(id: number, yes: boolean): Promise<boolean> {
  const userId = await getUserId();
  return !!userId && !!(await answerGhost(userId, Id.parse(id), z.boolean().parse(yes)));
}
