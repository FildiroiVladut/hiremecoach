import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { boardShell } from "@/lib/jobs/board";
import { getUserId } from "@/lib/session";
import { JobBoard, Skeletons } from "./Board";

export const metadata: Metadata = { title: "Joburi" };

type Search = Promise<{ roles?: string | string[] }>;

export default function JobsPage({ searchParams }: { searchParams: Search }) {
  return (
    <main className="mx-auto max-w-[1200px] px-4 pt-4 pb-24 sm:px-10">
      <h1 className="sr-only">Joburi</h1>
      <Suspense fallback={<Skeletons />}>
        <BoardView searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function BoardView({ searchParams }: { searchParams: Search }) {
  const [userId, search] = await Promise.all([getUserId(), searchParams]);
  // "Caută joburi →" on /profil: that role first.
  const focus = Number([search.roles].flat()[0]) || undefined;
  // The shell only: the page asks each source itself and shows its cards as they come.
  const board = userId ? await boardShell(userId, undefined, focus) : null;
  if (!board) {
    return (
      <section className="flex max-w-xl flex-col items-start gap-4 bg-[#1a1918] p-8">
        <h2 className="display m-0 text-4xl">Întâi profilul</h2>
        <p className="m-0 text-body">Potrivim joburile cu ce ai făcut. Fă quizul, apoi revino.</p>
        <Link href="/quiz" className="btn-primary">Începe quizul</Link>
      </section>
    );
  }
  return <JobBoard initial={board} />;
}
