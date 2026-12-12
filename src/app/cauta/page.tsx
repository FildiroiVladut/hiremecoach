import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getUserId } from "@/lib/session";
import { COUNTRY_LABELS, REMOTE_LABELS } from "@/lib/simple/profile";
import { findJobs } from "@/lib/simple/search";
import { getSearchProfile } from "@/lib/simple/store";
import { JobList } from "./JobList";

export const metadata: Metadata = { title: "Joburi" };

export default function SearchPage() {
  return (
    <main className="mx-auto flex max-w-[900px] flex-col gap-6 px-6 pt-10 pb-16">
      <Suspense fallback={<p className="text-muted">Caut joburi și le ordonez după profilul tău… (câteva secunde prima dată)</p>}>
        <View />
      </Suspense>
    </main>
  );
}

async function View() {
  const userId = await getUserId();
  const profile = userId ? await getSearchProfile(userId) : null;
  if (!userId || !profile) {
    return (
      <section className="neu flex max-w-xl flex-col items-start gap-4 p-8">
        <h1 className="t-page m-0">Întâi CV-ul</h1>
        <p className="m-0 text-body">Încarcă CV-ul și confirmă ce cauți; joburile apar aici.</p>
        <Link href="/start" className="btn-primary">Începe</Link>
      </section>
    );
  }
  const r = await findJobs(userId, profile);
  const s = profile.search;
  const country = COUNTRY_LABELS[s.country];
  const where = [s.remote === "only" ? null : s.cities.length ? `${s.cities.join(", ")} (${country})` : country, s.remote === "no" ? null : REMOTE_LABELS[s.remote].toLowerCase()]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <section className="flex flex-col gap-2">
        <p className="eyebrow">Joburi</p>
        <h1 className="t-page m-0">{r.cards.length ? `${r.cards.length} joburi pentru tine` : "Niciun job încă"}</h1>
        <p className="m-0 text-body">
          {s.titles.join(", ")} · {where} · <Link href="/start">schimbă</Link>
        </p>
        {r.filtered.count > 0 && (
          <p className="m-0 text-sm text-muted">
            {r.filtered.count} ascunse de filtrele tale: {r.filtered.top.map((t) => `${t.reason.replace(/\.$/, "")} (${t.count})`).join(" · ")}
          </p>
        )}
        {r.noKey.length > 0 && <p className="m-0 text-sm text-warn-ink">Nu am întrebat {r.noKey.join(", ")}: lipsește cheia sursei (vezi .env.example).</p>}
        {r.errors.length > 0 && <p className="m-0 text-sm text-danger">Nu au răspuns: {r.errors.join(", ")}. Reîncarcă pagina peste puțin timp.</p>}
      </section>
      {/* Keyed by the result: a new search (another profile, another day) starts a fresh list instead of keeping the old cards. */}
      <JobList key={r.cards.map((c) => c.jobId).join("-") || "empty"} initial={r.cards} />
    </>
  );
}
