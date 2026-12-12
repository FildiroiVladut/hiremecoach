import { z } from "zod";
import { AboutShape, migrateAbout } from "./about";
import { FIELD_IDS } from "@/data/esco/fields";

/** Experience types from quiz step 2. Paid work is what lifts a skill above the 3–4 band. */
export const EXPERIENCE_KINDS = [
  "job",
  "freelance",
  "stagiu",
  "proiect",
  "voluntariat",
  "curs",
  "altceva",
] as const;
export type ExperienceKind = (typeof EXPERIENCE_KINDS)[number];

/** Real work in the trade, paid or not: a stage in a MICHELIN kitchen counts like a job. */
export const PAID_KINDS: readonly ExperienceKind[] = ["job", "freelance", "stagiu"];

const rating = z.number().int().min(1).max(5);
const year = z.number().int().min(1950).max(2100);

const fieldId = z.enum(FIELD_IDS);
export const OccupationSchema = z.object({
  id: z.string().max(20),
  label: z.string().max(160),
  field: fieldId,
  confidence: z.number().min(0).max(1),
  alternatives: z.array(z.object({ id: z.string().max(20), label: z.string().max(160), field: fieldId })).max(3),
  why: z.array(z.string().max(160)).max(4),
  seniority: z.string().max(20).optional(),
  trainee: z.boolean(),
  specialty: z.string().max(160).optional(),
  cleaned: z.string().max(200),
  source: z.enum(["auto", "user"]),
  confirmed: z.boolean(),
  ask: z.boolean().optional(),
});

export const EscoSkillSchema = z.object({
  id: z.string().max(160),
  name: z.string().max(160),
  level: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  source: z.enum(["cv", "declared", "studies"]),
  quote: z.string().max(200),
  experiences: z.array(z.string().max(40)).max(40),
});

export const ExperienceSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(EXPERIENCE_KINDS),
  role: z.string().trim().min(1, "Scrie rolul sau titlul"),
  organization: z.string().trim().default(""),
  startYear: year,
  /** null = still ongoing */
  endYear: year.nullable(),
  /** Months, when known (1–12). Older answers and year-only CVs have none. */
  startMonth: z.number().int().min(1).max(12).nullable().optional(),
  endMonth: z.number().int().min(1).max(12).nullable().optional(),
  /** A year-only end handed over to a year-only start: the month confirmed by the person. */
  handoverMonth: z.number().int().min(1).max(12).nullable().optional(),
  description: z.string().trim().default(""),
  result: z.string().trim().default(""),
  /** Awards and guides of the place or the person (MICHELIN, Gambero Rosso…): proof for the craft, never skills themselves. */
  recognitions: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
  /** Null when the person didn't say: nothing is assumed. */
  enjoyment: rating.nullable(),
  /** Measured facts from every source (see cv/facts.ts). */
  facts: z
    .array(z.object({ text: z.string().max(600), value: z.number(), unit: z.string().max(40), kind: z.enum(["people", "volume", "money", "percent", "rating", "count", "time"]), from: z.string().max(80) }))
    .max(40)
    .optional(),
  /** The result is a metric proposed from a fact, not yet confirmed by the person. */
  metricProposed: z.boolean().optional(),
  /** Some CV or LinkedIn file holds it. False: only the person's words do, so the CV undersells. */
  inCv: z.boolean().optional(),
  /** A secondment: the firm that sent the person. */
  secondedFrom: z.string().trim().max(120).optional(),
  /** The ESCO occupation of the role (round 5, E2): guessed with its confidence, or the person's answer. */
  occupation: OccupationSchema.optional(),
});
export type Experience = z.infer<typeof ExperienceSchema>;

export const DeclaredSkillSchema = z.object({
  name: z.string().trim().min(1),
  years: z.number().min(0).max(60),
  /** Null when the person didn't rate it: the evidence alone decides. */
  selfRating: rating.nullable(),
  /** A line the person wrote when their rating and the evidence disagreed. */
  example: z.string().trim().max(300).optional(),
});
export type DeclaredSkill = z.infer<typeof DeclaredSkillSchema>;

