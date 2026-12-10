import type { Metadata } from "next";
import { readAbout } from "@/lib/quiz/about";
import { placesText } from "@/lib/geo/types";
import Link from "next/link";
import { Suspense } from "react";
import { AddSourceForm, AutoApplyToggle, SourceButtons, ThresholdsForm } from "@/components/jobs-ui";
import { NoProfile } from "@/components/NoProfile";
import { getThresholds, listSources } from "@/lib/jobs/store";
import { SOURCE_CATALOG } from "@/lib/jobs/sources";
import { getLatestProfile } from "@/lib/profiles";
import { getUserId } from "@/lib/session";
import { sourceStates, stateLine } from "@/lib/jobs/sourceStatus";

export const metadata: Metadata = { title: "Surse și reguli" };

export default function SourcesPage() {
  return (
    <main className="mx-auto flex max-w-[1120px] flex-col gap-10 px-6 pt-10 pb-16">
      <Suspense fallback={<p className="text-muted">Se încarcă…</p>}>
        <SourcesView />
      </Suspense>
    </main>
  );
}

async function SourcesView() {
  const userId = await getUserId();
  const data = userId ? await getLatestProfile(userId) : null;
  if (!userId || !data) return <NoProfile what="Sursele potrivite" />;

  const [sources, thresholds, states] = await Promise.all([
    listSources(userId, readAbout(data.profile.quizAnswers)),
    getThresholds(userId),
    sourceStates(process.env),
  ]);
  const followed = data.directions.filter((d) => d.confirmed);

  return (
    <>
      <section className="flex max-w-[760px] flex-col gap-3">
        <p className="eyebrow">Pasul 3 · surse și permisiuni</p>
        <h1 className="m-0 text-[38px] leading-[1.12]">Unde căutăm și ce avem voie să facem</h1>
        <p className="m-0 text-[17px] leading-relaxed text-body">
          Ți-am propus site-urile potrivite pentru {placesText(readAbout(data.profile.quizAnswers))}. Acceptă-le pe cele
          pe care le vrei urmărite. Fiecare spune, după termenii site-ului, dacă aplicarea poate fi automată sau primești doar alerta.
        </p>
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="sources">
        <h2 id="sources" className="m-0 text-2xl">Site-uri de joburi</h2>
        <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
          {sources.map((s) => {
            const def = SOURCE_CATALOG.find((c) => c.key === s.key);
            return (
              <li key={s.id} className={`flex flex-col gap-3 rounded-none p-5 ${s.status === "respins" ? "neu-in opacity-70" : "neu"}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="m-0 text-[17px]">
                      {s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-ink no-underline hover:underline">{s.name}</a> : s.name}
                    </h3>
                    <p className="m-0 mt-1 text-[13px] text-muted">{s.kind === "api" ? "Căutare automată" : "Lipești tu anunțurile"}</p>
                  </div>
                  <span className={`chip ${s.allowsAutoApply ? "bg-accent-soft text-accent-ink" : "bg-warn-soft text-warn-ink"}`}>
                    {s.allowsAutoApply ? "Aplicare automată permisă" : "Doar alertă"}
                  </span>
                </div>
                {def && <p className="m-0 text-sm text-body">{def.note}</p>}
                <SourceButtons id={s.id} status={s.status} />
              </li>
            );
          })}
        </ul>
        <div className="neu-in rounded-none p-5">
          <h3 className="m-0 mb-3 text-base">Adaugă alt site (de exemplu pagina de cariere a unei firme)</h3>
          <AddSourceForm />
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="feeds">
        <div>
          <h2 id="feeds" className="m-0 text-2xl">Căutare automată azi</h2>
          <p className="m-0 mt-1.5 text-sm text-muted">Sursele pe care le întrebăm singuri. „Neconectat” = lipsește cheia, deci nu o întrebăm.</p>
        </div>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {states.map((s) => (
            <li key={s.id} data-source={s.id} className={`font-mono text-[12px] ${s.connected ? (s.lastError ? "text-warn-ink" : "text-body") : "text-muted"}`}>
              {stateLine(s)}
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="rules">
        <div>
          <h2 id="rules" className="m-0 text-2xl">Reguli pe direcție</h2>
          <p className="m-0 mt-1.5 text-sm text-muted">
            Implicit primești doar alerte. Aplicarea automată pleacă doar când toate condițiile sunt adevărate: scor peste prag, anunț cu aplicare prin email,
            fără întrebări suplimentare și sub limita zilnică. Trimiterea are nevoie de Gmail conectat, care vine în pasul următor.
          </p>
        </div>
        {followed.length === 0 ? (
          <p className="neu-in m-0 rounded-none p-5 text-sm text-body">
            Nu urmărești încă nicio direcție. <Link href="/profil">Alege-le din profil</Link>: căutarea folosește cuvintele-cheie ale direcțiilor urmărite.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {followed.map((d) => (
              <li key={d.id} className="neu flex flex-wrap items-center justify-between gap-4 rounded-none px-5 py-4">
                <div>
                  <p className="m-0 font-semibold text-ink">{d.role}</p>
                  <p className="m-0 mt-0.5 text-[13px] text-muted">Cuvinte-cheie: {d.keywords.join(", ")}</p>
                </div>
                <AutoApplyToggle id={d.id} on={d.autoApply} disabledReason={d.explore ? "Rol de explorat: niciodată automat." : null} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="thresholds">
        <div>
          <h2 id="thresholds" className="m-0 text-2xl">Pragurile tale</h2>
          <p className="m-0 mt-1.5 text-sm text-muted">Implicit 75 / 85 / 10. Limitele există ca aplicația să nu devină spam.</p>
        </div>
        <div className="neu rounded-none p-6">
          <ThresholdsForm alert={thresholds.alert} auto={thresholds.auto} dailyLimit={thresholds.dailyLimit} />
        </div>
      </section>

      <Link href="/joburi" className="btn-primary self-start">Mergi la joburi</Link>
    </>
  );
}
