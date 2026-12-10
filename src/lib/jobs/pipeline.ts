import type { PipelineStatus } from "@/lib/db/schema";

/** Pipeline moves, pure: a status change adds a dated line to the history; the same status twice adds nothing. */

export type HistoryLine = { status: PipelineStatus; at: string };

export const COLUMNS: { id: Exclude<PipelineStatus, "skipped">; label: string }[] = [
  { id: "saved", label: "Salvat" },
  { id: "tailored", label: "Adaptat" },
  { id: "applied", label: "Aplicat" },
  { id: "replied", label: "Răspuns" },
  { id: "interview", label: "Interviu" },
  { id: "offer", label: "Ofertă" },
  { id: "closed", label: "Închis" },
];

export function moveEntry<T extends { status: PipelineStatus; history: HistoryLine[] }>(entry: T, status: PipelineStatus, at: Date): T {
  if (entry.status === status) return entry;
  return { ...entry, status, history: [...entry.history, { status, at: at.toISOString() }] };
}

/** When it reached its current column. */
export const since = (e: { status: PipelineStatus; history: HistoryLine[] }) => [...e.history].reverse().find((h) => h.status === e.status)?.at ?? null;