/** Answers sent before "Despre tine" was structured: the old about, and the salary that lived in goals. */
function migrateQuiz(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const q = raw as Record<string, unknown>;
  return { ...q, about: migrateAbout(q.about, q.goals as { minSalary?: unknown }) };
}

/** The answers' shape; a new submission adds the "you must pick" rules below. */
const QuizShape = z.object({
  /** Work domains picked on the dial. Older answers have none. */
  /** Fields picked on the Dial: the 12 core slices or a field the person added (round 5, W1). */
  domains: z.array(z.enum(FIELD_IDS)).default([]),
  /** Fields the person added to the wheel (max 4), picked or not. */
  wheelExtra: z.array(z.enum(FIELD_IDS)).max(4).optional(),
  /** Profile strength 0-100 from the editor (see quiz/strength.ts), when it was sent. */
  strength: z.number().int().min(0).max(100).optional(),
  /** Step "Despre tine": picked answers only, used as job filters (see about.ts). */
  about: AboutShape,
  experiences: z.array(ExperienceSchema),
  /** Skills from the CV with the line that proves each (round 5, E4). */
  escoSkills: z.array(EscoSkillSchema).max(120).optional(),
  skills: z.array(DeclaredSkillSchema),
  goals: z.object({
    mainGoal: z.string().trim().default(""),
    interests: z.string().trim().default(""),
    timeframe: z.string().trim().default(""),
    energizers: z.string().trim().default(""),
    drainers: z.string().trim().default(""),
    dealBreakers: z.string().trim().default(""),
    surpriseMe: z.boolean(),
    /** Where to look for jobs. Romania is always on; remote and abroad only when picked. */
    jobScope: z
      .object({ ro: z.literal(true).default(true), remote: z.boolean().default(false), abroad: z.boolean().default(false), countries: z.array(z.string().regex(/^[a-z]{2}$/)).max(10).default([]), off: z.array(z.string().max(40)).max(20).optional() })
      .optional(),
    /** G1: Plan A (`principal`, max 2) and Plan B (`deschis și la`, max 4); see lib/jobs/tiers.ts. Empty: the default from the directions. */
    targetRoles: z
      .array(z.object({ roleId: z.string().trim().min(1).max(80), tier: z.enum(["A", "B"]) }))
      .max(6)
      .refine((ts) => ts.filter((t) => t.tier === "A").length <= 2 && ts.filter((t) => t.tier === "B").length <= 4, { message: "Cel mult 2 roluri principale și 4 în Plan B." })
      .optional(),
  }),
  /** /profil "Ce poți repara": a busy year's short roles grouped under one lead role, or left apart (B1). */
  groupings: z.array(z.object({ year, lead: z.string().min(1), members: z.array(z.string().min(1)).max(12), choice: z.enum(["group", "separate"]) })).max(20).optional(),
  cv: z.object({
    text: z.string().default(""),
    /** Base64 PDF, sent to Claude as a document block. Never stored. */
    pdfBase64: z.string().nullable().default(null),
    pdfName: z.string().nullable().default(null),
    /** The uploaded file, kept in cv_files (U8). */
    fileId: z.string().max(64).nullable().optional(),
    /** Read from the CV (U7): the line under the name, the profile paragraph, the skills section with its quotes. */
    headline: z.string().max(200).optional(),
    summary: z.string().max(1200).optional(),
    declared: z.array(z.object({ name: z.string().min(1).max(80), quote: z.string().max(140), tool: z.boolean().optional() })).max(40).optional(),
  }),
});

export const QuizAnswersSchema = z.preprocess(
  migrateQuiz,
  QuizShape.extend({
    about: AboutShape.refine((a) => a.locations.length > 0, { message: "Alege din listă cel puțin un loc unde vrei să lucrezi." }),
    experiences: z.array(ExperienceSchema).min(1, "Adaugă cel puțin o experiență"),
  }),
);
export type QuizAnswers = z.infer<typeof QuizAnswersSchema>;

/** A saved quiz as the database holds it (the PDF is never stored). */
export type StoredCv = { text: string; pdfName: string | null } & Partial<Pick<QuizAnswers["cv"], "fileId" | "headline" | "summary" | "declared">>;
export type StoredQuiz = Omit<QuizAnswers, "cv"> & { cv: StoredCv };

