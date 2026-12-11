import { jobLang, type Lang } from "./lang";
import { detectApplyEmail } from "@/lib/jobs/extract";
import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { PACKS } from "@/data/packs";
import { getDb, schema } from "@/lib/db";
import { decide, profileFor } from "@/lib/jobs/board";
import { loadEsco } from "@/lib/jobs/esco";
import { matchJob, type JobMatch } from "@/lib/jobs/jobMatch";
import { jobById } from "@/lib/jobs/jobStore";
import { tailorCv, withIsco, type CvDraft, type MasterProfile, type TailorJob } from "./cv";
import type { StudentStatus } from "@/lib/quiz/about";
import { applyLearned, editsOf } from "./learn";
import { writeLetter, type Letter } from "./letter";
import { studentJob } from "./student";
import { parseStyle, type CvStyle } from "./style";

/** What the tailor page needs: the job, the match, a fresh draft and the newest locked version, if any. */
export interface TailorView {
  /** applyEmail: the address the ad asks for, when it names one (F5 prefills "Către"). */
  job: { id: number; title: string; company: string; location: string; url: string; applyEmail: string | null };
  /** The profile's city: the paper's first contact line until the person types another. */
  city: string | null;
  match: JobMatch;
  /** The ad's language: the CV's unless the person chose another. */
  adLang: Lang;
  draft: { cv: CvDraft; letter: Letter };
  locked: { version: number; cv: CvDraft; letter: Letter; style: CvStyle; photo: string | null; lockedAt: string } | null;
  status: string | null;
  /** A student-only ad: what gave it away, and the person's status (null = never said). */
  student: { why: string; status: StudentStatus | null } | null;
}

export async function loadTailor(userId: string, jobId: number, lang?: Lang): Promise<TailorView | null> {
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
      under: Object.fromEntries((quiz.groupings ?? []).filter((g) => g.choice === "group").flatMap((g) => g.members.map((m) => [m, g.lead]))),
    },
    PACKS,
    esco,
  );
  const job: TailorJob = { title: row.title, company: row.company, location: row.location, text: row.raw.text, parsed: row.parsed };
  const match = matchJob(p.profile, { id: String(row.id), parsed: row.parsed, text: row.raw.text }, PACKS);
  const db = await getDb();
  const [lockedRow, last, pipe, pastRows] = await Promise.all([
    db.select().from(schema.tailored).where(and(eq(schema.tailored.userId, userId), eq(schema.tailored.jobId, jobId))).orderBy(desc(schema.tailored.version)).limit(1),
    // The opener of this person's last letter, for any job: never the same twice in a row.
    db.select({ letter: schema.tailored.letter }).from(schema.tailored).where(eq(schema.tailored.userId, userId)).orderBy(desc(schema.tailored.lockedAt)).limit(1),
    db.select({ status: schema.pipeline.status }).from(schema.pipeline).where(and(eq(schema.pipeline.userId, userId), eq(schema.pipeline.jobId, jobId))),
    // What the person changed on other jobs' CVs: the newest version of each.
    db.select({ jobId: schema.tailored.jobId, cv: schema.tailored.cv }).from(schema.tailored).where(eq(schema.tailored.userId, userId)).orderBy(desc(schema.tailored.lockedAt)).limit(60),
  ]);
  const seen = new Set<number>();
  const past = pastRows.filter((r) => r.jobId !== jobId && !seen.has(r.jobId) && !!seen.add(r.jobId)).flatMap((r) => (r.cv.edits ? [r.cv.edits] : []));
  const cv = applyLearned(tailorCv(master, p.profile, job, match, { packs: PACKS, esco, lang }), past);
  const letter = writeLetter(master, cv, job, match, {
    lastOpener: last[0]?.letter.paragraphs.find((x) => x.id === "opener")?.variant,
    availability: quiz.about.availability,
    relocate: quiz.about.relocate,
  });
  const l = lockedRow[0];
  return {
    job: { id: row.id, title: row.title, company: row.company, location: row.location, url: row.url, applyEmail: detectApplyEmail(row.raw.text) },
    city: master.city ?? null,
    match,
    adLang: jobLang(`${row.title}\n${row.raw.text}`),
    draft: { cv, letter },
    locked: l ? { version: l.version, cv: l.cv, letter: l.letter, style: parseStyle(l.style), photo: l.photo ?? null, lockedAt: l.lockedAt.toISOString() } : null,
    status: pipe[0]?.status ?? null,
    student: (() => {
      const s = studentJob(row.title, row.raw.text);
      return s.student ? { why: s.why!, status: quiz.about.studentStatus ?? null } : null;
    })(),
  };
}

/** "Lock it in": a new version, and the application moves to Tailored (never backwards from Applied or later). */
export async function lockTailored(userId: string, jobId: number, cv: CvDraft, letter: Letter, suggested: CvDraft, style: CvStyle | null = null, photo: string | null = null) {
  const db = await getDb();
  const [prev] = await db
    .select({ version: schema.tailored.version })
    .from(schema.tailored)
    .where(and(eq(schema.tailored.userId, userId), eq(schema.tailored.jobId, jobId)))
    .orderBy(desc(schema.tailored.version))
    .limit(1);
  const [row] = await db
    .insert(schema.tailored)
    // The edits against the suggestion travel with the CV: the next draft for a similar job learns from them.
    .values({ userId, jobId, version: (prev?.version ?? 0) + 1, cv: { ...cv, edits: editsOf(suggested, cv) }, letter, style, photo })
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

/** "Ești student?" answered on the tailor page: saved in the latest profile, like on the quiz. */
export async function saveStudentStatus(userId: string, status: StudentStatus): Promise<boolean> {
  const p = await profileFor(userId);
  if (!p) return false;
  const quiz = p.data.profile.quizAnswers;
  const db = await getDb();
  await db.update(schema.profiles).set({ quizAnswers: { ...quiz, about: { ...quiz.about, studentStatus: status } } }).where(eq(schema.profiles.id, p.data.profile.id));
  return true;
}
