import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listApplications } from "@/lib/jobs/applications";
import { getUserId } from "@/lib/session";
import { PipelineBoard } from "./PipelineBoard";

export const metadata: Metadata = { title: "Aplicări" };

export default function PipelinePage() {
  return (
    <main className="mx-auto max-w-[1600px] px-4 pt-4 pb-24 sm:px-10">
      <h1 className="display m-0 mb-6 text-4xl sm:text-5xl">Aplicări</h1>
      <Suspense fallback={<p className="label">Se încarcă…</p>}>
        <View />
      </Suspense>
    </main>
  );
}

async function View() {
  const userId = await getUserId();
  const cards = userId ? await listApplications(userId) : [];
  if (!cards.length) {
    return (
      <section className="flex max-w-xl flex-col items-start gap-4 bg-[#1a1918] p-8">
        <h2 className="display m-0 text-4xl">Nimic salvat încă</h2>
        <p className="m-0 text-body">Salvează joburi de pe board (→) și le urmărești aici, de la „Salvat” la ofertă.</p>
        <Link href="/jobs" className="btn-primary">La joburi</Link>
      </section>
    );
  }
  return <PipelineBoard initial={cards} now={new Date().toISOString()} />;
}
