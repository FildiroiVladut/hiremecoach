import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getLatestProfile, previousStrength } from "@/lib/profiles";
import { buildResults } from "@/lib/results";
import { HonestPicture, PlayerCard } from "./PlayerCard";
import { getUserId } from "@/lib/session";
import { repeatedJobs } from "@/lib/quiz/repeated";
import { DirectionCard } from "./DirectionCard";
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

  const { profile, skills, directions } = data;
  // Analysed before every source was merged: the same job counted two or three times.
  const repeated = repeatedJobs(profile.quizAnswers.experiences);
  const main = directions.filter((d) => !d.explore);
  const explore = directions.filter((d) => d.explore);
  const followed = directions.filter((d) => d.confirmed).length;
  const r = buildResults(data);
  const before = await previousStrength(profile.userId, profile.version);

  return (
    <div className="grid gap-10 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <PlayerCard r={r} previousStrength={before} />
      <div className="flex min-w-0 flex-col gap-20">
      <h1 className="sr-only">Profilul tău</h1>
      <p className="label m-0 -mb-16 !text-[9px]">
        Analizat pe {dateFmt.format(profile.createdAt)} · {profile.analyzedBy === "demo" ? "reguli, fără AI" : "cu AI"}
      </p>
      {repeated.length > 0 && <RedoAnalysis entries={profile.quizAnswers.experiences.length} repeated={repeated} />}
      <HonestPicture r={r} />

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="m-0 text-2xl">Unde ai șanse reale</h2>
            <p className="m-0 mt-1.5 text-sm text-muted">
              Notează cât te atrage fiecare rol și urmărește-le pe cele care contează.
            </p>
          </div>
          <span className="neu-in rounded-none px-4 py-2.5 text-sm font-semibold text-accent-ink">
            {followed === 1 ? "1 direcție urmărită" : `${followed} direcții urmărite`}
          </span>
        </div>
        {main.length ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {main.map((d) => (
              <DirectionCard key={d.id} direction={d} />
            ))}
          </div>
        ) : (
          <p className="m-0 text-body">Nicio direcție nu trece de limitele tale. Încearcă să le relaxezi în quiz.</p>
        )}
      </section>

      {explore.length > 0 && (
        <section className="neu flex flex-col gap-3 rounded-none p-[22px]">
          <h2 className="m-0 text-xl">Roluri de explorat</h2>
          <p className="m-0 text-sm text-muted">
            Te atrag mult, dar acoperi încă sub 50% din ce cer. Pentru ele căutăm doar posturi de
            intern și junior, fără aplicare automată.
          </p>
          <div className="flex flex-wrap gap-3">
            {explore.map((d) => (
              <div key={d.id} className="neu flex flex-[1_1_300px] flex-col gap-1.5 rounded-none p-4">
                <p className="m-0 font-semibold">{d.role}</p>
                <p className="m-0 text-[13px] text-muted">
                  Interes {d.interest ?? d.estimatedInterest}/5 · acoperire {d.fitParts.coverage}%
                  {d.monthsToLearn > 0 && ` · ~${d.monthsToLearn} luni de învățare`}
                </p>
                <p className="m-0 text-[13px] leading-normal text-body">{d.learningPath}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-4">
        <h2 className="m-0 text-2xl">Skilluri, notate pe dovezi</h2>
        {/* The shadow sits on the scroll box: a scroll box clips its children's shadows. */}
        <div className="neu overflow-x-auto rounded-none">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold tracking-[0.04em] text-muted uppercase">
                <th scope="col" className="w-[24%] border-b border-line px-4 py-3.5">Skill</th>
                <th scope="col" className="w-[26%] border-b border-line px-4 py-3.5">Nivel pe dovezi</th>
                <th scope="col" className="w-[12%] border-b border-line px-4 py-3.5">Tu ai zis</th>
                <th scope="col" className="border-b border-line px-4 py-3.5">Dovada</th>
              </tr>
            </thead>
            <tbody>
              {skills.map((s) => (
                <tr key={s.id} className="align-top [&:last-child>*]:border-0">
                  <th scope="row" className="border-b border-line px-4 py-3.5 text-left font-semibold">
                    {s.name}
                    {s.inferred && <span className="chip mt-1.5 ml-0 block w-fit bg-accent-soft text-accent-ink">Dedus</span>}
                    {s.calibration === "supraevaluat" && <span className="chip mt-1.5 block w-fit bg-warn-soft text-warn-ink">Supraevaluat</span>}
                    {s.calibration === "subevaluat" && <span className="chip mt-1.5 block w-fit bg-accent-soft text-accent-ink">Subevaluat</span>}
                  </th>
                  <td className="border-b border-line px-4 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="neu-in-sm h-2 flex-1" aria-hidden="true">
                        <div className="h-2 bg-accent" style={{ width: `${s.level * 10}%` }} />
                      </div>
                      <b>{s.level}/10</b>
                    </div>
                  </td>
                  <td className="border-b border-line px-4 py-3.5">{s.selfRating ? `${s.selfRating}/5` : "—"}</td>
                  <td className="border-b border-line px-4 py-3.5 text-body">{s.evidenceNote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <InfoCard title="Atuuri" items={profile.strengths} />
        <InfoCard title="Lipsuri" items={profile.gaps.map((g) => `${g.gap}. ${g.howToClose}`)} empty="Nimic esențial pentru direcțiile de mai sus." />
        <InfoCard title="CV vs. realitate" items={profile.cvVsReality} empty="Nu ai încărcat un CV. Adaugă-l în quiz ca să vezi comparația." />
      </section>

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

function InfoCard({ title, items, empty }: { title: string; items: string[]; empty?: string }) {
  return (
    <div className="neu flex flex-col gap-3 rounded-none p-[22px]">
      <h3 className="m-0 text-base">{title}</h3>
      {items.length ? (
        items.map((t, i) => (
          <p key={i} className="m-0 text-sm leading-normal text-body">{t}</p>
        ))
      ) : (
        <p className="m-0 text-sm leading-normal text-muted">{empty}</p>
      )}
    </div>
  );
}
