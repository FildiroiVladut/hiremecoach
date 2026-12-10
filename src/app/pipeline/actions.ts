"use server";

import { z } from "zod";
import { PIPELINE } from "@/lib/db/schema";
import { moveCard } from "@/lib/jobs/board";
import { getUserId } from "@/lib/session";

export async function moveAction(id: number, status: string): Promise<{ at: string } | null> {
  const userId = await getUserId();
  if (!userId) return null;
  const row = await moveCard(userId, z.number().int().positive().parse(id), z.enum(PIPELINE).parse(status));
  return row ? { at: row.history.at(-1)!.at } : null;
}
