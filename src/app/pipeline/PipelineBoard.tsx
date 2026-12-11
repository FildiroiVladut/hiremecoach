"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { PipelineStatus } from "@/lib/db/schema";
import type { AppCard } from "@/lib/jobs/applications";
import { DAY, followUpOf, followUpText, fromBucharest, icsFor, STAGES, statsOf, toBucharest } from "@/lib/jobs/followup";
import { moveEntry } from "@/lib/jobs/pipeline";
import { countsOf, daysInStage, FILTERS, nextStepOf, rowsOf, stageLabel, timelineOf, type Filter } from "@/lib/jobs/dossier";
import { followUpSentAction, ghostAction, moveAction } from "./actions";
import { fmtDate } from "@/lib/dates";

/**
 * /pipeline as a list and a dossier (r4 F7): the four numbers, the list sorted
 * by what needs something today, and the dossier of the open card with its
 * stage track, history, next step, documents and contact. Follow-ups and
 * "ghosted?" are proposed, never done on their own; an interview gets a date
 * and an .ics file. On a phone the list comes alone; a row opens the dossier.
 */

const NAME_KEY = "hmc:name";
const noop = () => () => {};
const TONE: Record<string, string> = { direct: "Direct", cald: "Cald", cifre: "Cu cifre" };

