"use server";

import { z } from "zod";
import { hasClaudeCredentials } from "@/lib/analysis/claude";
import { getUserId } from "@/lib/session";
import type { CvDraft } from "@/lib/tailor/cv";
import type { Letter } from "@/lib/tailor/letter";
import { polishBullet } from "@/lib/tailor/polish";
import { STUDENT_STATUS } from "@/lib/quiz/about";
import { lockTailored, saveLineToProfile, saveStudentStatus } from "@/lib/tailor/store";
import { markApplied } from "@/lib/jobs/applications";

async function requireUser() {
  const id = await getUserId();
  if (!id) throw new Error("Fă întâi quizul.");
  return id;
}

const Text = z.string().trim().min(1).max(600);
const BulletS = z.object({ text: Text, reqIds: z.array(z.string().max(200)).max(40), hasFact: z.boolean(), alternatives: z.array(Text).max(20), altReqIds: z.array(z.array(z.string().max(200)).max(40)).max(10).optional(), state: z.enum(["proposed", "confirmed"]) });
const Lines = z.array(z.string().max(300)).max(60);
const Ids = z.array(z.string().max(200)).max(40);
const Mode = z.enum(["full", "line", "hidden"]);
const ExpS = z.object({
  expId: z.string().max(40),
  title: z.string().max(200),
  org: z.string().max(200),
  kind: z.string().max(20),
  period: z.string().max(60),
  relevance: z.number(),
  group: z.string().max(40).nullable(),
  onField: z.boolean(),
  mode: Mode,
  collapsed: z.boolean(),
  bullets: z.array(BulletS).max(20),
  lineBullet: BulletS.nullable(),
});
const PoolS = z.object({ kind: z.enum(["bullet", "fact"]), expId: z.string().max(40), text: Text, reqIds: Ids, hasFact: z.boolean() });
const CvS = z.object({
  lang: z.enum(["ro", "en"]),
  sourceLang: z.enum(["ro", "en"]).nullable().optional(),
  headline: z.string().max(300),
  headlines: Lines,
  summary: z.string().max(1500),
  summaries: z.array(z.string().max(1500)).max(5),
  years: z.number().int().min(0).max(80),
  domain: z.string().max(120),
  jobGroup: z.string().max(4).nullable(),
  experiences: z.array(ExpS).max(40),
  lineGroups: z.array(z.object({ group: z.string().max(40), label: z.string().max(120) })).max(20),
  education: z.array(z.object({ title: z.string().max(200), org: z.string().max(200), period: z.string().max(60) })).max(20),
  skills: Lines,
  skillPool: z.array(z.string().max(300)).max(200),
  languages: Lines,
  certificates: Lines,
  recognitions: Lines,
  kitchens: z.array(z.object({ org: z.string().max(200), awards: z.array(z.string().max(120)).max(10) })).max(20).optional(),
  coverage: z.array(z.object({ reqId: z.string().max(200), label: z.string().max(200), coveredBy: z.string().max(80).nullable() })).max(40),
  proposals: z.array(z.object({ reqId: z.string().max(200), expId: z.string().max(40), text: Text, reqIds: Ids, hasFact: z.boolean() })).max(40),
  pool: z.array(PoolS).max(200),
  notes: z.array(z.string().max(300)).max(10),
});
const LetterS = z.object({
  lang: z.enum(["ro", "en"]),
  salutation: z.string().max(200),
  paragraphs: z.array(z.object({ id: z.enum(["opener", "proof", "gap", "close"]), text: z.string().max(1500), alternatives: z.array(z.string().max(1500)).max(5), variant: z.number().int().min(0).max(10), state: z.enum(["proposed", "confirmed"]) })).max(6),
  signoff: z.string().max(80),
  name: z.string().max(120),
  words: z.number().int().min(0).max(2000),
});

export async function lockAction(jobId: number, cv: CvDraft, letter: Letter, suggested: CvDraft) {
  const userId = await requireUser();
  return lockTailored(userId, z.number().int().positive().parse(jobId), CvS.parse(cv), LetterS.parse(letter), CvS.parse(suggested));
}

/** "Ești student?" from the tailor page's warning. */
export async function studentAction(status: string): Promise<boolean> {
  const userId = await requireUser();
  return saveStudentStatus(userId, z.enum(STUDENT_STATUS).parse(status));
}

export async function saveLineAction(expId: string, text: string): Promise<boolean> {
  const userId = await requireUser();
  return saveLineToProfile(userId, z.string().min(1).max(40).parse(expId), Text.parse(text));
}

/** Only the bullet's text leaves; null when there's no key or nothing better came back. */
export async function polishAction(text: string): Promise<string | null> {
  await requireUser();
  if (!hasClaudeCredentials()) return null;
  try {
    return await polishBullet(z.string().trim().min(3).max(400).parse(text));
  } catch {
    return null;
  }
}

/** "I sent it" or "Applied on the site": the application moves to Applied, with its channel. */
export async function appliedAction(jobId: number, channel: "email-manual" | "site" | "other", contactEmail: string): Promise<boolean> {
  const userId = await requireUser();
  const parsed = z.union([z.literal(""), z.string().trim().email().max(200)]).safeParse(contactEmail);
  if (!parsed.success) return false;
  const email = parsed.data;
  return !!(await markApplied(userId, z.number().int().positive().parse(jobId), z.enum(["email-manual", "site", "other"]).parse(channel), email || null));
}
