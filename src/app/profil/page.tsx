import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getLatestProfile, previousStrength } from "@/lib/profiles";
import { buildResults } from "@/lib/results";
import { HonestPicture, PlayerCard } from "./PlayerCard";
import { getUserId } from "@/lib/session";
import { repeatedJobs } from "@/lib/quiz/repeated";
import { Chances } from "./Chances";
import { Wall } from "./Wall";
import { FixList, PlayAndClose } from "./Closing";
import { IntroDone } from "./motion";
import { RedoAnalysis } from "./RedoAnalysis";

export const metadata: Metadata = { title: "Profilul tău" };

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
 * intro (card slide, markers, meters, wall) plays once per version.
 */
function introScript(version: number) {
  return `try{var k="hmc.results.seen",v="${version}";if(localStorage.getItem(k)!==v){document.documentElement.dataset.intro="1";localStorage.setItem(k,v)}}catch(e){}`;
}

const dateFmt = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", year: "numeric" });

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
  const before = await previousStrength(profile.userId, profile.version);

  return (
    <div className="grid gap-10 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <script dangerouslySetInnerHTML={{ __html: introScript(profile.version) }} />
      <IntroDone />
      <PlayerCard r={r} previousStrength={before} />
      <div className="flex min-w-0 flex-col gap-20">
      <h1 className="sr-only">Profilul tău</h1>
      <p className="label m-0 -mb-16 !text-[9px]">
        Analizat pe {dateFmt.format(profile.createdAt)} · {profile.analyzedBy === "demo" ? "reguli, fără AI" : "cu AI"}
      </p>
      {repeated.length > 0 && <RedoAnalysis entries={profile.quizAnswers.experiences.length} repeated={repeated} />}
      <HonestPicture r={r} />

      <Chances roles={r.roles} />

      <Wall skills={r.skills} />

      <PlayAndClose r={r} />
      <FixList fixes={r.cvFixes} hasCv={!!profile.quizAnswers.cv.text.trim()} />

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-6">
        <p className="m-0 text-sm text-muted">
          Pasul următor: alegerea site-urilor de joburi și alertele. Vine în etapa 2.
        </p>
        <Link href="/quiz" className="btn no-underline">Refă quizul (versiune nouă)</Link>
      </div>
      </div>
    </div>
  );
}
