import type { ApplicationStage } from "@/lib/db/schema";

/**
 * Dashboard numbers from the applications, computed in one place:
 * the week's applications, response rate, interviews, the funnel, the rate
 * per direction and what to do today.
 */

export interface AppRow {
  id: number;
  stage: ApplicationStage;
  sentAt: Date | null;
  updatedAt: Date;
  direction: string | null;
  title: string;
  company: string;
  matchId: number;
}

const DAY = 24 * 60 * 60 * 1000;
export const NO_REPLY_DAYS = 21;
export const FOLLOW_UP_DAYS = 7;
export const REVIEW_AFTER = 15;

/** Stages that mean the company answered (a rejection is an answer too). */
const ANSWERED: ApplicationStage[] = ["raspuns", "interviu", "oferta", "respins"];

/** Applied 21+ days ago with no mail since: "Fără răspuns". */
export const isStale = (a: Pick<AppRow, "stage" | "sentAt">, now: Date) =>
  a.stage === "aplicat" && a.sentAt !== null && now.getTime() - a.sentAt.getTime() >= NO_REPLY_DAYS * DAY;

export function dashboard(apps: AppRow[], newAlerts: number, now: Date) {
  const sent = apps.filter((a) => a.sentAt);
  const answered = sent.filter((a) => ANSWERED.includes(a.stage));
  const thisWeek = sent.filter((a) => now.getTime() - a.sentAt!.getTime() < 7 * DAY).length;

  const funnel = [
    { stage: "aplicat", count: sent.length },
    { stage: "raspuns", count: answered.length },
    { stage: "interviu", count: sent.filter((a) => a.stage === "interviu" || a.stage === "oferta").length },
    { stage: "oferta", count: sent.filter((a) => a.stage === "oferta").length },
  ];

  const byDirection = new Map<string, { direction: string; sent: number; answered: number }>();
  for (const a of sent) {
    const key = a.direction ?? "Fără direcție";
    const row = byDirection.get(key) ?? { direction: key, sent: 0, answered: 0 };
    row.sent++;
    if (ANSWERED.includes(a.stage)) row.answered++;
    byDirection.set(key, row);
  }
  const directions = [...byDirection.values()]
    .map((d) => ({ ...d, rate: Math.round((d.answered / d.sent) * 100), review: d.sent >= REVIEW_AFTER && d.answered === 0 }))
    // A direction with a high response rate climbs: it shows what works.
    .sort((a, b) => b.rate - a.rate || b.sent - a.sent);

  const followUps = apps.filter(
    (a) => a.stage === "aplicat" && a.sentAt && now.getTime() - a.sentAt.getTime() >= FOLLOW_UP_DAYS * DAY && !isStale(a, now),
  );
  const replies = apps.filter((a) => a.stage === "raspuns");

  return {
    thisWeek,
    responseRate: sent.length ? Math.round((answered.length / sent.length) * 100) : 0,
    interviews: apps.filter((a) => a.stage === "interviu").length,
    funnel,
    directions,
    todo: { newAlerts, followUps, replies },
  };
}
