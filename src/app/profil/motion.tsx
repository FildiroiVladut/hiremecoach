"use client";

import { useCountUp } from "@/app/quiz/editor";

/** The strength %, counting up from the previous analysis (at once when motion is reduced). */
export function StrengthCount({ to, from }: { to: number; from: number | null }) {
  const shown = useCountUp(to, from ?? to);
  return <span className="tabular-nums">{Math.round(shown)}</span>;
}
