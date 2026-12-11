"use client";

import { useEffect, useRef } from "react";
import { laneName } from "@/lib/cv/lanes";
import type { Draft } from "./draft";
import { firstYear, MiniTimeline, useCountUp } from "./editor";
import { profileStrength } from "./strength";
import { SHEET } from "@/components/useSheet";

/** Was this block's lane empty before it? Then locking it in opens a new lane. */
export function opensLane(before: Draft, after: Draft, id: string): string | null {
  const lane = after.experiences.find((e) => e.id === id)?.lane;
  if (!lane) return null;
  return before.experiences.some((e) => e.id !== id && e.startYear && e.lane === lane) ? null : lane;
}

/**
 * After the Deck: the block drops into its lane, a new lane says so, and the
 * profile's strength counts up from where it was when the Deck opened.
 */
export function LockIn({ draft, before, id, onAnother, onBack, now = new Date() }: { draft: Draft; before: Draft; id: string; onAnother?: () => void; onBack: () => void; now?: Date }) {
  const from = profileStrength(before, now).percent;
  const to = profileStrength(draft, now).percent;
  const shown = useCountUp(to, from);
  const exp = draft.experiences.find((e) => e.id === id);
  const lane = opensLane(before, draft, id);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  if (!exp) return null;
  const name = exp.organization.split(/\s*,\s*|\s+·\s+/)[0] || exp.role;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Salvat"
      className={SHEET}
      onKeyDown={(e) => e.key === "Escape" && onBack()}
    >
      <div className="mx-auto flex max-w-[80rem] flex-col gap-8">
        <header className="flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="label m-0">{lane ? `culoar nou deblocat · ${laneName(lane)}` : `pe culoarul ${laneName(exp.lane ?? "altele")}`}</p>
            <h2 className="display m-0 mt-2 text-[clamp(3rem,8vw,7rem)] leading-[0.9]">Salvat.</h2>
            <p className="caption m-0 mt-2">
              {[exp.role, name].filter(Boolean).join(" · ")} e pe linie.
            </p>
          </div>
          <div className="bg-bone p-5 text-[#0a0a0a]" aria-live="polite">
            <p className="label m-0 !text-[10px] !text-[#0a0a0a]" title="Cât de complet e profilul: rol, tip, firmă, perioadă, ce ai făcut, cât ți-a plăcut">Profil complet</p>
            <p className="display m-0 text-[clamp(3rem,6vw,5rem)] leading-none tabular-nums !text-[#0a0a0a]">{Math.round(shown)}%</p>
            <p className="m-0 font-mono text-[12px]">{to > from ? `+${to - from} față de ${from}%` : `${to}%`}</p>
          </div>
        </header>
        <MiniTimeline draft={draft} focus={id} label={name} from={firstYear(draft, now)} now={now} drop />
        <div className="flex flex-wrap gap-2">
          {onAnother && (
            <button type="button" className="btn-primary" onClick={onAnother}>
              + Încă o experiență
            </button>
          )}
          <button ref={back} type="button" className="btn" onClick={onBack}>
            Înapoi la linie <span aria-hidden="true" className="arrow">→</span>
          </button>
        </div>
      </div>
    </div>
  );
}
