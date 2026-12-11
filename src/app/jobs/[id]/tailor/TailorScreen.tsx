"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CvDraft } from "@/lib/tailor/cv";
import { coverageOf, coverCount, liveScore, type CoverCount } from "@/lib/tailor/coverage";
import type { Letter, LetterParagraph } from "@/lib/tailor/letter";
import { LETTER_TONES, withTone, type LetterTone } from "@/lib/tailor/letterTone";
import { STUDENT_LABELS, STUDENT_STATUS, type StudentStatus } from "@/lib/quiz/about";
import type { TailorView } from "@/lib/tailor/store";
import { colorsOf, DEFAULT_STYLE, FONTS, LAYOUTS, parseStyle, PHOTO_SHAPES, PROFILES, SECTIONS, moveSection, toggleSection, type CvStyle, type SectionId } from "@/lib/tailor/style";
import { sameVersion, type VersionDoc } from "@/lib/tailor/version";
import type { ReqSuggestions, SuggestionItem, Tone } from "@/lib/tailor/suggest";
import { sameLine } from "@/lib/tailor/lineKey";
import { adPage, bodyOf, channelOf, mailtoOf, pdfName, subjectOf, validEmail } from "@/lib/tailor/apply";
import { CvPaper } from "@/components/CvSheet";
import { appliedAction, lockAction, saveLineAction, studentAction } from "./actions";
import { CvEditor, EditBox, ProfileDrawer, type Contact } from "./CvEditor";
import { PhotoCrop } from "./PhotoCrop";

/**
 * The CV Atelier (r4 F3): the CV on a real A4 paper on the left, edited in
 * place; on the right "Ce cer ei", "Aspect" (colour profile, font, layout,
 * photo, density, size) and "Secțiuni". Edits stay in this browser, per job;
 * "Salvează versiunea" stores an unchangeable copy (V1, V2…), and "Aplică"
 * always sends the newest one. Ctrl+Z undoes.
 */

type Tab = "cv" | "letter";
type Panel = "cer" | "aspect" | "sectiuni";
type Doc = { cv: CvDraft; letter: Letter };
const NAME_KEY = "hmc:name";
const CONTACT_KEY = "hmc:contact";
const PHOTO_KEY = "hmc:photo";
const draftKey = (jobId: number) => `hmc.tailor.${jobId}`;
/** Which suggestion the stored edits were made on: a new profile or ad starts fresh. */
const sigOf = (cv: CvDraft) => [cv.lang, cv.headlines.join("|"), cv.experiences.map((e) => e.expId).join(","), cv.skills.join(",")].join("#");
const noop = () => () => {};

const countWords = (l: Letter) =>
  [l.salutation, ...l.paragraphs.map((p) => p.text), l.signoff, l.name].join(" ").split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
const letterText = (l: Letter) => [l.salutation, "", ...l.paragraphs.flatMap((p) => [p.text, ""]), l.signoff, l.name].join("\n").trim();
const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

/** Rendered after hydration: the stored edits live in localStorage, which the server can't see. */
export function TailorScreen(props: { view: TailorView; ai: boolean }) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return mounted ? <Screen {...props} /> : <p className="label">Pregătesc CV-ul…</p>;
}

/** Where the page starts: this browser's edits made on the newest version (or on the suggestion), else that version, else the suggestion. */
function restore(view: TailorView) {
  const base = view.locked?.version ?? null;
  const saved = read<{ sig: string; base?: number | null; doc: Doc; style?: unknown } | null>(draftKey(view.job.id), null);
  const contact: Contact = read<Contact | null>(CONTACT_KEY, null) ?? view.locked?.cv.contact ?? { city: view.city ?? "", phone: "", email: "" };
  let photo: string | null = null;
  try {
    photo = localStorage.getItem(PHOTO_KEY) ?? view.locked?.photo ?? null;
  } catch {
    photo = view.locked?.photo ?? null;
  }
  if (saved && saved.sig === sigOf(view.draft.cv) && (saved.base ?? null) === base) {
    return { doc: saved.doc, style: parseStyle(saved.style), contact, photo, restored: true };
  }
  if (view.locked) return { doc: { cv: view.locked.cv, letter: view.locked.letter }, style: view.locked.style, contact, photo, restored: false };
  return { doc: view.draft, style: DEFAULT_STYLE, contact, photo, restored: false };
}

