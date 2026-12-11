import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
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
import { drawJobs, SOURCES, type Draw, type JobScope, type Query } from "./sources/index";
import { askedSources, atsAllowed, firstRole, fieldGate, isTooFar, searchedSources, searchRoles, type Gate } from "./feed";
import { fetchPage, fromText } from "./sources/paste";
import { DEFAULT_SCOPE } from "./sources/types";
import { moveEntry } from "./pipeline";
import { reqRo } from "@/lib/labels";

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
  /** Outside the person's fields: waits in "Prea departe". */
  tooFar: boolean;
  /** Requirements the ad itself names (not inferred from the occupation). */
  stated: number;
  match: JobMatch;
}

export interface Board {
  scope: JobScope;
  city: string | null;
  /** The top role: what the search links look for. */
  topRole: string | null;
  /** Every role the sources were asked for: the top ones by fit plus the followed ones. */
  roles: string[];
  /** "Jooble, 5 site-uri de firme": what was asked. */
  searched: string;
  searchLinks: { label: string; url: string; scope: "ro" | "abroad" }[];
  /** The sources still to ask, in order: the page asks each and shows its cards as it answers. */
  sources: { id: string; name: string }[];
  cards: Card[];
  filtered: Card[];
}

/** One source's answer for the board. */
export interface SourceDraw {
  source: string;
  cards: Card[];
  filtered: Card[];
  error: string | null;
}

/** The feed for one profile is kept this long: a second visit is one lookup per source. */
export const FEED_TTL_MS = 6 * 3600_000;

const ATTRIBUTION = new Map(SOURCES.map((s) => [s.id, s.attribution]));
const NAMES = new Map(SOURCES.map((s) => [s.id, s.name]));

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
  const searched = searchRoles(roles);
  const gate = fieldGate(quiz.domains, roles, searched, PACKS, esco);
  return { data, packs, profile, gate, searched, topRole: top?.role ?? null, scope: { ...DEFAULT_SCOPE, ...(quiz.goals.jobScope ?? {}), ro: true as const } };
}

export function cardOf(row: JobRow, profile: ResolvedProfile, gate: Gate): Card {
  const parsed = row.parsed!;
  const group = parsed.occupation?.isco4.slice(0, 2) ?? null;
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
    occupation: (parsed.occupation && loadEsco().occupations.get(parsed.occupation.escoId)?.ro) ?? parsed.occupation?.label ?? null,
    group,
    seniority: parsed.seniority,
    remote: row.remote || parsed.place.remote === "yes",
    tooFar: isTooFar({ source: row.source, packId: parsed.packId, group }, gate),
    stated: parsed.reqs.filter((r) => r.kind !== "inferred").length,
    match: matchJob(profile, { id: String(row.id), parsed, text: row.raw.text }, PACKS, shownRo),
  };
}

/** Requirements in Romanian on the card (B4): ESCO's label, else the pack's. */
const shownRo = (r: { skillId: string; label: string }) => reqRo(r, PACKS, (id) => loadEsco().skills.get(id)?.ro);

const fill = (url: string, q: string, city: string) => url.replaceAll("{q}", encodeURIComponent(q)).replaceAll("{city}", encodeURIComponent(city));

/** The board without its jobs: roles, scope, links and the sources to ask. Fast: no source is called. */
export async function boardShell(userId: string, scopeIn?: JobScope, focus?: number): Promise<Board | null> {
  const p = await profileFor(userId);
  if (!p) return null;
  const scope = scopeIn ?? p.scope;
  const city = p.profile.place.city ?? null;
  const ats = atsAllowed(p.packs);
  const asked = askedSources(SOURCES, scope, process.env, ats);
  const boards = ats ? p.packs.flatMap((pk) => pk.sources.atsBoards ?? []).length : 0;
  const seen = new Set<string>();
  const links = p.packs.flatMap((pk) => pk.searchLinks).filter((l) => (l.scope === "ro" || scope.abroad) && !seen.has(l.label) && !!seen.add(l.label));
  return {
    scope,
    city,
    topRole: p.topRole,
    roles: firstRole(p.searched, p.data.directions.find((d) => d.id === focus)?.role),
    searched: searchedSources(asked.map((s) => s.id), NAMES, boards),
    searchLinks: links.map((l) => ({ ...l, url: fill(l.url, p.topRole ?? "", city ?? "") })),
    sources: asked.map((s) => ({ id: s.id, name: s.id === "ats" ? "Site-uri de firme" : s.name })),
    cards: [],
    filtered: [],
  };
}

