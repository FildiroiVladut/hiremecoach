import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { JobActions, ManualPostingForm, SearchButton, STAGE_LABEL } from "@/components/jobs-ui";
import { NoProfile } from "@/components/NoProfile";
import { getThresholds, listMatches, listSources, minutesUntilSearch } from "@/lib/jobs/store";
import { getLatestProfile } from "@/lib/profiles";
import { getUserId } from "@/lib/session";

export const metadata: Metadata = { title: "Joburi" };
export const maxDuration = 60;

export default function JobsPage() {
  return (
    <main className="mx-auto flex max-w-[1120px] flex-col gap-10 px-6 pt-10 pb-16">
      <Suspense fallback={<p className="text-muted">Se încarcă joburile…</p>}>
        <JobsView />
      </Suspense>
    </main>
  );
}

type Row = Awaited<ReturnType<typeof listMatches>>[number];

async function JobsView() {
  const userId = await getUserId();
  const data = userId ? await getLatestProfile(userId) : null;
  if (!userId || !data) return <NoProfile what="Potrivirea cu joburile" />;

  const [rows, sources, thresholds] = await Promise.all([
    listMatches(userId),
    listSources(userId, data.profile.quizAnswers.about.location),
    getThresholds(userId),
  ]);
  const accepted = sources.filter((s) => s.status === "acceptat");
  const followed = data.directions.filter((d) => d.confirmed);
  const minutesLeft = minutesUntilSearch(thresholds.lastSearchAt);
  const disabledReason = !followed.length
    ? "Urmărește cel puțin o direcție din profil."
    : !accepted.some((s) => s.kind === "api")
      ? "Acceptă Remotive sau Arbeitnow în pagina Surse."
      : minutesLeft > 0
        ? `Următoarea căutare e posibilă peste ${minutesLeft} min (site-urile cer puține cereri).`
        : null;

  const alerts = rows.filter((r) => r.match.decision === "alerta");
  const digest = rows.filter((r) => r.match.decision === "rezumat");
  const ignored = rows.filter((r) => r.match.decision === "ignorat");
  const hidden = rows.filter((r) => r.match.decision === "ascuns").length;

  return (
    <>
      <section className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div className="flex max-w-[680px] flex-col gap-3">
          <p className="m-0 text-[13px] font-semibold text-[#4338CA]">
            Pasul 4 · căutare și pregătire · {followed.length} {followed.length === 1 ? "direcție urmărită" : "direcții urmărite"} · {accepted.length} surse acceptate
          </p>
          <h1 className="m-0 text-[38px] leading-[1.12]">Joburi pentru tine</h1>
          <p className="m-0 text-[17px] leading-relaxed text-body">
            Fiecare job e notat față de profil cu aceeași formulă ca direcțiile. De la {thresholds.alert} în sus primești alertă cu CV-ul și scrisoarea gata;
            între 60 și {thresholds.alert - 1} intră în rezumatul zilnic.
          </p>
        </div>
        <SearchButton disabledReason={disabledReason} />
      </section>

      {!sources.some((s) => s.status !== "suggested") && (
        <p className="neu-in m-0 rounded-[18px] p-5 text-sm text-body">
          Ți-am pregătit o listă de site-uri potrivite. <Link href="/surse">Alege-le pe cele urmărite</Link> și stabilește pragurile.
        </p>
      )}

      <JobSection id="alerte" title="Alerte" hint={`Scor ${thresholds.alert}–100: CV-ul și scrisoarea sunt deja făcute.`} rows={alerts} empty="Nicio alertă încă." />
      <JobSection id="rezumat" title="Rezumatul zilei" hint={`Scor 60–${thresholds.alert - 1}.`} rows={digest} empty="Nimic în rezumat." />

      {ignored.length > 0 && (
        <details className="neu-in rounded-[18px] p-5">
          <summary className="cursor-pointer text-sm font-semibold text-body">
            {ignored.length} joburi sub 60, păstrate doar pentru statistici
          </summary>
          <ul className="m-0 mt-3 flex list-none flex-col gap-1.5 p-0 text-sm text-muted">
            {ignored.map((r) => (
              <li key={r.match.id}>
                <Link href={`/joburi/${r.match.id}`}>{r.posting.title}</Link> · {r.posting.company} · scor {r.match.score}
              </li>
            ))}
          </ul>
        </details>
      )}
      {hidden > 0 && <p className="m-0 text-sm text-muted">{hidden} joburi ascunse cu „Nu mă interesează”.</p>}

      <section className="flex flex-col gap-4" aria-labelledby="manual">
        <div>
          <h2 id="manual" className="m-0 text-2xl">Ai găsit un anunț în altă parte?</h2>
          <p className="m-0 mt-1.5 text-sm text-muted">
            eJobs, LinkedIn și celelalte nu au API public. Lipește anunțul aici și îl notăm la fel ca pe celelalte.
          </p>
        </div>
        <div className="neu rounded-[22px] p-6">
          <ManualPostingForm sources={accepted.filter((s) => s.kind === "manual").map((s) => ({ id: s.id, name: s.name }))} />
        </div>
      </section>
    </>
  );
}

function JobSection({ id, title, hint, rows, empty }: { id: string; title: string; hint: string; rows: Row[]; empty: string }) {
  return (
    <section className="flex flex-col gap-4" aria-labelledby={id}>
      <div>
        <h2 id={id} className="m-0 text-2xl">
          {title} <span className="text-base font-medium text-muted">({rows.length})</span>
        </h2>
        <p className="m-0 mt-1.5 text-sm text-muted">{hint}</p>
      </div>
      {rows.length === 0 ? (
        <p className="neu-in m-0 rounded-[18px] p-5 text-sm text-muted">{empty}</p>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {rows.map((r) => (
            <JobCard key={r.match.id} row={r} />
          ))}
        </div>
      )}
    </section>
  );
}

function JobCard({ row }: { row: Row }) {
  const { match, posting } = row;
  return (
    <article className="neu flex flex-col gap-3 rounded-[22px] p-[22px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="m-0 text-[17px]">
            <Link href={`/joburi/${match.id}`} className="text-ink no-underline hover:underline">{posting.title}</Link>
          </h3>
          <p className="m-0 mt-1 text-[13px] text-muted">
            {posting.company} · {posting.location}
            {posting.salary && ` · ${posting.salary}`}
          </p>
        </div>
        <span className="font-display text-[22px] font-bold text-accent-ink" aria-label={`Potrivire ${match.score} din 100`}>{match.score}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {match.directionRole && <span className="chip bg-accent-soft text-accent-ink">{match.directionRole}</span>}
        {row.stage && <span className="chip neu-in-sm text-body">{STAGE_LABEL[row.stage]}</span>}
        <span className="chip neu-in-sm text-muted">via {posting.sourceName}</span>
      </div>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm leading-normal text-body">
        {match.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <p className="m-0 text-[13px] text-muted">Lipsește: {match.missing.length ? match.missing.join(", ") : "nimic din ce cere anunțul"}</p>
      <p className="m-0 text-[13px] text-muted">
        {match.autoApplyBlocker ? `Doar alertă: ${match.autoApplyBlocker}` : "Îndeplinește toate condițiile de aplicare automată."}
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <Link href={`/joburi/${match.id}`} className="btn no-underline">Vezi CV-ul și scrisoarea</Link>
        {posting.url && (
          <a href={posting.url} target="_blank" rel="noopener noreferrer" className="text-sm">Anunțul pe {posting.sourceName} ↗</a>
        )}
      </div>
      <JobActions matchId={match.id} hasDocs applied={Boolean(row.applicationId)} />
    </article>
  );
}
