"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Bullet, CvDraft } from "@/lib/tailor/cv";
import type { Letter, LetterParagraph } from "@/lib/tailor/letter";
import type { TailorView } from "@/lib/tailor/store";
import { appliedAction, lockAction, polishAction, saveLineAction } from "./actions";

/**
 * The tailor screen: a first CV and letter for one job, every block the
 * person's to confirm (✓), edit (✎) or cycle (↻). Edits change only this
 * version; a bullet edit can also go to the profile, if the person says so.
 */

type Tab = "cv" | "letter";
const NAME_KEY = "hmc:name";
const noop = () => () => {};

const L = {
  ro: { experience: "Experiență", skills: "Skilluri", languages: "Limbi", certificates: "Certificări", recognitions: "Recunoașteri", education: "Educație", summary: "Profil" },
  en: { experience: "Experience", skills: "Skills", languages: "Languages", certificates: "Certificates", recognitions: "Recognitions", education: "Education", summary: "Profile" },
};

const countWords = (l: Letter) =>
  [l.salutation, ...l.paragraphs.map((p) => p.text), l.signoff, l.name].join(" ").split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
const letterText = (l: Letter) => [l.salutation, "", ...l.paragraphs.flatMap((p) => [p.text, ""]), l.signoff, l.name].join("\n").trim();
const safe = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "");

