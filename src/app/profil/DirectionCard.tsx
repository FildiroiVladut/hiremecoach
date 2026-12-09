"use client";

import { useOptimistic, useTransition } from "react";
import { changeDirection } from "@/app/actions";
import { Rating } from "@/components/controls";
import type { Direction } from "@/lib/profiles";
import { fitScore } from "@/lib/scoring/fit";

const SENIORITY_LABEL: Record<string, string> = { intern: "intern", junior: "junior", mid: "mid", senior: "senior" };

/**
 * A direction the person can rate (1–5) and follow. The score updates
 * immediately (optimistic) with the same formula the server uses.
 */
export function DirectionCard({ direction }: { direction: Direction }) {
  const [pending, startTransition] = useTransition();
  const [d, apply] = useOptimistic(direction, (cur, patch: { interest?: number; confirmed?: boolean }) => {
    const interest = patch.interest ?? cur.interest ?? cur.estimatedInterest;
    return { ...cur, ...patch, fit: fitScore(cur.fitParts, interest) };
  });

  const update = (patch: { interest?: number; confirmed?: boolean }) =>
    startTransition(async () => {
      apply(patch);
      await changeDirection({ id: d.id, ...patch });
    });

  return (
    <article className={`flex flex-col gap-3 rounded-[22px] p-[22px] ${d.confirmed ? "neu-in" : "neu"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="m-0 text-[17px]">{d.role}</h3>
          <p className="m-0 mt-1 text-[13px] text-muted">
            {d.domain} · {SENIORITY_LABEL[d.seniority] ?? d.seniority}
          </p>
        </div>
        <span className="font-display text-[22px] font-bold text-accent-ink" aria-label={`Potrivire ${d.fit} din 100`}>
          {d.fit}
        </span>
      </div>
      {d.unexpected && <span className="chip self-start bg-warn-soft text-warn-ink">Neașteptat</span>}
      <p className="m-0 text-sm leading-normal text-body">{d.why}</p>
      <p className="m-0 text-[13px] text-muted">Lipsește: {d.missing}</p>
      <div className="mt-auto flex flex-col gap-1.5 border-t border-line pt-2">
        <span className="text-xs font-semibold text-muted">
          Cât te atrage?{d.interest === null && " (estimat din quiz)"}
        </span>
        <Rating
          label={`Interes pentru ${d.role}`}
          value={d.interest ?? d.estimatedInterest}
          fill
          onChange={(interest) => update({ interest })}
        />
      </div>
      <button
        type="button"
        aria-pressed={d.confirmed}
        disabled={pending}
        onClick={() => update({ confirmed: !d.confirmed })}
        className={`min-h-11 cursor-pointer rounded-[10px] border-0 px-4 text-sm ${
          d.confirmed ? "neu-in font-semibold text-accent-ink" : "neu-sm text-body"
        }`}
      >
        {d.confirmed ? "✓ Urmărită" : "Urmărește direcția"}
      </button>
    </article>
  );
}
