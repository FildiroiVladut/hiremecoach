import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { loadBoard } from "@/lib/jobs/board";
import { getUserId } from "@/lib/session";
import { JobBoard } from "./Board";

export const metadata: Metadata = { title: "Joburi" };

export default function JobsPage() {
  return (
    <main className="mx-auto max-w-[1200px] px-4 pt-4 pb-24 sm:px-10">
      <h1 className="sr-only">Joburi</h1>
      <Suspense fallback={<p className="label">Caut joburi…</p>}>
        <BoardView />
      </Suspense>
    </main>
  );
}

async function BoardView() {
  const userId = await getUserId();
  const h = await headers();
  const board = userId ? await loadBoard(userId, undefined, { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim(), ua: h.get("user-agent") ?? undefined }) : null;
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
