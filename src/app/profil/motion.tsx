"use client";

import { useLayoutEffect } from "react";
import { useCountUp } from "@/app/quiz/editor";

/** The strength %, counting up from the previous analysis (at once when motion is reduced). */
export function StrengthCount({ to, from }: { to: number; from: number | null }) {
  const shown = useCountUp(to, from ?? to);
  return <span className="tabular-nums">{Math.round(shown)}</span>;
}

/**
 * The intro plays once per profile version: `data-intro` on <html> turns the
 * entry animations on, and goes after 2 s so coming back later in the visit
 * doesn't replay them. A layout effect, so on a client navigation (the quiz's
 * redirect) it's set before the page paints. It used to be an inline <script>,
 * which React never runs on a client navigation.
 */
export function Intro({ version }: { version: number }) {
  useLayoutEffect(() => {
    try {
      const key = "hmc.results.seen";
      if (localStorage.getItem(key) !== String(version)) {
        document.documentElement.dataset.intro = "1";
        localStorage.setItem(key, String(version));
      }
    } catch {
      // No storage (private mode): no intro.
    }
    const t = setTimeout(() => delete document.documentElement.dataset.intro, 2000);
    return () => clearTimeout(t);
  }, [version]);
  return null;
}
