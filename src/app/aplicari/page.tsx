import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { STAGE_LABEL, StageSelect } from "@/components/jobs-ui";
import { NoProfile } from "@/components/NoProfile";
import { dashboard, type AppRow } from "@/lib/jobs/dashboard";
import { expireStale, listApplications, listMatches } from "@/lib/jobs/store";
import { getUserId } from "@/lib/session";

export const metadata: Metadata = { title: "Aplicări" };

export default function ApplicationsPage() {
  return (
    <main className="mx-auto flex max-w-[1180px] flex-col gap-10 px-6 pt-10 pb-16">
      <Suspense fallback={<p className="text-muted">Se încarcă aplicările…</p>}>
        <DashboardView />
      </Suspense>
    </main>
  );
}

const BOARD = ["aplicat", "raspuns", "interviu", "oferta", "respins", "fara_raspuns"] as const;

async function DashboardView() {
  const userId = await getUserId();
  if (!userId) return <NoProfile what="Dashboardul de aplicări" />;
  await expireStale(userId);
  const [rows, matches] = await Promise.all([listApplications(userId), listMatches(userId)]);

  const apps: AppRow[] = rows.map((r) => ({
    id: r.application.id,
    stage: r.application.stage,
    sentAt: r.application.sentAt,
    updatedAt: r.application.updatedAt,
    direction: r.match.directionRole,
    title: r.posting.title,
    company: r.posting.company,
    matchId: r.match.id,
  }));
  const newAlerts = matches.filter((m) => m.match.decision === "alerta" && !m.applicationId);
  const d = dashboard(apps, newAlerts.length, new Date());
  const maxFunnel = Math.max(1, d.funnel[0].count);

  return (
    <>
      <section className="flex max-w-[720px] flex-col gap-3">
        <p className="m-0 text-[13px] font-semibold text-[#4338CA]">Pasul 5 · aplicare și urmărire</p>
        <h1 className="m-0 text-[38px] leading-[1.12]">Aplicările tale</h1>
        <p className="m-0 text-[17px] leading-relaxed text-body">
          Fiecare aplicare ține minte versiunea de profil și CV-ul trimis. Până conectăm Gmail, muți tu aplicarea când primești un răspuns.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-3" aria-label="Cifrele săptămânii">
        <Stat value={d.thisWeek} label="aplicări săptămâna asta" />
        <Stat value={`${d.responseRate}%`} label="rată de răspuns" />
        <Stat value={d.interviews} label="interviuri în curs" />
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <div className="neu flex flex-col gap-3 rounded-[22px] p-6">
          <h2 className="m-0 text-xl">De făcut azi</h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm text-body">
            {newAlerts.slice(0, 5).map((m) => (
              <li key={`a${m.match.id}`}>
                Alertă de aprobat: <Link href={`/joburi/${m.match.id}`}>{m.posting.title}</Link> · {m.posting.company} ({m.match.score})
              </li>
            ))}
            {d.todo.replies.map((a) => (
              <li key={`r${a.id}`}>
                Răspunde: <Link href={`/joburi/${a.matchId}`}>{a.title}</Link> · {a.company}
              </li>
            ))}
            {d.todo.followUps.map((a) => (
              <li key={`f${a.id}`}>
                Follow-up (7+ zile fără răspuns): <Link href={`/joburi/${a.matchId}`}>{a.title}</Link> · {a.company}
              </li>
            ))}
            {!newAlerts.length && !d.todo.replies.length && !d.todo.followUps.length && <li className="text-muted">Nimic azi.</li>}
          </ul>
        </div>

        <div className="neu flex flex-col gap-3 rounded-[22px] p-6">
          <h2 className="m-0 text-xl">Pâlnia</h2>
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {d.funnel.map((f) => (
              <li key={f.stage} className="grid grid-cols-[84px_1fr_32px] items-center gap-3 text-sm">
                <span className="text-body">{STAGE_LABEL[f.stage]}</span>
                <span className="neu-in-sm h-3 overflow-hidden rounded-full">
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${(f.count / maxFunnel) * 100}%` }} />
                </span>
                <span className="text-right font-semibold text-ink">{f.count}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="board">
        <h2 id="board" className="m-0 text-2xl">Pe stadii</h2>
        {apps.length === 0 ? (
          <p className="neu-in m-0 rounded-[18px] p-5 text-sm text-body">
            Nicio aplicare încă. Deschide un job din <Link href="/joburi">Joburi</Link> și apasă „Am aplicat” după ce trimiți.
          </p>
        ) : (
          <div className="grid gap-4 overflow-x-auto pb-2 md:grid-cols-3 xl:grid-cols-6">
            {BOARD.map((stage) => {
              const col = apps.filter((a) => a.stage === stage);
              return (
                <div key={stage} className="neu-in flex min-w-0 flex-col gap-3 rounded-[18px] p-3">
                  <h3 className="m-0 px-1 text-sm">
                    {STAGE_LABEL[stage]} <span className="font-normal text-muted">({col.length})</span>
                  </h3>
                  {col.map((a) => (
                    <article key={a.id} className="neu-sm flex flex-col gap-2 rounded-[14px] bg-surface p-3">
                      <Link href={`/joburi/${a.matchId}`} className="text-sm font-semibold text-ink no-underline hover:underline">{a.title}</Link>
                      <span className="text-xs text-muted">{a.company}{a.direction && ` · ${a.direction}`}</span>
                      <StageSelect applicationId={a.id} stage={a.stage} label={a.title} />
                    </article>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="directions">
        <div>
          <h2 id="directions" className="m-0 text-2xl">Pe direcții</h2>
          <p className="m-0 mt-1.5 text-sm text-muted">Arată ce funcționează. O direcție fără niciun răspuns după 15 aplicări e de revizuit.</p>
        </div>
        {d.directions.length === 0 ? (
          <p className="neu-in m-0 rounded-[18px] p-5 text-sm text-muted">Apare după primele aplicări.</p>
        ) : (
          <div className="neu overflow-x-auto rounded-[22px] p-2">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-muted">
                  <th className="px-4 py-3 font-semibold">Direcție</th>
                  <th className="px-4 py-3 font-semibold">Aplicări</th>
                  <th className="px-4 py-3 font-semibold">Răspunsuri</th>
                  <th className="px-4 py-3 font-semibold">Rată</th>
                </tr>
              </thead>
              <tbody>
                {d.directions.map((x) => (
                  <tr key={x.direction} className="border-t border-line">
                    <td className="px-4 py-3 text-ink">
                      {x.direction} {x.review && <span className="chip ml-1 bg-warn-soft text-warn-ink">De revizuit</span>}
                    </td>
                    <td className="px-4 py-3">{x.sent}</td>
                    <td className="px-4 py-3">{x.answered}</td>
                    <td className="px-4 py-3 font-semibold">{x.rate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="neu flex flex-col gap-1 rounded-[22px] p-5">
      <span className="font-display text-[32px] font-bold text-accent-ink">{value}</span>
      <span className="text-sm text-muted">{label}</span>
    </div>
  );
}
