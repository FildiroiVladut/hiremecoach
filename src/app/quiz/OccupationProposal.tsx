"use client";

import { useEffect, useRef, useState } from "react";
import type { OccupationGuess } from "@/lib/esco/title";
import { fieldById, type FieldId } from "@/data/esco/fields";
import { confirmOccupation, occupationState, pickOccupation, recognisedLine } from "./occupation";

/**
 * Tile 01 Rol, under the role (round 5, E3): a recognised occupation is one
 * quiet mono line; a proposal is a compact card, "Am înțeles „…” ca: AVOCAT",
 * with the words that decided it, DA ↵ and ALTUL ▾ (the two alternatives plus
 * a search over the ESCO occupations).
 */

type Hit = { id: string; label: string; field: FieldId };

export function OccupationProposal({
  role,
  occupation,
  onChange,
}: {
  role: string;
  occupation: OccupationGuess | undefined;
  onChange: (next: OccupationGuess) => void;
}) {
  const [open, setOpen] = useState(false);
  const state = occupationState(occupation);
  if (!occupation || state === "none") return null;

  if (state === "recognised")
    return (
      <p className="m-0 font-mono text-[9px] uppercase tracking-[.08em] text-muted" data-occupation="recognised">
        {recognisedLine(occupation)}
      </p>
    );

  const yes = () => onChange(confirmOccupation(occupation));
  return (
    <div
      className="flex flex-col gap-1.5 border-t border-line pt-2"
      data-occupation="proposal"
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) yes();
      }}
    >
      <p className="m-0 text-[12px] text-muted">
        Am înțeles „{role.trim()}” ca:{state === "unsure" && <span className="ml-1 font-mono text-[9px] uppercase tracking-[.08em]">nesigur</span>}
      </p>
      <p className="display m-0 text-[22px] leading-none">{occupation.label}</p>
      {occupation.why.length > 0 && (
        <p className="m-0 font-mono text-[9px] tracking-[.04em] text-muted">din {occupation.why.join(" · ")}</p>
      )}
      <div className="flex gap-1.5">
        <button type="button" className="chip !min-h-7 !text-[10px] font-display font-extrabold uppercase [font-stretch:62%]" onClick={yes}>
          Da ↵
        </button>
        <button
          type="button"
          className="chip !min-h-7 !text-[10px] font-display font-extrabold uppercase [font-stretch:62%]"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          Altul ▾
        </button>
      </div>
      {open && (
        <OccupationPicker
          alternatives={occupation.alternatives}
          onPick={(hit) => {
            setOpen(false);
            onChange(pickOccupation(occupation, hit));
          }}
        />
      )}
    </div>
  );
}

/** The two alternatives as one-click rows, then a search field over ESCO (the Dial sheet's look, § W3). */
export function OccupationPicker({ alternatives, onPick }: { alternatives: Hit[]; onPick: (hit: Hit) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/esco/search?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal });
        const data = (await r.json()) as { occupations: Hit[] };
        setHits(data.occupations);
        setActive(0);
      } catch {
        /* aborted or offline: the alternatives stay */
      }
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);
  const rows = q.trim().length >= 2 ? hits : alternatives;
  return (
    <div className="flex flex-col" role="listbox" aria-label="Alte meserii">
      {rows.map((h, i) => (
        <button
          key={h.id}
          type="button"
          role="option"
          aria-selected={i === active}
          className={`flex items-baseline justify-between gap-3 py-1.5 pl-2 text-left ${i === active ? "shadow-[inset_2px_0_0_var(--color-accent)]" : ""}`}
          onMouseEnter={() => setActive(i)}
          onClick={() => onPick(h)}
        >
          <span className="display text-[16px]">{h.label}</span>
          <span className="font-mono text-[9px] uppercase tracking-[.08em] text-muted">→ {fieldById(h.field)?.short ?? h.field}</span>
        </button>
      ))}
      <input
        ref={input}
        className="mt-1 border-0 border-b border-line bg-transparent py-1 font-display text-[16px] font-extrabold uppercase text-bone outline-none [font-stretch:62%] placeholder:text-[rgb(235_232_225/0.3)] focus:border-accent"
        placeholder="Caută altă meserie…"
        value={q}
        aria-label="Caută altă meserie"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((a) => Math.min(rows.length - 1, a + 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
          else if (e.key === "Enter" && rows[active]) {
            e.preventDefault();
            onPick(rows[active]);
          } else return;
          e.preventDefault();
        }}
      />
    </div>
  );
}
