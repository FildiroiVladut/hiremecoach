import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CvSheet } from "@/components/CvSheet";
import { PrintButton } from "@/components/PrintButton";
import { getMatchDetail } from "@/lib/jobs/store";
import { getUserId } from "@/lib/session";

export const metadata: Metadata = { title: "CV" };

/** The CV alone, for "Save as PDF" from the browser's print dialog. */
export default function CvPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="cv-print mx-auto max-w-[820px] px-6 py-8">
      <Suspense fallback={<p className="text-muted">Se încarcă CV-ul…</p>}>
        <CvView params={params} />
      </Suspense>
    </main>
  );
}

async function CvView({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const userId = await getUserId();
  if (!userId || !Number.isInteger(id)) notFound();
  const detail = await getMatchDetail(userId, id).catch(() => null);
  const cv = detail?.docs[0]?.cv;
  if (!detail || !cv) notFound();
  return (
    <>
      <div className="no-print mb-4 flex items-center justify-between gap-3">
        <p className="m-0 text-sm text-muted">CV pentru {detail.posting.title} · {detail.posting.company}</p>
        <PrintButton />
      </div>
      <div className="neu overflow-hidden rounded-[18px] p-2">
        <CvSheet cv={cv} />
      </div>
    </>
  );
}
