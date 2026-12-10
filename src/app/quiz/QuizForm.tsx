"use client";

import { useEffect, useState, useTransition } from "react";
import { submitQuiz } from "@/app/actions";
import { Pills, Rating } from "@/components/controls";
import { CvImportBox } from "./CvImportBox";
import { DomainDial } from "@/components/DomainDial";
import { DOMAINS } from "@/lib/quiz/domains";
import { EXPERIENCE_KINDS, type ExperienceKind } from "@/lib/quiz/schema";
import {
  emptyDraft,
  emptyExperience,
  exampleDraft,
  stepError,
  STEPS,
  STORAGE_KEY,
  toAnswers,
  type Draft,
  type DraftExperience,
} from "./draft";


const KIND_LABELS: Record<ExperienceKind, string> = {
  job: "Job",
  freelance: "Freelance",
  proiect: "Proiect personal",
  voluntariat: "Voluntariat",
  curs: "Curs",
  altceva: "Altceva",
};

const MAX_PDF_BYTES = 4 * 1024 * 1024;

/** Reads the autosaved draft (the PDF is never saved: too big). Browser only. */
export function loadDraft(): Draft | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const d = JSON.parse(saved) as Draft;
    return { ...emptyDraft(), ...d, cv: { ...d.cv, pdfBase64: null, pdfName: null } };
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

