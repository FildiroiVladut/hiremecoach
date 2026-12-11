"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CvDraft } from "@/lib/tailor/cv";
import { coverageOf, coverCount, type CoverCount } from "@/lib/tailor/coverage";
import type { Letter, LetterParagraph } from "@/lib/tailor/letter";
import { STUDENT_LABELS, STUDENT_STATUS, type StudentStatus } from "@/lib/quiz/about";
import type { TailorView } from "@/lib/tailor/store";
import { appliedAction, lockAction, saveLineAction, studentAction } from "./actions";
import { CvEditor, EditBox } from "./CvEditor";
import { fmtDate } from "@/lib/dates";

/**
 * The tailor screen: a first CV and letter for one job. Everything is the
 * person's to fix by hand (see CvEditor); edits stay in this browser, per
 * job, until "Salvează versiunea" saves a version. Ctrl+Z undoes.
 */

type Tab = "cv" | "letter";
type Doc = { cv: CvDraft; letter: Letter };
const NAME_KEY = "hmc:name";
const noop = () => () => {};
const draftKey = (jobId: number) => `hmc.tailor.${jobId}`;
/** Which suggestion the stored edits were made on: a new profile or ad starts fresh. */
const sigOf = (cv: CvDraft) => [cv.lang, cv.headlines.join("|"), cv.experiences.map((e) => e.expId).join(","), cv.skills.join(",")].join("#");

const countWords = (l: Letter) =>
  [l.salutation, ...l.paragraphs.map((p) => p.text), l.signoff, l.name].join(" ").split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
const letterText = (l: Letter) => [l.salutation, "", ...l.paragraphs.flatMap((p) => [p.text, ""]), l.signoff, l.name].join("\n").trim();
const safe = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "");

/** Rendered after hydration: the stored edits live in localStorage, which the server can't see. */
export function TailorScreen(props: { view: TailorView; ai: boolean }) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return mounted ? <Screen {...props} /> : <p className="label">Pregătesc CV-ul…</p>;
}

function restore(view: TailorView): { doc: Doc; restored: boolean } {
  if (view.locked) return { doc: { cv: view.locked.cv, letter: view.locked.letter }, restored: false };
  try {
    const raw = localStorage.getItem(draftKey(view.job.id));
    const saved = raw ? (JSON.parse(raw) as { sig: string; doc: Doc }) : null;
    if (saved && saved.sig === sigOf(view.draft.cv)) return { doc: saved.doc, restored: true };
  } catch {
    // A broken entry is dropped below.
  }
  return { doc: view.draft, restored: false };
}

