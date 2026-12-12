import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getLatestProfile, previousStrength } from "@/lib/profiles";
import { savedForMap } from "@/lib/jobs/board";
import { buildResults } from "@/lib/results";
import { HonestPicture, PlayerCard } from "./PlayerCard";
import { getUserId } from "@/lib/session";
import { repeatedJobs } from "@/lib/quiz/repeated";
import { Chances } from "./Chances";
import { Amprenta } from "./Amprenta";
import { saveSkillMarkAction } from "./actions";
import { ratingsOf, withMarks } from "@/lib/amprenta";
import { skillMarks } from "@/lib/skillMarks";
import { FixList, PlayAndClose } from "./Closing";
import { cvFileName } from "@/lib/cvFiles";
import { Intro } from "./motion";
import { RedoAnalysis } from "./RedoAnalysis";
import { fmtDate } from "@/lib/dates";
import { benchmarkLines, currencyOf, salaryAds } from "@/lib/jobs/benchmarkDb";

export const metadata: Metadata = { title: "Profilul tău" };

/** The radar's data; a profile it cannot read still shows, the radar from the plain levels. */
function amprentaOf(skills: Parameters<typeof ratingsOf>[0], exps: Parameters<typeof ratingsOf>[1], cv: string, marks: Parameters<typeof withMarks>[1]) {
  try {
    return withMarks(ratingsOf(skills, exps, cv), marks);
  } catch (err) {
    console.error("amprenta failed", err);
    return withMarks(ratingsOf(skills, [], ""), []);
  }
}

export default function ProfilePage() {
  return (
    <main className="mx-auto max-w-[1600px] px-6 pt-4 pb-24 sm:px-10">
      <Suspense fallback={<p className="text-muted">Se încarcă profilul…</p>}>
        <ProfileView />
      </Suspense>
    </main>
  );
}

/**
 * Marks the first visit to a new analysis before the page paints, so the
 * intro (card slide, markers, meters, radar) plays once per version.
 */


async function ProfileView() {
  const userId = await getUserId();
  const data = userId ? await getLatestProfile(userId) : null;

  if (!data) {
    return (
      <section className="neu flex max-w-xl flex-col items-start gap-4 rounded-none p-8">
        <h1 className="m-0 text-3xl">Încă nu ai un profil</h1>
        <p className="m-0 text-body">Răspunde la quiz și îți arătăm unde ai șanse reale.</p>
        <Link href="/quiz" className="btn-primary">Începe quizul</Link>
      </section>
    );
  }

  const { profile } = data;
  // Analysed before every source was merged: the same job counted two or three times.
  const repeated = repeatedJobs(profile.quizAnswers.experiences);
  const r = buildResults(data);
  const cv = profile.quizAnswers.cv;
  const [before, saved, ads, fileName, marks] = await Promise.all([
    previousStrength(profile.userId, profile.version),
    savedForMap(profile.userId),
    salaryAds(),
    cv.fileId ? cvFileName(profile.userId, cv.fileId) : null,
    skillMarks(profile.userId),
  ]);
  const ratings = amprentaOf(r.skills, profile.quizAnswers.experiences, cv.text ?? "", marks);
  // D3: what each direction pays near the person, one mono line under its row.
  const salaries = Object.fromEntries(benchmarkLines(ads, r.roles.map((x) => x.role), r.city || null, currencyOf(profile.quizAnswers.about.minSalary)));

  return (
    <div className="grid gap-10 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <Intro version={profile.version} />
      <PlayerCard r={r} previousStrength={before} />
      <div className="flex min-w-0 flex-col gap-20">
      <h1 className="sr-only">Profilul tău</h1>
      <p className="label m-0 -mb-16 !text-[9px]">
        Analizat pe {fmtDate(profile.createdAt, "long")} · {profile.analyzedBy === "demo" ? "reguli, fără AI" : "cu AI"}
      </p>
      {repeated.length > 0 && <RedoAnalysis entries={profile.quizAnswers.experiences.length} repeated={repeated} />}
      <HonestPicture r={r} />

      <Chances roles={r.roles} jobs={saved} salaries={salaries} />

      <Amprenta skills={ratings} onSave={saveSkillMarkAction} />

      <PlayAndClose r={r} />
      <FixList fixes={r.cvFixes} cv={{ hasText: !!cv.text.trim(), file: cv.fileId && fileName ? { id: cv.fileId, name: fileName } : null, lostPdf: !!cv.pdfName && !cv.text.trim() }} />

      <div className="flex flex-wrap items-center justify-end gap-4 border-t border-line pt-6">
        <Link href="/quiz" className="btn no-underline">Refă quizul (versiune nouă)</Link>
      </div>
      </div>
    </div>
  );
}
