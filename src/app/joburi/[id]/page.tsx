import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CvSheet } from "@/components/CvSheet";
import { ApplyButton, JobActions, LetterEditor, RegenerateButton, STAGE_LABEL, StageSelect } from "@/components/jobs-ui";
import { getMatchDetail } from "@/lib/jobs/store";
import { getUserId } from "@/lib/session";

export const metadata: Metadata = { title: "Job" };

export default function JobPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto flex max-w-[1120px] flex-col gap-8 px-6 pt-10 pb-16">
      <Suspense fallback={<p className="text-muted">Se încarcă jobul…</p>}>
        <JobView params={params} />
      </Suspense>
    </main>
  );
}

const dateFmt = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

async function JobView({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const userId = await getUserId();
  if (!userId || !Number.isInteger(id)) notFound();
  const detail = await getMatchDetail(userId, id).catch(() => null);
  if (!detail) notFound();
  const { match, posting, docs, application, changes } = detail;
  const doc = docs[0];

  return (
    <>
      <Link href="/joburi" className="text-sm">← Toate joburile</Link>
      <section className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex max-w-[720px] flex-col gap-2">
          <p className="m-0 text-[13px] font-semibold text-[#4338CA]">
            {match.directionRole ? `Direcția ${match.directionRole}` : "Fără direcție potrivită"} · via {posting.sourceName} · profil v{match.profileVersion}
          </p>
          <h1 className="m-0 text-[34px] leading-[1.15]">{posting.title}</h1>
          <p className="m-0 text-body">
            {posting.company} · {posting.location}
            {posting.salary && ` · ${posting.salary}`}
          </p>
        </div>
        <div className="neu flex min-w-40 flex-col items-center rounded-[22px] px-6 py-4">
          <span className="font-display text-[40px] font-bold text-accent-ink">{match.score}</span>
          <span className="text-xs text-muted">potrivire din 100</span>
        </div>
      </section>

      <section className="grid gap-5 md:grid-cols-3">
        <div className="neu flex flex-col gap-2 rounded-[22px] p-5 md:col-span-2">
          <h2 className="m-0 text-lg">De ce se potrivește</h2>
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-body">
            {match.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="m-0 text-sm text-body"><strong>Ai:</strong> {match.covered.join(", ") || "niciun skill recunoscut din anunț"}</p>
          <p className="m-0 text-sm text-body"><strong>Lipsește:</strong> {match.missing.join(", ") || "nimic"}</p>
          <p className="m-0 text-sm text-muted">
            {match.autoApplyBlocker ? `Doar alertă: ${match.autoApplyBlocker}` : "Îndeplinește toate condițiile de aplicare automată (pleacă singur după ce conectezi Gmail)."}
          </p>
        </div>
        <div className="neu flex flex-col gap-3 rounded-[22px] p-5">
          <h2 className="m-0 text-lg">Aplicarea</h2>
          {application ? (
            <>
              <p className="m-0 text-sm text-body">
                {STAGE_LABEL[application.stage]} · trimisă {application.sentAt ? dateFmt.format(application.sentAt) : "—"} ({application.mode})
              </p>
              <StageSelect applicationId={application.id} stage={application.stage} label={posting.title} />
              {application.nextStep && <p className="m-0 text-[13px] text-muted">Următorul pas: {application.nextStep}</p>}
            </>
          ) : (
            <>
              <p className="m-0 text-sm text-body">
                {posting.applyChannel === "email" && posting.applyEmail
                  ? `Se aplică pe email, la ${posting.applyEmail}. Până conectezi Gmail, trimiți tu CV-ul și scrisoarea.`
                  : "Se aplică pe site. Descarcă CV-ul, aplică din anunț, apoi marchează aici."}
              </p>
              {posting.url && (
                <a href={posting.url} target="_blank" rel="noopener noreferrer" className="btn no-underline">Deschide anunțul ↗</a>
              )}
              <ApplyButton matchId={match.id} label="Am aplicat" />
            </>
          )}
          {match.decision !== "ascuns" && !application && <JobActions matchId={match.id} hasDocs applied={false} />}
          {match.decision === "ascuns" && <p className="m-0 text-[13px] text-muted">Ascuns cu „Nu mă interesează”.</p>}
        </div>
      </section>

      {doc?.cv ? (
        <section className="flex flex-col gap-5" aria-labelledby="docs">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="docs" className="m-0 text-2xl">CV-ul adaptat</h2>
              <p className="m-0 mt-1.5 text-sm text-muted">
                Versiunea {doc.version} · {doc.generatedBy === "demo" ? "generat fără AI, doar din profil" : doc.generatedBy === "editat" ? "editat de tine" : "generat cu AI, verificat de cod"} · {dateFmt.format(doc.createdAt)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="neu-in rounded-xl px-4 py-2.5 text-sm font-semibold text-accent-ink">Scor ATS estimat: {doc.atsScore ?? 0}%</span>
              <Link href={`/joburi/${match.id}/cv`} className="btn no-underline" target="_blank">CV pentru print / PDF</Link>
              <RegenerateButton matchId={match.id} />
            </div>
          </div>
          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <div className="neu overflow-hidden rounded-[22px] p-2">
              <CvSheet cv={doc.cv} />
            </div>
            <div className="flex flex-col gap-5">
              <div className="neu flex flex-col gap-2 rounded-[22px] p-5">
                <h3 className="m-0 text-base">Ce s-a schimbat față de CV-ul de bază</h3>
                <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-body">
                  {changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
              <div className="neu flex flex-col gap-2 rounded-[22px] p-5">
                <h3 className="m-0 text-base">Fraze șterse pentru că nu au sursă în profil</h3>
                {doc.dropped.length ? (
                  <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-body">
                    {doc.dropped.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="m-0 text-sm text-muted">Niciuna: fiecare frază duce la o experiență din profil.</p>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <h2 className="m-0 text-2xl">Scrisoarea de intenție</h2>
            <LetterEditor key={doc.id} matchId={match.id} letter={doc.letter ?? ""} />
          </div>
          {docs.length > 1 && (
            <p className="m-0 text-[13px] text-muted">
              {docs.length} versiuni păstrate pentru jobul ăsta; aplicarea ține minte exact versiunea trimisă.
            </p>
          )}
        </section>
      ) : (
        <section className="neu-in flex flex-col items-start gap-3 rounded-[22px] p-6">
          <h2 className="m-0 text-xl">CV-ul nu e generat încă</h2>
          <p className="m-0 text-sm text-body">La alerte vine gata făcut; pentru celelalte joburi îl generezi când vrei.</p>
          <RegenerateButton matchId={match.id} label="Generează CV-ul și scrisoarea" />
        </section>
      )}

      <details className="neu-in rounded-[18px] p-5">
        <summary className="cursor-pointer text-sm font-semibold text-body">Textul anunțului</summary>
        <p className="m-0 mt-3 whitespace-pre-line text-sm leading-relaxed text-body">{posting.description}</p>
        {posting.url && (
          <p className="m-0 mt-3 text-sm">
            Sursa: <a href={posting.url} target="_blank" rel="noopener noreferrer">{posting.sourceName} ↗</a>
          </p>
        )}
      </details>
    </>
  );
}
