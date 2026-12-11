"use client";

import { useEffect, useRef, useState } from "react";
import type { Lang } from "@/lib/cv/freetext";
import { laneFor, laneName } from "@/lib/cv/lanes";
import type { Draft, DraftExperience } from "./draft";
import { asksCompany } from "./companyCard";
import { ActivityChips, durationLabel, firstYear, gains, KINDS, LIKED, LikedBars, periodLabel, Quote, quoteOf, RangeTrack } from "./editor";
import { OverlapCard } from "./AskCards";
import { markParallel, overlapsFor } from "./master";
import { LockIn } from "./LockIn";
import { SHEET, useSheet } from "@/components/useSheet";

/**
 * The Deck: a new experience, one question per card. Enter or an answer moves
 * on, Esc skips a card (its pip stays hollow), ← goes back. At the end the
 * block is locked in and drops onto the timeline. Target: 10-15 seconds.
 */

type Step = "role" | "type" | "company" | "when" | "what" | "liked";
const PIPS: [Step, string][] = [
  ["type", "Tip"],
  ["company", "Firmă"],
  ["when", "Când"],
  ["what", "Ce"],
  ["liked", "Plăcere"],
];
const NAMES: Record<Step, string> = { role: "Rolul", type: "Tipul", company: "Firma", when: "Când", what: "Ce ai făcut", liked: "Cât ți-a plăcut" };

