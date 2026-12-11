"use client";

import { useSyncExternalStore } from "react";
import { loadDraft, QuizForm } from "./QuizForm";

const noop = () => () => {};

/**
 * The quiz lives in localStorage, which only exists in the browser. Rendering
 * the form client-side only means it starts from the saved draft, with no
 * flash of an empty form and no hydration mismatch.
 */
export function QuizLoader({ domain = null, step = null }: { domain?: string | null; step?: string | null }) {
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  if (!isClient) {
    return <p className="mx-auto max-w-[1120px] px-6 py-10 text-muted">Se încarcă quizul…</p>;
  }
  return <QuizForm initial={loadDraft()} domain={domain} step={step} />;
}
