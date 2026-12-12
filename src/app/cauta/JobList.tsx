"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { SimpleCard } from "@/lib/simple/search";
import { moveJobAction } from "./actions";

const verdict = (score: number) => (score >= 80 ? "Șanse mari" : score >= 65 ? "Merită încercat" : score >= 50 ? "La limită" : "Puțin probabil");

/** The ranked jobs. Each one leaves the list once saved, applied to or skipped; Aplicări keeps the first two. */
export function JobList({ initial }: { initial: SimpleCard[] }) {
  const [cards, setCards] = useState(initial);
  const [done, setDone] = useState<{ title: string; to: string } | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();

  const move = (c: SimpleCard, to: "saved" | "applied" | "skipped") =>
    start(async () => {
      setError(false);
      if (!(await moveJobAction(c.jobId, to))) return setError(true);
      setCards((all) => all.filter((x) => x.jobId !== c.jobId));
      setDone({ title: c.title, to });
    });

  if (!cards.length) {
    return (
      <section className="neu flex flex-col items-start gap-3 p-6">
        <p className="m-0 text-body">Nimic de arătat acum. Încearcă mai multe posturi sau orașe, sau mai puține filtre.</p>
        <Link href="/start" className="btn">Schimbă căutarea</Link>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-4" aria-label="Joburi">
      {done && (
        <p role="status" className="m-0 text-sm text-success">
          {done.to === "skipped" ? `„${done.title}” nu mai apare.` : (
            <>
              „{done.title}” e în <Link href="/pipeline">Aplicări</Link>
              {done.to === "applied" ? " ca trimis; îți amintim de follow-up." : "."}
            </>
          )}
        </p>
      )}
      {error && <p role="alert" className="m-0 text-sm text-danger">Nu s-a salvat. Încearcă din nou.</p>}
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {cards.map((c) => (
          <li key={c.jobId} className="neu flex flex-col gap-3 p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="m-0 text-lg leading-snug">{c.title}</h2>
                <p className="m-0 text-sm text-body">
                  {[c.company, c.location, c.remote && !/^remote/i.test(c.location) ? "remote" : null, c.salary].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end">
                <span className="t-num text-2xl">{c.score}</span>
                <span className="caption">{verdict(c.score)}</span>
              </div>
            </div>
            {c.why.length > 0 && (
              <ul className="m-0 flex flex-col gap-1 pl-5 text-sm text-body">
                {c.why.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            {c.missing.length > 0 && <p className="m-0 text-sm text-warn-ink">Îți lipsește: {c.missing.join(", ")}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <a href={c.url} target="_blank" rel="noopener noreferrer" className="btn-primary">
                Deschide anunțul <span className="arrow">↗</span>
              </a>
              <button type="button" className="btn" disabled={pending} onClick={() => move(c, "applied")}>
                Am aplicat
              </button>
              <button type="button" className="btn" disabled={pending} onClick={() => move(c, "saved")}>
                Salvează
              </button>
              <button type="button" className="btn" disabled={pending} onClick={() => move(c, "skipped")}>
                Nu mă interesează
              </button>
              <span className="caption ml-auto">via {c.source}</span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
