"use client";

import { OccupationProposal } from "./OccupationProposal";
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
  periodLabel,
  Quote,
  quoteOf,
  RangeTrack,
  sharperTitles,
} from "./editor";
import { laneName } from "@/lib/cv/lanes";
import { handoverFrom } from "./master";
import { CARD_FIELDS, cardFields, cardScore, profileStrength, type CardField } from "./strength";

/**
 * The Spec sheet: an existing block on one screen, as tiles that tick
 * themselves off. Every change saves at once; "Salvează" confirms it.
 * r4 F2: compact scale, everything on one 1440×900 screen: three tile
 * columns and the 230 px card column; the tile being worked on carries the
 * selection accent.
 */

function Tile({
  n,
  name,
  done,
  active,
  onEnter,
  place,
  children,
}: {
  n: number;
  name: string;
  done: boolean;
  active: boolean;
  onEnter: () => void;
  place: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={name}
      onFocus={onEnter}
      onPointerDown={onEnter}
      className={`relative flex min-w-0 flex-col gap-3 border border-[#2c2c30] bg-[#131314] px-[18px] py-4 ${active ? "sel-card" : ""} ${place}`}
    >
      <div className="flex items-center justify-between">
        <span className="label !text-[9px]">
          0{n} {name}
        </span>
        <span aria-label={done ? "gata" : "lipsește"} className={`size-2 ${done ? "bg-bone" : "outline outline-1 -outline-offset-1 outline-[#4a4844]"}`} />
      </div>
      {children}
    </section>
  );
}

/** How long "Salvat ✓" shows before the sheet moves on. */
const SAVED_MS = 700;

/** Header of the sheet: where this card is, and the cards around it. */
export interface SheetNav {
  label: string;
  prev?: { name: string; go: () => void };
  next?: { name: string; go: () => void };
}

const VALUE = "display w-full border-0 border-b border-[#3a3a3f] bg-transparent p-0 pb-2 text-[30px] leading-none text-bone outline-none placeholder:text-[#4a4844]";