export function PipelineBoard({ initial, now: nowIso }: { initial: AppCard[]; now: string }) {
  const [cards, setCards] = useState(initial);
  const [interview, setInterview] = useState<{ id: number; local: string; saved: boolean } | null>(null);
  const [follow, setFollow] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>("toate");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [closed, setClosed] = useState(false);
  const now = useMemo(() => new Date(nowIso), [nowIso]);
  // D2: once on screen, ask whether the saved ads' pages are still up (the server asks each at most once a day).
  useEffect(() => {
    fetch("/api/pipeline/check", { method: "POST" })
      .then((r) => (r.ok ? (r.json() as Promise<{ closed: number[] }>) : { closed: [] }))
      .then(({ closed: gone }) => gone.length && setCards((all) => all.map((c) => (gone.includes(c.jobId) ? { ...c, adClosed: true } : c))))
      .catch(() => {});
  }, []);
  const stats = useMemo(() => statsOf(cards, now), [cards, now]);
  const shown = useMemo(() => cards.filter((c) => closed || c.status !== "closed"), [cards, closed]);
  const rows = useMemo(() => rowsOf(shown, now, filter, query), [shown, now, filter, query]);
  const counts = useMemo(() => countsOf(shown, now), [shown, now]);
  const [openId, setOpenId] = useState<number | null>(() => rowsOf(initial.filter((c) => c.status !== "closed"), new Date(nowIso), "toate")[0]?.id ?? null);
  // On a phone the dossier is a page of its own: opened by a tap, closed by the back arrow.
  const [phoneOpen, setPhoneOpen] = useState(false);
  const open = cards.find((c) => c.id === openId) ?? rows[0] ?? null;
  const byId = (id: number) => cards.find((c) => c.id === id)!;

  const patch = (id: number, f: (c: AppCard) => AppCard) => setCards((all) => all.map((c) => (c.id === id ? f(c) : c)));
  const move = (id: number, status: PipelineStatus) => {
    const at = new Date();
    if (status === "interview") {
      // The date first; the move is saved with it.
      setInterview({ id, local: toBucharest(new Date(at.getTime() + DAY)).replace(/T\d\d:\d\d$/, "T10:00"), saved: false });
      return;
    }
    patch(id, (c) => ({ ...moveEntry(c, status, at), appliedAt: status === "applied" && !c.appliedAt ? at.toISOString() : c.appliedAt, lastActivityAt: at.toISOString(), outcome: status === "offer" ? "offer" : c.outcome }));
    void moveAction(id, status);
  };
  const saveInterview = () => {
    if (!interview) return;
    const at = new Date();
    patch(interview.id, (c) => ({ ...moveEntry(c, "interview", at), outcome: "interview", interviewAt: fromBucharest(interview.local).toISOString(), lastActivityAt: at.toISOString() }));
    void moveAction(interview.id, "interview", interview.local);
    setInterview({ ...interview, saved: true });
  };
  const ghost = (id: number, yes: boolean) => {
    const at = new Date();
    patch(id, (c) => (yes ? { ...moveEntry(c, "closed", at), outcome: "ghosted" } : { ...c, ghostSnoozeUntil: new Date(at.getTime() + 7 * DAY).toISOString() }));
    void ghostAction(id, yes);
  };

  return (
    <div className="flex flex-col">
      <Header stats={stats} query={query} setQuery={setQuery} searching={searching} setSearching={setSearching} closed={closed} setClosed={setClosed} />
      <div className="grid grid-cols-1 border-t border-[#2c2c30] lg:grid-cols-[420px_minmax(0,1fr)]">
        <section aria-label="Lista aplicărilor" className="flex min-w-0 flex-col border-[#2c2c30] lg:border-r">
          <div role="tablist" aria-label="Filtre" className="flex flex-wrap gap-1.5 px-4 py-3">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)} className={`min-h-7 cursor-pointer border px-2 font-mono text-[9px] uppercase tracking-[0.14em] ${filter === f.id ? "sel-line border-bone text-bone" : "border-line bg-transparent text-muted hover:text-ink"}`}>
                {f.label} {counts[f.id]}
              </button>
            ))}
          </div>
          {rows.length === 0 ? (
            <p className="m-0 px-4 py-6 text-sm text-muted">{query ? "Nimic nu se potrivește căutării." : filter === "azi" ? "Nimic de făcut azi." : "Niciun job aici."}</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {rows.map((c) => {
                const on = open?.id === c.id;
                return (
                  <li key={c.id} className="border-t border-[#2c2c30]">
                    <button
                      type="button"
                      aria-current={on ? "true" : undefined}
                      data-row={c.id}
                      onClick={() => (setOpenId(c.id), setPhoneOpen(true))}
                      className={`grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 border-0 px-4 py-4 text-left ${on ? "sel-row bg-[#161617]" : "bg-transparent hover:bg-[#121213]"}`}
                    >
                      <span className="truncate text-[15px] text-ink">{c.title}</span>
                      <span className="display text-[20px] leading-none tabular-nums text-ink">{c.score ?? "–"}</span>
                      <span className="flex min-w-0 items-center gap-2 text-[13px] text-muted">
                        <span className="truncate">{c.company || "–"}</span>
                        <span data-tag className="shrink-0 border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-body">
                          {stageLabel(c.status)}
                        </span>
                        {c.outcome === "ghosted" && <span className="shrink-0 font-mono text-[9px] uppercase text-muted">fără răspuns</span>}
                        {c.adClosed && <span data-ad-closed className="shrink-0 font-mono text-[9px] uppercase text-muted">anunț închis</span>}
                      </span>
                      <span className="text-right font-mono text-[11px] text-muted">{daysInStage(c, now)}z</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {open && (
          <section
            aria-label="Dosarul aplicării"
            className={`min-w-0 bg-[#0a0a0a] p-5 sm:p-8 lg:static lg:block lg:overflow-visible lg:p-10 ${phoneOpen ? "fixed inset-0 z-40 block overflow-y-auto" : "hidden"}`}
          >
            <button type="button" className="btn mb-5 !min-h-9 lg:hidden" onClick={() => setPhoneOpen(false)}>
              ← Aplicări
            </button>
            <Dossier
              c={open}
              now={now}
              onMove={(s) => move(open.id, s)}
              onFollow={() => setFollow(open.id)}
              onGhost={(yes) => ghost(open.id, yes)}
            />
          </section>
        )}
      </div>

      {interview && <InterviewDialog card={byId(interview.id)} state={interview} setState={setInterview} onSave={saveInterview} />}
      {follow !== null && (
        <FollowUpDialog
          card={byId(follow)}
          now={now}
          onClose={() => setFollow(null)}
          onSent={() => {
            patch(follow, (c) => ({ ...c, followUps: c.followUps + 1, lastActivityAt: new Date().toISOString() }));
            void followUpSentAction(follow);
            setFollow(null);
          }}
        />
      )}
    </div>
  );
}

function Header({ stats, query, setQuery, searching, setSearching, closed, setClosed }: { stats: ReturnType<typeof statsOf>; query: string; setQuery: (s: string) => void; searching: boolean; setSearching: (b: boolean) => void; closed: boolean; setClosed: (b: boolean) => void }) {
  const items = [
    { n: String(stats.appliedThisWeek), label: "Aplicări săptămâna asta" },
    { n: stats.replyRate === null ? "–" : `${stats.replyRate}%`, label: "Rată de răspuns" },
    { n: String(stats.interviews), label: "Interviuri" },
    { n: stats.medianDaysToReply === null ? "–" : `${String(stats.medianDaysToReply).replace(".", ",")}z`, label: "Până la răspuns · mediană" },
  ];
  return (
    <section aria-label="Statistici" className="flex flex-wrap items-end justify-between gap-6 pb-6">
      <div className="grid grid-cols-2 gap-x-10 gap-y-4 sm:grid-cols-4">
        {items.map((s) => (
          <div key={s.label} className="flex flex-col gap-1">
            <span className="display t-num tabular-nums">{s.n}</span>
            <span className="label !text-[9px]">{s.label}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {searching ? (
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onBlur={() => !query && setSearching(false)} placeholder="Rol sau firmă" aria-label="Caută în aplicări" className="field !min-h-10 w-56 !text-[13px]" />
        ) : (
          <button type="button" className="btn" onClick={() => setSearching(true)}>
            ⌕ Caută
          </button>
        )}
        <button type="button" className="btn" aria-pressed={closed} onClick={() => setClosed(!closed)}>
          Filtre · {closed ? "cu închise" : "fără închise"}
        </button>
        <Link href="/jobs" className="btn-primary no-underline">
          + Adaugă job
        </Link>
      </div>
    </section>
  );
}

function Dossier({ c, now, onMove, onFollow, onGhost }: { c: AppCard; now: Date; onMove: (s: PipelineStatus) => void; onFollow: () => void; onGhost: (yes: boolean) => void }) {
  const current = STAGES.indexOf(c.status as (typeof STAGES)[number]);
  const step = nextStepOf(c, now);
  const events = timelineOf(c);
  const ics = () => {
    if (!c.interviewAt) return;
    const local = toBucharest(new Date(c.interviewAt));
    const blob = new Blob([icsFor({ uid: `p${c.id}-${local}`, title: c.title, company: c.company, local, url: c.url || undefined })], { type: "text/calendar;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `interviu-${c.id}.ics` });
    a.click();
  };
  return (
    <article className="flex flex-col gap-8" data-dossier={c.id}>
      <header className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="caption m-0 !text-[10px]">{[c.company, c.location, c.source].filter(Boolean).join(" · ")}</p>
          <h2 className="display t-page m-0 leading-none">{c.title}</h2>
          {c.adClosed ? (
            <p className="m-0 font-mono text-[11px] text-muted">Anunț închis: pagina lui nu mai există sau duce la lista de joburi.</p>
          ) : (
            c.url &&
            /^https?:/.test(c.url) && (
              <a href={c.url} target="_blank" rel="noopener noreferrer" className="self-start font-mono text-[11px] text-muted hover:text-ink">
                Anunțul ↗
              </a>
            )
          )}
        </div>
        {c.score !== null && (
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="display t-num tabular-nums">{c.score}</span>
            <span className="label !text-[9px]">Potrivire</span>
          </div>
        )}
      </header>

      <nav aria-label="Etapa" className="grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-6">
        {STAGES.map((s, i) => (
          <button
            key={s}
            type="button"
            aria-current={i === current ? "step" : undefined}
            aria-label={i === current ? `${stageLabel(s)}, etapa de acum` : `Mută la ${stageLabel(s)}`}
            onClick={() => i !== current && onMove(s)}
            className="group flex cursor-pointer flex-col gap-2 border-0 bg-transparent p-0 text-left"
          >
            <span className={`block h-[3px] w-full ${i === current ? "sel-seg" : i < current ? "bg-bone" : "bg-[#2c2c30] group-hover:bg-line"}`} />
            <span className={`font-mono text-[9px] uppercase tracking-[0.14em] ${i === current ? "text-ink" : "text-muted group-hover:text-body"}`}>{stageLabel(s)}</span>
          </button>
        ))}
      </nav>
      {c.status === "closed" && <p className="-mt-4 m-0 font-mono text-[11px] text-muted">Închis{c.outcome === "ghosted" ? " · fără răspuns" : ""}. Alege o etapă ca să-l redeschizi.</p>}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-label="Istoric" className="flex flex-col gap-5 border border-[#2c2c30] bg-[#111112] p-5 sm:p-6">
          <h3 className="caption m-0 !text-[10px]">Istoric</h3>
          <ol className="m-0 flex list-none flex-col gap-5 p-0">
            {events.map((e, i) => (
              <li key={i} className="grid grid-cols-[88px_14px_minmax(0,1fr)] items-start gap-3">
                <span className="pt-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted">{fmtDate(e.at, "short")}</span>
                <span aria-hidden="true" className={`mt-1 block size-2.5 border border-bone ${e.latest ? "bg-bone" : ""}`} />
                <span className="flex flex-col gap-0.5">
                  <span className="text-[14px] text-ink">{e.what}</span>
                  {e.detail && <span className="text-[13px] text-muted">{e.detail}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>

        <div className="flex flex-col gap-4">
          <section aria-label="Pasul următor" className="sel-card flex flex-col gap-3 bg-[#111112] p-5">
            <h3 className="caption m-0 !text-[10px]">Pasul următor</h3>
            <p className="m-0 text-[17px] text-ink">
              {step.title}
              {c.status === "interview" && c.interviewAt ? ` ${fmtDate(c.interviewAt, "weekdayTime")}` : ""}
            </p>
            {step.detail && <p className="m-0 text-[13px] text-body">{step.detail}</p>}
            <div className="flex flex-col gap-2">
              {step.actions.includes("tailor") && (
                <Link href={`/jobs/${c.jobId}/tailor`} className="btn-primary no-underline">
                  {c.status === "saved" ? "Adaptează CV-ul →" : "Deschide aplicarea →"}
                </Link>
              )}
              {step.actions.includes("followup") && (
                <button type="button" className="btn-primary" onClick={onFollow}>
                  Scrie follow-up
                </button>
              )}
              {step.actions.includes("ghost") && (
                <>
                  <button type="button" className="btn-primary" onClick={() => onGhost(true)}>
                    Da, fără răspuns
                  </button>
                  <button type="button" className="btn" onClick={() => onGhost(false)}>
                    Încă nu
                  </button>
                </>
              )}
              {step.actions.includes("interview") && (
                <button type="button" className="btn-primary" onClick={() => onMove("interview")}>
                  Pune data interviului
                </button>
              )}
              {step.actions.includes("ics") && (
                <button type="button" className="btn-primary" onClick={ics}>
                  Adaugă în calendar
                </button>
              )}
              {step.actions.includes("offer") && (
                <button type="button" className="btn" onClick={() => onMove("offer")}>
                  Am primit oferta
                </button>
              )}
            </div>
          </section>

          <section aria-label="Documente" className="flex flex-col gap-2 border border-[#2c2c30] bg-[#111112] p-5">
            <h3 className="caption m-0 !text-[10px]">Documente</h3>
            {c.latestVersion ? (
              <>
                <Link href={`/jobs/${c.jobId}/tailor`} className="flex justify-between gap-3 text-[14px] text-ink no-underline hover:underline">
                  <span>CV v{c.sentVersion ?? c.latestVersion} · PDF</span>
                  <span className="text-muted">deschide</span>
                </Link>
                <Link href={`/jobs/${c.jobId}/tailor`} className="flex justify-between gap-3 text-[14px] text-ink no-underline hover:underline">
                  <span>Scrisoare{c.letterTone ? ` · ${TONE[c.letterTone]}` : ""}</span>
                  <span className="text-muted">deschide</span>
                </Link>
              </>
            ) : (
              <p className="m-0 text-[13px] text-muted">Niciun CV adaptat încă.</p>
            )}
          </section>

          <section aria-label="Contact" className="flex flex-col gap-1 border border-[#2c2c30] bg-[#111112] p-5">
            <h3 className="caption m-0 !text-[10px]">Contact</h3>
            {c.contactEmail ? (
              <a href={`mailto:${c.contactEmail}`} className="text-[14px] text-ink">
                {c.contactEmail}
              </a>
            ) : (
              <p className="m-0 text-[13px] text-muted">Nimeni încă. Apare aici adresa la care ai trimis.</p>
            )}
          </section>
        </div>
      </div>
    </article>
  );
}

function Dialog({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="flex w-full max-w-lg flex-col gap-4 bg-[#1a1918] p-6 ring-1 ring-line">
        <h2 className="display m-0 text-2xl">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function InterviewDialog({ card, state, setState, onSave }: { card: AppCard; state: { id: number; local: string; saved: boolean }; setState: (s: typeof state | null) => void; onSave: () => void }) {
  const href = useMemo(() => {
    if (!state.saved) return null;
    const ics = icsFor({ uid: `p${card.id}-${state.local}`, title: card.title, company: card.company, local: state.local, url: card.url || undefined });
    return URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  }, [state.saved, state.local, card]);
  return (
    <Dialog title="Când e interviul?" onClose={() => setState(null)}>
      <p className="m-0 text-sm text-body">
        {card.title}
        {card.company && ` · ${card.company}`}. Ora e a României.
      </p>
      {!state.saved ? (
        <>
          <label className="label">
            Data și ora
            <input type="datetime-local" value={state.local} onChange={(e) => setState({ ...state, local: e.target.value })} className="border border-line bg-transparent p-2 font-mono text-sm text-ink normal-case" />
          </label>
          <div className="flex gap-2">
            <button type="button" className="btn-primary" disabled={!state.local} onClick={onSave}>
              Salvează
            </button>
            <button type="button" className="btn" onClick={() => setState(null)}>
              Renunță
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {href && (
            <a href={href} download={`interviu-${(card.company || card.title).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "")}.ics`} className="btn-primary no-underline">
              Descarcă .ics
            </a>
          )}
          <button type="button" className="btn" onClick={() => setState(null)}>
            Gata
          </button>
        </div>
      )}
    </Dialog>
  );
}

function FollowUpDialog({ card, now, onClose, onSent }: { card: AppCard; now: Date; onClose: () => void; onSent: () => void }) {
  const stored = useSyncExternalStore(noop, () => localStorage.getItem(NAME_KEY) ?? "", () => "");
  const f = followUpOf(card, now);
  const base = followUpText(card.lang, { role: card.role, company: card.company, days: f.days, fact: card.fact || (card.lang === "ro" ? "experiența mea se potrivește cu ce căutați" : "my experience matches what you are looking for"), name: card.name || stored });
  const [body, setBody] = useState(base.body);
  const [copied, setCopied] = useState(false);
  const mailto = `mailto:${card.contactEmail ?? ""}?subject=${encodeURIComponent(base.subject)}&body=${encodeURIComponent(body)}`;
  return (
    <Dialog title={`Follow-up ${f.due || card.followUps + 1}`} onClose={onClose}>
      <p className="m-0 text-sm text-body">
        Subiect: <span className="text-ink">{base.subject}</span>
      </p>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={10} aria-label="Mesajul" className="w-full resize-y border border-line bg-transparent p-3 text-sm leading-relaxed text-ink" />
      <div className="flex flex-wrap gap-2">
        <a href={mailto} className="btn no-underline">
          Deschide în email
        </a>
        <button
          type="button"
          className="btn"
          onClick={async () => {
            await navigator.clipboard.writeText(`${base.subject}\n\n${body}`);
            setCopied(true);
          }}
        >
          {copied ? "Copiat ✓" : "Copiază"}
        </button>
        <button type="button" className="btn-primary" onClick={onSent}>
          L-am trimis
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Închide
        </button>
      </div>
      {!card.contactEmail && <p className="m-0 font-mono text-[11px] text-muted">Nu am emailul de contact: completează-l în aplicația de email.</p>}
    </Dialog>
  );
}
