"use client";

import { durationText, handleLabel, offersStillThere } from "./periodText";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { activityHits, suggestActivities, summaryFrom } from "@/lib/cv/activities";
import type { Lang } from "@/lib/cv/freetext";
import { laneName } from "@/lib/cv/lanes";
import { fold } from "@/lib/cv/rules/text";
import type { ExperienceKind } from "@/lib/quiz/schema";
import type { Draft, DraftExperience } from "./draft";
import { periodLabel, periodPatch } from "./master";
import { CARD_FIELDS, cardFields, profileStrength, type CardField } from "./strength";

/**
 * The pieces the Deck (add) and the Spec sheet (edit) share: one data model,
 * one set of rules, two ways in.
 */

export const KINDS: [ExperienceKind, string][] = [
  ["job", "Job"],
  ["freelance", "Freelance"],
  ["stagiu", "Stagiu"],
  ["proiect", "Proiect"],
  ["voluntariat", "Voluntariat"],
  ["curs", "Studii"],
];

export const FIELD_NAMES: Record<CardField, string> = {
  role: "Rol",
  kind: "Tip",
  company: "Firmă",
  when: "Când",
  what: "Ce ai făcut",
  liked: "Cât ți-a plăcut",
};

export const LIKED = ["N-am suportat", "Așa și așa", "OK", "Mi-a plăcut", "Mi-a plăcut mult"];

// ---------- strength of the missing pieces ----------

/** What filling each missing field (and the one number) would add to the profile, in points. */
export function gains(draft: Draft, exp: DraftExperience, now = new Date()): Partial<Record<CardField | "metric", number>> {
  const base = profileStrength(draft, now).percent;
  const fill: Record<CardField | "metric", Partial<DraftExperience>> = {
    role: { role: "x" },
    kind: {},
    company: { noOrg: true },
    when: { startYear: String(now.getFullYear()), ongoing: true },
    what: { activities: ["x"] },
    liked: { enjoyment: 3 },
    metric: { result: "1" },
  };
  const done = cardFields(exp);
  const out: Partial<Record<CardField | "metric", number>> = {};
  for (const k of [...CARD_FIELDS, "metric"] as const) {
    if (k !== "metric" && done[k]) continue;
    if (k === "metric" && /\d/.test(exp.result)) continue;
    const after = { ...draft, experiences: draft.experiences.map((e) => (e.id === exp.id ? { ...e, ...fill[k] } : e)) };
    out[k] = profileStrength(after, now).percent - base;
  }
  return out;
}

// ---------- activities ----------

/** Picking a chip changes the summary too, unless the person wrote their own words. */
export function withActivities(exp: DraftExperience, activities: string[], lang: Lang): Partial<DraftExperience> {
  const own = exp.description.trim() && !exp.descriptionAuto;
  return own ? { activities } : { activities, description: summaryFrom(activities, lang), descriptionAuto: true };
}

/** `compact`: the Spec sheet's scale (F2), 14 px chips; the Deck keeps the big ones. */
export function ActivityChips({ exp, onChange, compact = false }: { exp: DraftExperience; lang?: Lang; onChange: (p: Partial<DraftExperience>) => void; compact?: boolean }) {
  // The chips speak the UI's language (Romanian), whatever the CV's (B4).
  const lang: Lang = "ro";
  const picked = exp.activities ?? [];
  const sector = (exp as { sector?: string }).sector;
  const offered = suggestActivities({ ...exp, sector }, lang, picked, 6);
  const hits = activityHits({ ...exp, sector });
  const toggle = (a: string) => onChange(withActivities(exp, picked.includes(a) ? picked.filter((x) => x !== a) : [...picked, a], lang));
  return (
    <div className={`flex flex-col ${compact ? "gap-2" : "gap-3"}`}>
      <div className={`grid grid-cols-1 sm:grid-cols-3 ${compact ? "gap-1" : "gap-[3px]"}`}>
        {[...picked, ...offered].map((a) => {
          const on = picked.includes(a);
          return (
            <button
              key={a}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(a)}
              className={`display cursor-pointer border-0 text-left leading-tight ${compact ? "min-h-10 px-2.5 py-1.5 text-[14px]" : "min-h-14 px-3 py-2 text-[clamp(1rem,1.6vw,1.35rem)]"} ${on ? "bg-bone text-[#0a0a0a] sel-line" : "bg-[#2b2a27] text-bone hover:bg-[#34332f]"}`}
            >
              <span aria-hidden="true">{on ? "✓ " : "+ "}</span>
              {a}
            </button>
          );
        })}
      </div>
      {hits.length > 0 && (
        <p className={`caption m-0 ${compact ? "!text-[9px]" : ""}`}>
          Sugerate din {hits.map((h) => `„${h}”`).join(hits.length > 1 ? ", " : "").replace(/, („[^”]+”)$/, " și $1")}
        </p>
      )}
      <input
        className={`field ${compact ? "!py-2 !text-[13px]" : ""}`}
        placeholder="+ cu cuvintele tale… (Enter)"
        aria-label="Adaugă o activitate cu cuvintele tale"
        onKeyDown={(e) => {
          const v = e.currentTarget.value.trim();
          if (e.key === "Enter" && v) {
            e.preventDefault();
            if (!picked.some((p) => fold(p) === fold(v))) onChange(withActivities(exp, [...picked, v], lang));
            e.currentTarget.value = "";
          }
        }}
      />
    </div>
  );
}