/** What makes a feed: the roles asked, the city, the scope. A new profile or scope is a new feed. */
export const feedHash = (roles: readonly string[], city: string | null, scope: JobScope) =>
  createHash("sha1").update(JSON.stringify([roles.map((r) => r.toLowerCase()), city?.toLowerCase() ?? "", scope.remote, scope.abroad, [...scope.countries].sort()])).digest("hex").slice(0, 16);

/**
 * One source for the board: every searched role sent to it (company boards
 * once), scored. The feed of a profile is kept 6 h; `fresh` ("Trage mai
 * multe") skips it, and each source's own cache still saves calls.
 */
export async function drawSource(userId: string, sourceId: string, scopeIn: JobScope | undefined, opts: { ip?: string; ua?: string; fresh?: boolean } = {}): Promise<SourceDraw | null> {
  const p = await profileFor(userId);
  const source = SOURCES.find((s) => s.id === sourceId);
  if (!p || !source) return null;
  const scope = scopeIn ?? p.scope;
  const city = p.profile.place.city ?? null;
  const db = await getDb();
  const feedKey = `feed:${feedHash(p.searched, city, scope)}`;
  let rows: JobRow[] | null = null;
  let error: string | null = null;
  if (!opts.fresh) {
    const [hit] = await db
      .select()
      .from(schema.jobFetches)
      .where(and(eq(schema.jobFetches.source, sourceId), eq(schema.jobFetches.queryKey, feedKey), gte(schema.jobFetches.at, new Date(Date.now() - FEED_TTL_MS))))
      .orderBy(desc(schema.jobFetches.at))
      .limit(1);
    if (hit) rows = hit.jobIds.length ? await db.select().from(schema.jobs).where(inArray(schema.jobs.id, hit.jobIds)) : [];
  }
  if (!rows) {
    const ats = atsAllowed(p.packs);
    const boards = ats ? p.packs.flatMap((pk) => pk.sources.atsBoards ?? []) : [];
    const base = { city: city ?? undefined, scope, atsBoards: [], userIp: opts.ip, userAgent: opts.ua } satisfies Omit<Query, "keywords">;
    const ctx = { env: process.env, fetch };
    // Keyword sources get each role; the company boards (no keywords) run once.
    const roles = sourceId === "ats" ? p.searched.slice(0, 1) : p.searched;
    const draws: Draw[] = await Promise.all(roles.map((role) => drawJobs({ ...base, keywords: role, atsBoards: sourceId === "ats" ? boards : [] }, { cache: dbCache(), ctx, sources: [source] })));
    error = draws.flatMap((d) => d.errors).map((e) => e.message)[0] ?? null;
    rows = await jobsByKeys(draws.flatMap((d) => d.jobs));
    if (!error) await db.insert(schema.jobFetches).values({ source: sourceId, queryKey: feedKey, jobIds: rows.map((r) => r.id), at: new Date() });
  }
  const decided = new Set((await db.select({ jobId: schema.pipeline.jobId }).from(schema.pipeline).where(eq(schema.pipeline.userId, userId))).map((r) => r.jobId));
  const cards = rows.filter((r) => r.parsed && !decided.has(r.id)).map((r) => cardOf(r, p.profile, p.gate)).sort((a, b) => b.match.score - a.match.score);
  return { source: sourceId, cards: cards.filter((c) => !c.match.hidden), filtered: cards.filter((c) => c.match.hidden), error };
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
  return { state: "ok", card: cardOf(row, p.profile, p.gate) };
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
  return cardOf(row, next, p.gate);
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

