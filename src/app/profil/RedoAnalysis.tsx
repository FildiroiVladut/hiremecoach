"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { submitQuiz } from "@/app/actions";
import { toAnswers } from "@/app/quiz/draft";
import { loadDraft } from "@/app/quiz/load";
import { repeatedError } from "@/lib/quiz/repeated";

/**
 * Shown when the saved profile was analysed from a list with the same job
 * more than once. One click re-runs the analysis from this browser's draft,
 * which merges every source on load. Without a usable draft here, the quiz.
 */
export function RedoAnalysis({ entries, repeated }: { entries: number; repeated: string[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function redo() {
    const draft = loadDraft();
    if (!draft) return setError("În acest browser nu e salvat quizul: deschide-l și trimite-l din nou.");
    const answers = toAnswers(draft);
    const still = repeatedError(answers.experiences);
    if (still) return setError(still);
    setError(null);
    start(async () => {
      const result = await submitQuiz(answers);
      if (result?.error) setError(result.error);
    });
  }

  return (
    <section role="status" className="flex flex-col gap-3 border-2 border-bone p-5">
      <p className="caption m-0 !text-bone">Profil construit din {entries} intrări, unele dublate</p>
      <p className="m-0 text-body">
        {repeated.slice(0, 3).join(" · ")}
        {repeated.length > 3 && ` · încă ${repeated.length - 3}`}: dovezile lor s-au numărat de mai multe ori, deci nivelurile de mai jos sunt umflate.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={pending} onClick={redo}>
          {pending ? "Analizăm…" : "Refă analiza"} <span aria-hidden="true" className="arrow">→</span>
        </button>
        <Link href="/quiz" className="btn">
          Verifică în quiz
        </Link>
      </div>
      {error && (
        <p role="alert" className="m-0 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
