import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { PACKS } from "@/data/packs";
import { getDb, schema } from "@/lib/db";
import { decide, profileFor } from "@/lib/jobs/board";
import { loadEsco } from "@/lib/jobs/esco";
import { matchJob, type JobMatch } from "@/lib/jobs/jobMatch";
import { jobById } from "@/lib/jobs/jobStore";
import { tailorCv, withIsco, type CvDraft, type MasterProfile, type TailorJob } from "./cv";
import { writeLetter, type Letter } from "./letter";

/** What the tailor page needs: the job, the match, a fresh draft and the newest locked version, if any. */
export interface TailorView {
  job: { id: number; title: string; company: string; location: string; url: string };
  match: JobMatch;
  draft: { cv: CvDraft; letter: Letter };
  locked: { version: number; cv: CvDraft; letter: Letter; lockedAt: string } | null;
  status: string | null;
}

export async function loadTailor(userId: string, jobId: number): Promise<TailorView | null> {
  const [p, row] = await Promise.all([profileFor(userId), jobById(jobId)]);
  if (!p || !row?.parsed) return null;
  const esco = loadEsco();
  const quiz = p.data.profile.quizAnswers;
  const master: MasterProfile = withIsco(
    {
      city: p.profile.place.city ?? undefined,
      experiences: quiz.experiences,
      skills: p.data.skills.map((s) => ({ name: s.name, level: s.level })),
      languages: quiz.about.languages,
    },
    PACKS,
    esco,
  );
  const job: TailorJob = { title: row.title, company: row.company, location: row.location, text: row.raw.text, parsed: row.parsed };
  const match = matchJob(p.profile, { id: String(row.id), parsed: row.parsed, text: row.raw.text }, PACKS);
  const db = await getDb();
  const [lockedRow, last, pipe] = await Promise.all([
    db.select().from(schema.tailored).where(and(eq(schema.tailored.userId, userId), eq(schema.tailored.jobId, jobId))).orderBy(desc(schema.tailored.version)).limit(1),
    // The opener of this person's last letter, for any job: never the same twice in a row.
    db.select({ letter: schema.tailored.letter }).from(schema.tailored).where(eq(schema.tailored.userId, userId)).orderBy(desc(schema.tailored.lockedAt)).limit(1),
    db.select({ status: schema.pipeline.status }).from(schema.pipeline).where(and(eq(schema.pipeline.userId, userId), eq(schema.pipeline.jobId, jobId))),
  ]);
  const cv = tailorCv(master, p.profile, job, match, { packs: PACKS, esco });
  const letter = writeLetter(master, cv, job, match, {
    lastOpener: last[0]?.letter.paragraphs.find((x) => x.id === "opener")?.variant,
    availability: quiz.about.availability,
    relocate: quiz.about.relocate,
  });
  const l = lockedRow[0];
  return {
    job: { id: row.id, title: row.title, company: row.company, location: row.location, url: row.url },
    match,
    draft: { cv, letter },
    locked: l ? { version: l.version, cv: l.cv, letter: l.letter, lockedAt: l.lockedAt.toISOString() } : null,
    status: pipe[0]?.status ?? null,
  };
}

/** "Lock it in": a new version, and the application moves to Tailored (never backwards from Applied or later). */
export async function lockTailored(userId: string, jobId: number, cv: CvDraft, letter: Letter) {
  const db = await getDb();
  const [prev] = await db
    .select({ version: schema.tailored.version })
    .from(schema.tailored)
    .where(and(eq(schema.tailored.userId, userId), eq(schema.tailored.jobId, jobId)))
    .orderBy(desc(schema.tailored.version))
    .limit(1);
  const [row] = await db
    .insert(schema.tailored)
    .values({ userId, jobId, version: (prev?.version ?? 0) + 1, cv, letter })
    .returning();
  const [pipe] = await db.select({ status: schema.pipeline.status }).from(schema.pipeline).where(and(eq(schema.pipeline.userId, userId), eq(schema.pipeline.jobId, jobId)));
  if (!pipe || pipe.status === "saved" || pipe.status === "skipped") await decide(userId, jobId, { status: "tailored" });
  return { version: row.version, lockedAt: row.lockedAt.toISOString() };
}

/** "Save this to your profile too?": the edited line joins the experience's description in the latest profile, once. */
export async function saveLineToProfile(userId: string, expId: string, text: string): Promise<boolean> {
  const p = await profileFor(userId);
  if (!p) return false;
  const quiz = p.data.profile.quizAnswers;
  const exp = quiz.experiences.find((e) => e.id === expId);
  if (!exp) return false;
  const line = text.trim().replace(/[.\s]*$/, ".");
  if (exp.description.toLowerCase().includes(line.slice(0, -1).toLowerCase())) return true;
  const experiences = quiz.experiences.map((e) => (e.id === expId ? { ...e, description: [e.description.trim(), line].filter(Boolean).join(e.description.trim().endsWith(".") || !e.description.trim() ? " " : ". ") } : e));
  const db = await getDb();
  await db.update(schema.profiles).set({ quizAnswers: { ...quiz, experiences } }).where(eq(schema.profiles.id, p.data.profile.id));
  return true;
}
