import "server-only";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getLatestProfile, type LatestProfile } from "@/lib/profiles";
import type { Demand } from "@/lib/scoring/fit";
import { tailorCv, writeLetter, type CvExperience, type CvSkill } from "@/lib/cv/tailor";
import type { ApplicationStage } from "@/lib/db/schema";
import { autoApplyBlocker } from "./autoApply";
import { extractPosting } from "./extract";
import { fetchArbeitnow, fetchRemotive, type FetchedPosting } from "./fetchers";
import { DEDUPE_DAYS, dedupeKey, matchPosting, type DirectionInput, type Limits, type PostingInput } from "./match";
import { suggestSources } from "./sources";
import { readAbout, type About } from "@/lib/quiz/about";
import { getResultsLanguage } from "@/lib/settings";
import { isStale } from "./dashboard";
import { decide, type Thresholds } from "./thresholds";

const { users, jobSources, jobPostings, jobMatches, documents, applications, emailMessages, experiences } = schema;

const DAY = 24 * 60 * 60 * 1000;
const SEARCH_COOLDOWN_MS = 60 * 60 * 1000;

/* ---------- thresholds ---------- */

export async function getThresholds(userId: string): Promise<Thresholds & { lastSearchAt: Date | null }> {
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  return { alert: u.alertThreshold, auto: u.autoThreshold, dailyLimit: u.dailyLimit, lastSearchAt: u.lastSearchAt };
}

export async function saveThresholds(userId: string, t: Thresholds) {
  const db = await getDb();
  await db.update(users).set({ alertThreshold: t.alert, autoThreshold: t.auto, dailyLimit: t.dailyLimit }).where(eq(users.id, userId));
}

/** Minutes until the next allowed search (0 when one can run now). */
export function minutesUntilSearch(lastSearchAt: Date | null, now = new Date()) {
  if (!lastSearchAt) return 0;
  return Math.max(0, Math.ceil((SEARCH_COOLDOWN_MS - (now.getTime() - lastSearchAt.getTime())) / 60000));
}

/* ---------- sources ---------- */

/** First visit: the catalog sites that suit the user's location, as suggestions. */
export async function listSources(userId: string, about: Pick<About, "locations" | "legacyLocation">) {
  const db = await getDb();
  const existing = await db.select().from(jobSources).where(eq(jobSources.userId, userId)).orderBy(jobSources.id);
  if (existing.length) return existing;
  const suggested = suggestSources(about).map((s) => ({
    userId,
    key: s.key,
    name: s.name,
    url: s.url,
    kind: s.kind,
    allowsAutoApply: s.allowsAutoApply,
  }));
  return db.insert(jobSources).values(suggested).returning();
}

export async function setSourceStatus(userId: string, id: number, status: "acceptat" | "respins") {
  const db = await getDb();
  await db.update(jobSources).set({ status }).where(and(eq(jobSources.id, id), eq(jobSources.userId, userId)));
}

export async function addCustomSource(userId: string, name: string, url: string) {
  const db = await getDb();
  await db.insert(jobSources).values({ userId, key: "custom", name, url, kind: "manual", allowsAutoApply: false, status: "acceptat" });
}

/* ---------- profile → matching inputs ---------- */

function inputsFrom(data: LatestProfile, exps: (typeof experiences.$inferSelect)[]) {
  const quiz = data.profile.quizAnswers;
  const skills: CvSkill[] = data.skills.map((s) => {
    const linked = exps.filter((e) => s.experienceKeys.includes(e.key) && e.enjoyment !== null);
    return {
      name: s.name,
      level: s.level,
      enjoyment: linked.length ? linked.reduce((a, e) => a + (e.enjoyment ?? 0), 0) / linked.length : null,
      experienceKeys: s.experienceKeys,
    };
  });
  const directions: DirectionInput[] = data.directions.map((d) => ({
    id: d.id,
    role: d.role,
    domain: d.domain,
    keywords: d.keywords,
    interest: d.interest,
    estimatedInterest: d.estimatedInterest,
    marketDemand: d.marketDemand as Demand,
    explore: d.explore,
    confirmed: d.confirmed,
  }));
  // Profiles saved before "Despre tine" was structured are converted on read.
  const limits: Limits = { ...readAbout(quiz), dealBreakers: quiz.goals.dealBreakers };
  const cvExperiences: CvExperience[] = exps.map((e) => ({ ...e }));
  return { skills, directions, limits, cvExperiences };
}

async function loadInputs(userId: string) {
  const data = await getLatestProfile(userId);
  if (!data) throw new Error("Fă întâi quizul: potrivirea se calculează față de profil.");
  const db = await getDb();
  const exps = await db.select().from(experiences).where(eq(experiences.profileId, data.profile.id));
  return { data, ...inputsFrom(data, exps) };
}