function Screen({ view, ai }: { view: TailorView; ai: boolean }) {
  const [init] = useState(() => restore(view));
  const [doc, setDoc] = useState<Doc>(init.doc);
  const { cv, letter } = doc;
  const [style, setStyleState] = useState<CvStyle>(init.style);
  const [contact, setContactState] = useState<Contact>(init.contact);
  const [photo, setPhotoState] = useState<string | null>(init.photo);
  const [name, setNameState] = useState(() => init.doc.letter.name || (localStorage.getItem(NAME_KEY) ?? ""));
  const past = useRef<Doc[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [tab, setTab] = useState<Tab>("cv");
  const [panel, setPanel] = useState<Panel>("cer");
  // The requirement picked under "Ce cer ei": its suggestions show under the list (F4).
  const [req, setReq] = useState<string | null>(null);
  const [pages, setPages] = useState(1);
  const [cropping, setCropping] = useState<File | null>(null);
  const [ask, setAsk] = useState<{ expId: string; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(init.restored ? "Am reluat editările tale de data trecută pentru acest job." : null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(!!view.status && SENT.has(view.status));
  const [flash, setFlash] = useState<string | null>(null);
  const [gate, setGate] = useState<StudentStatus | "skip" | null>(view.student?.status ?? null);

  // ---- what a version would hold now, and the last one saved ----
  const current: VersionDoc = useMemo(
    () => ({ cv: { ...cv, contact }, letter: { ...letter, name, words: countWords({ ...letter, name }) }, style, photo }),
    [cv, letter, name, contact, style, photo],
  );
  const [saved, setSaved] = useState<{ version: number; at: string; doc: VersionDoc | null } | null>(() =>
    view.locked ? { version: view.locked.version, at: view.locked.lockedAt, doc: { cv: { ...view.locked.cv, contact: init.contact }, letter: { ...view.locked.letter, name, words: countWords({ ...view.locked.letter, name }) }, style: view.locked.style, photo: init.photo } } : null,
  );
  const isSaved = sameVersion(saved?.doc ?? null, current);

  // ---- one change = one undo step; doc and look are kept per job in this browser ----
  useEffect(() => {
    localStorage.setItem(draftKey(view.job.id), JSON.stringify({ sig: sigOf(view.draft.cv), base: saved?.version ?? null, doc, style }));
  }, [doc, style, saved?.version, view.job.id, view.draft.cv]);
  const commit = (next: Doc) => {
    if (next.cv === doc.cv && next.letter === doc.letter) return;
    past.current.push(doc);
    if (past.current.length > 100) past.current.shift();
    setCanUndo(true);
    setDoc(next);
  };
  const editCv = (f: (c: CvDraft) => CvDraft) => commit({ cv: f(doc.cv), letter: doc.letter });
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    setDoc(prev);
    setCanUndo(past.current.length > 0);
  };
  const setStyle = (s: CvStyle) => setStyleState(s);
  const setName = (v: string) => {
    setNameState(v);
    localStorage.setItem(NAME_KEY, v);
  };
  const setContact = (c: Contact) => {
    setContactState(c);
    localStorage.setItem(CONTACT_KEY, JSON.stringify(c));
  };
  const setPhoto = (p: string | null) => {
    setPhotoState(p);
    try {
      if (p) localStorage.setItem(PHOTO_KEY, p);
      else localStorage.removeItem(PHOTO_KEY);
    } catch {
      // A full localStorage: the photo still shows and is saved with the next version.
    }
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
  const before = useMemo(() => coverCount(coverageOf(view.draft.cv)), [view.draft.cv]);
  const fit = liveScore(view.match.score, before, count);

  const setPara = (i: number, f: (p: LetterParagraph) => LetterParagraph) => {
    const paragraphs = letter.paragraphs.map((p, k) => (k === i ? f(p) : p));
    commit({ cv, letter: { ...letter, paragraphs, words: countWords({ ...letter, paragraphs }) } });
  };

  // F6: another tone; a letter saved before tones existed keeps its text as "Cald" and borrows the draft's other two.
  const pickTone = (t: LetterTone) => {
    const base: Letter = letter.tones ? letter : { ...letter, tone: "cald", tones: { ...view.draft.letter.tones, cald: letter.paragraphs } };
    const next = withTone(base, t);
    if (next !== base) commit({ cv, letter: next });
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

  // "Salvează versiunea": a new, unchangeable version, or a visible error, never nothing (r4 E6).
  const lock = async (): Promise<boolean> => {
    setBusy(true);
    setSaveError(false);
    try {
      const v = current;
      const r = await lockAction(view.job.id, v.cv, v.letter, view.draft.cv, v.style, v.photo);
      setSaved({ version: r.version, at: r.lockedAt, doc: v });
      past.current = [];
      setCanUndo(false);
      return true;
    } catch {
      setSaveError(true);
      return false;
    } finally {
      setBusy(false);
    }
  };
  // "Aplică" sends the newest version: unsaved edits become one first (F5 builds the rest on this).
  const apply = async () => {
    if (!isSaved && !(await lock())) return;
    setApplying(true);
  };
  const closeApply = useCallback(() => setApplying(false), []);
  const print = (kind: "CV" | "Scrisoare" = tab === "cv" ? "CV" : "Scrisoare") => {
    const before = document.title;
    document.title = pdfName(kind, name, view.job.title);
    window.addEventListener("afterprint", () => (document.title = before), { once: true });
    window.print();
  };
  // From the Aplică sheet: always the CV, whatever tab is open (the sheet itself never prints).
  const printCv = () => {
    if (tab !== "cv") setTab("cv");
    window.setTimeout(() => print("CV"), tab === "cv" ? 0 : 150);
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
        <h1 id="gate-title" className="display t-page m-0">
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

  const orgOf = (expId: string | null) => {
    const e = cv.experiences.find((x) => x.expId === expId);
    return e ? (e.org || e.title).split(/\s*,\s*/)[0] : "";
  };

  return (
    <div className="flex flex-col gap-6 print:block">
      <header className="no-print flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-b border-line pb-5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="caption m-0 !text-[10px]">
            <Link href="/jobs" className="text-muted no-underline hover:text-ink">
              ← Joburi
            </Link>
            {[view.job.company, view.job.location].filter(Boolean).map((x) => ` · ${x}`)}
            {view.job.url && (
              <>
                {" · "}
                <a href={view.job.url} target="_blank" rel="noopener noreferrer" className="text-muted">
                  anunțul ↗
                </a>
              </>
            )}
          </p>
          <h1 className="t-page m-0 truncate">{view.job.title}</h1>
        </div>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="flex flex-col" aria-live="polite">
            <span className="caption !text-[10px]">Potrivire</span>
            <span className="display t-num tabular-nums" aria-label={`Potrivire ${fit} din 100`}>
              {fit === view.match.score ? fit : `${view.match.score} → ${fit}`}
            </span>
          </div>
          <div role="tablist" aria-label="Document" className="flex gap-1">
            {(["cv", "letter"] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`btn ${tab === k ? "sel-line-framed text-bone" : "text-muted"}`}>
                {k === "cv" ? "CV" : "Scrisoare"}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            <button type="button" className="btn" disabled={!canUndo} onClick={undo} title="Anulează (Ctrl+Z)" aria-label="Anulează">
              ↶
            </button>
            <button type="button" className="btn" disabled={busy || isSaved} onClick={() => void lock()}>
              {busy ? "Salvez…" : isSaved && saved ? `✓ Versiune salvată · V${saved.version}` : "Salvează versiunea"}
            </button>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void apply()}>
              Aplică <span aria-hidden="true" className="arrow">→</span>
            </button>
          </div>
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
      {note && (
        <p className="no-print m-0 border-l-2 border-bone pl-3 text-sm text-body" role="status">
          {note}
        </p>
      )}
      {cv.notes.length > 0 && !isSaved && (
        <p className="no-print m-0 border-l-2 border-bone pl-3 text-sm text-body" role="status">
          {cv.notes.join(" ")}
        </p>
      )}
      {applied && !applying && (
        <p className="no-print m-0 text-sm text-body" role="status">
          Aplicat ✓{" "}
          <Link href="/pipeline" className="text-body">
            Urmărește-o în aplicări
          </Link>
        </p>
      )}
      {applying && saved && <ApplySheet view={view} version={saved.version} lang={cv.lang} name={name} letter={letterText({ ...letter, name })} onPrint={printCv} onClose={closeApply} onApplied={() => setApplied(true)} />}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_400px] print:block">
        <section className="flex min-w-0 flex-col gap-3 print:block">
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
          {tab === "letter" && <TonePicker letter={letter} fallback={view.draft.letter} onPick={pickTone} />}
          <div className="cv-stage border border-[#2c2c30] bg-[#0d0d0e] p-3 sm:p-8 lg:p-12">
            {tab === "cv" ? (
              <CvEditor
                cv={cv}
                suggested={view.draft.cv}
                edit={editCv}
                name={name}
                setName={setName}
                contact={contact}
                setContact={setContact}
                style={style}
                setStyle={setStyle}
                photo={photo}
                onPhotoFile={setCropping}
                onPages={setPages}
                flash={flash}
                ai={ai}
                onSaveAsk={setAsk}
              />
            ) : (
              <CvPaper
                style={{ ...style, layout: "coloana" }}
                side={null}
                main={<LetterView letter={letter} name={name} setName={setName} setPara={setPara} />}
              />
            )}
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => print()}>
              Descarcă PDF
            </button>
            {tab === "letter" && (
              <button type="button" className="btn" onClick={copy}>
                {copied ? "Copiat ✓" : "Copiază scrisoarea"}
              </button>
            )}
            <span className="self-center font-mono text-[11px] text-muted">{tab === "letter" ? `${countWords({ ...letter, name })} cuvinte` : pages > 1 ? `${pages} pagini` : "1 pagină"}</span>
          </div>
        </section>

        <aside className="no-print flex flex-col self-start border border-line bg-[#131314] lg:sticky lg:top-20">
          <div role="tablist" aria-label="Panou" className="grid grid-cols-3 border-b border-line">
            {(
              [
                ["cer", "Ce cer ei"],
                ["aspect", "Aspect"],
                ["sectiuni", "Secțiuni"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={panel === k}
                onClick={() => setPanel(k)}
                className={`min-h-12 cursor-pointer border-0 bg-transparent font-mono text-[10.5px] uppercase tracking-[0.16em] ${panel === k ? "sel-line text-bone" : "text-muted hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-5 p-5">
            {panel === "cer" && (
              <>
                <div className="flex items-end justify-between gap-3">
                  <p className="caption m-0 !text-[10px]">{count.line}</p>
                  <Bars count={count} />
                </div>
                <ul className="m-0 flex list-none flex-col p-0">
                  {coverage.map((c) => (
                    <li key={c.reqId} className="border-b border-line last:border-0">
                      <button
                        type="button"
                        aria-pressed={req === c.reqId}
                        onClick={() => {
                          setReq(c.reqId);
                          if (c.state !== "open") openReq(c.reqId);
                        }}
                        className={`flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-2 py-2.5 text-left text-sm text-body hover:text-ink ${req === c.reqId ? "sel-card text-ink" : ""}`}
                        title={c.state === "open" ? "Vezi ce putem propune din profil" : "Du-mă la dovadă"}
                      >
                        <span aria-hidden="true" className={`flex size-4 shrink-0 items-center justify-center border text-[10px] ${c.state === "done" || c.state === "skills" ? "border-bone bg-bone text-[#0a0a0a]" : c.state === "proposed" ? "border-bone/60 text-bone" : "border-line"}`}>
                          {c.state === "done" || c.state === "skills" ? "✓" : c.state === "proposed" ? "○" : ""}
                        </span>
                        <span className={`flex-1 ${c.state === "open" ? "text-muted" : "text-ink"}`}>
                          {c.label}
                          <span className="sr-only">{c.state === "done" ? ", acoperit" : c.state === "skills" ? ", în competențe" : c.state === "proposed" ? ", propus" : ", neacoperit"}</span>
                        </span>
                        <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">{c.state === "skills" ? "competențe" : orgOf(c.expId)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {(() => {
                  const c = coverage.find((x) => x.reqId === req && x.state === "open");
                  if (!c) return <p className="m-0 font-mono text-[11px] text-muted">○ = propus, ✓ = confirmat. Click pe o cerință neacoperită ca să vezi ce putem propune din profil.</p>;
                  const sug = view.draft.cv.suggestions?.find((x) => x.reqId === c.reqId);
                  const direct = cv.pool.some((p) => p.reqIds.includes(c.reqId)) || cv.proposals.some((p) => p.reqId === c.reqId);
                  return (
                    <Suggestions
                      key={c.reqId}
                      label={c.label}
                      sug={sug ?? { reqId: c.reqId, items: [], noNumber: false }}
                      orgOf={orgOf}
                      direct={direct}
                      onDirect={() => openReq(c.reqId)}
                      onAdd={(item, text, others) => {
                        editCv((d) => ({
                          ...d,
                          experiences: d.experiences.map((e) => {
                            if (e.expId !== item.expId) return e;
                            // Already a line on the page: reframe that line, don't repeat it.
                            const at = item.onPage ? e.bullets.findIndex((b) => sameLine(b.text, item.source)) : -1;
                            const line = { text, reqIds: [...new Set([...(at >= 0 ? e.bullets[at].reqIds : []), c.reqId])], hasFact: /\d/.test(text), alternatives: at >= 0 ? [e.bullets[at].text, ...others] : others, altReqIds: [...(at >= 0 ? [e.bullets[at].reqIds] : []), ...others.map(() => [c.reqId])], state: "confirmed" as const };
                            return { ...e, mode: "full", collapsed: false, bullets: at >= 0 ? e.bullets.map((b, i) => (i === at ? line : b)) : [...e.bullets, line] };
                          }),
                        }));
                        window.setTimeout(() => goTo(`exp-${item.expId}`), 50);
                      }}
                    />
                  );
                })()}
              </>
            )}
            {panel === "aspect" && <AspectPanel style={style} setStyle={setStyle} pages={pages} photo={photo} onPhotoFile={setCropping} onRemovePhoto={() => setPhoto(null)} />}
            {panel === "sectiuni" && (
              <>
                <SectionsPanel style={style} setStyle={setStyle} />
                <ProfileDrawer cv={cv} edit={editCv} />
              </>
            )}
          </div>
        </aside>
      </div>

      {cropping && (
        <PhotoCrop
          file={cropping}
          onCancel={() => setCropping(null)}
          onDone={(p) => {
            setPhoto(p);
            setCropping(null);
            if (style.photo === "fara") setStyle({ ...style, photo: "rotunda" });
          }}
        />
      )}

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

// Type-only import above: suggest.ts pulls the job matcher, which has no place in the browser bundle.
const TONES: readonly Tone[] = ["exact", "avantajos", "indraznet"];
const TONE_LABEL: Record<Tone, string> = { exact: "Exact", avantajos: "Avantajos", indraznet: "Îndrăzneț" };

/**
 * Under "Ce cer ei", for the requirement picked (F4): up to two of the person's
 * own sentences closest to it, in three tones. "+ Adaugă" puts the line in that
 * experience, confirmed, with the other tones behind ↻ on the paper.
 */
function Suggestions({
  label,
  sug,
  orgOf,
  direct,
  onDirect,
  onAdd,
}: {
  label: string;
  sug: ReqSuggestions;
  orgOf: (expId: string | null) => string;
  direct: boolean;
  onDirect: () => void;
  onAdd: (item: SuggestionItem, text: string, others: string[]) => void;
}) {
  const [tone, setTone] = useState<Tone>("avantajos");
  const [k, setK] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const item = sug.items[k % Math.max(sug.items.length, 1)];
  const from = [...new Set(sug.items.map((i) => orgOf(i.expId)).filter(Boolean))];
  return (
    <section aria-label={`Propuneri pentru ${label}`} className="flex flex-col gap-3 border-t border-line pt-4">
      <p className="caption m-0 !text-[10px]">
        {label}
        {from.length ? ` · din ${from.join(" și ")}` : ""}
      </p>
      {direct && (
        <button type="button" className="btn self-start !min-h-9 !text-[10px]" onClick={onDirect}>
          + Pune rândul din profil care îl dovedește
        </button>
      )}
      {item ? (
        <>
          <div role="radiogroup" aria-label="Ton" className="flex gap-1">
            {TONES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={tone === t} onClick={() => (setTone(t), setEditing(null))} className={`min-h-7 cursor-pointer border px-2 font-mono text-[9px] uppercase tracking-[0.14em] ${tone === t ? "sel-line border-bone text-bone" : "border-line bg-transparent text-muted hover:text-ink"}`}>
                {TONE_LABEL[t]}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-3 border border-line bg-[#0d0d0e] p-4">
            {editing !== null ? (
              <textarea value={editing} onChange={(e) => setEditing(e.target.value)} rows={4} aria-label="Rândul, cu cuvintele tale" className="field !text-[14px]" />
            ) : (
              <p className="m-0 text-[15px] leading-relaxed text-ink">{item.text[tone]}</p>
            )}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className="btn-primary !min-h-9 !px-3 !text-[10px]"
                disabled={editing !== null && !editing.trim()}
                onClick={() => {
                  const text = (editing ?? item.text[tone]).trim();
                  onAdd(item, text, TONES.filter((t) => t !== tone).map((t) => item.text[t]));
                  setEditing(null);
                }}
              >
                {item.onPage ? "↺ Reformulează la " : "+ Adaugă la "}
                {orgOf(item.expId) || "experiență"}
              </button>
              <button type="button" className="btn !min-h-9 !px-3" aria-label="Scrie altfel" onClick={() => setEditing(editing === null ? item.text[tone] : null)}>
                ✎
              </button>
              <button type="button" className="btn !min-h-9 !px-3 !text-[10px]" disabled={sug.items.length < 2} onClick={() => (setK((x) => x + 1), setEditing(null))}>
                ↻ Alta
              </button>
            </div>
          </div>
        </>
      ) : (
        !direct && <p className="m-0 text-sm text-body">Nimic din profil nu se apropie încă de „{label}”. Dacă l-ai făcut, scrie-l la experiența potrivită.</p>
      )}
      {sug.noNumber && <p className="m-0 text-[13px] text-body">Nu propunem o cifră: nu ai una în profil. Dacă o știi, scrie-o și o folosim.</p>}
      <p className="m-0 border-l border-line pl-3 text-[12px] text-muted">Înfrumusețăm, nu inventăm: nicio cifră, firmă sau diplomă care nu e în profilul tău.</p>
    </section>
  );
}

/** A labelled row of square options; the chosen one carries the selection line. */
function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="caption !text-[10px]">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            onClick={() => onChange(o.id)}
            className={`min-h-9 cursor-pointer border px-3 font-mono text-[10px] uppercase tracking-[0.14em] ${value === o.id ? "sel-line border-bone bg-bone text-[#0a0a0a]" : "border-line bg-transparent text-muted hover:text-ink"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Aspect": how the paper looks. Only the paper changes; the app keeps its colours. */
function AspectPanel({ style, setStyle, pages, photo, onPhotoFile, onRemovePhoto }: { style: CvStyle; setStyle: (s: CvStyle) => void; pages: number; photo: string | null; onPhotoFile: (f: File) => void; onRemovePhoto: () => void }) {
  const set = (p: Partial<CvStyle>) => setStyle({ ...style, ...p });
  const custom = style.custom ? colorsOf(style) : null;
  const swatch = (c: { acc: string; side: string; line: string }) => (
    <span aria-hidden="true" className="grid h-9 grid-cols-[30%_1fr] overflow-hidden">
      <span style={{ background: c.side }} />
      <span className="flex flex-col justify-center gap-1 bg-white px-2">
        <span className="h-1 w-3/4" style={{ background: c.acc }} />
        <span className="h-0.5 w-1/2" style={{ background: c.line }} />
      </span>
    </span>
  );
  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="caption !text-[10px]">Profil de culoare</span>
          <label className="caption cursor-pointer !text-[10px] hover:text-ink">
            + culoarea ta
            <input type="color" className="sr-only" value={style.custom ?? colorsOf(style).acc} onChange={(e) => set({ custom: e.target.value })} />
          </label>
        </div>
        <div role="radiogroup" aria-label="Profil de culoare" className="grid grid-cols-3 gap-1.5">
          {PROFILES.map((p) => {
            const on = !style.custom && style.profile === p.id;
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} onClick={() => set({ profile: p.id, custom: null })} className={`flex cursor-pointer flex-col gap-1.5 border border-line bg-transparent p-1.5 text-left text-[12px] text-body hover:text-ink ${on ? "sel-card text-ink" : ""}`}>
                {swatch(p)}
                {p.name}
              </button>
            );
          })}
          {custom && (
            <button type="button" role="radio" aria-checked className="sel-card flex cursor-pointer flex-col gap-1.5 border border-line bg-transparent p-1.5 text-left text-[12px] text-ink" onClick={() => undefined}>
              {swatch(custom)}
              Culoarea ta
            </button>
          )}
        </div>
      </div>
      <Segmented label="Font" options={FONTS} value={style.font} onChange={(font) => set({ font })} />
      <Segmented label="Așezare" options={LAYOUTS} value={style.layout} onChange={(layout) => set({ layout })} />
      <div className="flex flex-col gap-2">
        <Segmented label="Poza" options={PHOTO_SHAPES} value={style.photo} onChange={(p) => set({ photo: p })} />
        <div className="flex gap-3">
          <label className="caption cursor-pointer !text-[10px] underline hover:text-ink">
            {photo ? "Schimbă poza" : "Încarcă o poză"}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onPhotoFile(f);
                e.target.value = "";
              }}
            />
          </label>
          {photo && (
            <button type="button" className="caption cursor-pointer border-0 bg-transparent p-0 !text-[10px] underline hover:text-ink" onClick={onRemovePhoto}>
              Scoate poza
            </button>
          )}
        </div>
      </div>
      <label className="flex flex-col gap-2">
        <span className="flex justify-between">
          <span className="caption !text-[10px]">Densitate</span>
          <span className="text-[12px] text-body">{pages > 1 ? `${pages} pagini` : "încape pe 1 pagină"}</span>
        </span>
        <input type="range" min={0} max={1} step={0.05} value={style.density} onChange={(e) => set({ density: Number(e.target.value) })} className="w-full accent-[#ebe8e1]" />
      </label>
      <label className="flex flex-col gap-2">
        <span className="flex justify-between">
          <span className="caption !text-[10px]">Mărime text</span>
          <span className="text-[12px] text-body">{String(style.size).replace(".", ",")} pt</span>
        </span>
        <input type="range" min={8.5} max={10.5} step={0.25} value={style.size} onChange={(e) => set({ size: Number(e.target.value) })} className="w-full accent-[#ebe8e1]" />
      </label>
      <p className="m-0 border-t border-line pt-4 text-[13px] text-muted">Click pe orice text din CV ca să-l editezi direct. Trage secțiunile ca să le muți.</p>
    </>
  );
}

/** "Secțiuni": order by drag, and each one on the CV or hidden. */
function SectionsPanel({ style, setStyle }: { style: CvStyle; setStyle: (s: CvStyle) => void }) {
  const [drag, setDrag] = useState<SectionId | null>(null);
  const label = (id: SectionId) => SECTIONS.find((s) => s.id === id)!.label;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Secțiunile CV-ului">
      {style.sections.map((s, i) => (
        <li
          key={s.id}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", s.id);
            setDrag(s.id);
          }}
          onDragEnd={() => setDrag(null)}
          onDragOver={(e) => drag && e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (drag) setStyle(moveSection(style, drag, s.id));
            setDrag(null);
          }}
          className={`flex items-center gap-3 border border-line px-2 py-1.5 ${drag === s.id ? "opacity-40" : ""}`}
        >
          <span aria-hidden="true" className="cursor-grab select-none text-muted">
            ⠿
          </span>
          <span className={`flex-1 text-sm ${s.on ? "text-ink" : "text-muted line-through"}`}>{label(s.id)}</span>
          <span className="flex gap-0.5">
            <button type="button" className="min-h-7 cursor-pointer border-0 bg-transparent px-1 text-muted hover:text-ink disabled:opacity-30" disabled={i === 0} onClick={() => setStyle(moveSection(style, s.id, style.sections[i - 1].id))} aria-label={`Mută ${label(s.id)} mai sus`}>
              ↑
            </button>
            <button type="button" className="min-h-7 cursor-pointer border-0 bg-transparent px-1 text-muted hover:text-ink disabled:opacity-30" disabled={i === style.sections.length - 1} onClick={() => setStyle(moveSection(style, s.id, style.sections[i + 1].id))} aria-label={`Mută ${label(s.id)} mai jos`}>
              ↓
            </button>
          </span>
          <button
            type="button"
            aria-pressed={s.on}
            onClick={() => setStyle(toggleSection(style, s.id))}
            className={`min-h-7 cursor-pointer border px-2 font-mono text-[9px] uppercase tracking-[0.14em] ${s.on ? "border-bone bg-bone text-[#0a0a0a]" : "border-line bg-transparent text-muted"}`}
          >
            {s.on ? "Pe CV" : "Ascuns"}
          </button>
        </li>
      ))}
    </ul>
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

function LetterView({ letter, name, setName, setPara }: { letter: Letter; name: string; setName: (s: string) => void; setPara: (i: number, f: (p: LetterParagraph) => LetterParagraph) => void }) {
  const [editing, setEditing] = useState<number | null>(null);
  return (
    <div className="flex flex-col gap-[1em] text-[#33363d]">
      <h2 className="cv-name m-0 !text-[2.4em]">{name || "Numele tău"}</h2>
      <p className="m-0 mt-[1em]">{letter.salutation}</p>
      {letter.paragraphs.map((p, i) =>
        editing === i ? (
          <EditBox key={p.id} value={p.text} onCancel={() => setEditing(null)} onSave={(v) => (setPara(i, (x) => ({ ...x, text: v, state: "confirmed" })), setEditing(null))} />
        ) : (
          <p key={p.id} className={`group m-0 whitespace-pre-line ${p.state === "proposed" ? "text-[#5b5e66]" : ""}`}>
            {p.text}
            <Controls
              state={p.state}
              canCycle={p.alternatives.length > 0}
              onOk={() => setPara(i, (x) => ({ ...x, state: x.state === "confirmed" ? "proposed" : "confirmed" }))}
              onEdit={() => setEditing(i)}
              onCycle={() => setPara(i, (x) => ({ ...x, text: x.alternatives[0], alternatives: [...x.alternatives.slice(1), x.text], variant: (x.variant + 1) % (x.alternatives.length + 1), state: "proposed" }))}
            />
          </p>
        ),
      )}
      <p className="m-0">
        {letter.signoff}
        <br />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Numele tău" aria-label="Numele tău" className="border-0 border-b border-dashed border-[#d3d8e0] bg-transparent p-0 text-[#15171c] outline-none placeholder:text-[#9a9ca3] focus:border-[#15171c] print:border-0" />
      </p>
    </div>
  );
}

const TONE_CARDS: Record<LetterTone, { name: string; hint: string }> = {
  direct: { name: "Direct", hint: "Scurt, pentru recrutori grăbiți: ce cer ei → ce ai făcut." },
  cald: { name: "Cald", hint: "Personal: povestea ta, cu două rezultate." },
  cifre: { name: "Cu cifre", hint: "Pentru firme mari: rezultatele tale, rând cu rând." },
};

/** F6: the three tones as cards; the chosen one carries the accent. The text under them stays editable. */
function TonePicker({ letter, fallback, onPick }: { letter: Letter; fallback: Letter; onPick: (t: LetterTone) => void }) {
  const tone = letter.tone ?? "cald";
  const tones = letter.tones ?? fallback.tones ?? {};
  return (
    <div role="radiogroup" aria-label="Tonul scrisorii" className="no-print grid grid-cols-1 gap-2 sm:grid-cols-3">
      {LETTER_TONES.map((t) => {
        const ps = t === tone ? letter.paragraphs : tones[t];
        const off = !ps;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={t === tone}
            disabled={off}
            onClick={() => onPick(t)}
            className={`flex cursor-pointer flex-col gap-1.5 border p-3 text-left disabled:cursor-not-allowed disabled:opacity-50 ${t === tone ? "sel-card border-transparent bg-[#161617]" : "border-[#2c2c30] bg-[#111112] hover:border-line"}`}
          >
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink">{TONE_CARDS[t].name}</span>
            <span className="text-[12px] leading-snug text-muted">{off ? "Nu ai cifre în CV: scrie una la o experiență și apare aici." : TONE_CARDS[t].hint}</span>
            {ps && <span className="line-clamp-2 text-[12px] leading-snug text-body">{ps[0]?.text}</span>}
          </button>
        );
      })}
    </div>
  );
}

const SENT = new Set(["applied", "replied", "interview", "offer", "closed"]);

/**
 * "Aplică" (F5): one sheet, three steps, one confirmation. 1 · the PDF of the
 * saved version; 2 · the email (To from the ad, Subject, the letter), opened in
 * the person's own email app or copied, or the ad's page when it has no address;
 * 3 · "Am aplicat" moves the card to Aplicat with this version and schedules the
 * follow-up. Nothing is sent from here: Gmail sending arrives with chapter G.
 */
function ApplySheet({
  view,
  version,
  lang,
  name,
  letter,
  onPrint,
  onClose,
  onApplied,
}: {
  view: TailorView;
  version: number;
  lang: "ro" | "en";
  name: string;
  letter: string;
  onPrint: () => void;
  onClose: () => void;
  onApplied: () => void;
}) {
  const [to, setTo] = useState(view.job.applyEmail ?? "");
  const [subject, setSubject] = useState(subjectOf(lang, view.job.title, name));
  const [body, setBody] = useState(bodyOf(lang, letter));
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const page = adPage(view.job.url);
  const badTo = !!to.trim() && !validEmail(to);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const confirm = async () => {
    setErr(null);
    setBusy(true);
    const ok = await appliedAction(view.job.id, channelOf(to, view.job.url), validEmail(to) ? to.trim() : "").catch(() => false);
    setBusy(false);
    if (!ok) return setErr("Nu am putut muta jobul la Aplicat. Încearcă din nou.");
    setDone(true);
    onApplied();
  };
  const step = (n: string, label: string) => (
    <p className="caption m-0 flex items-center gap-2 !text-[10px]">
      <span className="font-mono text-muted">{n}</span>
      {label}
    </p>
  );
  return (
    <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/70 lg:items-stretch lg:justify-end" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section role="dialog" aria-modal="true" aria-labelledby="aplica-title" data-apply-sheet className="flex max-h-[92vh] w-full flex-col gap-5 overflow-y-auto border-t border-line bg-[#141414] p-5 sm:p-6 lg:max-h-none lg:w-[520px] lg:border-l lg:border-t-0">
        <header className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <p className="caption m-0 !text-[10px]">Aplică · versiunea {version}</p>
            <h2 id="aplica-title" className="display m-0 text-[22px] leading-tight text-ink">
              {view.job.title}
              {view.job.company ? <span className="text-muted"> · {view.job.company}</span> : null}
            </h2>
          </div>
          <button type="button" className="btn !min-h-9 !px-3" aria-label="Închide" onClick={onClose}>
            ✕
          </button>
        </header>

        {done ? (
          <div className="flex flex-col gap-3" role="status">
            <p className="display m-0 text-[22px] text-ink">Aplicat ✓</p>
            <p className="m-0 text-sm text-body">
              Jobul e în Aplicat, cu versiunea {version} a CV-ului. Peste 7 zile îți amintim să revii cu un mesaj, dacă nu răspund.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/pipeline" className="btn-primary no-underline">
                Vezi în aplicări →
              </Link>
              <button type="button" className="btn" onClick={onClose}>
                Înapoi la CV
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              {step("01", "CV-ul în PDF")}
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 max-w-full break-all border border-line px-3 py-2 font-mono text-[11px] text-ink">
                  <span className="text-muted">PDF · </span>
                  {pdfName("CV", name, view.job.title)}.pdf
                </span>
                <button type="button" className="btn !min-h-9 !text-[10px]" onClick={onPrint}>
                  Descarcă PDF
                </button>
              </div>
              <p className="m-0 font-mono text-[11px] text-muted">În fereastra de tipărire alege „Salvează ca PDF”.</p>
            </div>

            <div className="flex flex-col gap-3">
              {step("02", "Emailul")}
              <label className="label">
                Către
                <input ref={first} type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder={page ? "Anunțul nu dă o adresă: aplici pe pagina lui" : "Anunțul nu dă o adresă: scrie-o dacă o știi"} className="field !text-[14px] normal-case" aria-invalid={badTo} />
              </label>
              {badTo && <p className="m-0 text-[12px] text-body">Adresa nu pare validă.</p>}
              <label className="label">
                Subiect
                <input value={subject} onChange={(e) => setSubject(e.target.value)} className="field !text-[14px] normal-case" />
              </label>
              <label className="label">
                Mesajul (scrisoarea)
                <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={9} className="field !text-[14px] normal-case leading-relaxed" />
              </label>
              <div className="flex flex-wrap gap-2">
                {!validEmail(to) && page ? (
                  <a href={page} target="_blank" rel="noreferrer" className="btn no-underline">
                    Deschide pagina anunțului ↗
                  </a>
                ) : (
                  <a href={mailtoOf(to, subject, body)} className="btn no-underline">
                    Deschide emailul
                  </a>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    await navigator.clipboard.writeText(`${subject}\n\n${body}`).catch(() => undefined);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? "Copiat ✓" : "Copiază textul"}
                </button>
              </div>
              <p className="m-0 border-l border-line pl-3 text-[12px] text-muted">Emailul se deschide fără atașament: adaugă tu PDF-ul descărcat la pasul 01.</p>
            </div>

            <div className="flex flex-col gap-2 border-t border-line pt-4">
              {step("03", "Confirmă")}
              <button type="button" className="btn-primary self-start" disabled={busy} onClick={confirm}>
                {busy ? "Se mută…" : "Am aplicat"}
              </button>
              <p className="m-0 font-mono text-[11px] text-muted">Apasă după ce l-ai trimis. Mutăm jobul în Aplicat și îți amintim de follow-up.</p>
              {err && (
                <p role="alert" className="m-0 text-sm text-body">
                  {err}
                </p>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
