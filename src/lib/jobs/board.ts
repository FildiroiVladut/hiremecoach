import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { PipelineStatus, SkipReason } from "@/lib/db/schema";
import { getLatestProfile } from "@/lib/profiles";
import { buildResults } from "@/lib/results";
import { PACKS } from "@/data/packs";
import { loadEsco } from "./esco";
import { confirmSkill, matchJob, resolveProfile, type JobMatch, type ResolvedProfile } from "./jobMatch";
import { dbCache, jobById, jobsByKeys, upsertJobs, type JobRow } from "./jobStore";
import { pickPacks } from "./pack";
import { jobProfileOf } from "./profileFor";
import { drawJobs, SOURCES, type JobScope, type Query } from "./sources/index";
import { fetchPage, fromText } from "./sources/paste";
import { DEFAULT_SCOPE } from "./sources/types";
import { moveEntry } from "./pipeline";

/** A job on the board: what the card shows. */
export interface Card {
  jobId: number;
  title: string;
  company: string;
  location: string;
  url: string;
  source: string;
  /** "via Remotive": the source's name, linked; null for a pasted job. */
  credit: string | null;
  postedAt: string | null;
  salary: string | null;
  occupation: string | null;
  /** ISCO 2-digit group of the occupation: "not my field" hides a group. */
  group: string | null;
  seniority: string | null;
  remote: boolean;
  match: JobMatch;
}

export interface Board {
  scope: JobScope;
  city: string | null;
  /** The top role: what the search links and the sources look for. */
  topRole: string | null;
  searchLinks: { label: string; url: string; scope: "ro" | "abroad" }[];
  cards: Card[];
  filtered: Card[];
  skipped: { source: string; reason: string }[];
  errors: { source: string; message: string }[];
}

const ATTRIBUTION = new Map(SOURCES.map((s) => [s.id, s.attribution]));

export async function profileFor(userId: string) {
  const data = await getLatestProfile(userId);
  if (!data) return null;
  const esco = loadEsco();
  const quiz = data.profile.quizAnswers;
  const packs = pickPacks({ domains: quiz.domains }, PACKS);
  // The pull the map shows (estimated or set by the person), so a saved job sits where its role does.
  const roles = buildResults(data).roles;
  const directions = roles.map((r) => ({ role: r.role, interest: r.pull, estimatedInterest: r.pull }));
  const profile = resolveProfile(jobProfileOf({ quiz, skills: data.skills, directions }, PACKS, esco), PACKS, esco);
  const top = data.directions.find((d) => d.confirmed) ?? data.directions[0] ?? null;
  return { data, packs, profile, topRole: top?.role ?? null, scope: { ...DEFAULT_SCOPE, ...(quiz.goals.jobScope ?? {}), ro: true as const } };
}

export function cardOf(row: JobRow, profile: ResolvedProfile): Card {
  const parsed = row.parsed!;
  return {
    jobId: row.id,
    title: row.title,
    company: row.company,
    location: row.location,
    url: row.url,
    source: row.source,
    credit: row.source === "paste" ? null : (ATTRIBUTION.get(row.source) ?? row.source),
    postedAt: row.postedAt?.toISOString() ?? null,
    salary: row.raw.salaryText ?? (parsed.salary ? `${parsed.salary.min ?? ""}${parsed.salary.max ? `–${parsed.salary.max}` : ""} ${parsed.salary.currency}/${parsed.salary.period === "month" ? "lună" : parsed.salary.period === "year" ? "an" : "oră"}` : null),
    occupation: parsed.occupation?.label ?? null,
    group: parsed.occupation?.isco4.slice(0, 2) ?? null,
    seniority: parsed.seniority,
    remote: row.remote || parsed.place.remote === "yes",
    match: matchJob(profile, { id: String(row.id), parsed, text: row.raw.text }, PACKS),
  };
}

const fill = (url: string, q: string, city: string) => url.replaceAll("{q}", encodeURIComponent(q)).replaceAll("{city}", encodeURIComponent(city));

export async function loadBoard(userId: string, scopeIn?: JobScope, headers?: { ip?: string; ua?: string }): Promise<Board | null> {
  const p = await profileFor(userId);
  if (!p) return null;
  const scope = scopeIn ?? p.scope;
  const city = p.profile.place.city ?? null;
  const q: Query = {
    keywords: p.topRole ?? "",
    city: city ?? undefined,
    scope,
    atsBoards: p.packs.flatMap((pk) => pk.sources.atsBoards ?? []),
    userIp: headers?.ip,
    userAgent: headers?.ua,
  };
  const draw = q.keywords ? await drawJobs(q, { cache: dbCache(), ctx: { env: process.env, fetch } }) : { jobs: [], skipped: [], errors: [], cached: [] };
  const rows = await jobsByKeys(draw.jobs);
  const db = await getDb();
  const decided = new Set((await db.select({ jobId: schema.pipeline.jobId }).from(schema.pipeline).where(eq(schema.pipeline.userId, userId))).map((r) => r.jobId));
  const cards = rows.filter((r) => r.parsed && !decided.has(r.id)).map((r) => cardOf(r, p.profile)).sort((a, b) => b.match.score - a.match.score);
  const seen = new Set<string>();
  const links = p.packs.flatMap((pk) => pk.searchLinks).filter((l) => (l.scope === "ro" || scope.abroad) && !seen.has(l.label) && !!seen.add(l.label));
  return {
    scope,
    city,
    topRole: p.topRole,
    searchLinks: links.map((l) => ({ ...l, url: fill(l.url, p.topRole ?? "", city ?? "") })),
    cards: cards.filter((c) => !c.match.hidden),
    filtered: cards.filter((c) => c.match.hidden),
    skipped: draw.skipped.filter((s) => s.reason !== "scope"),
    errors: draw.errors,
  };
}