// ---------- liked ----------

/** Five rising bars, 1..5. Keys 1-5 pick. `ghost` outlines a proposed answer (the skills shelf: what the evidence says). */
export function LikedBars({
  value,
  onChange,
  box = 144,
  step = 0.16,
  base = 0.2,
  label = "Cât ți-a plăcut",
  names = LIKED,
  ghost = null,
  hint = "alege 1–5",
}: {
  value: number | null;
  onChange: (n: number) => void;
  box?: number;
  step?: number;
  base?: number;
  label?: string;
  names?: readonly string[];
  ghost?: number | null;
  hint?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(e) => {
        const n = Number(e.key);
        if (n >= 1 && n <= 5) {
          e.preventDefault();
          onChange(n);
        }
      }}
      className="flex flex-col gap-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bone"
    >
      <div className="flex items-end" style={{ height: box, gap: 3 }}>
        {names.map((name, i) => {
          const n = i + 1;
          const on = value !== null && n <= value;
          const shade = !on && ghost !== null && n <= ghost;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={`${n} din 5: ${name}`}
              tabIndex={-1}
              onClick={() => onChange(n)}
              className={`flex-1 cursor-pointer transition-colors ${on ? "border-0 bg-bone" : shade ? "border border-dashed border-bone/60 bg-[#2b2a27]" : "border-0 bg-[#2b2a27] hover:bg-[#34332f]"} ${value === n ? "sel-card" : ""}`}
              style={{ height: `${(base + step * i) * 100}%` }}
            />
          );
        })}
      </div>
      <p className="caption m-0">{value ? names[value - 1] : hint}</p>
    </div>
  );
}

// ---------- when ----------

const monthOf = (y: string | number, m?: number | null) => Number(y) * 12 + ((m ?? 1) - 1);
const ym = (n: number) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;

/** "3 ani 2 luni", "câteva luni" for a one-year role: see periodText. */
export const durationLabel = durationText;

/**
 * The period as a track with two handles. Handles snap to months; arrows move
 * the focused one by a month, Shift+arrows by a year; "Încă acolo" ends it now.
 */
