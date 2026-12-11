"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { strongestFact } from "@/lib/cv/facts";
import type { Lang } from "@/lib/cv/freetext";
import type { Draft, DraftExperience } from "./draft";
import {
  ActivityChips,
  durationLabel,
  FIELD_NAMES,
  firstYear,
  gains,
  KINDS,
  LIKED,
  LikedBars,
  MiniTimeline,
  periodLabel,
  Quote,
  quoteOf,
  RangeTrack,
  sharperTitles,
} from "./editor";
import { handoverFrom } from "./master";
import { CARD_FIELDS, cardFields, cardScore, profileStrength, type CardField } from "./strength";

/**
 * The Spec sheet: an existing block on one screen, as large tiles that tick
 * themselves off. Every change saves at once; "Salvează" confirms it.
 */

function Tile({ n, name, done, span, children }: { n: number; name: string; done: boolean; span: string; children: ReactNode }) {
  return (
    <section aria-label={name} className={`relative flex min-w-0 flex-col gap-3 bg-[#1a1918] p-5 ${span}`}>
      <div className="flex items-center justify-between">
        <span className="label !text-[10px]">
          0{n} {name}
        </span>
        <span aria-label={done ? "gata" : "lipsește"} className={`size-2.5 ${done ? "bg-bone" : "outline outline-1 -outline-offset-1 outline-[#4a4844]"}`} />
      </div>
      {children}
    </section>
  );
}

/** How long "Salvat ✓" shows before the sheet moves on. */
const SAVED_MS = 700;

