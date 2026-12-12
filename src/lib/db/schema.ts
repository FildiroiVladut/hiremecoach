import type { CvDraft } from "@/lib/tailor/cv";
import type { Letter } from "@/lib/tailor/letter";
import type { CvStyle } from "@/lib/tailor/style";
import {
  customType,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { StoredQuiz } from "@/lib/quiz/schema";
import type { FitParts, RequiredSkill } from "@/lib/scoring/fit";
import type { ParsedJob } from "@/lib/jobs/parse";
import type { SourcedJob } from "@/lib/jobs/sources/types";
import type { SimpleProfile } from "@/lib/simple/profile";

/** The entities from the spec's data model. */

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Thresholds the user picks (defaults 75 / 85 / 10). Limits live in lib/jobs/thresholds. */
  alertThreshold: integer("alert_threshold").notNull().default(75),
  autoThreshold: integer("auto_threshold").notNull().default(85),
  dailyLimit: integer("daily_limit").notNull().default(10),
  /** Job boards ask for few requests: one search an hour per user. */
  lastSearchAt: timestamp("last_search_at", { withTimezone: true }),
  /** "ro" or "en", set on /setari. Null until set: older users fall back to their quiz answer. */
  resultsLanguage: text("results_language").$type<"ro" | "en">(),
});

/** Raw bytes (Postgres bytea): node Buffer in, Buffer out. */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => Buffer.from(v),
});

/** The CV file the person uploaded (PDF or Word), once per distinct file: "CV vs realitate" and the download link read it. */
export const cvFiles = pgTable(
  "cv_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    mime: text("mime").notNull(),
    bytes: bytea("bytes").notNull(),
    sha256: text("sha256").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("cv_files_user_sha").on(t.userId, t.sha256)],
);

