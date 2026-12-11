import type { Metadata } from "next";
import { Suspense } from "react";
import { QuizLoader } from "./QuizLoader";

export const metadata: Metadata = { title: "Quiz" };

// The analysis runs inside this page's Server Action and can take a while.
export const maxDuration = 300;

type Params = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

// ?domeniu=<id> (landing Dial) and ?pas=profil (landing "Am un CV") are read on the
// server: after a client navigation the new page renders before window.location changes.
async function Quiz({ searchParams }: { searchParams: Params }) {
  const { domeniu, pas } = await searchParams;
  return <QuizLoader domain={one(domeniu)} step={one(pas)} />;
}

export default function QuizPage({ searchParams }: { searchParams: Params }) {
  return (
    <Suspense fallback={<p className="mx-auto max-w-[1120px] px-6 py-10 text-muted">Se încarcă quizul…</p>}>
      <Quiz searchParams={searchParams} />
    </Suspense>
  );
}