export function SpecSheet({
  draft,
  exp,
  lang,
  onChange,
  onLock,
  onRemove,
  now = new Date(),
}: {
  draft: Draft;
  exp: DraftExperience;
  lang: Lang;
  onChange: (patch: Partial<DraftExperience>) => void;
  onLock: () => void;
  onRemove?: () => void;
  now?: Date;
}) {
  // The profile's strength when the sheet opened: the rail shows "74 → 82%".
  const [opened] = useState(() => profileStrength(draft, now).percent);
  const [ownTitle, setOwnTitle] = useState(false);
  const done = cardFields(exp);
  const metricInput = useRef<HTMLInputElement>(null);
  const score = cardScore(exp);
  const gain = gains(draft, exp, now);
  const strength = profileStrength(draft, now).percent;
  const from = firstYear(draft, now);
  const quote = quoteOf(draft, exp);
  const sharper = sharperTitles(exp);
  const name = exp.organization.split(/\s*,\s*|\s+·\s+/)[0] || exp.role;

  // "Salvează" → "Salvat ✓", then the sheet moves on. Any change in between undoes the "saved":
  // the button reads "Salvează" again and the sheet stays (r4 E2).
  // Compared by content: autosave hands back a new object for the same card.
  const [savedFor, setSavedFor] = useState<string | null>(null);
  const saved = savedFor === JSON.stringify(exp);
  const lock = () => setSavedFor(JSON.stringify(exp));
  const onLockRef = useRef(onLock);
  useEffect(() => {
    onLockRef.current = onLock;
  });
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => onLockRef.current(), SAVED_MS);
    return () => clearTimeout(t);
  }, [saved]);

  return (
    <div
      id={`bloc-${exp.id}`}
      className="flex scroll-mt-24 flex-col gap-[3px]"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          lock();
        }
      }}
    >
      <MiniTimeline draft={draft} focus={exp.id} label={`${name} · editezi`} from={from} now={now} />

      <div className="grid grid-cols-1 gap-[3px] lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="grid grid-cols-1 gap-[3px] md:grid-cols-6">
          <Tile n={1} name="Rol" done={done.role} span="md:col-span-4">
            <input
              className="display w-full border-0 border-b-2 border-[#2b2a27] bg-transparent p-0 pb-1 text-[clamp(2.2rem,5vw,4.5rem)] leading-none text-bone outline-none focus:border-bone"
              value={exp.role}
              placeholder="Rolul"
              aria-label="Rol"
              onChange={(e) => {
                setOwnTitle(true);
                onChange({ role: e.target.value });
              }}
            />
            {sharper.length > 0 && !ownTitle && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="caption">Un titlu mai precis?</span>
                {sharper.map((t) => (
                  <button key={t} type="button" className="chip" onClick={() => onChange({ role: t })}>
                    {t}
                  </button>
                ))}
              </div>
            )}
          </Tile>

          <Tile n={2} name="Tip" done={done.kind} span="md:col-span-2">
            <div
              role="radiogroup"
              aria-label="Tipul experienței (taste 1–6)"
              className="grid grid-cols-2 gap-[3px]"
              onKeyDown={(e) => {
                const k = KINDS[Number(e.key) - 1];
                if (k) {
                  e.preventDefault();
                  onChange({ kind: k[0] });
                }
              }}
            >
              {KINDS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={exp.kind === k}
                  onClick={() => onChange({ kind: k })}
                  className={`display min-h-11 cursor-pointer border-0 px-2 text-lg ${exp.kind === k ? "bg-bone text-[#0a0a0a] sel-line" : "bg-[#2b2a27] text-bone hover:bg-[#34332f]"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </Tile>

          <Tile n={3} name="Firmă" done={done.company} span="md:col-span-3">
            <input
              className="display w-full border-0 border-b-2 border-[#2b2a27] bg-transparent p-0 pb-1 text-[clamp(1.8rem,3.4vw,3rem)] leading-none text-bone outline-none focus:border-bone"
              value={exp.organization}
              placeholder={exp.noOrg ? "Fără nume" : "Numele firmei"}
              aria-label="Firmă"
              onChange={(e) => onChange({ organization: e.target.value, noOrg: false })}
            />
            {quote && <p className="label m-0 !text-bone">✓ Preluat din ce ai scris</p>}
            {quote && <Quote q={quote} />}
            {!exp.organization && (
              <button type="button" className="chip self-start" aria-pressed={!!exp.noOrg} onClick={() => onChange({ noOrg: !exp.noOrg })}>
                {exp.noOrg ? "✓ " : ""}Fără nume (freelance / proiect propriu)
              </button>
            )}
          </Tile>

          <Tile n={4} name="Când" done={done.when} span="md:col-span-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="display text-[clamp(1.8rem,3.4vw,3rem)] leading-none">{periodLabel(exp) || "—"}</span>
              <span className="caption">{durationLabel(exp, now)}</span>
            </div>
            <RangeTrack exp={exp} from={from} onChange={onChange} name={name} now={now} />
            <HandoverChip draft={draft} exp={exp} onChange={onChange} />
          </Tile>

          <Tile n={5} name="Ce ai făcut" done={done.what} span="md:col-span-4">
            <ActivityChips exp={exp} lang={lang} onChange={onChange} />
            <label className="flex flex-col gap-1">
              <span className="flex items-center justify-between">
                <span className="label !text-[10px]">Un număr</span>
                {gain.metric ? <span className="label !text-[10px] !text-bone">+{gain.metric}% dacă adaugi</span> : null}
              </span>
              {exp.metricProposed && exp.result ? (
                <span className="flex flex-wrap items-center gap-2 border border-dashed border-bone px-3 py-2" title={strongestFact(exp.facts ?? [])?.text}>
                  <span className="text-sm">{exp.result}{factNoun(exp)}?</span>
                  <button type="button" className="chip !min-h-8" aria-label={`Da, ${exp.result}`} onClick={() => onChange({ metricProposed: false })}>
                    ✓
                  </button>
                  <button type="button" className="chip !min-h-8" aria-label="Scriu eu numărul" onClick={() => metricInput.current?.focus()}>
                    ✎
                  </button>
                </span>
              ) : null}
              <input ref={metricInput} className="field" value={exp.result} placeholder="ex. ~400 de oferte pe lună" onChange={(e) => onChange({ result: e.target.value })} />
            </label>
          </Tile>

          <Tile n={6} name="Cât ți-a plăcut" done={done.liked} span="md:col-span-2">
            <LikedBars value={exp.enjoyment} onChange={(enjoyment) => onChange({ enjoyment })} />
          </Tile>
        </div>

        {/* Score rail: a sticky bottom bar on phones. */}
        <aside aria-label="Scorul cardului" className="flex flex-col justify-between gap-6 bg-bone p-6 text-[#0a0a0a] max-lg:sticky max-lg:bottom-0 max-lg:z-20 max-lg:flex-row max-lg:items-center max-lg:p-4">
          <div className="flex flex-col gap-3 max-lg:flex-row max-lg:items-center">
            <span className="label !text-[10px] !text-[#0a0a0a] max-lg:hidden">Cardul ăsta</span>
            <span className="display text-[7rem] leading-none tabular-nums !text-[#0a0a0a] max-lg:text-3xl">
              {score.done}/6
            </span>
            <div className="flex gap-[3px] max-lg:hidden" aria-hidden="true">
              {CARD_FIELDS.map((f) => (
                <span key={f} className={`h-2 flex-1 ${done[f] ? "bg-[#0a0a0a]" : "bg-[#0a0a0a]/15"}`} />
              ))}
            </div>
            <ul className="m-0 flex list-none flex-col gap-1 p-0 font-mono text-[12px] max-lg:hidden">
              {CARD_FIELDS.map((f: CardField) => (
                <li key={f}>
                  {done[f] ? "✓" : "○"} {FIELD_NAMES[f].toLowerCase()}
                  {!done[f] && gain[f] ? ` · +${gain[f]}%` : ""}
                </li>
              ))}
              <li>
                {score.metric ? "✓" : "○"} un număr{!score.metric && gain.metric ? ` · +${gain.metric}%` : ""}
              </li>
            </ul>
          </div>
          <div className="flex flex-col gap-3 max-lg:flex-row max-lg:items-center">
            <span className="label !text-[10px] !text-[#0a0a0a] max-lg:hidden">Profil</span>
            <span className="display text-5xl leading-none tabular-nums !text-[#0a0a0a] max-lg:hidden">
              {opened === strength ? `${strength}%` : `${opened} → ${strength}%`}
            </span>
            <button type="button" onClick={lock} className="min-h-12 cursor-pointer border-0 bg-[#0a0a0a] px-5 font-mono text-xs uppercase tracking-[0.14em] text-bone">
              {saved ? "Salvat ✓" : "Salvează ↵"}
            </button>
            {onRemove && (
              <button type="button" onClick={onRemove} className="cursor-pointer border-0 bg-transparent font-mono text-[11px] uppercase tracking-[0.12em] text-[#0a0a0a]/60 underline max-lg:hidden">
                Șterge experiența
              </button>
            )}
          </div>
        </aside>
      </div>
      {exp.enjoyment ? <span className="sr-only" aria-live="polite">{LIKED[exp.enjoyment - 1]}</span> : null}
    </div>
  );
}

/** " în brigadă" for a people fact said of a brigade, " pe zi" for covers a day: what the proposal is about. */
function factNoun(exp: DraftExperience): string {
  const f = strongestFact(exp.facts ?? []);
  if (!f) return "";
  const t = f.text.toLowerCase();
  if (f.kind === "people") return /brigad/.test(t) ? " în brigadă" : /echip|team/.test(t) ? " în echipă" : "";
  if (f.kind === "volume") return /\b(?:a day|pe zi|daily|zilnic)\b/.test(t) ? " pe zi" : /\b(?:a night|pe sear[aă])\b/.test(t) ? " pe seară" : "";
  return "";
}

const MONTH_NAMES = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];

/**
 * "2023 – 2025" then "2025 – prezent": the CV gives only years, so the change
 * of job is put mid-year. A soft chip asks for the real month; the period
 * keeps showing as written.
 */
function HandoverChip({ draft, exp, onChange }: { draft: Draft; exp: DraftExperience; onChange: (patch: Partial<DraftExperience>) => void }) {
  const h = handoverFrom(draft.experiences, exp.id);
  const [open, setOpen] = useState(false);
  if (!h) return null;
  const next = h.next.organization || h.next.role || "următorul job";
  const month = MONTH_NAMES[h.month - 1];
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-body" data-handover>
      {h.confirmed && !open ? (
        <button type="button" className="chip !min-h-8 text-muted" onClick={() => setOpen(true)} title={`Schimbarea spre ${next}`}>
          Spre {next}: {month} {h.year} ✎
        </button>
      ) : (
        <>
          <span className="chip border border-dashed border-line text-muted">
            Luna exactă? propunem {month}
          </span>
          <label className="sr-only" htmlFor={`ho-${exp.id}`}>
            Luna în care ai trecut la {next}, în {h.year}
          </label>
          <select
            id={`ho-${exp.id}`}
            value={h.month}
            onChange={(e) => {
              onChange({ handoverMonth: Number(e.target.value) });
              setOpen(false);
            }}
            className="field !min-h-8 !w-auto !py-0 font-mono text-[11px] uppercase"
          >
            {MONTH_NAMES.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="chip !min-h-8"
            onClick={() => {
              onChange({ handoverMonth: h.month });
              setOpen(false);
            }}
          >
            Da, {month}
          </button>
          <span className="caption w-full">Ai trecut la {next} în {h.year}. Nu se numără de două ori.</span>
        </>
      )}
    </div>
  );
}
