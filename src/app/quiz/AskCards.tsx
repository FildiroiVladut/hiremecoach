"use client";

import { useState } from "react";
import type { DraftExperience } from "./draft";
import { periodPatch } from "./master";

/**
 * Questions as cards to tap, never forms: yes/no on what a source suggests,
 * one of two periods when sources disagree, and the missing pieces of a
 * block (company, years) picked from chips.
 */

const card = "flex flex-col gap-2 bg-[rgb(235_232_225/0.06)] p-4 shadow-[inset_2px_0_0_var(--color-bone)]";

export function AskCards({
  exp,
  onAnswer,
  onResolve,
}: {
  exp: DraftExperience;
  onAnswer: (askId: string, yes: boolean) => void;
  onResolve: (askId: string, choice: "a" | "b" | "both") => void;
}) {
  return (
    <>
      {(exp.asks ?? []).map((a) =>
        a.type === "conflict" ? (
          <div key={a.id} className={card}>
            <p className="m-0 text-[15px] font-medium text-ink">{a.question}</p>
            <p className="m-0 text-[13px] text-muted">Sursele spun perioade diferite pentru același job.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="chip" onClick={() => onResolve(a.id, "a")}>
                {a.periods?.[0]}
              </button>
              <button type="button" className="chip" onClick={() => onResolve(a.id, "b")}>
                {a.periods?.[1]}
              </button>
              <button type="button" className="chip" onClick={() => onResolve(a.id, "both")}>
                Am lucrat acolo de două ori
              </button>
            </div>
          </div>
        ) : (
          <div key={a.id} className={card}>
            <p className="m-0 text-[15px] font-medium text-ink">{a.question}</p>
            {a.why && <p className="m-0 text-[13px] italic text-muted">{a.why}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="chip" aria-pressed="true" onClick={() => onAnswer(a.id, true)}>
                {a.type === "same" ? "Același job" : "Da, așa e"}
              </button>
              <button type="button" className="chip" onClick={() => onAnswer(a.id, false)}>
                {a.type === "same" ? "Sunt diferite" : "Nu"}
              </button>
            </div>
          </div>
        ),
      )}
    </>
  );
}

/** Missing company or years: the follow-up card a short sentence ("Analyst") leaves. */
export function FollowUp({ exp, onPatch, now = new Date() }: { exp: DraftExperience; onPatch: (p: Partial<DraftExperience>) => void; now?: Date }) {
  const [from, setFrom] = useState<number | null>(null);
  const [name, setName] = useState("");
  const needsOrg = !exp.organization && !exp.edited?.includes("organization");
  const needsPeriod = !exp.startYear;
  if (!needsOrg && !needsPeriod) return null;
  const year = now.getFullYear();
  const years = Array.from({ length: 16 }, (_, i) => year - i);
  const options = (exp.check?.organization?.candidates ?? []).filter(Boolean).slice(0, 3);
  return (
    <div className={card}>
      {needsPeriod && (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-[15px] font-medium text-ink">
            {from === null ? "Când ai început?" : `Din ${from} până când?`}
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={from === null ? "Anul de început" : "Anul de final"}>
            {from !== null && (
              <button type="button" className="chip" aria-pressed="true" onClick={() => onPatch(periodPatch(String(from), null, true))}>
                încă acolo
              </button>
            )}
            {(from === null ? years : years.filter((y) => y >= from)).map((y) => (
              <button
                key={y}
                type="button"
                className="chip !min-h-8 !px-2 font-mono"
                onClick={() => (from === null ? setFrom(y) : onPatch(periodPatch(String(from), String(y))))}
              >
                {y}
              </button>
            ))}
            {from !== null && (
              <button type="button" className="chip !min-h-8 !px-2" onClick={() => setFrom(null)}>
                ← alt an
              </button>
            )}
          </div>
          {exp.description && /\d+\s*(?:ani|an|luni|years?|months?)/i.test(exp.description) && (
            <p className="m-0 text-[13px] italic text-muted">„{exp.description}”</p>
          )}
        </div>
      )}
      {needsOrg && (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-[15px] font-medium text-ink">{exp.sector ? `Cum se numea firma de ${exp.sector}?` : "Unde a fost?"}</p>
          <form
            className="flex flex-wrap items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) onPatch({ organization: name.trim() });
            }}
          >
            {options.map((o) => (
              <button key={o} type="button" className="chip normal-case" onClick={() => onPatch({ organization: o })}>
                {o}
              </button>
            ))}
            <input className="field !w-44 !py-1.5 text-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder="numele firmei" aria-label="Numele firmei" />
            <button type="submit" className="chip" disabled={!name.trim()}>
              Gata
            </button>
            <button type="button" className="chip" onClick={() => onPatch({ organization: "" })}>
              Nu contează
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** "● Same years as Head Chef · Sunday Morning. Both at once?" */
export function OverlapCard({ other, onParallel, onFix }: { other: DraftExperience; onParallel: () => void; onFix: () => void }) {
  const name = [other.role, other.organization.split(/\s*,\s*|\s+·\s+/)[0]].filter(Boolean).join(" · ");
  return (
    <div className={card}>
      <p className="m-0 text-[15px] font-medium text-ink">
        <span aria-hidden="true">● </span>Aceiași ani ca {name}. Ambele odată?
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="chip" onClick={onParallel}>
          Da, în paralel
        </button>
        <button type="button" className="chip" onClick={onFix}>
          Corectez anii
        </button>
      </div>
    </div>
  );
}