function Screen({ view, ai }: { view: TailorView; ai: boolean }) {
  const [init] = useState(() => restore(view));
  const [doc, setDoc] = useState<Doc>(init.doc);
  const { cv, letter } = doc;
  const past = useRef<Doc[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [locked, setLocked] = useState(view.locked ? { version: view.locked.version, at: view.locked.lockedAt } : null);
  const [editingVersion, setEditingVersion] = useState(!view.locked);
  const [tab, setTab] = useState<Tab>("cv");
  const stored = useSyncExternalStore(noop, () => localStorage.getItem(NAME_KEY) ?? "", () => "");
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? (init.doc.letter.name || stored);
  const setName = (v: string) => {
    setTyped(v);
    localStorage.setItem(NAME_KEY, v);
  };
  const [ask, setAsk] = useState<{ expId: string; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(init.restored ? "Am reluat editările tale de data trecută pentru acest job." : null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [gate, setGate] = useState<StudentStatus | "skip" | null>(view.student?.status ?? null);
  const readOnly = !editingVersion;

  // ---- one change = one undo step; the doc is kept per job in this browser ----
  const commit = (next: Doc) => {
    if (next.cv === doc.cv && next.letter === doc.letter) return;
    past.current.push(doc);
    if (past.current.length > 100) past.current.shift();
    setCanUndo(true);
    setDoc(next);
    localStorage.setItem(draftKey(view.job.id), JSON.stringify({ sig: sigOf(view.draft.cv), doc: next }));
  };
  const editCv = (f: (c: CvDraft) => CvDraft) => commit({ cv: f(doc.cv), letter: doc.letter });
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    setDoc(prev);
    setCanUndo(past.current.length > 0);
    localStorage.setItem(draftKey(view.job.id), JSON.stringify({ sig: sigOf(view.draft.cv), doc: prev }));
  };
  const undoRef = useRef(undo);
  useEffect(() => {
    undoRef.current = undo;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, [contenteditable=true]")) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undoRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- coverage: covered once the page has evidence, proposed or confirmed, so it agrees with the score (B9) ----
  const coverage = useMemo(() => coverageOf(cv), [cv]);
  const count = coverCount(coverage);

  const setPara = (i: number, f: (p: LetterParagraph) => LetterParagraph) => {
    const paragraphs = letter.paragraphs.map((p, k) => (k === i ? f(p) : p));
    commit({ cv, letter: { ...letter, paragraphs, words: countWords({ ...letter, paragraphs }) } });
  };

  const goTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(id);
    window.setTimeout(() => setFlash(null), 1600);
  };
  const openReq = (reqId: string) => {
    setTab("cv");
    const c = coverage.find((x) => x.reqId === reqId);
    if (c?.expId) return goTo(`exp-${c.expId}`);
    // A line cycled away or taken out that proves it: put it back in its experience.
    const item = cv.pool.find((p) => p.reqIds.includes(reqId)) ?? cv.proposals.filter((p) => p.reqId === reqId).map((p) => ({ kind: "bullet" as const, ...p }))[0];
    for (const e of cv.experiences)
      for (const [i, b] of e.bullets.entries()) {
        const k = b.altReqIds?.findIndex((r) => r.includes(reqId)) ?? -1;
        if (k >= 0 && !e.bullets.some((x) => x.text === b.alternatives[k])) {
          setNote(null);
          editCv((d) => ({
            ...d,
            experiences: d.experiences.map((x) => {
              if (x.expId !== e.expId) return x;
              const alts = b.alternatives.map((text, j) => ({ text, reqIds: b.altReqIds?.[j] ?? [] }));
              const rest = [...alts.slice(0, k), ...alts.slice(k + 1), { text: b.text, reqIds: b.reqIds }];
              const nb = { ...b, text: alts[k].text, reqIds: alts[k].reqIds, hasFact: /\d/.test(alts[k].text), alternatives: rest.map((r) => r.text), altReqIds: rest.map((r) => r.reqIds), state: "proposed" as const };
              return { ...x, mode: "full", collapsed: false, bullets: x.bullets.map((y, j) => (j === i ? nb : y)) };
            }),
          }));
          return window.setTimeout(() => goTo(`exp-${e.expId}`), 50);
        }
      }
    if (!item) return setNote(`Nimic din profil nu dovedește încă „${c?.label}”. Dacă l-ai făcut, scrie-l la experiența potrivită.`);
    setNote(null);
    editCv((d) => ({
      ...d,
      pool: d.pool.filter((p) => !(p.expId === item.expId && p.text === item.text)),
      proposals: d.proposals.filter((x) => x.reqId !== reqId),
      experiences: d.experiences.map((e) => (e.expId !== item.expId ? e : { ...e, mode: "full", collapsed: false, bullets: [...e.bullets, { text: item.text, reqIds: item.reqIds, hasFact: item.hasFact, alternatives: [], state: "proposed" }] })),
    }));
    window.setTimeout(() => goTo(`exp-${item.expId}`), 50);
  };

  // "Salvează versiunea" (was "Lock it in"): a new saved version, or a visible error, never nothing (r4 E6).
  const lock = async () => {
    setBusy(true);
    setSaveError(false);
    try {
      const r = await lockAction(view.job.id, cv, { ...letter, name, words: countWords({ ...letter, name }) }, view.draft.cv);
      setLocked({ version: r.version, at: r.lockedAt });
      setEditingVersion(false);
      localStorage.removeItem(draftKey(view.job.id));
      past.current = [];
      setCanUndo(false);
    } catch {
      setSaveError(true);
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

  // ---- a student-only ad and no status in the profile: ask before tailoring ----
  if (view.student && gate === null && !view.locked) {
    return (
      <section className="flex max-w-2xl flex-col items-start gap-4 bg-[#1a1918] p-8" aria-labelledby="gate-title">
        <Link href="/jobs" className="label no-underline hover:text-ink">
          ← Joburi
        </Link>
        <h1 id="gate-title" className="display m-0 text-4xl">
          Jobul cere student
        </h1>
        <p className="m-0 text-body">
          „{view.job.title}” pare deschis doar studenților înmatriculați (anunțul spune „{view.student.why}”). Profilul tău nu spune încă dacă ești student.
        </p>
        <p className="label m-0">Ești student acum?</p>
        <div className="flex flex-wrap gap-2">
          {STUDENT_STATUS.map((s) => (
            <button
              key={s}
              type="button"
              className={s === "nu" ? "btn" : "btn-primary"}
              onClick={() => {
                setGate(s);
                void studentAction(s);
              }}
            >
              {STUDENT_LABELS[s]}
            </button>
          ))}
          <button type="button" className="btn text-muted" onClick={() => setGate("skip")}>
            Continuă oricum
          </button>
        </div>
        <p className="m-0 font-mono text-[11px] text-muted">Răspunsul se salvează în profil, la „Despre tine”.</p>
      </section>
    );
  }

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
          {!readOnly && (
            <button type="button" className="btn" disabled={!canUndo} onClick={undo} title="Ctrl+Z">
              ↶ Anulează
            </button>
          )}
          {readOnly ? (
            <button type="button" className="btn" onClick={() => setEditingVersion(true)}>
              Versiune nouă
            </button>
          ) : (
            <button type="button" className="btn-primary" disabled={busy} onClick={lock}>
              {busy ? "Salvez…" : "Salvează versiunea"}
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

      {saveError && (
        <p role="alert" className="no-print m-0 border-l-2 border-bone pl-3 text-sm text-ink">
          Nu am putut salva versiunea. Editările tale sunt păstrate aici; încearcă din nou.
        </p>
      )}
      {view.student && gate === "nu" && (
        <p className="no-print m-0 border-l-2 border-bone pl-3 text-sm text-body">
          Anunțul pare doar pentru studenți („{view.student.why}”), iar în profil ai spus că nu ești student. Merită întrebat înainte să aplici.
        </p>
      )}
      {!readOnly && cv.notes.length > 0 && (
        <p className="no-print m-0 border-l-2 border-bone pl-3 text-sm text-body" role="status">
          {cv.notes.join(" ")} Schimbă din comutatoare dacă vrei altfel.
        </p>
      )}
      {locked && readOnly && (
        <p className="no-print m-0 border-l-2 border-bone pl-3 text-sm text-body">
          Versiunea {locked.version}, salvată pe {fmtDate(locked.at, "dayMonth")}. Aplicarea e la „Adaptat”.{" "}
          <Link href="/pipeline" className="text-body">
            Vezi aplicările
          </Link>
        </p>
      )}
      {locked && readOnly && <SendPanel jobId={view.job.id} status={view.status} subject={`${cv.lang === "ro" ? "Aplicare" : "Application"}: ${view.job.title}`} body={letterText({ ...letter, name })} lang={cv.lang} />}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="flex min-w-0 flex-col gap-3">
          <div role="tablist" aria-label="Document" className="no-print flex gap-1">
            {(["cv", "letter"] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`btn ${tab === k ? "sel-line-framed bg-[rgb(235_232_225/0.1)] text-bone" : "text-muted"}`}>
                {k === "cv" ? "CV" : `Scrisoare · ${countWords({ ...letter, name })} cuvinte`}
              </button>
            ))}
          </div>
          {note && (
            <p className="no-print m-0 text-sm text-body" role="status">
              {note}
            </p>
          )}

          {(view.draft.cv.sourceLang || view.draft.cv.lang !== view.adLang) && (
            <div className="no-print flex flex-wrap items-center gap-2 text-sm text-body" data-cv-lang>
              <span>Experiențele tale sunt în {(view.draft.cv.sourceLang ?? view.draft.cv.lang) === "en" ? "engleză" : "română"}. CV în:</span>
              {(["ro", "en"] as const).map((l) => (
                <a
                  key={l}
                  href={`?lang=${l}`}
                  aria-current={view.draft.cv.lang === l ? "true" : undefined}
                  className={`px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] no-underline ${view.draft.cv.lang === l ? "bg-bone text-[#0a0a0a] sel-line" : "border border-line text-body"}`}
                >
                  {l === "ro" ? "Română" : "English"}
                </a>
              ))}
            </div>
          )}
          <article className="cv-sheet print-ats bg-white p-6 sm:p-10">
            {tab === "cv" ? (
              <CvEditor cv={cv} suggested={view.draft.cv} edit={editCv} readOnly={readOnly} name={name} setName={setName} flash={flash} ai={ai} onSaveAsk={setAsk} />
            ) : (
              <LetterView letter={letter} name={name} setName={setName} readOnly={readOnly} setPara={setPara} />
            )}
          </article>
        </section>

        {/* Under lg (390): a compact strip above the CV (counter + chips); a side panel from lg (B9). */}
        <aside className="no-print order-first lg:order-none lg:sticky lg:top-20 lg:self-start">
          <div className="flex flex-col gap-3 bg-[#1a1918] p-3 lg:gap-4 lg:p-5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="label m-0">Ce cer</p>
                <p className="m-0 font-mono text-sm text-body">{count.line}</p>
              </div>
              <Bars count={count} />
            </div>
            <ul className="relative -mx-3 my-0 flex list-none gap-1.5 overflow-x-auto px-3 pb-1 lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0 lg:pb-0">
              {coverage.map((c) => (
                <li key={c.reqId} className="shrink-0 lg:shrink">
                  <button
                    type="button"
                    onClick={() => openReq(c.reqId)}
                    className="flex w-full cursor-pointer items-start gap-2 whitespace-nowrap border border-line bg-transparent px-2 py-1 text-left text-sm text-body hover:text-ink lg:whitespace-normal lg:border-0 lg:p-1"
                    title={c.state === "open" ? "Caut o dovadă în profil" : "Du-mă la dovadă"}
                  >
                    <span aria-hidden="true" className={`w-4 font-mono ${c.state === "done" || c.state === "skills" ? "text-bone" : "text-muted"}`}>
                      {c.state === "done" || c.state === "skills" ? "✓" : c.state === "proposed" ? "○" : "·"}
                    </span>
                    <span className={c.state === "open" ? "text-muted" : ""}>
                      {c.label}
                      <span className="sr-only">{c.state === "done" ? ", acoperit" : c.state === "skills" ? ", în competențe" : c.state === "proposed" ? ", propus" : ", neacoperit"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="m-0 border-t border-line pt-2 font-mono text-xs text-muted lg:pt-3">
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

/** Ten bars: bone for confirmed, grey for proposed, dark for open. */
function Bars({ count }: { count: CoverCount }) {
  const of = (n: number) => (count.total ? Math.round((10 * n) / count.total) : 10);
  const sure = of(count.confirmed);
  const on = of(count.covered);
  const pct = count.total ? Math.round((100 * count.covered) / count.total) : 100;
  return (
    <div className="flex h-8 items-end gap-1" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Acoperire" aria-valuetext={count.line}>
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={`w-2 transition-colors duration-300 ${i < sure ? "bg-bone" : i < on ? "bg-[#8a8780]" : "bg-[#3a3835]"}`} style={{ height: `${40 + i * 6}%` }} />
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