export type PasteOutcome = { state: "ok"; card: Card } | { state: "blocked"; reason: string } | { state: "empty" };

export async function pasteJob(userId: string, input: string): Promise<PasteOutcome> {
  const p = await profileFor(userId);
  const text = input.trim();
  if (!p || !text) return { state: "empty" };
  let job;
  if (/^https?:\/\/\S+$/i.test(text)) {
    const page = await fetchPage(text, { env: process.env, fetch });
    if (page.state === "blocked") return page;
    job = page.job;
  } else {
    if (text.length < 40) return { state: "empty" };
    job = fromText(text);
  }
  const [row] = await upsertJobs([job]);
  return { state: "ok", card: cardOf(row, p.profile) };
}

/** Save (→ the pipeline, "saved") or skip (with an optional reason). Each move adds a dated line. */
export async function decide(userId: string, jobId: number, move: { status: PipelineStatus; reason?: SkipReason; score?: number; pull?: number }) {
  const db = await getDb();
  const at = new Date();
  const [had] = await db.select().from(schema.pipeline).where(and(eq(schema.pipeline.userId, userId), eq(schema.pipeline.jobId, jobId)));
  if (had) {
    if (had.status === move.status) {
      if (!move.reason || move.reason === had.skipReason) return had;
      const [row] = await db.update(schema.pipeline).set({ skipReason: move.reason, updatedAt: at }).where(eq(schema.pipeline.id, had.id)).returning();
      return row;
    }
    const next = moveEntry(had, move.status, at);
    const [row] = await db
      .update(schema.pipeline)
      .set({ status: next.status, skipReason: move.reason ?? had.skipReason, history: next.history, updatedAt: at })
      .where(eq(schema.pipeline.id, had.id))
      .returning();
    return row;
  }
  const [row] = await db
    .insert(schema.pipeline)
    .values({ userId, jobId, status: move.status, skipReason: move.reason ?? null, score: move.score ?? null, pull: move.pull ?? null, history: [{ status: move.status, at: at.toISOString() }], updatedAt: at })
    .returning();
  return row;
}

/** "Maybe you have it": the person says yes. The skill joins the latest profile, and the card is matched again. */
export async function confirmAdjacent(userId: string, jobId: number, label: string, from: string): Promise<Card | null> {
  const p = await profileFor(userId);
  const row = await jobById(jobId);
  if (!p || !row?.parsed) return null;
  const next = confirmSkill(p.profile, label, from, PACKS, loadEsco());
  if (next !== p.profile) {
    const added = next.skills.at(-1)!;
    const db = await getDb();
    await db.insert(schema.profileSkills).values({
      profileId: p.data.profile.id,
      name: added.name,
      category: "confirmat",
      level: added.level,
      inferred: false,
      calibration: null,
      marketDemand: "medie",
      evidenceNote: `Confirmat de tine: ai lucrat cu ${from}.`,
      experienceKeys: [],
    });
  }
  return cardOf(row, next);
}

/** Saved jobs for the profile map: outlined squares next to the roles. */
export async function savedForMap(userId: string) {
  const db = await getDb();
  return db
    .select({ id: schema.jobs.id, title: schema.jobs.title, company: schema.jobs.company, score: schema.pipeline.score, pull: schema.pipeline.pull })
    .from(schema.pipeline)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.pipeline.jobId))
    .where(and(eq(schema.pipeline.userId, userId), inArray(schema.pipeline.status, ["saved", "tailored", "applied", "replied", "interview", "offer"])))
    .orderBy(desc(schema.pipeline.updatedAt))
    .limit(12);
}

/** The scope chips on /jobs: kept on the latest profile, the same field the quiz's goal step sets. */
export async function saveScope(userId: string, scope: JobScope) {
  const data = await getLatestProfile(userId);
  if (!data) return;
  const db = await getDb();
  const quiz = data.profile.quizAnswers;
  await db
    .update(schema.profiles)
    .set({ quizAnswers: { ...quiz, goals: { ...quiz.goals, jobScope: { ...scope, ro: true } } } })
    .where(eq(schema.profiles.id, data.profile.id));
}

export interface PipelineCard {
  id: number;
  jobId: number;
  title: string;
  company: string;
  location: string;
  url: string;
  status: PipelineStatus;
  score: number | null;
  history: { status: PipelineStatus; at: string }[];
}

export async function listPipeline(userId: string): Promise<PipelineCard[]> {
  const db = await getDb();
  const rows = await db
    .select({ p: schema.pipeline, title: schema.jobs.title, company: schema.jobs.company, location: schema.jobs.location, url: schema.jobs.url })
    .from(schema.pipeline)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.pipeline.jobId))
    .where(eq(schema.pipeline.userId, userId))
    .orderBy(desc(schema.pipeline.updatedAt));
  return rows
    .filter((r) => r.p.status !== "skipped")
    .map((r) => ({ id: r.p.id, jobId: r.p.jobId, title: r.title, company: r.company, location: r.location, url: r.url, status: r.p.status, score: r.p.score, history: r.p.history }));
}

/** A card dragged to another column: only the person's own rows. */
export async function moveCard(userId: string, id: number, status: PipelineStatus) {
  const db = await getDb();
  const [had] = await db.select().from(schema.pipeline).where(and(eq(schema.pipeline.userId, userId), eq(schema.pipeline.id, id)));
  if (!had) return null;
  return decide(userId, had.jobId, { status });
}