export function RangeTrack({ exp, from, onChange, name, now = new Date(), compact = false }: { exp: DraftExperience; from: number; onChange: (p: Partial<DraftExperience>) => void; name?: string; now?: Date; compact?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const lo = from * 12;
  const hi = now.getFullYear() * 12 + now.getMonth();
  const span = hi - lo + 1;
  const has = !!exp.startYear;
  const start = has ? monthOf(exp.startYear, exp.startMonth) : hi - 12;
  const end = exp.ongoing ? hi : has ? monthOf(exp.endYear || exp.startYear, exp.endMonth ?? (exp.endYear ? 12 : (exp.startMonth ?? 12))) : hi;
  const pct = (m: number) => ((Math.min(Math.max(m, lo), hi) - lo) / span) * 100;

  // The handle that didn't move keeps how it was written: a year-only start stays year-only, not January.
  const startText = () => (exp.startMonth ? ym(start) : exp.startYear);
  const endText = () => (exp.endMonth || !exp.endYear ? ym(end) : exp.endYear);
  const set = (s: number, e: number, ongoing = exp.ongoing && e >= hi) => {
    const [a, b] = [Math.max(lo, Math.min(s, e)), Math.min(hi, Math.max(s, e))];
    onChange(periodPatch(a === start && has ? startText() : ym(a), ongoing ? null : b === end && has && !exp.ongoing ? endText() : ym(b), ongoing));
  };
  const at = (x: number) => {
    const r = track.current!.getBoundingClientRect();
    return lo + Math.round(((x - r.left) / r.width) * (span - 1));
  };
  const drag = (which: "start" | "end") => (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: globalThis.PointerEvent) => (which === "start" ? set(at(ev.clientX), end) : set(start, at(ev.clientX), at(ev.clientX) >= hi));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const keys = (which: "start" | "end") => (e: KeyboardEvent<HTMLButtonElement>) => {
    const d = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    const by = d * (e.shiftKey ? 12 : 1);
    if (which === "start") set(start + by, end);
    else set(start, end + by, end + by >= hi);
  };
  const years = Array.from({ length: now.getFullYear() - from + 1 }, (_, i) => from + i);

  return (
    <div className="flex flex-col gap-2">
      <div ref={track} className={`relative bg-[#121211] ${compact ? "h-8" : "h-14"}`}>
        {has && (
          <div className="absolute inset-y-0 flex items-center overflow-hidden bg-bone px-3" style={{ left: `${pct(start)}%`, width: `${Math.max(pct(end + 1) - pct(start), 1)}%` }}>
            <span className={`display truncate text-[#0a0a0a] ${compact ? "text-[12px]" : "text-[15px]"}`}>{name}</span>
          </div>
        )}
        {(["start", "end"] as const).map((w) => (
          <button
            key={w}
            type="button"
            aria-label={handleLabel(exp, w)}
            onPointerDown={drag(w)}
            onKeyDown={keys(w)}
            className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none border-2 border-[#0a0a0a] bg-bone p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone"
            style={{ left: `${w === "start" ? pct(start) : pct(end + 1)}%` }}
          />
        ))}
      </div>
      <div className="relative h-5" aria-hidden="true">
        {years.map((y) => (
          <span key={y} className="absolute top-0 flex flex-col" style={{ left: `${pct(y * 12)}%` }}>
            <span className="block h-2 w-0.5 bg-bone" />
            {(y === from || y === now.getFullYear() || years.length < 14 || y % 2 === 0) && (
              // On a phone only every other year has room for its label.
              <span className={`label pl-1 ${compact ? "!text-[8px]" : "!text-[10px]"} ${y !== from && y !== now.getFullYear() && y % 2 !== 0 ? "max-md:hidden" : ""} ${y === now.getFullYear() - 1 ? "max-md:hidden" : ""}`}>{y}</span>
            )}
          </span>
        ))}
      </div>
      {/* Not for a role that already ended, nor a seasonal one (C3). */}
      {offersStillThere(exp, now) && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="chip" aria-pressed={exp.ongoing} onClick={() => onChange(exp.ongoing ? periodPatch(startText(), ym(hi), false) : periodPatch(startText(), null, true))}>
            {exp.ongoing ? "✓ Încă acolo" : "Încă acolo"}
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- mini timeline ----------

/** The timeline in small: one 40 px row per lane, the block in focus in bone. */
export function MiniTimeline({ draft, focus, label, from, now = new Date(), drop = false }: { draft: Draft; focus: string; label?: string; from: number; now?: Date; drop?: boolean }) {
  const lo = from * 12;
  const hi = now.getFullYear() * 12 + now.getMonth();
  const span = hi - lo + 1;
  const pct = (m: number) => ((Math.min(Math.max(m, lo), hi) - lo) / span) * 100;
  const dated = draft.experiences.filter((e) => e.startYear);
  const lanes = [...new Set(dated.map((e) => e.lane ?? "altele"))];
  const focusLane = draft.experiences.find((e) => e.id === focus)?.lane ?? "altele";
  const fresh = drop && dated.filter((e) => (e.lane ?? "altele") === focusLane).length === 1;
  return (
    <div className="flex flex-col" style={{ gap: 3 }} aria-label="Linia timpului, în mic">
      {lanes.map((lane) => (
        <div key={lane} className={`grid grid-cols-[7rem_minmax(0,1fr)] ${drop && lane === focusLane && fresh ? "tl-lane-in" : ""}`} style={{ gap: 3 }}>
          <div className="flex flex-col justify-center bg-[#1a1918] px-3 py-1">
            <span className="display truncate text-[13px]">{laneName(lane)}</span>
            {drop && lane === focusLane && fresh && <span className="label !text-[8px] !text-bone">culoar nou deblocat</span>}
          </div>
          <div className="relative h-10 bg-[#121211]">
            {dated
              .filter((e) => (e.lane ?? "altele") === lane)
              .map((e) => {
                const a = monthOf(e.startYear, e.startMonth);
                const b = e.ongoing ? hi : monthOf(e.endYear || e.startYear, e.endMonth ?? 12);
                const on = e.id === focus;
                return (
                  <div
                    key={e.id}
                    className={`absolute inset-y-1 overflow-hidden border-r-[3px] border-[#121211] px-1.5 ${on ? `z-10 bg-bone text-[#0a0a0a] ${drop ? "lock-drop" : ""}` : "bg-[#2b2a27] text-bone/70"}`}
                    style={{ left: `${pct(a)}%`, width: `${Math.max(pct(b + 1) - pct(a), 0.8)}%` }}
                  >
                    {on && <span className="display block truncate pt-1 text-[12px] !text-[#0a0a0a]">{label ?? e.organization ?? e.role}</span>}
                  </div>
                );
              })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The first year to draw from: the earliest start, at least 10 years back. */
export const firstYear = (draft: Draft, now = new Date()) =>
  Math.min(now.getFullYear() - 10, ...draft.experiences.filter((e) => e.startYear).map((e) => Number(e.startYear)));

/** The sentence a company was picked up from, with the name to highlight. */
export function quoteOf(draft: Draft, exp: DraftExperience): { text: string; at: number; len: number } | null {
  if (!exp.organization) return null;
  const ids = new Set(exp.mergedFrom ?? []);
  for (const s of draft.sources ?? []) {
    if (s.kind !== "text") continue;
    for (const e of s.entries) {
      if (!ids.has(e.id)) continue;
      const text = e.description;
      const at = fold(text).indexOf(fold(exp.organization));
      if (at >= 0) return { text, at, len: exp.organization.length };
    }
  }
  return null;
}

export function Quote({ q }: { q: { text: string; at: number; len: number } }) {
  return (
    <div className="border-l-2 border-bone py-1 pl-3">
      <p className="label m-0 !text-[9px]">Găsit în ce ai scris</p>
      <p className="m-0 mt-1 font-mono text-[13px] leading-relaxed text-body">
        {q.text.slice(0, q.at)}
        <mark className="bg-bone px-0.5 text-[#0a0a0a]">{q.text.slice(q.at, q.at + q.len)}</mark>
        {q.text.slice(q.at + q.len)}
      </p>
    </div>
  );
}

/** "Sharper title?": the role with what the work was about in front, "CRM Analyst". */
export function sharperTitles(exp: DraftExperience): string[] {
  const Q: Record<string, string> = { crm: "CRM", hubspot: "CRM", salesforce: "CRM", sales: "Sales", vanzari: "Sales", data: "Data", date: "Data", analytics: "Data", marketing: "Marketing", solar: "Solar", fotovoltaic: "Solar", fotovoltaice: "Solar", energy: "Energy", web: "Web", events: "Events", event: "Events" };
  const role = exp.role.trim();
  if (!role || role.split(/\s+/).length > 3) return [];
  const sector = (exp as { sector?: string }).sector;
  const quals = [...new Set(activityHits({ ...exp, sector }).map((h) => Q[h]).filter((q): q is string => !!q))];
  return quals.filter((q) => !fold(role).includes(fold(q))).slice(0, 2).map((q) => `${q} ${role}`);
}

export { periodLabel };

/**
 * A number that counts up to its value over 0.6 s (at once when motion is
 * reduced). Given `start`, it counts from there on mount: "74 → 82".
 */
export function useCountUp(value: number, start?: number) {
  const [shown, setShown] = useState(start ?? value);
  const from = useRef(start ?? value);
  useEffect(() => {
    if (from.current === value) return;
    const a = from.current;
    from.current = value;
    const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = instant ? 1 : Math.min(1, (t - t0) / 600);
      setShown(a + (value - a) * (1 - (1 - k) ** 3));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}
