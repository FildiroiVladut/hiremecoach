"use client";

import Link from "next/link";
import { useState, type DragEvent } from "react";
import type { PipelineCard } from "@/lib/jobs/board";
import { COLUMNS, moveEntry, since } from "@/lib/jobs/pipeline";
import type { PipelineStatus } from "@/lib/db/schema";
import { moveAction } from "./actions";

/** Columns from Saved to Offer / Closed. Drag a card, or use its ← → buttons; every move is dated. */

const dateFmt = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "short" });

export function PipelineBoard({ initial }: { initial: PipelineCard[] }) {
  const [cards, setCards] = useState(initial);
  const [over, setOver] = useState<string | null>(null);

  const move = (id: number, status: PipelineStatus) => {
    setCards((all) => all.map((c) => (c.id === id ? moveEntry(c, status, new Date()) : c)));
    void moveAction(id, status);
  };
  const drop = (status: PipelineStatus) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = Number(e.dataTransfer.getData("text/plain"));
    if (id) move(id, status);
  };

  return (
    <div className="flex snap-x gap-3 overflow-x-auto pb-4 lg:grid lg:grid-cols-7 lg:overflow-visible">
      {COLUMNS.map((col, ci) => {
        const mine = cards.filter((c) => c.status === col.id);
        return (
          <section
            key={col.id}
            aria-label={col.label}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(col.id);
            }}
            onDragLeave={() => setOver((o) => (o === col.id ? null : o))}
            onDrop={drop(col.id)}
            className={`flex min-h-64 w-72 shrink-0 snap-start flex-col gap-2 p-2 lg:w-auto ${over === col.id ? "bg-[#2a2926]" : "bg-[#121211]"}`}
          >
            <h2 className="m-0 flex items-baseline justify-between px-1 py-2 text-base font-normal">
              <span className="label">{col.label}</span>
              <span className="label tabular-nums">{mine.length}</span>
            </h2>
            {mine.map((c) => {
              const at = since(c);
              return (
                <article
                  key={c.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", String(c.id))}
                  className="flex cursor-grab flex-col gap-1 bg-[#1a1918] p-3 active:cursor-grabbing"
                  data-card={c.id}
                >
                  <a href={c.url || undefined} target="_blank" rel="noopener noreferrer" className="text-sm leading-snug text-ink no-underline hover:underline">
                    {c.title}
                  </a>
                  <span className="truncate text-xs text-muted">{[c.company, c.location].filter(Boolean).join(" · ")}</span>
                  {(c.status === "saved" || c.status === "tailored") && (
                    <Link href={`/jobs/${c.jobId}/tailor`} className="font-mono text-[10px] uppercase tracking-wider text-body hover:text-ink">
                      {c.status === "saved" ? "Adaptează CV →" : "CV-ul adaptat →"}
                    </Link>
                  )}
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="label !text-[9px]">
                      {c.score !== null ? `${c.score} · ` : ""}
                      {at ? dateFmt.format(new Date(at)) : ""}
                    </span>
                    <span className="flex gap-1">
                      <button type="button" disabled={ci === 0} aria-label={`Mută „${c.title}” în ${COLUMNS[ci - 1]?.label ?? ""}`} onClick={() => move(c.id, COLUMNS[ci - 1].id)} className="px-1.5 font-mono text-xs text-muted hover:text-ink disabled:opacity-20">
                        ←
                      </button>
                      <button type="button" disabled={ci === COLUMNS.length - 1} aria-label={`Mută „${c.title}” în ${COLUMNS[ci + 1]?.label ?? ""}`} onClick={() => move(c.id, COLUMNS[ci + 1].id)} className="px-1.5 font-mono text-xs text-muted hover:text-ink disabled:opacity-20">
                        →
                      </button>
                    </span>
                  </div>
                  {c.history.length > 1 && (
                    <details className="text-[10px] text-muted">
                      <summary className="cursor-pointer font-mono">istoric</summary>
                      <ol className="m-0 mt-1 list-none p-0 font-mono">
                        {c.history.map((h, i) => (
                          <li key={i}>
                            {dateFmt.format(new Date(h.at))} · {COLUMNS.find((x) => x.id === h.status)?.label ?? h.status}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
