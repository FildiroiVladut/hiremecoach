import type { Metadata } from "next";
import { Suspense } from "react";
import { getUserId } from "@/lib/session";
import { hasAiKey } from "@/lib/simple/readCv";
import { getSearchProfile } from "@/lib/simple/store";
import { StartFlow } from "./StartFlow";

export const metadata: Metadata = { title: "Start" };

export default function StartPage() {
  return (
    <main className="mx-auto flex max-w-[820px] flex-col gap-8 px-6 pt-10 pb-16">
      <section className="flex flex-col gap-3">
        <p className="eyebrow">Start</p>
        <h1 className="t-page m-0">CV-ul tău, joburile potrivite</h1>
        <p className="m-0 text-[17px] leading-relaxed text-body">
          Încarci CV-ul, verifici ce am înțeles și ce căutăm, apoi primești joburile care trec de filtrele tale, ordonate după cât de bine ți se potrivesc.
        </p>
      </section>
      <Suspense fallback={<p className="text-muted">Se încarcă…</p>}>
        <View />
      </Suspense>
    </main>
  );
}

async function View() {
  const userId = await getUserId();
  const profile = userId ? await getSearchProfile(userId) : null;
  return <StartFlow initial={profile} canRead={hasAiKey()} />;
}