export function Deck({
  draft,
  before,
  id,
  kicker,
  lang,
  skipType,
  onChange,
  onLock,
  onCancel,
  onAnother,
  now = new Date(),
}: {
  draft: Draft;
  /** The draft before this experience was added: the lock-in counts up from it. */
  before?: Draft;
  id: string;
  /** "din ce ai scris", "de mână", "umpli un gol" */
  kicker: string;
  lang: Lang;
  /** The type was read with ≥ 0.8 confidence: its card is skipped and shown done. */
  skipType?: boolean;
  onChange: (next: Draft) => void;
  /** "Salvează": confirm the block. The Deck then shows the lock-in screen. */
  onLock: () => void;
  /** Close: from a card, or "Înapoi la linie" after locking. */
  onCancel: () => void;
  /** "+ Încă o experiență" on the lock-in screen. */
  onAnother?: () => void;
  now?: Date;
}) {
  const exp = draft.experiences.find((e) => e.id === id);
  const [opened] = useState(() => ({ strength: before ?? draft, hadRole: !!exp?.role.trim() }));
  const steps: Step[] = [...(opened.hadRole ? [] : (["role"] as Step[])), ...(skipType ? [] : (["type"] as Step[])), "company", "when", "what", "liked"];
  const [at, setAt] = useState(0);
  const [skipped, setSkipped] = useState<Set<Step>>(new Set());
  const [changing, setChanging] = useState(false);
  const [locked, setLocked] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const step = steps[at];
  // Full screen on a phone, scroll locked, focus kept inside, back closes (B11).
  useSheet(onCancel);

  const patch = (p: Partial<DraftExperience>) => {
    const next = { ...draft, experiences: draft.experiences.map((e) => (e.id === id ? { ...e, ...p } : e)) };
    // The lane follows the title and company until someone moves the block by hand.
    onChange({ ...next, experiences: next.experiences.map((e) => (e.id === id && !e.laneLocked ? { ...e, lane: e.kind === "curs" ? "studii" : laneFor(e) } : e)) });
  };
  const go = (n: number) => {
    setChanging(false);
    if (n >= steps.length) {
      setLocked(true);
      onLock();
    } else setAt(Math.max(0, n));
  };
  const next = () => go(at + 1);
  const skip = () => {
    setSkipped((s) => new Set(s).add(step));
    next();
  };

  // Keys: Enter next, Esc skip, ← back (outside a text field), and the card's own.
  useEffect(() => {
    if (locked) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).tagName === "INPUT";
      if (e.key === "Escape") return (e.preventDefault(), skip());
      if (e.key === "Enter" && !(typing && step === "what")) return (e.preventDefault(), next());
      if (typing) return;
      if (e.key === "ArrowLeft") return (e.preventDefault(), go(at - 1));
      if (step === "company" && exp && asksCompany({ organization: exp.organization, typing: changing })) {
        if (e.key.toLowerCase() === "y") return (e.preventDefault(), next());
        if (e.key.toLowerCase() === "n") return (e.preventDefault(), setChanging(true));
      }
      const n = Number(e.key);
      if (step === "type" && KINDS[n - 1]) return (e.preventDefault(), patch({ kind: KINDS[n - 1][0] }), next());
      if (step === "liked" && n >= 1 && n <= 5) return (e.preventDefault(), patch({ enjoyment: n }), next());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    // Focus moves into the Deck: keys typed into the page behind must not count.
    if (step === "role" || changing || (step === "company" && !exp?.organization.trim())) input.current?.focus();
    else box.current?.focus();
  }, [step, changing, exp?.organization]);

  if (!exp) return null;
  const org = exp.organization.split(/\s*,\s*|\s+·\s+/)[0];
  const title = [exp.role || "…", org].filter(Boolean).join(" · ");
  const quote = quoteOf(draft, exp);
  const from = firstYear(draft, now);
  const clash = overlapsFor(draft, id, now)[0];
  const lane = exp.lane ?? "altele";
  const laneMates = draft.experiences.filter((e) => e.id !== id && (e.lane ?? "altele") === lane && e.startYear);
  const pipValue: Record<Step, string> = {
    role: exp.role,
    type: KINDS.find(([k]) => k === exp.kind)?.[1] ?? "",
    company: exp.organization || (exp.noOrg ? "fără nume" : ""),
    when: periodLabel(exp),
    what: exp.activities?.length ? `${exp.activities.length} alese` : exp.description ? "scris" : "",
    liked: exp.enjoyment ? `${exp.enjoyment}/5` : "",
  };
  const gain = gains(draft, exp, now);
  const big = "display m-0 text-[clamp(3rem,8vw,7rem)] leading-[0.9]";
  const inputBig = "display w-full border-0 border-b-2 border-bone bg-transparent p-0 pb-2 text-[clamp(2.5rem,6vw,5.5rem)] leading-none text-bone outline-none placeholder:text-[#4a4844]";

  if (locked) return <LockIn draft={draft} before={opened.strength} id={id} onAnother={onAnother} onBack={onCancel} now={now} />;

  return (
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Experiență nouă" className={`outline-none ${SHEET}`}>
      <div className="mx-auto flex max-w-[80rem] flex-col gap-8">
        <header className="flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="label m-0">Experiență nouă · {kicker}</p>
            <h2 className="display m-0 mt-2 text-[clamp(2.6rem,7vw,6.5rem)] leading-[0.9] [overflow-wrap:anywhere] md:truncate">{title}.</h2>
          </div>
          <ol className="m-0 grid w-full list-none grid-cols-5 gap-2 p-0 md:flex md:w-auto" aria-label="Pași">
            {PIPS.map(([k, label]) => {
              const isDone = k === "type" ? skipType || steps.indexOf("type") < at : steps.indexOf(k) < at && !skipped.has(k);
              const current = step === k;
              return (
                <li key={k} className="flex min-w-0 flex-col gap-1.5 md:w-20">
                  <span className={`h-2 ${isDone ? "bg-bone" : current ? "bg-bone/40" : "bg-[#1a1918]"}`} />
                  <span className="label !text-[9px]">{label}</span>
                  <span className="truncate text-[12px] text-body">{isDone ? pipValue[k] || "—" : "—"}</span>
                </li>
              );
            })}
          </ol>
        </header>

        <div className="relative mx-auto w-full max-w-[64rem] pb-6">
          {/* the two cards waiting behind */}
          <div aria-hidden="true" className="absolute inset-x-5 top-3 bottom-3 bg-[#161615]" />
          <div aria-hidden="true" className="absolute inset-x-10 top-6 bottom-0 bg-[#121211]" />
          <section key={step} className="deck-in relative flex min-h-[430px] flex-col gap-6 bg-[#1a1918] p-6 md:p-10">
            <div className="flex justify-between">
              <span className="label">
                {String(at + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")} — {NAMES[step]}
              </span>
              <span className="label max-sm:hidden">esc sari · ← înapoi</span>
            </div>

            {step === "role" && (
              <>
                <p className={big}>Ce ai fost?</p>
                <input ref={input} className={inputBig} value={exp.role} placeholder="Rolul, ex. Ospătar" aria-label="Rol" onChange={(e) => patch({ role: e.target.value })} />
              </>
            )}

            {step === "type" && (
              <>
                <p className={big}>Ce fel?</p>
                <div role="radiogroup" aria-label="Tipul (taste 1–6)" className="grid grid-cols-2 gap-[3px] md:grid-cols-3">
                  {KINDS.map(([k, label], i) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={exp.kind === k}
                      onClick={() => (patch({ kind: k }), next())}
                      className={`display flex min-h-24 cursor-pointer items-end justify-between border-0 p-4 text-left text-3xl ${exp.kind === k ? "bg-bone text-[#0a0a0a] sel-line" : "bg-[#2b2a27] text-bone hover:bg-[#34332f]"}`}
                    >
                      {label}
                      <span className="label !text-[10px] opacity-60">{i + 1}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {step === "company" &&
              (asksCompany({ organization: exp.organization, typing: changing }) ? (
                <>
                  <p className={big}>{org}?</p>
                  {quote && <Quote q={quote} />}
                  <div className="grid grid-cols-[1.4fr_1fr] gap-[3px]">
                    <button type="button" onClick={next} className="display min-h-20 cursor-pointer border-0 bg-bone text-3xl text-[#0a0a0a]">
                      Da, asta e <span className="label !text-[10px] !text-[#0a0a0a]/60">Y</span>
                    </button>
                    <button type="button" onClick={() => setChanging(true)} className="display min-h-20 cursor-pointer border-0 bg-[#2b2a27] text-3xl text-bone">
                      Schimb <span className="label !text-[10px]">N</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className={big}>Unde?</p>
                  <input ref={input} className={inputBig} value={exp.organization} placeholder="Numele firmei" aria-label="Firmă" onChange={(e) => (setChanging(true), patch({ organization: e.target.value, noOrg: false }))} />
                  <button type="button" className="chip self-start" aria-pressed={!!exp.noOrg} onClick={() => (patch({ noOrg: true, organization: "" }), next())}>
                    Fără nume (freelance / proiect propriu)
                  </button>
                </>
              ))}

            {step === "when" && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <p className={big}>Când?</p>
                  <div className="text-right">
                    <p className="display m-0 text-5xl">{periodLabel(exp) || "—"}</p>
                    <p className="caption m-0">{durationLabel(exp, now)}</p>
                  </div>
                </div>
                {laneMates.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <div className="relative h-3">
                      {laneMates.map((e) => {
                        const lo = from * 12;
                        const span = now.getFullYear() * 12 + now.getMonth() - lo + 1;
                        const a = Number(e.startYear) * 12 + (e.startMonth ?? 1) - 1 - lo;
                        const b = (e.ongoing ? now.getFullYear() * 12 + now.getMonth() : Number(e.endYear || e.startYear) * 12 + (e.endMonth ?? 12) - 1) - lo;
                        return <span key={e.id} className="absolute inset-y-0 border-r-[3px] border-[#1a1918] bg-[#2b2a27]" style={{ left: `${(a / span) * 100}%`, width: `${((b - a + 1) / span) * 100}%` }} />;
                      })}
                    </div>
                    <span className="label !text-[9px]">celelalte roluri din {laneName(lane)}</span>
                  </div>
                )}
                <RangeTrack exp={exp} from={from} onChange={patch} name={org || exp.role} now={now} />
                {clash && <OverlapCard other={clash} onParallel={() => onChange(markParallel(draft, id, clash.id))} onFix={() => document.querySelector<HTMLButtonElement>("[aria-label^='Început']")?.focus()} />}
              </>
            )}

            {step === "what" && (
              <>
                <p className={big}>Ce ai făcut?</p>
                <ActivityChips exp={exp} lang={lang} onChange={patch} />
                <label className="flex flex-col gap-1">
                  <span className="flex justify-between">
                    <span className="label !text-[10px]">Un număr</span>
                    {gain.metric ? <span className="label !text-[10px] !text-bone">+{gain.metric}% profil complet</span> : null}
                  </span>
                  <input className="field" value={exp.result} placeholder="ex. ~400 de oferte pe lună" onChange={(e) => patch({ result: e.target.value })} />
                </label>
              </>
            )}

            {step === "liked" && (
              <>
                <p className={big}>Cât ți-a plăcut?</p>
                <LikedBars value={exp.enjoyment} onChange={(n) => (patch({ enjoyment: n }), next())} box={64 + 36 * 4} base={64 / (64 + 36 * 4)} step={36 / (64 + 36 * 4)} />
                <p className="caption m-0">contează la ce roluri îți propunem · {LIKED.join(" · ")}</p>
              </>
            )}

            <div className="mt-auto flex flex-wrap gap-2 pt-4">
              <button type="button" className="btn-primary" onClick={next} disabled={step === "role" && !exp.role.trim()}>
                {at === steps.length - 1 ? "Salvează" : "Mai departe"} <span aria-hidden="true" className="arrow">↵</span>
              </button>
              {at > 0 && (
                <button type="button" className="btn" onClick={() => go(at - 1)}>
                  ← Înapoi
                </button>
              )}
              <button type="button" className="btn ml-auto" onClick={onCancel}>
                Închide
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
