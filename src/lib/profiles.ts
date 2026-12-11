import "server-only";
import { and, asc, desc, eq, max } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { ProfileResult } from "@/lib/analysis/build";
import { readStoredQuiz, type QuizAnswers } from "@/lib/quiz/schema";
import { fitScore, isExploreRole } from "@/lib/scoring/fit";
import { keepPull } from "@/lib/scoring/pull";
import { buildResults } from "@/lib/results";
import { PACKS } from "@/data/packs";
import { roleIdOf, setTier, withinLimits, type TargetRole, type Tier } from "@/lib/jobs/tiers";

const { profiles, experiences, profileSkills, careerDirections } = schema;

export async function saveProfile(
  userId: string,
  quiz: QuizAnswers,
  result: ProfileResult,
  analyzedBy: "claude" | "demo",
): Promise<number> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [{ last }] = await tx
      .select({ last: max(profiles.version) })
      .from(profiles)
      .where(eq(profiles.userId, userId));

    const [profile] = await tx
      .insert(profiles)
      .values({
        userId,
        version: (last ?? 0) + 1,
        // The PDF itself is never stored, only its name.
        quizAnswers: { ...quiz, cv: { text: quiz.cv.text, pdfName: quiz.cv.pdfName } },
        summary: result.summary,
        strengths: result.strengths,
        gaps: result.gaps,
        cvVsReality: result.cvVsReality,
        analyzedBy,
      })
      .returning({ id: profiles.id });

    await tx.insert(experiences).values(
      quiz.experiences.map((e) => ({
        profileId: profile.id,
        key: e.id,
        kind: e.kind,
        role: e.role,
        organization: e.organization,
        startYear: e.startYear,
        endYear: e.endYear,
        // Shown on the profile and the tailored CV as before; the analysis reads them apart, as proof and never as skills.
        description: [e.description, e.recognitions?.length ? `Recunoașteri: ${e.recognitions.join(", ")}.` : ""].filter(Boolean).join(" "),
        result: e.result,
        enjoyment: e.enjoyment,
      })),
    );
    if (result.skills.length) {
      await tx.insert(profileSkills).values(result.skills.map((s) => ({ profileId: profile.id, ...s })));
    }
    if (result.directions.length) {
      // The pull the person set on the last version stays: a re-run never overwrites it.
      const set = last
        ? await tx
            .select({ role: careerDirections.role, interest: careerDirections.interest })
            .from(careerDirections)
            .innerJoin(profiles, eq(careerDirections.profileId, profiles.id))
            .where(and(eq(profiles.userId, userId), eq(profiles.version, last)))
        : [];
      await tx.insert(careerDirections).values(
        result.directions.map((d) => ({ profileId: profile.id, ...keepPull(d, set) })),
      );
    }
    return profile.id;
  });
}

export async function getLatestProfile(userId: string) {
  const db = await getDb();
  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .orderBy(desc(profiles.version))
    .limit(1);
  if (!profile) return null;
  // Old versions saved other shapes: read every profile through the same migration.
  profile.quizAnswers = readStoredQuiz(profile.quizAnswers);

  const [skills, directions] = await Promise.all([
    db.select().from(profileSkills).where(eq(profileSkills.profileId, profile.id)).orderBy(desc(profileSkills.level)),
    db.select().from(careerDirections).where(eq(careerDirections.profileId, profile.id)).orderBy(desc(careerDirections.fit), asc(careerDirections.id)),
  ]);
  return { profile, skills, directions };
}

/** The profile strength of the version before this one, for the count-up. */
export async function previousStrength(userId: string, version: number): Promise<number | null> {
  const db = await getDb();
  const [row] = await db
    .select({ quiz: profiles.quizAnswers })
    .from(profiles)
    .where(and(eq(profiles.userId, userId), eq(profiles.version, version - 1)));
  return row?.quiz.strength ?? null;
}

export type LatestProfile = NonNullable<Awaited<ReturnType<typeof getLatestProfile>>>;
export type Direction = LatestProfile["directions"][number];

/**
 * The user's own interest rating replaces the estimate, so the fit score and
 * the "rol de explorat" flag are recomputed from the stored components.
 */
export async function updateDirection(
  userId: string,
  directionId: number,
  patch: { interest?: number; confirmed?: boolean; autoApply?: boolean },
) {
  const db = await getDb();
  // Ownership check: the direction must belong to one of this user's profiles.
  const [row] = await db
    .select({ direction: careerDirections })
    .from(careerDirections)
    .innerJoin(profiles, eq(profiles.id, careerDirections.profileId))
    .where(and(eq(careerDirections.id, directionId), eq(profiles.userId, userId)));
  if (!row) throw new Error("Direcția nu există.");

  const d = row.direction;
  const interest = patch.interest ?? d.interest ?? d.estimatedInterest;
  const explore = isExploreRole(interest, d.fitParts);
  const confirmed = patch.confirmed ?? d.confirmed;
  // Auto-apply only on a followed direction, and never on an exploration role.
  const autoApply = confirmed && !explore && (patch.autoApply ?? d.autoApply);
  await db
    .update(careerDirections)
    .set({
      interest: patch.interest ?? d.interest,
      fit: fitScore(d.fitParts, interest),
      explore,
      confirmed,
      autoApply,
    })
    .where(eq(careerDirections.id, directionId));
}

export type Grouping = NonNullable<QuizAnswers["groupings"]>[number];

/** /profil "Da, grupează" / "Le las separat": the answer for that year, kept on the latest profile (one per year). */
export async function saveGrouping(userId: string, g: Grouping) {
  const data = await getLatestProfile(userId);
  if (!data) return;
  const quiz = data.profile.quizAnswers;
  const ids = new Set(quiz.experiences.map((e) => e.id));
  if (!ids.has(g.lead) || g.members.some((m) => !ids.has(m))) return;
  const groupings = [...(quiz.groupings ?? []).filter((x) => x.year !== g.year), g];
  const db = await getDb();
  await db.update(schema.profiles).set({ quizAnswers: { ...quiz, groupings } }).where(eq(schema.profiles.id, data.profile.id));
}

/**
 * G1, /profil: one direction moved to Plan A, Plan B or neither. With no tiers
 * picked yet, it starts from the ones on screen (the default), so one tap
 * does not wipe the others. A full tier leaves the list as it was.
 */
export async function saveRoleTier(userId: string, role: string, tier: Tier | null): Promise<TargetRole[] | null> {
  const data = await getLatestProfile(userId);
  if (!data) return null;
  const quiz = data.profile.quizAnswers;
  const shown = buildResults(data).roles.flatMap((r) => (r.tier ? [{ roleId: roleIdOf(r.role, PACKS), tier: r.tier }] : []));
  const base = quiz.goals.targetRoles?.length ? quiz.goals.targetRoles : shown;
  const targetRoles = setTier(base, role, tier, PACKS);
  if (!withinLimits(targetRoles)) return base;
  const db = await getDb();
  await db.update(schema.profiles).set({ quizAnswers: { ...quiz, goals: { ...quiz.goals, targetRoles } } }).where(eq(schema.profiles.id, data.profile.id));
  return targetRoles;
}
