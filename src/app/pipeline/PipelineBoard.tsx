"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore, type DragEvent } from "react";
import type { PipelineStatus } from "@/lib/db/schema";
import type { AppCard } from "@/lib/jobs/applications";
import { DAY, followUpOf, followUpText, icsFor, STAGES, statsOf, toBucharest, todayOf } from "@/lib/jobs/followup";
import { COLUMNS, moveEntry, since } from "@/lib/jobs/pipeline";
import { followUpSentAction, ghostAction, moveAction } from "./actions";
import { fmtDate } from "@/lib/dates";

/**
 * The application dashboard: stats, what to do today, and the columns from
 * Saved to Offer / Closed. Follow-ups and "ghosted?" are proposed, never done
 * on their own; an interview gets a date and an .ics file.
 */

const STAGE_LABEL: Record<(typeof STAGES)[number], string> = { saved: "Salvat", tailored: "Adaptat", applied: "Aplicat", replied: "Răspuns", interview: "Interviu", offer: "Ofertă" };
const NAME_KEY = "hmc:name";
const noop = () => () => {};

export function PipelineBoard({ initial, now: nowIso }: { initial: AppCard[]; now: string }) {
  const [cards, setCards] = useState(initial);
  const [over, setOver] = useState<string | null>(null);
  const [interview, setInterview] = useState<{ id: number; local: string; saved: boolean } | null>(null);
  const [follow, setFollow] = useState<number | null>(null);
  const now = useMemo(() => new Date(nowIso), [nowIso]);
  const stats = useMemo(() => statsOf(cards, now), [cards, now]);
  const today = useMemo(() => todayOf(cards, now), [cards, now]);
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
    patch(interview.id, (c) => ({ ...moveEntry(c, "interview", at), outcome: "interview", interviewAt: null, lastActivityAt: at.toISOString() }));
    void moveAction(interview.id, "interview", interview.local);
    setInterview({ ...interview, saved: true });
  };
  const drop = (status: PipelineStatus) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = Number(e.dataTransfer.getData("text/plain"));
    if (id) move(id, status);
  };
  const ghost = (id: number, yes: boolean) => {
    const at = new Date();
    patch(id, (c) => (yes ? { ...moveEntry(c, "closed", at), outcome: "ghosted" } : { ...c, ghostSnoozeUntil: new Date(at.getTime() + 7 * DAY).toISOString() }));
    void ghostAction(id, yes);
  };

  return (
    <div className="flex flex-col gap-6">
      <Header stats={stats} />
      {today.count > 0 && (
        <section aria-label="Azi" className="flex flex-col gap-2 bg-[#1a1918] p-4">
          <h2 className="label m-0">Azi · {today.count}</h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {today.interviews.map((id) => (
              <TodayItem key={`i${id}`} c={byId(id)} what={`Interviu ${byId(id).interviewAt ? fmtDate(byId(id).interviewAt!, "weekdayTime") : ""}`} />
            ))}
            {today.followUps.map((id) => (
              <TodayItem key={`f${id}`} c={byId(id)} what={`Follow-up ${followUpOf(byId(id), now).due} de trimis · aplicat acum ${followUpOf(byId(id), now).days} zile`}>
                <button type="button" className="btn min-h-9" onClick={() => setFollow(id)}>
                  Scrie follow-up
                </button>
              </TodayItem>
            ))}
            {today.ghosts.map((id) => (
              <TodayItem key={`g${id}`} c={byId(id)} what={`Niciun răspuns de ${followUpOf(byId(id), now).days} zile. Îl marchezi „fără răspuns”?`}>
                <button type="button" className="btn min-h-9" onClick={() => ghost(id, true)}>
                  Da
                </button>
                <button type="button" className="btn min-h-9" onClick={() => ghost(id, false)}>
                  Încă nu
                </button>
              </TodayItem>
            ))}
            {today.unsent.map((id) => (
              <TodayItem key={`u${id}`} c={byId(id)} what="Adaptat, netrimis încă">
                <Link href={`/jobs/${byId(id).jobId}/tailor`} className="btn min-h-9 no-underline">
                  Trimite →
                </Link>
              </TodayItem>
            ))}
          </ul>
        </section>
      )}

      {/* Phones: one column at a time (85vw, snapping), the next one peeking under a fade (C4). */}
      <div className="relative">
      <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-4 lg:grid lg:grid-cols-7 lg:overflow-visible">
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
              className={`flex min-h-64 w-[85vw] shrink-0 snap-start flex-col gap-2 p-2 sm:w-72 lg:w-auto ${over === col.id ? "bg-[#2a2926]" : "bg-[#121211]"}`}
            >
              <h2 className="m-0 flex items-baseline justify-between px-1 py-2 text-base font-normal">
                <span className="label">{col.label}</span>
                <span className="label tabular-nums">{mine.length}</span>
              </h2>
              {mine.map((c) => {
                const at = since(c);
                const f = followUpOf(c, now);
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
                    {f.due > 0 && (
                      <button type="button" onClick={() => setFollow(c.id)} className="self-start cursor-pointer border-0 bg-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-seam">
                        Follow-up {f.due} de trimis
                      </button>
                    )}
                    {c.status === "interview" && c.interviewAt && <span className="font-mono text-[10px] text-body">{fmtDate(c.interviewAt, "weekdayTime")}</span>}
                    {c.outcome === "ghosted" && <span className="font-mono text-[10px] uppercase text-muted">fără răspuns</span>}
                    {(c.status === "saved" || c.status === "tailored") && (
                      <Link href={`/jobs/${c.jobId}/tailor`} className="font-mono text-[10px] uppercase tracking-wider text-body hover:text-ink">
                        {c.status === "saved" ? "Adaptează CV →" : "Trimite →"}
                      </Link>
                    )}
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="label !text-[9px]">
                        {c.score !== null ? `${c.score} · ` : ""}
                        {at ? fmtDate(at, "short") : ""}
                        {c.channel ? ` · ${c.channel === "site" ? "pe site" : c.channel === "gmail" ? "gmail" : c.channel === "email-manual" ? "email" : "altfel"}` : ""}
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
                              {fmtDate(h.at, "short")} · {COLUMNS.find((x) => x.id === h.status)?.label ?? h.status}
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
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-[#0a0a0a] to-transparent lg:hidden" />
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

function Header({ stats }: { stats: ReturnType<typeof statsOf> }) {
  const top = Math.max(1, ...stats.funnel.map((f) => f.count));
  const items = [
    { n: String(stats.appliedThisWeek), label: "Aplicări săptămâna asta" },
    { n: stats.replyRate === null ? "–" : `${stats.replyRate}%`, label: "Rată de răspuns" },
    { n: String(stats.interviews), label: "Interviuri" },
    { n: stats.medianDaysToReply === null ? "–" : String(stats.medianDaysToReply).replace(".", ","), label: "Zile până la răspuns (mediană)" },
  ];
  return (
    <section aria-label="Statistici" className="grid grid-cols-2 gap-4 lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.6fr)]">
      {items.map((s) => (
        <div key={s.label} className="flex flex-col gap-1">
          <span className="display text-4xl tabular-nums sm:text-5xl">{s.n}</span>
          <span className="label">{s.label}</span>
        </div>
      ))}
      <div className="col-span-2 flex flex-col gap-2 lg:col-span-1" role="img" aria-label={`Pâlnie: ${stats.funnel.map((f) => `${STAGE_LABEL[f.stage]} ${f.count}`).join(", ")}`}>
        <div className="flex h-16 items-end gap-1.5">
          {stats.funnel.map((f) => (
            <div key={f.stage} className="flex flex-1 flex-col items-center justify-end gap-1">
              <span className="font-mono text-[10px] tabular-nums text-body">{f.count}</span>
              <span className="w-full bg-bone" style={{ height: `${Math.max(3, (40 * f.count) / top)}px`, opacity: 0.35 + (0.65 * f.count) / top }} />
            </div>
          ))}
        </div>
        <div className="flex gap-1.5">
          {stats.funnel.map((f) => (
            <span key={f.stage} className="flex-1 truncate text-center font-mono text-[9px] uppercase tracking-wider text-muted">
              {STAGE_LABEL[f.stage]}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function TodayItem({ c, what, children }: { c: AppCard; what: string; children?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 first:border-0 first:pt-0">
      <span className="text-sm">
        <span className="text-ink">{c.title}</span>
        {c.company && <span className="text-muted"> · {c.company}</span>}
        <span className="block font-mono text-[11px] text-body">{what}</span>
      </span>
      {children && <span className="flex gap-2">{children}</span>}
    </li>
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