/* ---------- ingest ---------- */

export interface IngestStats {
  added: number;
  seen: number;
  filtered: number;
  alerts: number;
}

type SourceRow = typeof jobSources.$inferSelect;

async function sentTodayCount(userId: string) {
  const db = await getDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(applications)
    .innerJoin(jobMatches, eq(jobMatches.id, applications.matchId))
    .where(and(eq(jobMatches.userId, userId), eq(applications.mode, "automat"), gte(applications.sentAt, new Date(Date.now() - DAY))));
  return row?.n ?? 0;
}

async function ingest(
  userId: string,
  items: (PostingInput & { externalId?: string | null; url?: string | null; postedAt?: Date | null })[],
  source: SourceRow | null,
  sourceName: string,
): Promise<IngestStats> {
  const db = await getDb();
  const inputs = await loadInputs(userId);
  const thresholds = await getThresholds(userId);
  const stats: IngestStats = { added: 0, seen: 0, filtered: 0, alerts: 0 };

  const recent = await db
    .select({ company: jobPostings.company, title: jobPostings.title, externalId: jobPostings.externalId })
    .from(jobPostings)
    .where(and(eq(jobPostings.userId, userId), gte(jobPostings.createdAt, new Date(Date.now() - DEDUPE_DAYS * DAY))));
  const seen = new Set(recent.map((r) => dedupeKey(r.company, r.title)));
  const seenIds = new Set(recent.map((r) => r.externalId).filter(Boolean));
  const sentToday = await sentTodayCount(userId);

  for (const item of items) {
    const key = dedupeKey(item.company, item.title);
    if (seen.has(key) || (item.externalId && seenIds.has(item.externalId))) {
      stats.seen++;
      continue;
    }
    seen.add(key);

    const facts = extractPosting(item.title, item.description);
    const outcome = matchPosting(item, facts, inputs.skills, inputs.directions, inputs.limits);
    if (outcome.filtered !== null) {
      stats.filtered++;
      continue;
    }

    const applyChannel = facts.applyEmail ? "email" : "link";
    const [posting] = await db
      .insert(jobPostings)
      .values({
        userId,
        sourceId: source?.id ?? null,
        sourceName,
        externalId: item.externalId ?? null,
        title: item.title,
        company: item.company,
        location: item.location,
        description: item.description,
        url: item.url ?? null,
        applyChannel,
        applyEmail: facts.applyEmail,
        salary: item.salary,
        postedAt: item.postedAt ?? null,
      })
      .returning({ id: jobPostings.id });

    const decision = decide(outcome.score, thresholds);
    const direction = outcome.direction;
    const fullDirection = direction ? inputs.data.directions.find((d) => d.id === direction.id) : undefined;
    const blocker = autoApplyBlocker({
      directionAutoApply: fullDirection?.autoApply ?? false,
      explore: direction?.explore ?? false,
      score: outcome.score,
      autoThreshold: thresholds.auto,
      applyChannel,
      sourceAllowsAutoApply: source?.allowsAutoApply ?? false,
      extraQuestions: facts.extraQuestions,
      sentToday,
      dailyLimit: thresholds.dailyLimit,
    });

    const [match] = await db
      .insert(jobMatches)
      .values({
        postingId: posting.id,
        userId,
        profileVersion: inputs.data.profile.version,
        directionId: direction?.id ?? null,
        directionRole: direction?.role ?? null,
        score: outcome.score,
        requiredSkills: facts.requiredSkills,
        covered: outcome.covered,
        missing: outcome.missing,
        reasons: outcome.reasons,
        keywords: facts.keywords,
        decision,
        autoApplyBlocker: blocker,
        extraQuestions: facts.extraQuestions,
      })
      .returning({ id: jobMatches.id });

    stats.added++;
    if (decision === "alerta") {
      stats.alerts++;
      // Alerts arrive with the CV and the letter already made.
      await prepareDocuments(userId, match.id);
    }
  }
  return stats;
}

