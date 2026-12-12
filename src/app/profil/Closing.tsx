import Link from "next/link";
import type { Results } from "@/lib/results";
import { GroupChoice } from "./GroupChoice";

/** Strengths and the 5-minute fixes, then the CV fix list. */

function H({ n, title, line }: { n: string; title: string; line?: string }) {
  return (
    <div className="mb-5">
      <p className="label m-0 mb-2">{n}</p>
      <h2 className="t-page m-0">{title}</h2>
      {line && <p className="m-0 mt-2 text-sm text-body">{line}</p>}
    </div>
  );
}

function Items({ items, filled }: { items: { title: string; detail: string }[]; filled: boolean }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-4 p-0">
      {items.map((it, i) => (
        <li key={it.title} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3">
          <span className={`display self-start py-1 text-center text-2xl ${filled ? "bg-bone !text-[#0a0a0a]" : "border border-bone"}`}>{i + 1}</span>
          <div className="min-w-0">
            <p className="display m-0 text-2xl leading-none">{it.title}</p>
            <p className="m-0 mt-1 text-sm text-muted">{it.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function PlayAndClose({ r }: { r: Results }) {
  if (!r.strengths.length && !r.gaps.length) return null;
  return (
    <section aria-label="Puncte forte și reparații rapide" className="grid grid-cols-1 gap-[3px] md:grid-cols-2">
      <div className="bg-[#1a1918] p-6">
        <H n="03" title="Punctele tale forte" line="Ce te scoate în față. Pune-le sus în CV și în interviu." />
        {r.strengths.length ? <Items items={r.strengths} filled /> : <p className="m-0 text-sm text-muted">Adaugă experiențe ca să apară.</p>}
      </div>
      {/* Sized to what it holds, not stretched to the strengths next to it; one line when empty (C6). */}
      {r.gaps.length ? (
        <div className="self-start border-2 border-dashed border-line p-6">
          <H n="04" title="Ce poți repara în 5 minute" line="Lipsuri mici care te costă puncte. Fiecare se rezolvă cu un rând." />
          <Items items={r.gaps} filled={false} />
        </div>
      ) : (
        <p className="m-0 self-start border-2 border-dashed border-line px-6 py-4 text-body">
          <span className="label mr-3">04</span>Nimic de reparat acum.
        </p>
      )}
    </section>
  );
}

/**
 * What the profile knows of the CV: its text (compared here), the uploaded file
 * (U8, downloadable), or only the name of a PDF read before the text was kept.
 */
export interface CvState {
  hasText: boolean;
  file: { id: string; name: string } | null;
  /** A PDF was uploaded before round 5: its text was never kept. */
  lostPdf: boolean;
}

export function FixList({ fixes, cv }: { fixes: Results["cvFixes"]; cv: CvState }) {
  return (
    <section id="corecturi" aria-label="CV vs realitate" className="scroll-mt-24">
      <H n="05 — CV vs realitate" title="De corectat." />
      {cv.file && (
        <p className="m-0 mb-4 font-mono text-[11px] uppercase tracking-[.08em] text-muted">
          CV-ul încărcat: <span className="text-bone normal-case">{cv.file.name}</span> ·{" "}
          <a href={`/api/cv/${cv.file.id}`} className="text-bone underline underline-offset-4">
            descarcă
          </a>
        </p>
      )}
      {fixes.length ? (
        <ol className="m-0 flex list-none flex-col gap-[3px] p-0">
          {fixes.map((f, i) => (
            <li key={f.text} className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-6 gap-y-2 bg-[#1a1918] px-5 py-4 md:grid-cols-[4rem_10rem_minmax(0,1fr)_auto]">
              <span className="display row-span-2 text-4xl !text-transparent md:row-span-1" style={{ WebkitTextStroke: "1px var(--color-bone)" }}>
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="label !text-bone">{f.kind}</span>
              <span className="text-lg leading-snug md:col-auto">{f.text}</span>
              {f.group ? (
                <GroupChoice group={f.group} />
              ) : (
                <Link href={f.target ? `/quiz?edit=${encodeURIComponent(f.target)}` : "/quiz?pas=profil"} className="chip col-start-2 justify-self-start no-underline md:col-start-auto md:justify-self-end">
                  Corectează în CV →
                </Link>
              )}
            </li>
          ))}
        </ol>
      ) : (
        cv.hasText ? (
          <p className="m-0 text-body">CV-ul spune aceeași poveste ca profilul. Nimic de corectat.</p>
        ) : cv.lostPdf || cv.file ? (
          <div className="flex flex-wrap items-center gap-4">
            <p className="m-0 text-body">Încarcă din nou CV-ul ca să vedem comparația.</p>
            <Link href="/quiz?pas=profil" className="chip no-underline">
              Încarcă CV-ul →
            </Link>
          </div>
        ) : (
          <p className="m-0 text-body">Nu ai încărcat un CV. Adaugă-l în quiz ca să vezi comparația.</p>
        )
      )}
    </section>
  );
}
