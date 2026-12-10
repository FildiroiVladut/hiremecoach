"use client";

import { useEffect } from "react";
import { useCountUp } from "@/app/quiz/editor";

/** The strength %, counting up from the previous analysis (at once when motion is reduced). */
export function StrengthCount({ to, from }: { to: number; from: number | null }) {
  const shown = useCountUp(to, from ?? to);
  return <span className="tabular-nums">{Math.round(shown)}</span>;
}

/** Ends the intro, so coming back to the page later in the visit doesn't replay it. */
export function IntroDone() {
  useEffect(() => {
    const t = setTimeout(() => delete document.documentElement.dataset.intro, 2000);
    return () => clearTimeout(t);
  }, []);
  return null;
}
