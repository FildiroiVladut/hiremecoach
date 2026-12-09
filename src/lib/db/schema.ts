import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { QuizAnswers } from "@/lib/quiz/schema";
import type { FitParts, RequiredSkill } from "@/lib/scoring/fit";

/** Phase 1 entities from the spec's data model. JobSource, JobPosting & co. come with phase 2. */

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Every quiz submission is a new version, so the profile's evolution stays visible. */
export const profiles = pgTable("profiles", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  /** Quiz answers without the CV PDF bytes. */
  quizAnswers: jsonb("quiz_answers").$type<Omit<QuizAnswers, "cv"> & { cv: { text: string; pdfName: string | null } }>().notNull(),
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
  enjoyment: integer("enjoyment").notNull(),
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
