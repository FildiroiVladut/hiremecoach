import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsForm } from "@/components/SettingsForm";
import { getUserId } from "@/lib/session";
import { getResultsLanguage } from "@/lib/settings";

export const metadata: Metadata = { title: "Setări" };

export default function SettingsPage() {
  return (
    <main className="mx-auto flex max-w-[760px] flex-col gap-8 px-6 pt-10 pb-16">
      <section className="flex flex-col gap-3">
        <p className="eyebrow">Setări</p>
        <h1 className="m-0 text-[38px] leading-[1.12]">Cum îți scriem</h1>
        <p className="m-0 text-[17px] leading-relaxed text-body">
          Setările nu fac parte din profil: nu schimbă scorurile, doar felul în care ți le scriem.
        </p>
      </section>
      <Suspense fallback={<p className="text-muted">Se încarcă…</p>}>
        <SettingsView />
      </Suspense>
    </main>
  );
}

async function SettingsView() {
  const language = await getResultsLanguage(await getUserId());
  return (
    <section className="neu flex flex-col gap-4 p-6" aria-labelledby="results-language">
      <h2 id="results-language" className="m-0 text-xl">Limba rezultatelor</h2>
      <p className="m-0 text-sm text-body">
        Limba analizei, a CV-urilor adaptate și a scrisorilor. Fără AI, scrisoarea folosește limba în care e scris profilul; cu AI, totul se
        scrie în limba aleasă aici.
      </p>
      <SettingsForm language={language} />
    </section>
  );
}
