"use client";

import { useEffect, useState, useTransition } from "react";
import { submitQuiz } from "@/app/actions";
import { repeatedError } from "@/lib/quiz/repeated";
import { tidySkills } from "./skills";
import { Rating } from "@/components/controls";
import { AboutStep } from "./AboutStep";
import { ProfileStep } from "./ProfileStep";
import { adoptSaved, answerAsk, confirmBlock, editedBy, markParallel, newBlock, overlapsFor, resolveConflict } from "./master";
import { AskCards, FollowUp, OverlapCard } from "./AskCards";
import { ExperienceRow, HistoryIssues } from "./ExperienceRow";
import { SpecSheet } from "./SpecSheet";
import { Deck } from "./Deck";
import { ScopeChips } from "@/components/ScopeChips";
import { DEFAULT_SCOPE } from "@/lib/jobs/sources/types";
import { langOf } from "@/lib/cv/activities";
import { DomainDial } from "@/components/DomainDial";
import { DOMAINS } from "@/lib/quiz/domains";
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
  type DraftIssue,
  isBlank,
} from "./draft";



export { loadDraft } from "./load";

export function QuizForm({ initial }: { initial: Draft | null }) {
  const [draft, setDraft] = useState<Draft>(() => initial ?? emptyDraft());
  // Links from the results page: ?edit=<block> opens its Spec sheet, ?pas=profil the master profile.
  const [link] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    const e = (initial?.experiences ?? []).find((x) => x.id === q.get("edit"));
    return { exp: e ?? null, profil: q.get("pas") === "profil" };
  });
  const [step, setStep] = useState(() => STEPS.findIndex((x) => x.key === (link.exp ? "experiente" : link.profil ? "profil" : STEPS[0].key)));
  const [openExp, setOpenExp] = useState(() => link.exp?.id ?? (initial ?? emptyDraft()).experiences[0]?.id ?? "");
  const [openDone, setOpenDone] = useState<string | null>(() => (link.exp && link.exp.state !== "new" && link.exp.state !== "check" && link.exp.startYear && link.exp.role.trim() ? link.exp.id : null));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // A block opened from a link: bring its Spec sheet into view once.
  useEffect(() => {
    if (link.exp) requestAnimationFrame(() => document.getElementById(`bloc-${link.exp!.id}`)?.scrollIntoView({ block: "start" }));
  }, [link]);

  // Autosave every change.
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...draft, cv: { ...draft.cv, pdfBase64: null, pdfName: null } }));
  }, [draft]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  // On a block read from a source, what the person changes becomes theirs and wins over every source.
  const setExp = (id: string, patch: Partial<DraftExperience>) =>
    set("experiences", draft.experiences.map((e) => (e.id === id ? { ...e, ...(e.mergedFrom?.length ? editedBy(e, patch) : patch) } : e)));
  const dismissIssue = (issue: DraftIssue) => set("cvIssues", draft.cvIssues.filter((i) => JSON.stringify(i) !== JSON.stringify(issue)));
  const stepOf = (key: (typeof STEPS)[number]["key"]) => STEPS.findIndex((x) => x.key === key);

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
    // Cards typed by hand join the timeline as the saved profile, ready to merge with any CV.
    if (STEPS[next].key === "profil") setDraft((d) => adoptSaved(d));
    // The skills list as the timeline now proves it: fragments out, one skill per concept, years from the evidence.
    if (STEPS[next].key === "skilluri") setDraft((d) => tidySkills(d));
    setStep(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // A block being added in the Deck, from "+ Adaugă experiență".
  const [deck, setDeck] = useState<string | null>(null);
  const [deckBefore, setDeckBefore] = useState<Draft>(draft);

  function addExperience(preset: Partial<DraftExperience> = {}, base: Draft = draft) {
    const n = Math.max(0, ...base.experiences.map((e) => Number(e.id.slice(1)) || 0)) + 1;
    const exp = { ...emptyExperience(`e${n}`), ...preset };
    setDraft({ ...base, experiences: [...base.experiences, exp] });
    setOpenExp(exp.id);
    return exp;
  }

  function submit() {
    for (let s = 0; s < STEPS.length; s++) {
      const problem = stepError(STEPS[s].key, draft);
      if (problem) {
        setStep(s);
        return setError(problem);
      }
    }
    // The same job twice would count its evidence twice: back to the timeline to merge it.
    const repeated = repeatedError(toAnswers(draft).experiences);
    if (repeated) {
      setStep(stepOf("profil"));
      return setError(repeated);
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
  // The timeline needs the whole width: the steps go on one line above it.
  const wide = STEPS[step].key === "profil" || STEPS[step].key === "experiente";
  const lang = langOf(draft.cv.text || draft.experiences.map((e) => `${e.role} ${e.description}`).join(" "));
  // Step 4 is a queue: what still needs a yes (new, unsure, asked, undated) one card at a time; the rest folded away.
  const needsYes = (e: DraftExperience) => e.state === "new" || e.state === "check" || !e.startYear || !e.role.trim();
  const queue = draft.experiences.filter(needsYes);
  const done = draft.experiences.filter((e) => !needsYes(e));
  const total = draft.experiences.length;
  const current = queue.find((e) => e.id === openExp) ?? queue[0];

  return (
    <div className={`mx-auto flex flex-wrap items-start gap-10 px-6 py-10 ${wide ? "max-w-[1480px] max-sm:px-4" : "max-w-[1120px]"}`}>
      <nav aria-label="Pașii quizului" className={`flex flex-col gap-1 ${wide ? "w-full flex-[1_1_100%] lg:flex-row lg:flex-wrap lg:items-center lg:gap-2" : "max-w-[260px] flex-[1_1_220px]"}`}>
        <p className={`caption m-0 mb-3 ${wide ? "lg:mb-0 lg:mr-4" : ""}`}>
          Pasul {step + 1} din {STEPS.length} · {STEPS[step].label}
        </p>
        <div className={`neu-in mb-4 h-1.5 ${wide ? "lg:hidden" : ""}`} aria-hidden="true">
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
        <p className={`m-0 mt-5 text-[13px] leading-normal text-muted max-md:hidden ${wide ? "hidden" : ""}`}>
          Fii sincer. Analiza compară ce declari cu ce ai făcut efectiv. Răspunsurile se salvează
          automat în acest browser.
        </p>
        <button type="button" onClick={() => { setDraft(exampleDraft()); setOpenExp("e1"); setError(null); }} className={`btn mt-4 self-start ${wide ? "lg:ml-auto lg:mt-0" : ""}`}>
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
            <StepTitle title="Despre tine" lead="Unde, cum și de când vrei să lucrezi. Fiecare răspuns devine un filtru pentru joburi și alerte." />
            <AboutStep about={draft.about} onChange={(about) => set("about", about)} />
          </>
        )}

        {step === 2 && (
          <ProfileStep
            draft={draft}
            index={step}
            total={STEPS.length}
            onChange={(next) => {
              setError(null);
              setDraft(next);
            }}
            onManual={() => {
              const blank = draft.experiences.find((e) => !e.role.trim() && !e.description.trim());
              if (blank) {
                setOpenExp(blank.id);
                setStep(stepOf("experiente"));
              } else {
                setStep(stepOf("experiente"));
                addExperience();
              }
            }}
          />
        )}

        {step === 3 && (
          <>
            <StepTitle title="Confirmă ce am citit" lead="Câte un card pe rând: ce e sigur e deja strâns mai jos. Spune doar cât ți-a plăcut și apasă Confirmă." />
            <div className="flex items-center gap-4">
              <div className="neu-in h-1.5 flex-1" aria-hidden="true">
                <div className="h-1.5 bg-bone transition-[width] duration-500" style={{ width: `${total ? (done.length / total) * 100 : 0}%` }} />
              </div>
              <p className="caption m-0 tabular-nums">
                {done.length} din {total} confirmate
              </p>
            </div>
            <HistoryIssues
              // Gaps and overlaps show on the timeline itself; here only "what did you do there?" is asked.
              issues={draft.cvIssues.filter((i) => i.type === "no-summary")}
              experiences={draft.experiences}
              onDismiss={dismissIssue}
              onFocus={(id, field) => {
                // Open the block's Spec sheet at the tile the question is about.
                setOpenExp(id);
                const tile = field === "period" ? "Când" : "Ce ai făcut";
                requestAnimationFrame(() => document.querySelector(`section[aria-label="${tile}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
              }}
            />
            {current ? (
              <section aria-label="De confirmat" className="flex flex-col gap-3">
                <p className="caption m-0 !text-bone">
                  {queue.length === 1 ? "Ultimul de confirmat" : `De confirmat · ${queue.indexOf(current) + 1} din ${queue.length}`}
                </p>
                <FollowUp exp={current} onPatch={(p) => setExp(current.id, p)} />
                <AskCards
                  exp={current}
                  onAnswer={(askId, yes) => setDraft(answerAsk(draft, current.id, askId, yes))}
                  onResolve={(askId, choice) => setDraft(resolveConflict(draft, current.id, askId, choice))}
                />
                {(() => {
                  const clash = overlapsFor(draft, current.id)[0];
                  return clash ? (
                    <OverlapCard
                      other={clash}
                      onParallel={() => setDraft(markParallel(draft, current.id, clash.id))}
                      onFix={() => {
                        const when = document.querySelector<HTMLElement>('section[aria-label="Când"]');
                        when?.scrollIntoView({ behavior: "smooth", block: "center" });
                        when?.querySelector<HTMLButtonElement>("button[aria-label^='Început']")?.focus();
                      }}
                    />
                  ) : null;
                })()}
                <SpecSheet
                  key={current.id}
                  draft={draft}
                  exp={current}
                  lang={lang}
                  onChange={(patch) => setExp(current.id, patch)}
                  onLock={() => {
                    setDraft(confirmBlock(draft, current.id));
                    setOpenExp(queue.find((e) => e.id !== current.id)?.id ?? "");
                  }}
                  onRemove={
                    draft.experiences.length > 1
                      ? () => {
                          set("experiences", draft.experiences.filter((x) => x.id !== current.id));
                          setOpenExp("");
                        }
                      : undefined
                  }
                />
                <div className="flex flex-wrap gap-2">
                  {queue.length > 1 && (
                    <button type="button" className="btn" onClick={() => setOpenExp(queue[(queue.indexOf(current) + 1) % queue.length].id)}>
                      Sari peste
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => setStep(stepOf("profil"))}>
                    ← Linia timpului
                  </button>
                </div>
              </section>
            ) : (
              queue.length === 0 &&
              total > 0 && <p className="display m-0 text-[clamp(2rem,4vw,3rem)]">Totul e confirmat.</p>
            )}
            {done.length > 0 && (
              <details className="group" open={queue.length === 0 || !!openDone}>
                <summary className="caption cursor-pointer list-none py-2 hover:text-bone">
                  ✓ {done.length} confirmate · deschide ca să editezi
                </summary>
                <div className="mt-2 flex flex-col gap-2">
                  {done.map((e) =>
                    e.id === openDone ? (
                      <SpecSheet
                        key={e.id}
                        draft={draft}
                        exp={e}
                        lang={lang}
                        onChange={(patch) => setExp(e.id, patch)}
                        onLock={() => {
                          setDraft(confirmBlock(draft, e.id));
                          setOpenDone(null);
                        }}
                        onRemove={
                          draft.experiences.length > 1
                            ? () => {
                                set("experiences", draft.experiences.filter((x) => x.id !== e.id));
                                setOpenDone(null);
                              }
                            : undefined
                        }
                      />
                    ) : (
                      <ExperienceRow key={e.id} exp={e} onOpen={() => setOpenDone(e.id)} />
                    ),
                  )}
                </div>
              </details>
            )}
            <button
              type="button"
              className="btn self-start"
              onClick={() => {
                const [next, id] = newBlock(draft);
                setDeckBefore(draft);
                setDraft(next);
                setDeck(id);
              }}
            >
              + Adaugă experiență
            </button>
            {deck && (
              <Deck
                key={deck}
                draft={draft}
                id={deck}
                kicker="de mână"
                before={deckBefore}
                lang={lang}
                onChange={setDraft}
                onLock={() => setDraft(confirmBlock(draft, deck))}
                onAnother={() => {
                  const [next, id] = newBlock(draft);
                  setDeckBefore(draft);
                  setDraft(next);
                  setDeck(id);
                }}
                onCancel={() => {
                  const e = draft.experiences.find((x) => x.id === deck);
                  if (e && isBlank(e)) set("experiences", draft.experiences.filter((x) => x.id !== deck));
                  setDeck(null);
                }}
              />
            )}
          </>
        )}

        {step === 4 && (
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
                    <input className="field" inputMode="decimal" value={s.years} onChange={(ev) => set("skills", draft.skills.map((x, j) => (j === i ? { ...x, years: ev.target.value.replace(/[^\d.,]/g, "").replace(",", "."), yearsEdited: true } : x)))} />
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
            <button type="button" className="btn self-start" onClick={() => set("skills", [...draft.skills, { name: "", years: "", selfRating: null }])}>
              + Adaugă skill
            </button>
          </>
        )}

        {step === 5 && (
          <>
            <StepTitle title="Ce vrei de acum încolo" lead="Obiectivele ordonează direcțiile, iar limitele le elimină pe cele care nu-ți convin." />
            <section className="neu flex flex-col gap-4 rounded-none p-6">
              <GoalField draft={draft} set={set} k="mainGoal" label="Obiectivul principal" placeholder="ex. un rol care combină vânzările cu partea tehnică" />
              <GoalField draft={draft} set={set} k="interests" label="Roluri sau domenii care te atrag (chiar fără experiență)" placeholder="ex. Sales Engineer, product, UX" />
              <div className="grid gap-4 sm:grid-cols-2">
                <GoalField draft={draft} set={set} k="timeframe" label="Termen" placeholder="ex. în 3 luni" />
                <GoalField draft={draft} set={set} k="energizers" label="Ce îți dă energie" />
                <GoalField draft={draft} set={set} k="drainers" label="Ce te seacă" />
              </div>
              <GoalField draft={draft} set={set} k="dealBreakers" label="Ce nu accepți" placeholder="ex. ture de noapte, program fix la birou" />
              <Group label="Unde vrei să lucrezi?">
                <ScopeChips scope={draft.goals.jobScope ?? DEFAULT_SCOPE} onChange={(jobScope) => set("goals", { ...draft.goals, jobScope })} />
              </Group>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="size-5 accent-accent" checked={draft.goals.surpriseMe} onChange={(e) => set("goals", { ...draft.goals, surpriseMe: e.target.checked })} />
                <span>
                  <b className="font-semibold">Surprinde-mă</b>: arată-mi și roluri din alte domenii, unde am deja multe din skillurile cerute.
                </span>
              </label>
            </section>
            <section className="neu-in flex flex-col gap-2 p-5 text-sm text-body">
              <p className="caption m-0">Gata de analiză</p>
              <p className="m-0">
                {draft.domains.length} {draft.domains.length === 1 ? "domeniu" : "domenii"} · {draft.experiences.length} experiențe ·{" "}
                {draft.skills.filter((s) => s.name.trim()).length} skilluri declarate · {draft.cv.pdfName || draft.cv.text.trim() ? "cu CV" : "fără CV"}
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

type GoalKey = Exclude<keyof Draft["goals"], "surpriseMe" | "jobScope">;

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