export function TailorScreen({ view, ai }: { view: TailorView; ai: boolean }) {
  const start = view.locked ?? view.draft;
  const [cv, setCv] = useState<CvDraft>(start.cv);
  const [letter, setLetter] = useState<Letter>(start.letter);
  const [locked, setLocked] = useState(view.locked ? { version: view.locked.version, at: view.locked.lockedAt } : null);
  const [editingVersion, setEditingVersion] = useState(!view.locked);
  const [tab, setTab] = useState<Tab>("cv");
  // The name isn't in the profile: typed once here, remembered on this device.
  const stored = useSyncExternalStore(noop, () => localStorage.getItem(NAME_KEY) ?? "", () => "");
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? (start.letter.name || stored);
  const setName = (v: string) => {
    setTyped(v);
    localStorage.setItem(NAME_KEY, v);
  };
  const [ask, setAsk] = useState<{ expId: string; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const readOnly = !editingVersion;
  const t = L[cv.lang];


  // ---- coverage: a must-have counts once a confirmed bullet covers it (or the skills list does) ----
  const coverage = useMemo(
    () =>
      cv.coverage.map((c) => {
        const bullets = cv.experiences.flatMap((e) => e.bullets.map((b) => ({ e, b })));
        const hit = bullets.find((x) => x.b.reqIds.includes(c.reqId) && x.b.state === "confirmed") ?? bullets.find((x) => x.b.reqIds.includes(c.reqId));
        const state: "done" | "proposed" | "skills" | "open" = hit ? (hit.b.state === "confirmed" ? "done" : "proposed") : c.coveredBy === "skills" ? "skills" : "open";
        return { ...c, state, expId: hit?.e.expId ?? null };
      }),
    [cv],
  );
  const done = coverage.filter((c) => c.state === "done" || c.state === "skills").length;
  const pct = coverage.length ? Math.round((100 * done) / coverage.length) : 100;

  // ---- edits ----
  const setBullet = (expId: string, i: number, f: (b: Bullet) => Bullet | null) =>
    setCv((d) => ({
      ...d,
      experiences: d.experiences.map((e) => (e.expId !== expId ? e : { ...e, bullets: e.bullets.flatMap((b, k) => (k !== i ? [b] : (f(b) ?? []))) })),
    }));
  // ↻: the next alternative not already shown in this experience, with what it proves.
  const cycle = (shown: string[]) => (b: Bullet): Bullet => {
    const alts = b.alternatives.map((text, i) => ({ text, reqIds: b.altReqIds?.[i] ?? [] }));
    const k = alts.findIndex((a) => !shown.includes(a.text));
    if (k < 0) return b;
    const next = alts[k];
    const rest = [...alts.slice(0, k), ...alts.slice(k + 1), { text: b.text, reqIds: b.reqIds }];
    return { ...b, text: next.text, reqIds: next.reqIds, hasFact: /\d/.test(next.text), alternatives: rest.map((a) => a.text), altReqIds: rest.map((a) => a.reqIds), state: "proposed" };
  };
  const setPara = (i: number, f: (p: LetterParagraph) => LetterParagraph) =>
    setLetter((l) => {
      const paragraphs = l.paragraphs.map((p, k) => (k === i ? f(p) : p));
      return { ...l, paragraphs, words: countWords({ ...l, paragraphs }) };
    });

  const goTo = (id: string) => {
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(id);
    window.setTimeout(() => setFlash(null), 1600);
  };
  const openReq = (reqId: string) => {
    setTab("cv");
    const c = coverage.find((x) => x.reqId === reqId);
    if (c?.expId) return goTo(`exp-${c.expId}`);
    // A line cycled away that proves it: put it back.
    for (const e of cv.experiences)
      for (const [i, b] of e.bullets.entries()) {
        const k = b.altReqIds?.findIndex((r) => r.includes(reqId)) ?? -1;
        if (k >= 0) {
          setNote(null);
          const shown = e.bullets.map((x) => x.text);
          setBullet(e.expId, i, (x) => {
            const alts = x.alternatives.map((text, j) => ({ text, reqIds: x.altReqIds?.[j] ?? [] }));
            const pick = alts[k];
            if (shown.includes(pick.text)) return x;
            const rest = [...alts.slice(0, k), ...alts.slice(k + 1), { text: x.text, reqIds: x.reqIds }];
            return { ...x, text: pick.text, reqIds: pick.reqIds, hasFact: /\d/.test(pick.text), alternatives: rest.map((r) => r.text), altReqIds: rest.map((r) => r.reqIds), state: "proposed" };
          });
          return window.setTimeout(() => goTo(`exp-${e.expId}`), 50);
        }
      }
    const p = cv.proposals.find((x) => x.reqId === reqId);
    if (!p) return setNote(`Nimic din profil nu dovedește încă „${c?.label}”. Dacă l-ai făcut, scrie-l la experiența potrivită.`);
    setNote(null);
    setCv((d) => ({
      ...d,
      proposals: d.proposals.filter((x) => x.reqId !== reqId),
      experiences: d.experiences.map((e) => (e.expId !== p.expId ? e : { ...e, collapsed: false, bullets: [...e.bullets, { text: p.text, reqIds: p.reqIds, hasFact: p.hasFact, alternatives: [], state: "proposed" }] })),
    }));
    window.setTimeout(() => goTo(`exp-${p.expId}`), 50);
  };

  const lock = async () => {
    setBusy(true);
    try {
      const r = await lockAction(view.job.id, cv, { ...letter, name, words: countWords({ ...letter, name }) });
      setLocked({ version: r.version, at: r.lockedAt });
      setEditingVersion(false);
    } finally {
      setBusy(false);
    }
  };
  const print = () => {
    const before = document.title;
    document.title = `${tab === "cv" ? "CV" : "Scrisoare"}_${safe(name || "Nume")}_${safe(view.job.company || view.job.title)}`;
    window.addEventListener("afterprint", () => (document.title = before), { once: true });
    window.print();
  };
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(letterText({ ...letter, name }));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="no-print flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Link href="/jobs" className="label no-underline hover:text-ink">
            ← Joburi
          </Link>
          <h1 className="display m-0 text-3xl sm:text-4xl">{view.job.title}</h1>
          <p className="m-0 text-body">
            {[view.job.company, view.job.location].filter(Boolean).join(" · ")}
            {view.job.url && (
              <>
                {" · "}
                <a href={view.job.url} target="_blank" rel="noopener noreferrer" className="text-body">
                  anunțul
                </a>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {readOnly ? (
            <button type="button" className="btn" onClick={() => setEditingVersion(true)}>
              Versiune nouă
            </button>
          ) : (
            <button type="button" className="btn-primary" disabled={busy} onClick={lock}>
              {busy ? "Salvez…" : "Lock it in"}
            </button>
          )}
          <button type="button" className="btn" onClick={print}>
            Export PDF
          </button>
          <button type="button" className="btn" onClick={copy}>
            {copied ? "Copiat ✓" : "Copiază scrisoarea"}
          </button>
        </div>
      </header>

      {locked && readOnly && (
        <p className="no-print m-0 border-l-2 border-bone pl-3 text-sm text-body">
          Versiunea {locked.version}, blocată pe {new Date(locked.at).toLocaleDateString("ro-RO", { day: "numeric", month: "long" })}. Aplicarea e la „Adaptat”.{" "}
          <Link href="/pipeline" className="text-body">
            Vezi aplicările
          </Link>
        </p>
      )}

      {locked && readOnly && <SendPanel jobId={view.job.id} status={view.status} subject={`${cv.lang === "ro" ? "Aplicare" : "Application"}: ${view.job.title}`} body={letterText({ ...letter, name })} lang={cv.lang} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="flex min-w-0 flex-col gap-3">
          <div role="tablist" aria-label="Document" className="no-print flex gap-1">
            {(["cv", "letter"] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`btn ${tab === k ? "bg-[rgb(235_232_225/0.1)] text-bone" : "text-muted"}`}>
                {k === "cv" ? "CV" : `Scrisoare · ${countWords({ ...letter, name })} cuvinte`}
              </button>
            ))}
          </div>
          {note && (
            <p className="no-print m-0 text-sm text-body" role="status">
              {note}
            </p>
          )}

          <article className="cv-sheet print-ats bg-white p-6 sm:p-10">
            {tab === "cv" ? (
              <CvView cv={cv} t={t} name={name} setName={setName} readOnly={readOnly} flash={flash} setBullet={setBullet} cycle={cycle} onSaveAsk={setAsk} ai={ai} setCv={setCv} />
            ) : (
              <LetterView letter={letter} name={name} setName={setName} readOnly={readOnly} setPara={setPara} />
            )}
          </article>
        </section>

        <aside className="no-print lg:sticky lg:top-20 lg:self-start">
          <div className="flex flex-col gap-4 bg-[#1a1918] p-5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="label m-0">Ce cer</p>
                <p className="m-0 font-mono text-sm text-body">
                  {done} din {coverage.length} acoperite
                </p>
              </div>
              <Bars pct={pct} />
            </div>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {coverage.map((c) => (
                <li key={c.reqId}>
                  <button
                    type="button"
                    onClick={() => openReq(c.reqId)}
                    className="flex w-full cursor-pointer items-start gap-2 border-0 bg-transparent p-1 text-left text-sm text-body hover:text-ink"
                    title={c.state === "open" ? "Caut o dovadă în profil" : "Du-mă la dovadă"}
                  >
                    <span aria-hidden="true" className={`w-4 font-mono ${c.state === "done" || c.state === "skills" ? "text-bone" : "text-muted"}`}>
                      {c.state === "done" || c.state === "skills" ? "✓" : c.state === "proposed" ? "○" : "·"}
                    </span>
                    <span className={c.state === "open" ? "text-muted" : ""}>
                      {c.label}
                      <span className="sr-only">{c.state === "done" ? ", acoperit" : c.state === "skills" ? ", în skilluri" : c.state === "proposed" ? ", propus" : ", neacoperit"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="m-0 border-t border-line pt-3 font-mono text-xs text-muted">
              Potrivire cu jobul: <span className="text-ink">{view.match.score}</span>/100. ○ = propus, ✓ = confirmat.
            </p>
          </div>
        </aside>
      </div>

      {ask && (
        <div role="dialog" aria-modal="true" aria-labelledby="ask-title" className="no-print fixed inset-x-0 bottom-0 z-50 flex justify-center p-4">
          <div className="flex max-w-xl flex-col gap-3 bg-[#1a1918] p-5 shadow-2xl ring-1 ring-line">
            <p id="ask-title" className="m-0 text-ink">
              Salvezi rândul și în profil?
            </p>
            <p className="m-0 text-sm text-body">„{ask.text}”</p>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-primary"
                onClick={async () => {
                  const a = ask;
                  setAsk(null);
                  const ok = await saveLineAction(a.expId, a.text);
                  setNote(ok ? "Salvat în profil." : "Nu l-am putut salva în profil.");
                }}
              >
                Da
              </button>
              <button type="button" className="btn" onClick={() => setAsk(null)}>
                Nu, doar aici
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Bars({ pct }: { pct: number }) {
  const on = Math.round(pct / 10);
  return (
    <div className="flex h-8 items-end gap-1" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Acoperire">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={`w-2 transition-colors duration-300 ${i < on ? "bg-bone" : "bg-[#3a3835]"}`} style={{ height: `${40 + i * 6}%` }} />
      ))}
    </div>
  );
}

function Controls({ state, onOk, onEdit, onCycle, canCycle, extra }: { state: "proposed" | "confirmed"; onOk: () => void; onEdit: () => void; onCycle: () => void; canCycle: boolean; extra?: React.ReactNode }) {
  const b = "min-h-8 min-w-8 cursor-pointer border-0 bg-transparent px-1.5 font-mono text-sm text-[#5b5e66] hover:text-[#15171c] disabled:cursor-default disabled:opacity-30";
  return (
    <span className="no-print ml-2 inline-flex shrink-0 gap-0.5 align-middle opacity-60 group-hover:opacity-100 group-focus-within:opacity-100">
      <button type="button" className={`${b} ${state === "confirmed" ? "!text-[#15171c]" : ""}`} onClick={onOk} aria-pressed={state === "confirmed"} title="Confirmă">
        ✓
      </button>
      <button type="button" className={b} onClick={onEdit} title="Editează">
        ✎
      </button>
      <button type="button" className={b} onClick={onCycle} disabled={!canCycle} title="Altă variantă">
        ↻
      </button>
      {extra}
    </span>
  );
}

function EditBox({ value, onSave, onCancel }: { value: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <span className="no-print flex flex-col gap-2">
      <textarea
        ref={ref}
        value={v}
        rows={Math.max(2, Math.ceil(v.length / 80))}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSave(v.trim());
        }}
        className="w-full resize-y border border-[#d3d8e0] bg-white p-2 text-[#15171c]"
      />
      <span className="flex gap-2">
        <button type="button" className="cursor-pointer border-0 bg-[#15171c] px-3 py-1.5 font-mono text-xs uppercase text-white" onClick={() => v.trim() && onSave(v.trim())}>
          Salvează
        </button>
        <button type="button" className="cursor-pointer border border-[#d3d8e0] bg-transparent px-3 py-1.5 font-mono text-xs uppercase text-[#33363d]" onClick={onCancel}>
          Renunță
        </button>
      </span>
    </span>
  );
}

function CvView({
  cv,
  t,
  name,
  setName,
  readOnly,
  flash,
  setBullet,
  cycle,
  onSaveAsk,
  ai,
  setCv,
}: {
  cv: CvDraft;
  t: (typeof L)["ro"];
  name: string;
  setName: (s: string) => void;
  readOnly: boolean;
  flash: string | null;
  setBullet: (expId: string, i: number, f: (b: Bullet) => Bullet | null) => void;
  cycle: (shown: string[]) => (b: Bullet) => Bullet;
  onSaveAsk: (a: { expId: string; text: string }) => void;
  ai: boolean;
  setCv: React.Dispatch<React.SetStateAction<CvDraft>>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [polish, setPolish] = useState<{ key: string; text: string | null; loading: boolean } | null>(null);
  const shown = cv.experiences.filter((e) => !e.collapsed && e.bullets.length);
  const earlier = cv.experiences.filter((e) => e.collapsed || !e.bullets.length);
  const section = "mt-6 mb-2 border-b border-[#d3d8e0] pb-1 text-sm uppercase tracking-wider";

  return (
    <div className="flex flex-col text-[15px] leading-relaxed text-[#33363d]">
      {readOnly ? (
        <h2 className="m-0 text-2xl">{name || "Numele tău"}</h2>
      ) : (
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Numele tău" aria-label="Numele tău" className="m-0 border-0 border-b border-dashed border-[#d3d8e0] bg-transparent p-0 text-2xl font-bold text-[#15171c] outline-none placeholder:text-[#9a9ca3] focus:border-[#15171c] print:border-0" />
      )}
      <p className="m-0 mt-1 text-[#15171c]">{cv.headline}</p>

      <h3 className={section}>{t.summary}</h3>
      {editing === "summary" ? (
        <EditBox value={cv.summary} onCancel={() => setEditing(null)} onSave={(v) => (setCv((d) => ({ ...d, summary: v })), setEditing(null))} />
      ) : (
        <p className="group m-0">
          {cv.summary}
          {!readOnly && (
            <button type="button" className="no-print ml-2 min-h-8 cursor-pointer border-0 bg-transparent font-mono text-sm text-[#5b5e66] opacity-60 hover:text-[#15171c] group-hover:opacity-100" onClick={() => setEditing("summary")} title="Editează">
              ✎
            </button>
          )}
        </p>
      )}

      <h3 className={section}>{t.experience}</h3>
      {shown.map((e) => (
        <div key={e.expId} id={`exp-${e.expId}`} className={`mb-3 scroll-mt-24 transition-colors duration-700 ${flash === `exp-${e.expId}` ? "bg-[#fff4c2]" : ""}`}>
          <p className="m-0 flex flex-wrap justify-between gap-x-4">
            <span>
              <strong className="text-[#15171c]">{e.title}</strong>
              {e.org && ` · ${e.org}`}
            </span>
            <span className="text-sm text-[#5b5e66]">{e.period}</span>
          </p>
          <ul className="m-0 mt-1 pl-5">
            {e.bullets.map((b, i) => {
              const key = `${e.expId}:${i}`;
              return (
                <li key={key} className={`group ${b.state === "proposed" && !readOnly ? "text-[#5b5e66]" : ""}`}>
                  {editing === key ? (
                    <EditBox
                      value={b.text}
                      onCancel={() => setEditing(null)}
                      onSave={(v) => {
                        setBullet(e.expId, i, (x) => ({ ...x, text: v, state: "confirmed", hasFact: /\d/.test(v) }));
                        setEditing(null);
                        if (v !== b.text) onSaveAsk({ expId: e.expId, text: v });
                      }}
                    />
                  ) : (
                    <>
                      {b.text}
                      {!readOnly && (
                        <Controls
                          state={b.state}
                          canCycle={b.alternatives.some((a) => !e.bullets.some((x) => x.text === a))}
                          onOk={() => setBullet(e.expId, i, (x) => ({ ...x, state: x.state === "confirmed" ? "proposed" : "confirmed" }))}
                          onEdit={() => setEditing(key)}
                          onCycle={() => setBullet(e.expId, i, cycle(e.bullets.map((x) => x.text)))}
                          extra={
                            <>
                              {ai && (
                                <button
                                  type="button"
                                  title="Șlefuiește formularea (AI, trimite doar acest rând)"
                                  className="min-h-8 cursor-pointer border-0 bg-transparent px-1.5 font-mono text-xs text-[#5b5e66] hover:text-[#15171c]"
                                  onClick={async () => {
                                    setPolish({ key, text: null, loading: true });
                                    const out = await polishAction(b.text);
                                    setPolish({ key, text: out, loading: false });
                                  }}
                                >
                                  AI
                                </button>
                              )}
                              <button type="button" title="Scoate rândul" className="min-h-8 cursor-pointer border-0 bg-transparent px-1.5 font-mono text-sm text-[#5b5e66] hover:text-[#15171c]" onClick={() => setBullet(e.expId, i, () => null)}>
                                ×
                              </button>
                            </>
                          }
                        />
                      )}
                      {polish?.key === key && (
                        <span className="no-print mt-1 flex flex-col gap-1 border-l-2 border-[#15171c] pl-3 text-sm">
                          {polish.loading ? (
                            <span className="text-[#5b5e66]">Caut o formulare mai bună…</span>
                          ) : polish.text ? (
                            <>
                              <span className="text-[#5b5e66] line-through">{b.text}</span>
                              <span className="text-[#15171c]">{polish.text}</span>
                              <span className="flex gap-2">
                                <button
                                  type="button"
                                  className="cursor-pointer border-0 bg-[#15171c] px-3 py-1 font-mono text-xs uppercase text-white"
                                  onClick={() => {
                                    const v = polish.text!;
                                    setBullet(e.expId, i, (x) => ({ ...x, text: v, alternatives: [...x.alternatives, x.text], altReqIds: [...(x.altReqIds ?? x.alternatives.map(() => [])), x.reqIds], state: "confirmed" }));
                                    setPolish(null);
                                  }}
                                >
                                  Accept
                                </button>
                                <button type="button" className="cursor-pointer border border-[#d3d8e0] bg-transparent px-3 py-1 font-mono text-xs uppercase text-[#33363d]" onClick={() => setPolish(null)}>
                                  Respinge
                                </button>
                              </span>
                            </>
                          ) : (
                            <span className="text-[#5b5e66]">
                              Nimic mai bun de propus.{" "}
                              <button type="button" className="cursor-pointer border-0 bg-transparent p-0 underline" onClick={() => setPolish(null)}>
                                OK
                              </button>
                            </span>
                          )}
                        </span>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {earlier.length > 0 && (
        <p className="m-0 text-sm text-[#5b5e66]">
          {cv.lang === "ro" ? "Anterior: " : "Earlier: "}
          {earlier.map((e) => `${e.title}${e.org ? `, ${e.org}` : ""} (${e.period})`).join("; ")}
        </p>
      )}

      {cv.education.length > 0 && (
        <>
          <h3 className={section}>{t.education}</h3>
          {cv.education.map((e, i) => (
            <p key={i} className="m-0">
              <strong className="text-[#15171c]">{e.title}</strong>
              {e.org && ` · ${e.org}`} <span className="text-sm text-[#5b5e66]">{e.period}</span>
            </p>
          ))}
        </>
      )}
      {cv.skills.length > 0 && (
        <>
          <h3 className={section}>{t.skills}</h3>
          <p className="m-0">{cv.skills.join(" · ")}</p>
        </>
      )}
      {cv.languages.length > 0 && (
        <>
          <h3 className={section}>{t.languages}</h3>
          <p className="m-0">{cv.languages.join(" · ")}</p>
        </>
      )}
      {cv.certificates.length > 0 && (
        <>
          <h3 className={section}>{t.certificates}</h3>
          <p className="m-0">{cv.certificates.join(" · ")}</p>
        </>
      )}
      {cv.recognitions.length > 0 && (
        <>
          <h3 className={section}>{t.recognitions}</h3>
          <p className="m-0">{cv.recognitions.join(" · ")}</p>
        </>
      )}
    </div>
  );
}

function LetterView({ letter, name, setName, readOnly, setPara }: { letter: Letter; name: string; setName: (s: string) => void; readOnly: boolean; setPara: (i: number, f: (p: LetterParagraph) => LetterParagraph) => void }) {
  const [editing, setEditing] = useState<number | null>(null);
  return (
    <div className="flex flex-col gap-4 text-[15px] leading-relaxed text-[#33363d]">
      <p className="m-0">{letter.salutation}</p>
      {letter.paragraphs.map((p, i) =>
        editing === i ? (
          <EditBox key={p.id} value={p.text} onCancel={() => setEditing(null)} onSave={(v) => (setPara(i, (x) => ({ ...x, text: v, state: "confirmed" })), setEditing(null))} />
        ) : (
          <p key={p.id} className={`group m-0 ${p.state === "proposed" && !readOnly ? "text-[#5b5e66]" : ""}`}>
            {p.text}
            {!readOnly && (
              <Controls
                state={p.state}
                canCycle={p.alternatives.length > 0}
                onOk={() => setPara(i, (x) => ({ ...x, state: x.state === "confirmed" ? "proposed" : "confirmed" }))}
                onEdit={() => setEditing(i)}
                onCycle={() => setPara(i, (x) => ({ ...x, text: x.alternatives[0], alternatives: [...x.alternatives.slice(1), x.text], variant: (x.variant + 1) % (x.alternatives.length + 1), state: "proposed" }))}
              />
            )}
          </p>
        ),
      )}
      <p className="m-0">
        {letter.signoff}
        <br />
        {readOnly ? (
          name
        ) : (
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Numele tău" aria-label="Numele tău" className="border-0 border-b border-dashed border-[#d3d8e0] bg-transparent p-0 text-[#15171c] outline-none placeholder:text-[#9a9ca3] focus:border-[#15171c]" />
        )}
      </p>
    </div>
  );
}

const SENT = new Set(["applied", "replied", "interview", "offer", "closed"]);

/** The no-Gmail send flow: open the email app with the letter, or say it went out another way. */
function SendPanel({ jobId, status, subject, body, lang }: { jobId: number; status: string | null; subject: string; body: string; lang: "ro" | "en" }) {
  const [done, setDone] = useState(!!status && SENT.has(status));
  const [form, setForm] = useState(false);
  const [channel, setChannel] = useState<"email-manual" | "other">("email-manual");
  const [email, setEmail] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const attach = lang === "ro" ? "\n\n(Am atașat CV-ul în PDF.)" : "\n\n(My CV is attached as a PDF.)";
  const mailto = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + attach)}`;
  const send = async (ch: "email-manual" | "site" | "other") => {
    setErr(null);
    if (await appliedAction(jobId, ch, ch === "site" ? "" : email.trim())) setDone(true);
    else setErr("Emailul de contact nu pare valid.");
  };
  if (done)
    return (
      <p className="no-print m-0 text-sm text-body">
        Aplicat ✓{" "}
        <Link href="/pipeline" className="text-body">
          Urmărește-o în aplicări
        </Link>
      </p>
    );
  return (
    <section aria-label="Trimite" className="no-print flex flex-col gap-3 bg-[#1a1918] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <a href={mailto} className="btn no-underline">
          Deschide în aplicația de email
        </a>
        <button type="button" className="btn-primary" onClick={() => setForm((f) => !f)}>
          L-am trimis
        </button>
        <button type="button" className="btn" onClick={() => send("site")}>
          Am aplicat pe site
        </button>
      </div>
      <p className="m-0 font-mono text-[11px] text-muted">Linkul de email nu poate atașa fișiere: atașează PDF-ul exportat (Export PDF).</p>
      {form && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="label">
            Pe unde
            <select value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)} className="border border-line bg-[#121211] p-2 font-mono text-xs text-ink normal-case">
              <option value="email-manual">Email</option>
              <option value="other">Altfel</option>
            </select>
          </label>
          <label className="label">
            Email de contact (opțional)
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="hr@firma.ro" className="border border-line bg-transparent p-2 font-mono text-xs text-ink normal-case" />
          </label>
          <button type="button" className="btn-primary" onClick={() => send(channel)}>
            Mută la Aplicat
          </button>
        </div>
      )}
      {err && (
        <p role="alert" data-send-error className="m-0 text-sm text-body">
          {err}
        </p>
      )}
    </section>
  );
}