export function SpecSheet({
  draft,
  exp,
  lang,
  onChange,
  onLock,
  onRemove,
  nav,
  now = new Date(),
}: {
  draft: Draft;
  exp: DraftExperience;
  lang: Lang;
  onChange: (patch: Partial<DraftExperience>) => void;
  onLock: () => void;
  onRemove?: () => void;
  nav?: SheetNav;
  now?: Date;
}) {
  // The profile's strength when the sheet opened: the rail shows "74 → 82%".
  const [opened] = useState(() => profileStrength(draft, now).percent);
  const [ownTitle, setOwnTitle] = useState(false);
  const done = cardFields(exp);
  // The tile being worked on: the one last touched, else the first one still missing.
  const [touched, setTouched] = useState<CardField | null>(null);
  const active = touched ?? CARD_FIELDS.find((f) => !done[f]) ?? null;
  const metricInput = useRef<HTMLInputElement>(null);
  const score = cardScore(exp);
  const gain = gains(draft, exp, now);
  const strength = profileStrength(draft, now).percent;
  const from = firstYear(draft, now);
  const quote = quoteOf(draft, exp);
  const sharper = sharperTitles(exp);
  const name = exp.organization.split(/\s*,\s*|\s+·\s+/)[0] || exp.role;
  const tile = (f: CardField) => ({ done: done[f], active: active === f, onEnter: () => setTouched(f) });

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

  const title = [exp.role, exp.organization].map((x) => x.trim()).filter(Boolean).join(" · ") || "Experiență nouă";

  return (
    <div
      id={`bloc-${exp.id}`}
      className="mx-auto flex w-full max-w-[1120px] scroll-mt-24 flex-col gap-3.5"
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          lock();
        }
      }}
    >
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="caption m-0 !text-[10px]">
            {nav?.label ?? "Experiența"}
            {exp.lane ? ` · ${laneName(exp.lane)}` : ""}
          </p>
          <h3 className="display t-page m-0 mt-1.5 truncate">{title}</h3>
        </div>
        {(nav?.prev || nav?.next) && (
          <div className="flex gap-2">
            {nav.prev && (
              <button type="button" className="btn !min-h-8 !px-2.5 !text-[10px]" onClick={nav.prev.go}>
                ← {nav.prev.name}
              </button>
            )}
            {nav.next && (
              <button type="button" className="btn !min-h-8 !px-2.5 !text-[10px]" onClick={nav.next.go}>
                {nav.next.name} →
              </button>
            )}
          </div>
        )}
      </header>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_1fr_1fr_230px]">
        <Tile n={1} name="Rol" {...tile("role")} place="lg:col-start-1 lg:row-start-1">
          <input
            className={VALUE}
            value={exp.role}
            placeholder="Rolul"
            aria-label="Rol"
            onChange={(e) => {
              setOwnTitle(true);
              onChange({ role: e.target.value });
            }}
          />
          {sharper.length > 0 && !ownTitle && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="caption !text-[9px]">Mai precis?</span>
              {sharper.map((t) => (
                <button key={t} type="button" className="chip !min-h-7 !text-[10px]" onClick={() => onChange({ role: t })}>
                  {t}
                </button>
              ))}
            </div>
          )}
          <OccupationProposal role={exp.role} occupation={exp.occupation} onChange={(occupation) => onChange({ occupation })} />
        </Tile>

        <Tile n={2} name="Tip" {...tile("kind")} place="lg:col-start-2 lg:row-start-1">
          <div
            role="radiogroup"
            aria-label="Tipul experienței (taste 1–6)"
            className="grid grid-cols-2 gap-1"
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
                className={`display min-h-8 cursor-pointer border-0 px-2 text-[14px] ${exp.kind === k ? "bg-bone text-[#0a0a0a] sel-line" : "bg-[#242427] text-bone hover:bg-[#2e2e32]"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Tile>

        <Tile n={3} name="Firmă" {...tile("company")} place="lg:col-start-3 lg:row-start-1">
          <input
            className={VALUE}
            value={exp.organization}
            placeholder={exp.noOrg ? "Fără nume" : "Numele firmei"}
            aria-label="Firmă"
            onChange={(e) => onChange({ organization: e.target.value, noOrg: false })}
          />
          <input
            className="w-full border-0 bg-transparent p-0 text-[13px] text-muted outline-none placeholder:text-[#4a4844] focus:text-ink"
            value={exp.location ?? ""}
            placeholder="+ oraș"
            aria-label="Oraș"
            onChange={(e) => onChange({ location: e.target.value })}
          />
          {exp.secondedFrom !== undefined && (
            <p className="m-0 font-mono text-[9px] uppercase tracking-[.08em] text-muted">Detașare{exp.secondedFrom ? ` de la ${exp.secondedFrom}` : ""}</p>
          )}
          {quote && <p className="label m-0 !text-[9px] !text-bone">✓ Preluat din ce ai scris</p>}
          {quote && <Quote q={quote} />}
          {!exp.organization && (
            <button type="button" className="chip self-start !min-h-7 !text-[10px]" aria-pressed={!!exp.noOrg} onClick={() => onChange({ noOrg: !exp.noOrg })}>
              {exp.noOrg ? "✓ " : ""}Fără nume (freelance / proiect propriu)
            </button>
          )}
        </Tile>

        <Tile n={4} name="Când" {...tile("when")} place="lg:col-span-2 lg:col-start-1 lg:row-start-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="display text-[30px] leading-none">{periodLabel(exp) || "—"}</span>
            <span className="caption !text-[9px]">{durationLabel(exp, now)}</span>
          </div>
          <RangeTrack exp={exp} from={from} onChange={onChange} name={name} now={now} compact />
          <HandoverChip draft={draft} exp={exp} onChange={onChange} />
        </Tile>

        <Tile n={6} name="Cât ți-a plăcut" {...tile("liked")} place="lg:col-start-3 lg:row-start-2 max-lg:order-1">
          <LikedBars value={exp.enjoyment} onChange={(enjoyment) => onChange({ enjoyment })} box={96} />
        </Tile>

        <Tile n={5} name="Ce ai făcut" {...tile("what")} place="lg:col-span-3 lg:col-start-1 lg:row-start-3">
          <ActivityChips exp={exp} lang={lang} onChange={onChange} compact />
          <label className="flex flex-col gap-1">
            <span className="flex items-center justify-between">
              <span className="label !text-[9px]">Un număr</span>
              {gain.metric ? <span className="label !text-[9px] !text-bone">+{gain.metric}% dacă adaugi</span> : null}
            </span>
            {exp.metricProposed && exp.result ? (
              <span className="flex flex-wrap items-center gap-2 border border-dashed border-bone px-3 py-1.5" title={strongestFact(exp.facts ?? [])?.text}>
                <span className="text-sm">{exp.result}{factNoun(exp)}?</span>
                <button type="button" className="chip !min-h-7" aria-label={`Da, ${exp.result}`} onClick={() => onChange({ metricProposed: false })}>
                  ✓
                </button>
                <button type="button" className="chip !min-h-7" aria-label="Scriu eu numărul" onClick={() => metricInput.current?.focus()}>
                  ✎
                </button>
              </span>
            ) : null}
            <input ref={metricInput} className="field !py-2 !text-[13px]" value={exp.result} placeholder="ex. ~400 de oferte pe lună" onChange={(e) => onChange({ result: e.target.value })} />
          </label>
        </Tile>

        {/* The card column ("paper"); a sticky bottom bar on phones. */}
        <aside
          aria-label="Scorul cardului"
          className="flex flex-col gap-4 bg-bone p-[18px] text-[#0a0a0a] lg:col-start-4 lg:row-span-3 lg:row-start-1 max-lg:sticky max-lg:bottom-0 max-lg:z-20 max-lg:order-2 max-lg:flex-row max-lg:items-center max-lg:justify-between max-lg:p-3"
        >
          <div className="flex flex-col gap-2.5 max-lg:flex-row max-lg:items-center">
            <span className="label !text-[9px] !text-[#555] max-lg:hidden">Cardul ăsta</span>
            <span className="display text-[56px] leading-none tabular-nums !text-[#0a0a0a] max-lg:text-3xl">
              {score.done}/6
            </span>
            <div className="flex gap-[3px] max-lg:hidden" aria-hidden="true">
              {CARD_FIELDS.map((f) => (
                <span key={f} className={`h-[5px] flex-1 ${done[f] ? "bg-[#0a0a0a]" : "bg-[#0a0a0a]/25"}`} />
              ))}
            </div>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 font-mono text-[11px] leading-[1.7] max-lg:hidden">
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
          <div className="flex flex-col gap-2 lg:mt-auto max-lg:flex-row max-lg:items-center">
            <span className="label !text-[9px] !text-[#555] max-lg:hidden">Profil</span>
            <span className="display t-num tabular-nums !text-[#0a0a0a] max-lg:hidden">
              {opened === strength ? `${strength}%` : `${opened} → ${strength}%`}
            </span>
            <button type="button" onClick={lock} className="min-h-11 cursor-pointer border-0 bg-[#0a0a0a] px-5 font-mono text-[10.5px] uppercase tracking-[0.18em] text-bone">
              {saved ? "Salvat ✓" : "Salvează ↵"}
            </button>
            {onRemove && (
              <button type="button" onClick={onRemove} className="cursor-pointer border-0 bg-transparent font-mono text-[10px] uppercase tracking-[0.12em] text-[#0a0a0a]/60 underline max-lg:hidden">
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