/** What a saved profile keeps of the CV: never the PDF itself (that lives in cv_files). */
export const storedCv = (cv: QuizAnswers["cv"]): StoredCv => ({
  text: cv.text,
  pdfName: cv.pdfName,
  ...(cv.fileId ? { fileId: cv.fileId } : {}),
  ...(cv.headline ? { headline: cv.headline } : {}),
  ...(cv.summary ? { summary: cv.summary } : {}),
  ...(cv.declared?.length ? { declared: cv.declared } : {}),
});

/**
 * A saved profile's answers, whatever version wrote them: the same migration
 * and defaults as a new submission, without the "you must pick" rules (an old
 * profile may have no place picked yet). Never throws: if the old answers
 * still don't fit, only the fields readers rely on are filled in.
 */
export function readStoredQuiz(raw: unknown): StoredQuiz {
  const q = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const parsed = z.preprocess(migrateQuiz, QuizShape).safeParse(q);
  if (parsed.success) {
    const { cv, ...rest } = parsed.data as QuizAnswers;
    return { ...rest, cv: storedCv(cv) };
  }
  // One old field must not break the page: each part is read on its own, repaired where it can be, dropped where it can't.
  const about = AboutShape.safeParse(migrateAbout(q.about, q.goals as { minSalary?: unknown }));
  const goals = obj(q.goals);
  const cv = obj(q.cv);
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const goalShape = QuizShape.shape.goals.shape;
  const groupings = QuizShape.shape.groupings.safeParse(q.groupings);
  const strength = QuizShape.shape.strength.safeParse(q.strength);
  const jobScope = goalShape.jobScope.safeParse(goals.jobScope);
  const targetRoles = goalShape.targetRoles.safeParse(goals.targetRoles);
  return {
    domains: arr(q.domains).filter((d): d is StoredQuiz["domains"][number] => (FIELD_IDS as readonly unknown[]).includes(d)),
    ...(Array.isArray(q.wheelExtra) ? { wheelExtra: arr(q.wheelExtra).filter((d): d is StoredQuiz["domains"][number] => (FIELD_IDS as readonly unknown[]).includes(d)).slice(0, 4) } : {}),
    about: about.success ? about.data : AboutShape.parse({}),
    experiences: arr(q.experiences).flatMap((e, i) => {
      const x = obj(e);
      const r = ExperienceSchema.safeParse({
        ...x,
        id: str(x.id) || `e${i + 1}`,
        kind: (EXPERIENCE_KINDS as readonly unknown[]).includes(x.kind) ? x.kind : "altceva",
        enjoyment: rating.safeParse(x.enjoyment).success ? x.enjoyment : null,
        endYear: x.endYear ?? null,
      });
      return r.success ? [r.data] : [];
    }),
    skills: arr(q.skills).flatMap((k) => {
      const x = obj(k);
      const r = DeclaredSkillSchema.safeParse({ ...x, years: typeof x.years === "number" ? x.years : Number(x.years) || 0, selfRating: rating.safeParse(x.selfRating).success ? x.selfRating : null });
      return r.success ? [r.data] : [];
    }),
    goals: {
      mainGoal: str(goals.mainGoal),
      interests: str(goals.interests),
      timeframe: str(goals.timeframe),
      energizers: str(goals.energizers),
      drainers: str(goals.drainers),
      dealBreakers: str(goals.dealBreakers),
      surpriseMe: goals.surpriseMe === true,
      ...(jobScope.success && jobScope.data ? { jobScope: jobScope.data } : {}),
      ...(targetRoles.success && targetRoles.data ? { targetRoles: targetRoles.data } : {}),
    },
    ...(groupings.success && groupings.data ? { groupings: groupings.data } : {}),
    ...(strength.success && strength.data !== undefined ? { strength: strength.data } : {}),
    cv: { text: typeof cv.text === "string" ? cv.text : "", pdfName: typeof cv.pdfName === "string" ? cv.pdfName : null },
  };
}

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