/** Every quiz submission is a new version, so the profile's evolution stays visible. */
export const profiles = pgTable("profiles", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  /** Quiz answers without the CV PDF bytes. */
  quizAnswers: jsonb("quiz_answers").$type<StoredQuiz>().notNull(),
  summary: text("summary").notNull(),
  strengths: jsonb("strengths").$type<string[]>().notNull(),
  gaps: jsonb("gaps").$type<{ gap: string; howToClose: string }[]>().notNull(),
  cvVsReality: jsonb("cv_vs_reality").$type<string[]>().notNull(),
  /** "claude" or "demo": who produced the analysis. */
  analyzedBy: text("analyzed_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const experiences = pgTable("experiences", {
  id: serial("id").primaryKey(),
  profileId: integer("profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  /** Stable key within the quiz (e1, e2…), used to link skills to their evidence. */
  key: text("key").notNull(),
  kind: text("kind").notNull(),
  role: text("role").notNull(),
  organization: text("organization").notNull(),
  startYear: integer("start_year").notNull(),
  endYear: integer("end_year"),
  description: text("description").notNull(),
  result: text("result").notNull(),
  /** 1–5, or null when the person didn't say. */
  enjoyment: integer("enjoyment"),
});

export const profileSkills = pgTable("profile_skills", {
  id: serial("id").primaryKey(),
  profileId: integer("profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  category: text("category").notNull(),
  level: integer("level").notNull(),
  selfRating: integer("self_rating"),
  inferred: boolean("inferred").notNull(),
  calibration: text("calibration"),
  marketDemand: text("market_demand").notNull(),
  evidenceNote: text("evidence_note").notNull(),
  experienceKeys: jsonb("experience_keys").$type<string[]>().notNull(),
});

export const careerDirections = pgTable("career_directions", {
  id: serial("id").primaryKey(),
  profileId: integer("profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  domain: text("domain").notNull(),
  seniority: text("seniority").notNull(),
  why: text("why").notNull(),
  missing: text("missing").notNull(),
  keywords: jsonb("keywords").$type<string[]>().notNull(),
  requiredSkills: jsonb("required_skills").$type<RequiredSkill[]>().notNull(),
  marketDemand: text("market_demand").notNull(),
  /** Every fit component except interest, so the score can be recomputed when interest changes. */
  fitParts: jsonb("fit_parts").$type<FitParts>().notNull(),
  fit: integer("fit").notNull(),
  estimatedInterest: integer("estimated_interest").notNull(),
  /** The user's own 1–5 rating; replaces the estimate once given. */
  interest: integer("interest"),
  unexpected: boolean("unexpected").notNull(),
  explore: boolean("explore").notNull(),
  learningPath: text("learning_path").notNull(),
  monthsToLearn: integer("months_to_learn").notNull(),
  confirmed: boolean("confirmed").notNull().default(false),
  autoApply: boolean("auto_apply").notNull().default(false),
});

/** A job site the app suggested, and whether the user accepted it. */
export const jobSources = pgTable("job_sources", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Catalog key (remotive, ejobs…) or "custom". */
  key: text("key").notNull(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  /** api: the app fetches it · manual: the user pastes postings from it. */
  kind: text("kind").notNull(),
  allowsAutoApply: boolean("allows_auto_apply").notNull(),
  status: text("status").notNull().default("suggested"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const jobPostings = pgTable(
  "job_postings",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    sourceId: integer("source_id").references(() => jobSources.id, { onDelete: "set null" }),
    sourceName: text("source_name").notNull(),
    externalId: text("external_id"),
    title: text("title").notNull(),
    company: text("company").notNull(),
    location: text("location").notNull(),
    description: text("description").notNull(),
    url: text("url"),
    /** email: can be applied to by email (auto-apply possible) · link: only on the site. */
    applyChannel: text("apply_channel").notNull(),
    applyEmail: text("apply_email"),
    salary: text("salary"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("job_postings_user_idx").on(t.userId)],
);

/** A posting scored against the user's current profile. */
export const jobMatches = pgTable("job_matches", {
  id: serial("id").primaryKey(),
  postingId: integer("posting_id").notNull().references(() => jobPostings.id, { onDelete: "cascade" }),
  /** Owner, so matches outlive profile versions (an application keeps its history). */
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  profileVersion: integer("profile_version").notNull(),
  directionId: integer("direction_id").references(() => careerDirections.id, { onDelete: "set null" }),
  /** Kept as text too: the direction row belongs to one profile version. */
  directionRole: text("direction_role"),
  score: integer("score").notNull(),
  requiredSkills: jsonb("required_skills").$type<RequiredSkill[]>().notNull(),
  covered: jsonb("covered").$type<string[]>().notNull(),
  missing: jsonb("missing").$type<string[]>().notNull(),
  reasons: jsonb("reasons").$type<string[]>().notNull(),
  keywords: jsonb("keywords").$type<string[]>().notNull(),
  /** alerta · rezumat · ignorat (from the thresholds) · ascuns (the user said "nu mă interesează"). */
  decision: text("decision").notNull(),
  /** Why auto-apply is or isn't possible, in the user's words; null when it is. */
  autoApplyBlocker: text("auto_apply_blocker"),
  extraQuestions: boolean("extra_questions").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export interface TailoredCv {
  headline: string;
  summary: string;
  experiences: { key: string; title: string; organization: string; period: string; bullets: string[] }[];
  skills: string[];
}

/** A generated CV or cover letter, kept per job so you know exactly what you sent. */
export const documents = pgTable("documents", {
  id: serial("id").primaryKey(),
  matchId: integer("match_id").notNull().references(() => jobMatches.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  version: integer("version").notNull(),
  cv: jsonb("cv").$type<TailoredCv>(),
  letter: text("letter"),
  atsScore: integer("ats_score"),
  /** Sentences removed because they had no source in the profile. */
  dropped: jsonb("dropped").$type<string[]>().notNull(),
  generatedBy: text("generated_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const APPLICATION_STAGES = [
  "gasit",
  "pregatit",
  "aplicat",
  "raspuns",
  "interviu",
  "oferta",
  "respins",
  "fara_raspuns",
] as const;
export type ApplicationStage = (typeof APPLICATION_STAGES)[number];

export const applications = pgTable("applications", {
  id: serial("id").primaryKey(),
  matchId: integer("match_id").notNull().references(() => jobMatches.id, { onDelete: "cascade" }),
  stage: text("stage").$type<ApplicationStage>().notNull(),
  mode: text("mode").notNull(),
  /** The exact profile version and documents used, kept even if the profile changes later. */
  profileVersion: integer("profile_version").notNull(),
  documentId: integer("document_id").references(() => documents.id, { onDelete: "set null" }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  nextStep: text("next_step"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailMessages = pgTable("email_messages", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  direction: text("direction").notNull(),
  /** gmail · redirectionare · manual */
  source: text("source").notNull(),
  classification: text("classification"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Jobs fetched from a source or pasted, shared by every user: one row per
 * (source, externalId). `parsed` is the local reading of the ad (parseJob).
 */
export const jobs = pgTable(
  "jobs",
  {
    id: serial("id").primaryKey(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    company: text("company").notNull(),
    location: text("location").notNull(),
    remote: boolean("remote").notNull().default(false),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<SourcedJob>().notNull(),
    parsed: jsonb("parsed").$type<ParsedJob>(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
    /** D2: the last HEAD check of a saved or pasted ad's page (at most once a day). */
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    /** D2: when that check found the ad gone (404 / 410, or sent to a job list). Kept, never deleted. */
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("jobs_source_external_idx").on(t.source, t.externalId)],
);

/** One row per call to a source: the cache window and Jooble's daily count read it. */
export const jobFetches = pgTable(
  "job_fetches",
  {
    id: serial("id").primaryKey(),
    source: text("source").notNull(),
    queryKey: text("query_key").notNull(),
    jobIds: jsonb("job_ids").$type<number[]>().notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("job_fetches_source_at_idx").on(t.source, t.at)],
);

/**
 * Calls to each source per day (UTC, like Jooble's quota), failed ones too,
 * with the last error: the daily cap and the counter on /surse read it.
 */
export const sourceUsage = pgTable(
  "source_usage",
  {
    day: text("day").notNull(),
    source: text("source").notNull(),
    count: integer("count").notNull().default(0),
    lastError: text("last_error"),
    lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.day, t.source] })],
);

export const PIPELINE = ["saved", "tailored", "applied", "replied", "interview", "offer", "closed"] as const;
export type PipelineStatus = (typeof PIPELINE)[number] | "skipped";
export const SKIP_REASONS = ["too-junior", "too-far", "salary", "not-my-field"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];
export const CHANNELS = ["gmail", "email-manual", "site", "other"] as const;
export type Channel = (typeof CHANNELS)[number];
export const OUTCOMES = ["interview", "rejected", "offer", "ghosted"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/**
 * What the person did with a job from the board: skipped it (with an optional
 * reason) or put it on the pipeline. Each move adds a dated line to history.
 */
export const pipeline = pgTable(
  "pipeline",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    jobId: integer("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    status: text("status").$type<PipelineStatus>().notNull(),
    skipReason: text("skip_reason").$type<SkipReason>(),
    /** The match when it was saved: score and pull, so the map can show it without re-matching. */
    score: integer("score"),
    pull: integer("pull"),
    notes: text("notes").notNull().default(""),
    history: jsonb("history").$type<{ status: PipelineStatus; at: string }[]>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    // ---- chapter 4: the application itself ----
    channel: text("channel").$type<Channel>(),
    contactEmail: text("contact_email"),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    /** Gmail thread of the sent application (G2). */
    threadId: text("thread_id"),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
    nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
    followUps: integer("follow_ups").notNull().default(0),
    outcome: text("outcome").$type<Outcome>(),
    tailoredId: integer("tailored_id"),
    /** The interview's date and time, when the card moved to Interview. */
    interviewAt: timestamp("interview_at", { withTimezone: true }),
    /** "Not yet" on "Mark as ghosted?": ask again after this. */
    ghostSnoozeUntil: timestamp("ghost_snooze_until", { withTimezone: true }),
  },
  (t) => [uniqueIndex("pipeline_user_job_idx").on(t.userId, t.jobId)],
);

/**
 * A CV and letter locked in for one job. Each lock is a new version; the
 * newest is what the tailor page shows read-only until "New version".
 */
export const tailored = pgTable(
  "tailored",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    jobId: integer("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    cv: jsonb("cv").$type<CvDraft>().notNull(),
    letter: jsonb("letter").$type<Letter>().notNull(),
    /** How the paper looked (r4 F3 Aspect + Secțiuni); null on versions saved before it. */
    style: jsonb("style").$type<CvStyle>(),
    /** The photo as it was at save time (square JPEG data URL), or null. */
    photo: text("photo"),
    lockedAt: timestamp("locked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tailored_user_job_version_idx").on(t.userId, t.jobId, t.version), index("tailored_user_locked_idx").on(t.userId, t.lockedAt)],
);

/**
 * The simple flow (/start → /cauta): what the CV says about the person and
 * what they search for, confirmed on one screen. One row per user, replaced
 * on every save.
 */
export const searchProfiles = pgTable("search_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  profile: jsonb("profile").$type<SimpleProfile>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A job ranked for one version of a search profile (its hash): the AI reads a
 * job once per profile, not on every visit.
 */
export const simpleMatches = pgTable(
  "simple_matches",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    jobId: integer("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    profileHash: text("profile_hash").notNull(),
    score: integer("score").notNull(),
    why: jsonb("why").$type<string[]>().notNull(),
    missing: jsonb("missing").$type<string[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("simple_matches_user_job_hash_idx").on(t.userId, t.jobId, t.profileHash)],
);
