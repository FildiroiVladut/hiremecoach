"use client";

import { useEffect, useRef, useState } from "react";
import { fieldById, type FieldId } from "@/data/esco/fields";
import { useSheet } from "./useSheet";

/**
 * "+ ADAUGĂ UN DOMENIU" under the Dial (round 5, W3): a search over the fields
 * and the ~3 000 ESCO occupations. A panel under the dial on a wide screen, a
 * bottom sheet on a phone. Picking a field adds its slice; picking an
 * occupation adds its field's slice and seeds that role. The list is never
 * empty: no query lists the fields not on the wheel, no match the nearest.
 */

const MAX_EXTRA = 4;

type FieldRow = { id: FieldId; name: string; count: number };
type OccRow = { id: string; label: string; field: FieldId };
export type Picked = { field: FieldId; occupation: { id: string; label: string } | null };

const CAPS = "font-display font-extrabold uppercase [font-stretch:62%]";

export function AddDomain({ added, onPick }: { added: number; onPick: (p: Picked) => void }) {
  const [open, setOpen] = useState(false);
  const full = added >= MAX_EXTRA;
  return (
    <div className="relative flex flex-col items-center gap-1.5">
      <button
        type="button"
        disabled={full}
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`h-10 border border-line bg-transparent px-4 text-[15px] tracking-[.04em] text-bone disabled:cursor-not-allowed disabled:text-muted ${CAPS}`}
      >
        {full ? "Maximum 4 domenii adăugate" : "+ Adaugă un domeniu"}
      </button>
      <p className="m-0 text-center font-mono text-[9px] text-muted">Nu-ți găsești domeniul? Caută-l: avem 3 000 de meserii din catalogul UE.</p>
      {open && (
        <SearchPanel
          onClose={() => setOpen(false)}
          onPick={(p) => {
            setOpen(false);
            onPick(p);
          }}
        />
      )}
    </div>
  );
}

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 639px)");
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

/** The phone's sheet: page locked, back button closes it. */
function SheetLock({ onClose }: { onClose: () => void }) {
  useSheet(onClose);
  return null;
}

export function SearchPanel({ onClose, onPick }: { onClose: () => void; onPick: (p: Picked) => void }) {
  const narrow = useNarrow();
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ fields: FieldRow[]; occupations: OccRow[]; nearest: boolean }>({ fields: [], occupations: [], nearest: false });
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(
      async () => {
        try {
          const r = await fetch(`/api/esco/search?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal });
          setData(await r.json());
          setActive(0);
        } catch {
          /* aborted */
        }
      },
      q.trim().length >= 2 ? 150 : 0,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const fields = data.fields.slice(0, q.trim().length >= 2 ? 5 : 15);
  const occs = data.occupations.slice(0, 7);
  const rows: Picked[] = [...fields.map((f) => ({ field: f.id, occupation: null })), ...occs.map((o) => ({ field: o.field, occupation: { id: o.id, label: o.label } }))];
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") setActive((a) => Math.min(rows.length - 1, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Enter" && rows[active]) onPick(rows[active]);
    else if (e.key === "Escape") onClose();
    else return;
    e.preventDefault();
  };
  const row = (i: number, left: React.ReactNode, right: string, size: string) => (
    <button
      key={i}
      type="button"
      role="option"
      aria-selected={i === active}
      onMouseEnter={() => setActive(i)}
      onClick={() => onPick(rows[i])}
      className={`flex w-full items-baseline justify-between gap-3 border-0 bg-transparent py-2 pr-1 pl-3 text-left text-bone ${i === active ? "sel-row" : ""}`}
    >
      <span className={`${CAPS} ${size} leading-none`}>{left}</span>
      <span className="shrink-0 font-mono text-[9px] uppercase tracking-[.08em] text-muted">{right}</span>
    </button>
  );

  return (
    <>
      {narrow && <SheetLock onClose={onClose} />}
      {narrow && <div className="fixed inset-0 z-40 bg-black/60" onClick={onClose} aria-hidden="true" />}
      <div
        role="dialog"
        aria-modal={narrow ? "true" : "false"}
        aria-label="Adaugă un domeniu"
        onKeyDown={key}
        className={
          narrow
            ? "fixed inset-x-0 bottom-0 z-50 flex max-h-[80vh] flex-col gap-3 overflow-y-auto border-t border-line bg-[#0e0e0d] p-4"
            : "absolute top-full left-1/2 z-30 mt-2 flex w-[440px] -translate-x-1/2 flex-col gap-3 border border-line bg-[#0e0e0d] p-4 shadow-[0_24px_60px_rgb(0_0_0/0.6)]"
        }
      >
        <div className="flex items-center gap-2">
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Domeniu sau meserie…"
            aria-label="Domeniu sau meserie"
            role="combobox"
            aria-expanded="true"
            className={`min-w-0 flex-1 border-0 border-b border-line bg-transparent py-1 text-[28px] text-bone outline-none placeholder:text-[rgb(235_232_225/0.3)] focus:sel-line ${CAPS}`}
          />
          <button type="button" onClick={onClose} aria-label="Închide" className="border-0 bg-transparent font-mono text-[11px] text-muted">
            ESC
          </button>
        </div>
        <div role="listbox" aria-label="Rezultate" className="flex flex-col">
          {data.nearest && <p className="m-0 pb-1 text-[13px] text-muted">Nu găsim „{q.trim()}”. Cel mai aproape:</p>}
          {fields.length > 0 && <p className="m-0 pt-1 pb-1 font-mono text-[9px] tracking-[.08em] text-muted">DOMENII</p>}
          {fields.map((f, i) => row(i, f.name, `${f.count} meserii`, "text-[18px]"))}
          {occs.length > 0 && <p className="m-0 pt-2 pb-1 font-mono text-[9px] tracking-[.08em] text-muted">MESERII</p>}
          {occs.map((o, j) => row(fields.length + j, o.label, `→ ${fieldById(o.field)?.short ?? o.field}`, "text-[18px]"))}
        </div>
      </div>
    </>
  );
}
