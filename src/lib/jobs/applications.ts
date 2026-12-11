import "server-only";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Channel, PipelineStatus } from "@/lib/db/schema";
import { roleOf } from "@/lib/tailor/cv";
import { jobLang } from "@/lib/tailor/lang";
import { decide } from "./board";
import { SOURCES } from "./sources/index";
import { headCheck } from "./adCheck";
import { checkedRecently, isExpired } from "./freshness";
import { DAY, FIRST_FOLLOW_UP, SECOND_FOLLOW_UP, todayOf, type Tracked } from "./followup";

/** A card on /pipeline: the job, where it is, and what the follow-up needs. */
export interface AppCard extends Tracked {
  jobId: number;
  title: string;
  company: string;
  location: string;
  url: string;
  score: number | null;
  channel: Channel | null;
  contactEmail: string | null;
  lastActivityAt: string | null;
  /** For the follow-up: the ad's language, the role as the ad names it, one fact and the name from the locked letter. */
  lang: "ro" | "en";
  role: string;
  fact: string;
  name: string;
  tailored: boolean;
  /** The CV version it was sent with (F5): the `tailored` row and its version number. */
  tailoredId: number | null;
  sentVersion: number | null;
  /** F7 dossier: where the job came from ("Jooble", "lipit de tine"), the newest saved version and its letter tone. */
  source: string;
  latestVersion: number | null;
  letterTone: "direct" | "cald" | "cifre" | null;
  /** D2: the ad's page is gone (checked at most once a day). The card stays. */
  adClosed: boolean;
  /** D6: a message to an employer with no open ad ("Piața ascunsă"), or a real job ad. */
  type: "job" | "outreach";
}

const SOURCE_NAME = new Map(SOURCES.map((s) => [s.id, s.attribution]));

const iso = (d: Date | null) => d?.toISOString() ?? null;

export async function listApplications(userId: string): Promise<AppCard[]> {
  const db = await getDb();
  const [rows, locked] = await Promise.all([
    db
      .select({ p: schema.pipeline, title: schema.jobs.title, company: schema.jobs.company, location: schema.jobs.location, url: schema.jobs.url, raw: schema.jobs.raw, source: schema.jobs.source, closedAt: schema.jobs.closedAt })
      .from(schema.pipeline)
      .innerJoin(schema.jobs, eq(schema.jobs.id, schema.pipeline.jobId))
      .where(eq(schema.pipeline.userId, userId))
      .orderBy(desc(schema.pipeline.updatedAt)),
    db.select({ id: schema.tailored.id, version: schema.tailored.version, jobId: schema.tailored.jobId, cv: schema.tailored.cv, letter: schema.tailored.letter }).from(schema.tailored).where(eq(schema.tailored.userId, userId)).orderBy(desc(schema.tailored.version)),
  ]);
  const latest = new Map<number, (typeof locked)[number]>();
  for (const t of locked) if (!latest.has(t.jobId)) latest.set(t.jobId, t);
  return rows
    .filter((r) => r.p.status !== "skipped")
    .map(({ p, title, company, location, url, raw, source, closedAt }) => {
      const t = latest.get(p.jobId);
      const bullets = t?.cv.experiences.flatMap((e) => e.bullets) ?? [];
      const fact = (bullets.find((b) => b.hasFact && b.reqIds.length) ?? bullets.find((b) => b.hasFact) ?? bullets[0])?.text ?? "";
      return {
        id: p.id,
        jobId: p.jobId,
        title,
        company,
        location,
        url,
        status: p.status,
        score: p.score,
        history: p.history,
        appliedAt: iso(p.appliedAt),
        followUps: p.followUps,
        outcome: p.outcome,
        interviewAt: iso(p.interviewAt),
        ghostSnoozeUntil: iso(p.ghostSnoozeUntil),
        channel: p.channel,
        contactEmail: p.contactEmail,
        lastActivityAt: iso(p.lastActivityAt),
        lang: t?.cv.lang ?? jobLang(`${title}\n${raw.text}`),
        role: roleOf(title) || title,
        fact,
        name: t?.letter.name ?? "",
        tailored: !!t,
        tailoredId: p.tailoredId,
        source: source === "paste" ? "lipit de tine" : source === "outreach" ? "contact direct" : (SOURCE_NAME.get(source) ?? source),
        type: source === "outreach" ? ("outreach" as const) : ("job" as const),
        latestVersion: t?.version ?? null,
        letterTone: t?.letter.tone ?? null,
        adClosed: !!closedAt || isExpired(raw, new Date()),
        sentVersion: p.tailoredId ? (locked.find((x) => x.id === p.tailoredId)?.version ?? null) : null,
      };
    });
}

/** Stages where the ad still matters: saved, tailored, applied, waiting. Not offers, not closed. */
const WATCHED: PipelineStatus[] = ["saved", "tailored", "applied", "replied", "interview"];
/** HEAD requests one visit to /pipeline may make. */
const CHECKS_PER_VISIT = 10;

/**
 * D2: asks the pages of this person's saved ads whether they are still up,
 * each at most once a day, 3 s each, all at once. /pipeline asks for it once
 * it is on screen; returns the jobs found closed. A failed check changes nothing.
 */