/** Fetches new jobs from the accepted API sources, for every followed direction. */
export async function runSearch(userId: string): Promise<IngestStats & { errors: string[] }> {
  const db = await getDb();
  const now = new Date();
  const t = await getThresholds(userId);
  if (t.lastSearchAt && now.getTime() - t.lastSearchAt.getTime() < SEARCH_COOLDOWN_MS) {
    const minutes = Math.ceil((SEARCH_COOLDOWN_MS - (now.getTime() - t.lastSearchAt.getTime())) / 60000);
    throw new Error(`Site-urile de joburi cer puține cereri: următoarea căutare e posibilă peste ${minutes} min.`);
  }
  const { data } = await loadInputs(userId);
  const followed = data.directions.filter((d) => d.confirmed);
  if (!followed.length) throw new Error("Urmărește cel puțin o direcție din profil: căutarea folosește cuvintele-cheie ale direcțiilor urmărite.");

  const sources = (await db.select().from(jobSources).where(and(eq(jobSources.userId, userId), eq(jobSources.status, "acceptat"), eq(jobSources.kind, "api"))));
  if (!sources.length) throw new Error("Acceptă cel puțin o sursă cu API (Remotive sau Arbeitnow) din pagina Surse.");

  await db.update(users).set({ lastSearchAt: now }).where(eq(users.id, userId));

  const total: IngestStats & { errors: string[] } = { added: 0, seen: 0, filtered: 0, alerts: 0, errors: [] };
  for (const source of sources) {
    let fetched: FetchedPosting[] = [];
    try {
      if (source.key === "remotive") {
        // One request per direction, with its main keyword (Remotive searches titles and tags).
        for (const d of followed.slice(0, 4)) fetched.push(...(await fetchRemotive(d.keywords[0] ?? d.role)));
      } else if (source.key === "arbeitnow") {
        fetched = await fetchArbeitnow(followed.flatMap((d) => [d.role, ...d.keywords]));
      }
    } catch (error) {
      total.errors.push(`${source.name}: ${error instanceof Error ? error.message : "nu a răspuns"}`);
      continue;
    }
    const s = await ingest(userId, fetched, source, source.name);
    total.added += s.added;
    total.seen += s.seen;
    total.filtered += s.filtered;
    total.alerts += s.alerts;
  }
  return total;
}

/** A posting the user pasted from a site without an API (eJobs, LinkedIn…) or received by email. */
export async function addManualPosting(
  userId: string,
  input: PostingInput & { url: string | null; sourceId: number | null },
) {
  const db = await getDb();
  const [source] = input.sourceId
    ? await db.select().from(jobSources).where(and(eq(jobSources.id, input.sourceId), eq(jobSources.userId, userId)))
    : [];
  return ingest(userId, [{ ...input, externalId: null }], source ?? null, source?.name ?? "Adăugat de tine");
}

/* ---------- documents ---------- */

async function ownedMatch(userId: string, matchId: number) {
  const db = await getDb();
  const [row] = await db
    .select({ match: jobMatches, posting: jobPostings })
    .from(jobMatches)
    .innerJoin(jobPostings, eq(jobPostings.id, jobMatches.postingId))
    .where(and(eq(jobMatches.id, matchId), eq(jobMatches.userId, userId)));
  if (!row) throw new Error("Jobul nu există.");
  return row;
}

/** Makes a new version of the CV and the letter for one job, from the current profile. */
export async function prepareDocuments(userId: string, matchId: number) {
  const db = await getDb();
  const { match, posting } = await ownedMatch(userId, matchId);
  const inputs = await loadInputs(userId);
  const facts = { ...extractPosting(posting.title, posting.description), requiredSkills: match.requiredSkills };
  const target = { title: posting.title, company: posting.company, facts };
  const result = tailorCv(inputs.cvExperiences, inputs.skills, target);
  // Without AI nothing is translated: the letter uses the language the profile was written in.
  const language = await getResultsLanguage(userId);
  const letter = writeLetter(result.cv, target, language);

  const [{ last }] = await db
    .select({ last: sql<number | null>`max(${documents.version})` })
    .from(documents)
    .where(eq(documents.matchId, matchId));
  const [doc] = await db
    .insert(documents)
    .values({ matchId, kind: "cv+scrisoare", version: (last ?? 0) + 1, cv: result.cv, letter, atsScore: result.atsScore, dropped: result.dropped, generatedBy: "demo" })
    .returning();
  return { doc, changes: result.changes };
}

export async function saveEditedDocument(userId: string, matchId: number, letter: string) {
  const db = await getDb();
  await ownedMatch(userId, matchId);
  const [latest] = await db.select().from(documents).where(eq(documents.matchId, matchId)).orderBy(desc(documents.version)).limit(1);
  if (!latest) throw new Error("Generează întâi CV-ul.");
  await db.insert(documents).values({ ...latest, id: undefined, version: latest.version + 1, letter, generatedBy: "editat", createdAt: undefined });
}

/* ---------- matches ---------- */

export async function listMatches(userId: string) {
  const db = await getDb();
  return db
    .select({ match: jobMatches, posting: jobPostings, applicationId: applications.id, stage: applications.stage })
    .from(jobMatches)
    .innerJoin(jobPostings, eq(jobPostings.id, jobMatches.postingId))
    .leftJoin(applications, eq(applications.matchId, jobMatches.id))
    .where(eq(jobMatches.userId, userId))
    .orderBy(desc(jobMatches.score), desc(jobMatches.id));
}