export function QuizForm({ initial }: { initial: Draft | null }) {
  const [draft, setDraft] = useState<Draft>(() => initial ?? emptyDraft());
  const [step, setStep] = useState(0);
  const [openExp, setOpenExp] = useState(() => (initial ?? emptyDraft()).experiences[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Autosave every change.
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...draft, cv: { ...draft.cv, pdfBase64: null, pdfName: null } }));
  }, [draft]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setExp = (id: string, patch: Partial<DraftExperience>) =>
    // Any edit counts as having checked an experience read from the CV.
    set("experiences", draft.experiences.map((e) => (e.id === id ? { ...e, ...patch, fromCv: false } : e)));

  function goTo(next: number) {
    // Moving forward checks every step on the way; going back is always allowed.
    for (let s = step; s < next; s++) {
      const problem = stepError(STEPS[s].key, draft);
      if (problem) {
        setStep(s);
        setError(problem);
        return;
      }
    }
    setError(null);
    setStep(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function addExperience() {
    const n = Math.max(0, ...draft.experiences.map((e) => Number(e.id.slice(1)) || 0)) + 1;
    const exp = emptyExperience(`e${n}`);
    set("experiences", [...draft.experiences, exp]);
    setOpenExp(exp.id);
  }

  async function pickPdf(file: File | undefined) {
    if (!file) return;
    if (file.type !== "application/pdf") return setError("Încarcă un fișier PDF.");
    if (file.size > MAX_PDF_BYTES) return setError("PDF-ul trebuie să aibă sub 4 MB.");
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
    setError(null);
    set("cv", { ...draft.cv, pdfName: file.name, pdfBase64: dataUrl.split(",")[1] ?? null });
  }

  function submit() {
    for (let s = 0; s < STEPS.length; s++) {
      const problem = stepError(STEPS[s].key, draft);
      if (problem) {
        setStep(s);
        return setError(problem);
      }
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await submitQuiz(toAnswers(draft));
        if (result?.error) setError(result.error);
      } catch {
        // A crash on the server must not leave the "Analizăm…" overlay up forever.
        setError("Ceva n-a mers pe server. Răspunsurile tale sunt salvate; încearcă din nou.");
      }
    });
  }

  const isLast = step === STEPS.length - 1;

  return (
    <div className="mx-auto flex max-w-[1120px] flex-wrap items-start gap-10 px-6 py-10">
      <nav aria-label="Pașii quizului" className="flex max-w-[260px] flex-[1_1_220px] flex-col gap-1">
        <p className="caption m-0 mb-3">
          Pasul {step + 1} din {STEPS.length} · {STEPS[step].label}
        </p>
        <div className="neu-in mb-4 h-1.5" aria-hidden="true">
          <div className="h-1.5 bg-accent transition-[width]" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
        {STEPS.map(({ label }, i) => (
          <button
            key={label}
            type="button"
            onClick={() => goTo(i)}
            aria-current={i === step ? "step" : undefined}
            className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-none border-0 bg-transparent px-3 text-left text-sm max-md:hidden ${
              i === step ? "neu-in font-semibold text-ink" : i < step ? "text-body" : "text-muted"
            }`}
          >
            <span
              className={`flex size-6 shrink-0 items-center justify-center text-xs font-semibold ${
                i <= step ? "neu-accent-in" : "neu-sm text-body"
              }`}
            >
              {i < step ? "✓" : i + 1}
            </span>
            {label}
          </button>
        ))}
        <p className="m-0 mt-5 text-[13px] leading-normal text-muted max-md:hidden">
          Fii sincer. Analiza compară ce declari cu ce ai făcut efectiv. Răspunsurile se salvează
          automat în acest browser.
        </p>
        <button type="button" onClick={() => { setDraft(exampleDraft()); setOpenExp("e1"); setError(null); }} className="btn mt-4 self-start">
          Completează cu un exemplu
        </button>
      </nav>

      <main className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
        {step === 0 && (
          <>
            <StepTitle title="Unde te vezi lucrând" lead="Alege pe roată unul sau mai multe domenii. Le folosim ca să ordonăm direcțiile și joburile." />
            <DomainDial
              selected={draft.domains}
              onToggle={(id) => set("domains", draft.domains.includes(id) ? draft.domains.filter((x) => x !== id) : [...draft.domains, id])}
            />
            <div className="flex flex-wrap gap-2" aria-label="Domenii alese">
              {DOMAINS.filter((d) => draft.domains.includes(d.id)).map((d) => (
                <button key={d.id} type="button" className="chip" aria-pressed="true" onClick={() => set("domains", draft.domains.filter((x) => x !== d.id))}>
                  {d.name} ×
                </button>
              ))}
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <StepTitle title="Despre tine" lead="Câteva filtre de bază: unde și cum vrei să lucrezi." />
            <section className="neu flex flex-col gap-5 rounded-none p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="label">
                  Locația dorită
                  <input className="field" value={draft.about.location} placeholder="ex. București sau remote" onChange={(e) => set("about", { ...draft.about, location: e.target.value })} />
                </label>
                <label className="label">
                  Limbi și nivel
                  <input className="field" value={draft.about.languages} placeholder="ex. română nativ, engleză B2" onChange={(e) => set("about", { ...draft.about, languages: e.target.value })} />
                </label>
              </div>
              <Group label="Mod de lucru">
                <Pills
                  label="Mod de lucru"
                  value={draft.about.workMode}
                  onChange={(workMode) => set("about", { ...draft.about, workMode })}
                  options={[
                    { value: "remote", label: "Remote" },
                    { value: "hibrid", label: "Hibrid" },
                    { value: "birou", label: "La birou" },
                    { value: "oricare", label: "Oricare" },
                  ]}
                />
              </Group>
              <Group label="Limba rezultatelor">
                <Pills
                  label="Limba rezultatelor"
                  value={draft.about.resultsLanguage}
                  onChange={(resultsLanguage) => set("about", { ...draft.about, resultsLanguage })}
                  options={[
                    { value: "ro", label: "Română" },
                    { value: "en", label: "Engleză" },
                  ]}
                />
              </Group>
            </section>
          </>
        )}

        {step === 2 && (
          <>
            <StepTitle title="Tot ce ai făcut până acum" lead="Joburi, freelance, proiecte personale, cursuri, voluntariat. Și lucrurile mici contează." />
            <CvImportBox
              draft={draft}
              onApply={(next) => {
                setDraft(next);
                setError(null);
                setOpenExp(next.experiences.find((e) => e.fromCv)?.id ?? next.experiences[0]?.id ?? "");
              }}
            />
            {draft.experiences.map((e) =>
              e.id === openExp ? (
                <section key={e.id} aria-label={e.role || "Experiență nouă"} className="neu flex flex-col gap-4 rounded-none p-6">
                  {e.fromCv && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-none bg-accent-soft px-4 py-2 text-sm text-ink">
                      <span>Completat din CV. Verifică câmpurile și alege cât ți-a plăcut.</span>
                      <button type="button" className="min-h-11 cursor-pointer border-0 bg-transparent px-2 text-sm font-semibold text-accent" onClick={() => setExp(e.id, {})}>
                        E corect
                      </button>
                    </div>
                  )}
                  <Pills
                    label="Tipul experienței"
                    value={e.kind}
                    onChange={(kind) => setExp(e.id, { kind })}
                    options={EXPERIENCE_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="label">
                      Rol / titlu
                      <input className="field" value={e.role} placeholder="ex. Agent vânzări B2B" onChange={(ev) => setExp(e.id, { role: ev.target.value })} />
                    </label>
                    <label className="label">
                      Organizație
                      <input className="field" value={e.organization} placeholder="opțional" onChange={(ev) => setExp(e.id, { organization: ev.target.value })} />
                    </label>
                    <div className="label">
                      Perioadă
                      <div className="flex items-center gap-2">
                        <input className="field" inputMode="numeric" aria-label="Anul de început" placeholder="2022" value={e.startYear} onChange={(ev) => setExp(e.id, { startYear: ev.target.value.replace(/\D/g, "").slice(0, 4) })} />
                        <span aria-hidden="true">–</span>
                        <input className="field disabled:opacity-50" inputMode="numeric" aria-label="Anul de final" placeholder="2024" disabled={e.ongoing} value={e.ongoing ? "" : e.endYear} onChange={(ev) => setExp(e.id, { endYear: ev.target.value.replace(/\D/g, "").slice(0, 4) })} />
                      </div>
                      <label className="flex items-center gap-2 text-[13px] font-normal">
                        <input type="checkbox" className="size-4 accent-accent" checked={e.ongoing} onChange={(ev) => setExp(e.id, { ongoing: ev.target.checked })} />
                        În prezent
                      </label>
                    </div>
                    <label className="label">
                      Rezultat principal în cifre
                      <input className="field" value={e.result} placeholder="ex. +38% vânzări în primul an" onChange={(ev) => setExp(e.id, { result: ev.target.value })} />
                    </label>
                  </div>
                  <label className="label">
                    Ce ai făcut efectiv?
                    <textarea className="field" rows={3} value={e.description} onChange={(ev) => setExp(e.id, { description: ev.target.value })} />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Group label="Cât ți-a plăcut?">
                      <Rating label="Cât ți-a plăcut" value={e.enjoyment} onChange={(enjoyment) => setExp(e.id, { enjoyment })} />
                    </Group>
                    {draft.experiences.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const rest = draft.experiences.filter((x) => x.id !== e.id);
                          set("experiences", rest);
                          setOpenExp(rest[0]?.id ?? "");
                        }}
                        className="min-h-11 cursor-pointer border-0 bg-transparent px-3 text-sm text-danger"
                      >
                        Șterge
                      </button>
                    )}
                  </div>
                </section>
              ) : (
                <section key={e.id} className="neu flex flex-wrap items-center justify-between gap-3 rounded-none px-6 py-4">
                  <div>
                    <p className="m-0 font-semibold">
                      {KIND_LABELS[e.kind]} · {e.role || "Fără titlu"}
                      {e.fromCv && <span className="ml-2 bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">din CV · de verificat</span>}
                    </p>
                    <p className="m-0 mt-1 text-[13px] text-muted">
                      {e.startYear || "?"}
                      {e.ongoing ? " – prezent" : e.endYear && e.endYear !== e.startYear ? ` – ${e.endYear}` : ""} · plăcere {e.enjoyment}/5
                    </p>
                  </div>
                  <button type="button" className="btn" onClick={() => setOpenExp(e.id)}>
                    Editează
                  </button>
                </section>
              ),
            )}
            <button type="button" className="btn self-start" onClick={addExperience}>
              + Adaugă experiență
            </button>
          </>
        )}

        {step === 3 && (
          <>
            <StepTitle title="Skillurile tale" lead="Trece ce știi și cât îți dai singur. Aplicația adaugă și skillurile pe care le deduce din experiențe." />
            <section className="neu flex flex-col gap-4 rounded-none p-6">
              {draft.skills.length === 0 && <p className="m-0 text-sm text-muted">Încă niciun skill. Poți sări peste pas: le deducem din experiențe.</p>}
              {draft.skills.map((s, i) => (
                <div key={i} className="flex flex-wrap items-end gap-3 border-b border-line pb-4 last:border-0 last:pb-0">
                  <label className="label min-w-[180px] flex-[2_1_180px]">
                    Skill
                    <input className="field" value={s.name} placeholder="ex. Negociere" onChange={(ev) => set("skills", draft.skills.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} />
                  </label>
                  <label className="label w-24">
                    Ani
                    <input className="field" inputMode="decimal" value={s.years} onChange={(ev) => set("skills", draft.skills.map((x, j) => (j === i ? { ...x, years: ev.target.value.replace(/[^\d.,]/g, "").replace(",", ".") } : x)))} />
                  </label>
                  <Group label="Cât îți dai singur?">
                    <Rating label={`Auto-evaluare ${s.name || "skill"}`} value={s.selfRating} onChange={(selfRating) => set("skills", draft.skills.map((x, j) => (j === i ? { ...x, selfRating } : x)))} />
                  </Group>
                  <button type="button" aria-label={`Șterge ${s.name || "skill"}`} onClick={() => set("skills", draft.skills.filter((_, j) => j !== i))} className="min-h-11 cursor-pointer border-0 bg-transparent px-2 text-sm text-danger">
                    Șterge
                  </button>
                </div>
              ))}
            </section>
            <button type="button" className="btn self-start" onClick={() => set("skills", [...draft.skills, { name: "", years: "", selfRating: 3 }])}>
              + Adaugă skill
            </button>
          </>
        )}

        {step === 4 && (
          <>
            <StepTitle title="Ce vrei de acum încolo" lead="Obiectivele ordonează direcțiile, iar limitele le elimină pe cele care nu-ți convin." />
            <section className="neu flex flex-col gap-4 rounded-none p-6">
              <GoalField draft={draft} set={set} k="mainGoal" label="Obiectivul principal" placeholder="ex. un rol care combină vânzările cu partea tehnică" />
              <GoalField draft={draft} set={set} k="interests" label="Roluri sau domenii care te atrag (chiar fără experiență)" placeholder="ex. Sales Engineer, product, UX" />
              <div className="grid gap-4 sm:grid-cols-2">
                <GoalField draft={draft} set={set} k="timeframe" label="Termen" placeholder="ex. în 3 luni" />
                <GoalField draft={draft} set={set} k="minSalary" label="Salariu minim" placeholder="ex. 1.800 € net" />
                <GoalField draft={draft} set={set} k="energizers" label="Ce îți dă energie" />
                <GoalField draft={draft} set={set} k="drainers" label="Ce te seacă" />
              </div>
              <GoalField draft={draft} set={set} k="dealBreakers" label="Ce nu accepți" placeholder="ex. ture de noapte, program fix la birou" />
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="size-5 accent-accent" checked={draft.goals.surpriseMe} onChange={(e) => set("goals", { ...draft.goals, surpriseMe: e.target.checked })} />
                <span>
                  <b className="font-semibold">Surprinde-mă</b>: arată-mi și roluri din alte domenii, unde am deja multe din skillurile cerute.
                </span>
              </label>
            </section>
          </>
        )}

        {step === 5 && (
          <>
            <StepTitle title="CV și trimitere" lead="Opțional. Dacă ai un CV, îl comparăm cu răspunsurile tale: vezi ce subevaluează sau ce exagerează." />
            <section className="neu flex flex-col gap-4 rounded-none p-6">
              <div className="flex flex-wrap items-center gap-3">
                <label className="btn cursor-pointer">
                  Încarcă PDF
                  <input type="file" accept="application/pdf" className="sr-only" onChange={(e) => pickPdf(e.target.files?.[0])} />
                </label>
                {draft.cv.pdfName ? (
                  <span className="flex items-center gap-2 text-sm">
                    {draft.cv.pdfName}
                    <button type="button" className="min-h-11 cursor-pointer border-0 bg-transparent px-2 text-sm text-danger" onClick={() => set("cv", { ...draft.cv, pdfName: null, pdfBase64: null })}>
                      Scoate
                    </button>
                  </span>
                ) : (
                  <span className="text-sm text-muted">sau lipește textul mai jos · sub 4 MB</span>
                )}
              </div>
              <label className="label">
                Textul CV-ului
                <textarea className="field" rows={6} value={draft.cv.text} onChange={(e) => set("cv", { ...draft.cv, text: e.target.value })} />
              </label>
            </section>
            <section className="neu-in flex flex-col gap-2 rounded-none p-5 text-sm text-body">
              <p className="m-0 font-semibold text-ink">Gata de analiză</p>
              <p className="m-0">
                {draft.experiences.length} experiențe · {draft.skills.filter((s) => s.name.trim()).length} skilluri declarate ·{" "}
                {draft.cv.pdfName || draft.cv.text.trim() ? "cu CV" : "fără CV"}
              </p>
            </section>
          </>
        )}

        {error && (
          <p role="alert" className="m-0 rounded-none bg-danger-soft px-4 py-3 text-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between border-t border-line pt-3">
          <button type="button" onClick={() => goTo(Math.max(0, step - 1))} disabled={step === 0 || pending} className="min-h-11 cursor-pointer border-0 bg-transparent px-2 text-[15px] text-body disabled:invisible">
            Înapoi
          </button>
          {isLast ? (
            <button type="button" onClick={submit} disabled={pending} className="btn-primary">
              {pending ? "Analizăm…" : "Analizează profilul"}
            </button>
          ) : (
            <button type="button" onClick={() => goTo(step + 1)} className="btn-primary">
              Continuă la {STEPS[step + 1].label.toLowerCase()} <span aria-hidden="true" className="arrow">→</span>
            </button>
          )}
        </div>
      </main>

      {pending && (
        <div role="status" className="fixed inset-0 z-10 flex items-center justify-center bg-black/70 p-6 backdrop-blur-md">
          <div className="neu flex max-w-sm flex-col items-center gap-4 rounded-none p-8 text-center">
            <span className="size-10 animate-spin rounded-full border-4 border-accent-soft border-t-accent" aria-hidden="true" />
            <p className="m-0 font-display text-lg font-semibold">Analizăm profilul</p>
            <p className="m-0 text-sm text-body">Notăm skillurile pe dovezi și căutăm direcțiile potrivite. Poate dura până la un minut.</p>
          </div>
        </div>
      )}
    </div>
  );
}

function StepTitle({ title, lead }: { title: string; lead: string }) {
  return (
    <div>
      <h1 className="m-0 mb-2 text-[34px] leading-tight">{title}</h1>
      <p className="m-0 text-base leading-normal text-body">{lead}</p>
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-medium text-body">{label}</span>
      {children}
    </div>
  );
}

type GoalKey = Exclude<keyof Draft["goals"], "surpriseMe">;

function GoalField({
  draft,
  set,
  k,
  label,
  placeholder,
}: {
  draft: Draft;
  set: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  k: GoalKey;
  label: string;
  placeholder?: string;
}) {
  return (
    <label className="label">
      {label}
      <input className="field" value={draft.goals[k]} placeholder={placeholder} onChange={(e) => set("goals", { ...draft.goals, [k]: e.target.value })} />
    </label>
  );
}
