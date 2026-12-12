"use client";

import type { Draft } from "./draft";
import { fieldById } from "@/data/esco/fields";
import { addToWheel, dismissProposal, fieldProposals, replaceOnWheel, staleDomains } from "./wheel";

/**
 * W4: the CV proposes the slice. "Din CV: lucrezi în JURIDIC (Avocat, 8 ani).
 * Îl punem pe roată?" DA adds and selects it; NU never asks again.
 */
export function FieldCards({ draft, onChange }: { draft: Draft; onChange: (next: Draft) => void }) {
  const cards = fieldProposals(draft);
  if (!cards.length) return null;
  // Fields on the Dial the CV shows no work in (left from an earlier quiz): the first card offers to swap them.
  const stale = staleDomains(draft).map((f) => fieldById(f)?.short ?? f);
  return (
    <div className="flex flex-col gap-2">
      {cards.map((c, i) => (
        <div key={c.field} className="flex flex-wrap items-center gap-3 bg-[rgb(235_232_225/0.06)] p-4 shadow-[inset_2px_0_0_var(--color-bone)]">
          <p className="m-0 min-w-0 flex-1 text-[15px] text-ink">
            Din CV: lucrezi în <span className="display text-[18px]">{c.name}</span> ({c.occupation}, {c.years} {c.years === 1 ? "an" : "ani"}).{" "}
            {stale.length && i === 0 ? <>Pe roată e încă {stale.join(", ")}, care nu apare în CV. Îl înlocuim?</> : "Îl punem pe roată?"}
          </p>
          {stale.length > 0 && i === 0 && (
            <button type="button" className="chip font-display font-extrabold uppercase [font-stretch:62%]" onClick={() => onChange(replaceOnWheel(draft, c.field))}>
              Da, înlocuiește
            </button>
          )}
          <button type="button" className={stale.length && i === 0 ? "chip" : "chip font-display font-extrabold uppercase [font-stretch:62%]"} onClick={() => onChange(addToWheel(draft, c.field))}>
            {stale.length && i === 0 ? "Păstrez și adaug" : "Da, adaugă"}
          </button>
          <button type="button" className="chip" onClick={() => onChange(dismissProposal(draft, c.field))}>
            Nu
          </button>
        </div>
      ))}
    </div>
  );
}
