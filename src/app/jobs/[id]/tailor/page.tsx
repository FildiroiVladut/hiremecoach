import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { hasClaudeCredentials } from "@/lib/analysis/claude";
import { getUserId } from "@/lib/session";
import { loadTailor } from "@/lib/tailor/store";
import { TailorScreen } from "./TailorScreen";

export const metadata: Metadata = { title: "Adaptează CV-ul" };

type Search = Promise<{ lang?: string | string[] }>;

export default function TailorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  return (
    // Print: nothing around the paper, so the A4 sheet starts at the page's corner.
    <main className="mx-auto max-w-[1360px] px-4 pt-4 pb-24 sm:px-10 print:m-0 print:max-w-none print:p-0">
      <Suspense fallback={<p className="label">Pregătesc CV-ul…</p>}>
        <TailorView params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function TailorView({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  // The language the person chose for the CV; else the ad's.
  const lang = search.lang === "ro" || search.lang === "en" ? search.lang : undefined;
  const jobId = Number(id);
  const userId = await getUserId();
  const view = userId && Number.isInteger(jobId) && jobId > 0 ? await loadTailor(userId, jobId, lang) : null;
  if (!view) {
    return (
      <section className="flex max-w-xl flex-col items-start gap-4 bg-[#1a1918] p-8">
        <h1 className="display m-0 text-4xl">Nu găsesc jobul</h1>
        <p className="m-0 text-body">Alege un job de pe tablă sau din aplicări, apoi adaptează CV-ul pentru el.</p>
        <Link href="/jobs" className="btn">
          Înapoi la joburi
        </Link>
      </section>
    );
  }
  return <TailorScreen view={view} ai={hasClaudeCredentials()} />;
}