export async function checkSavedAds(userId: string, now = new Date()): Promise<number[]> {
  const db = await getDb();
  const rows = await db
    .select({ id: schema.jobs.id, url: schema.jobs.url, checkedAt: schema.jobs.checkedAt })
    .from(schema.pipeline)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.pipeline.jobId))
    .where(and(eq(schema.pipeline.userId, userId), inArray(schema.pipeline.status, WATCHED), isNull(schema.jobs.closedAt)));
  const due = rows.filter((r) => /^https?:\/\//.test(r.url) && !checkedRecently(r.checkedAt, now)).slice(0, CHECKS_PER_VISIT);
  const states = await Promise.all(due.map((r) => headCheck(r.url, { fetch })));
  await Promise.all(
    due.map((r, i) => db.update(schema.jobs).set({ checkedAt: now, ...(states[i] === "closed" ? { closedAt: now } : {}) }).where(eq(schema.jobs.id, r.id))),
  );
  return due.filter((_, i) => states[i] === "closed").map((r) => r.id);
}

export async function todayCount(userId: string): Promise<number> {
  const cards = await listApplications(userId);
  // The clock is read after the request's data: with cacheComponents, never before it.
  return todayOf(cards, new Date()).count;
}

async function own(userId: string, id: number) {
  const db = await getDb();
  const [row] = await db.select().from(schema.pipeline).where(and(eq(schema.pipeline.userId, userId), eq(schema.pipeline.id, id)));
  return row ?? null;
}

/** A move on the board: history (via decide), last activity, and what the column means. */
export async function moveApplication(userId: string, id: number, status: PipelineStatus, extra: { interviewAt?: Date | null } = {}) {
  const had = await own(userId, id);
  if (!had) return null;
  const row = await decide(userId, had.jobId, { status });
  return stamp(had, status, extra.interviewAt ?? undefined, row?.history.at(-1)?.at);
}

async function stamp(had: typeof schema.pipeline.$inferSelect, status: PipelineStatus, interviewAt?: Date, at?: string, more: Partial<typeof schema.pipeline.$inferInsert> = {}) {
  const now = at ? new Date(at) : new Date();
  const appliedAt = status === "applied" && !had.appliedAt ? now : had.appliedAt;
  const db = await getDb();
  const [row] = await db
    .update(schema.pipeline)
    .set({
      lastActivityAt: now,
      appliedAt,
      nextFollowUpAt: status === "applied" && appliedAt ? new Date(appliedAt.getTime() + (had.followUps >= 1 ? SECOND_FOLLOW_UP : FIRST_FOLLOW_UP) * DAY) : null,
      outcome: status === "interview" ? "interview" : status === "offer" ? "offer" : had.outcome,
      ...(interviewAt ? { interviewAt } : {}),
      ...more,
    })
    .where(eq(schema.pipeline.id, had.id))
    .returning();
  return row;
}

/** "I sent it" / "Applied on the site", from the tailor page: the job moves to Applied with its channel. */
export async function markApplied(userId: string, jobId: number, channel: Channel, contactEmail: string | null) {
  await decide(userId, jobId, { status: "applied" });
  const db = await getDb();
  const [had] = await db.select().from(schema.pipeline).where(and(eq(schema.pipeline.userId, userId), eq(schema.pipeline.jobId, jobId)));
  const [t] = await db
    .select({ id: schema.tailored.id })
    .from(schema.tailored)
    .where(and(eq(schema.tailored.userId, userId), eq(schema.tailored.jobId, jobId)))
    .orderBy(desc(schema.tailored.version))
    .limit(1);
  return stamp(had, "applied", undefined, undefined, { channel, contactEmail, tailoredId: t?.id ?? null });
}

/** The follow-up was sent (by hand): count it, and the next one is due at day 14. */
export async function markFollowUp(userId: string, id: number) {
  const had = await own(userId, id);
  if (!had || !had.appliedAt) return null;
  const followUps = had.followUps + 1;
  const db = await getDb();
  const [row] = await db
    .update(schema.pipeline)
    .set({ followUps, lastActivityAt: new Date(), nextFollowUpAt: followUps < 2 ? new Date(had.appliedAt.getTime() + SECOND_FOLLOW_UP * DAY) : null })
    .where(eq(schema.pipeline.id, id))
    .returning();
  return row;
}

/** "Mark as ghosted?": Yes closes it as ghosted; Not yet asks again in a week. Never done without the person. */
export async function answerGhost(userId: string, id: number, yes: boolean) {
  const had = await own(userId, id);
  if (!had) return null;
  const db = await getDb();
  if (!yes) {
    const [row] = await db.update(schema.pipeline).set({ ghostSnoozeUntil: new Date(Date.now() + 7 * DAY) }).where(eq(schema.pipeline.id, id)).returning();
    return row;
  }
  await decide(userId, had.jobId, { status: "closed" });
  const [row] = await db.update(schema.pipeline).set({ outcome: "ghosted", lastActivityAt: new Date(), nextFollowUpAt: null }).where(eq(schema.pipeline.id, id)).returning();
  return row;
}