export async function getMatchDetail(userId: string, matchId: number) {
  const db = await getDb();
  const { match, posting } = await ownedMatch(userId, matchId);
  const docs = await db.select().from(documents).where(eq(documents.matchId, matchId)).orderBy(desc(documents.version));
  const [application] = await db.select().from(applications).where(eq(applications.matchId, matchId));
  const inputs = await loadInputs(userId).catch(() => null);
  const changes =
    docs[0]?.cv && inputs
      ? tailorCv(inputs.cvExperiences, inputs.skills, { title: posting.title, company: posting.company, facts: { ...extractPosting(posting.title, posting.description), requiredSkills: match.requiredSkills } }).changes
      : [];
  return { match, posting, docs, application: application ?? null, changes };
}

/** "Nu mă interesează": hides the job; the same company and title won't come back for 30 days. */
export async function hideMatch(userId: string, matchId: number) {
  const db = await getDb();
  await ownedMatch(userId, matchId);
  await db.update(jobMatches).set({ decision: "ascuns" }).where(eq(jobMatches.id, matchId));
}

/* ---------- applications ---------- */

/** The application keeps the exact profile version and documents used, even if the profile changes later. */
export async function markApplied(userId: string, matchId: number) {
  const db = await getDb();
  const { match } = await ownedMatch(userId, matchId);
  const [doc] = await db.select().from(documents).where(eq(documents.matchId, matchId)).orderBy(desc(documents.version)).limit(1);
  const [existing] = await db.select().from(applications).where(eq(applications.matchId, matchId));
  const now = new Date();
  if (existing) {
    await db.update(applications).set({ stage: "aplicat", sentAt: existing.sentAt ?? now, documentId: doc?.id ?? existing.documentId, updatedAt: now }).where(eq(applications.id, existing.id));
    return existing.id;
  }
  const [app] = await db
    .insert(applications)
    .values({ matchId, stage: "aplicat", mode: "manual", profileVersion: match.profileVersion, documentId: doc?.id ?? null, sentAt: now, nextStep: "Follow-up dacă nu răspund în 7 zile" })
    .returning({ id: applications.id });
  await db.insert(emailMessages).values({ applicationId: app.id, direction: "trimis", source: "manual", note: "Aplicare marcată de tine." });
  return app.id;
}

const NEXT_STEP: Partial<Record<ApplicationStage, string>> = {
  aplicat: "Follow-up dacă nu răspund în 7 zile",
  raspuns: "Răspunde la mesaj",
  interviu: "Pregătește interviul",
  oferta: "Decide asupra ofertei",
};

/** Manual marking ("am primit invitație", "respins"), the fallback for anyone without Gmail. */
export async function moveApplication(userId: string, applicationId: number, stage: ApplicationStage) {
  const db = await getDb();
  const [row] = await db
    .select({ id: applications.id })
    .from(applications)
    .innerJoin(jobMatches, eq(jobMatches.id, applications.matchId))
    .where(and(eq(applications.id, applicationId), eq(jobMatches.userId, userId)));
  if (!row) throw new Error("Aplicarea nu există.");
  await db.update(applications).set({ stage, nextStep: NEXT_STEP[stage] ?? null, updatedAt: new Date() }).where(eq(applications.id, applicationId));
  const classification = { raspuns: "cerere de informații", interviu: "invitație la interviu", respins: "respingere", oferta: "ofertă" }[stage as string];
  if (classification) await db.insert(emailMessages).values({ applicationId, direction: "primit", source: "manual", classification });
}

export async function listApplications(userId: string) {
  const db = await getDb();
  return db
    .select({ application: applications, match: jobMatches, posting: jobPostings })
    .from(applications)
    .innerJoin(jobMatches, eq(jobMatches.id, applications.matchId))
    .innerJoin(jobPostings, eq(jobPostings.id, jobMatches.postingId))
    .where(eq(jobMatches.userId, userId))
    .orderBy(desc(applications.updatedAt));
}

export async function messagesFor(applicationIds: number[]) {
  if (!applicationIds.length) return [];
  const db = await getDb();
  return db.select().from(emailMessages).where(inArray(emailMessages.applicationId, applicationIds));
}

/** Applications with no mail 21 days after sending move to "Fără răspuns". */
export async function expireStale(userId: string) {
  const db = await getDb();
  const now = new Date();
  const stale = (await listApplications(userId)).filter((r) => isStale(r.application, now));
  if (!stale.length) return;
  await db
    .update(applications)
    .set({ stage: "fara_raspuns", nextStep: null, updatedAt: now })
    .where(inArray(applications.id, stale.map((r) => r.application.id)));
}
