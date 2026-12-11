"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Pills } from "@/components/controls";
import { placeKey, placeLabel, type Place } from "@/lib/geo/types";
import {
  AVAILABILITY,
  AVAILABILITY_LABELS,
  STUDENT_LABELS,
  STUDENT_STATUS,
  type StudentStatus,
  CEFR_LEVELS,
  CURRENCIES,
  EMPLOYMENT_LABELS,
  EMPLOYMENT_TYPES,
  EUR_PER,
  HOURS_PER_MONTH,
  LANGUAGES,
  SALARY_RANGE,
  WORK_MODE_LABELS,
  WORK_MODES,
  languageName,
  type About,
  type CefrLevel,
  type Salary,
} from "@/lib/quiz/about";
import { fmtNumber } from "@/lib/dates";
import { ScopeChips } from "@/components/ScopeChips";
import type { JobScope } from "@/lib/jobs/sources/types";

/**
 * Quiz step "Despre tine". Nothing here is typed free: places come from the
 * GeoNames list, the rest from fixed options, so every answer can filter jobs.
 */
export function AboutStep({ about, onChange, scope, onScope }: { about: About; onChange: (a: About) => void; scope: JobScope; onScope: (s: JobScope) => void }) {
  const set = (patch: Partial<About>) => onChange({ ...about, ...patch });
  return (
    <section className="neu flex flex-col gap-7 rounded-none p-6">
      <Group label="Unde vrei să lucrezi" hint="Alege din listă orașe, regiuni sau țări. Poți alege mai multe.">
        <PlacePicker value={about.locations} onChange={(locations) => set({ locations })} />
        {/* Where to search, next to the places: asked once, here (C2; it used to repeat on Obiective). */}
        <ScopeChips scope={scope} onChange={onScope} />
        <div className="flex flex-col gap-2 pt-1">
          <Check
            checked={about.relocate}
            onChange={(relocate) => set({ relocate, needsAccommodation: relocate && about.needsAccommodation })}
            label="Mă pot muta pentru job"
            hint="Primești și joburi din restul țărilor alese, nu doar din orașele tale."
          />
          {about.relocate && (
            <div className="pl-8">
              <Check checked={about.needsAccommodation} onChange={(needsAccommodation) => set({ needsAccommodation })} label="Doar dacă angajatorul oferă cazare" />
            </div>
          )}
        </div>
      </Group>

      <Group label="Limbi" hint="Cu nivelul CEFR. Din CV le completăm singuri, dacă le găsim.">
        <LanguagePicker value={about.languages} onChange={(languages) => set({ languages })} />
      </Group>

      <div className="grid gap-7 md:grid-cols-2">
        <Group label="Mod de lucru" hint="Nimic ales înseamnă oricare.">
          <MultiChips options={WORK_MODES} labels={WORK_MODE_LABELS} value={about.workModes} onChange={(workModes) => set({ workModes })} />
        </Group>
        <Group label="Tip de angajare" hint="Nimic ales înseamnă oricare.">
          <MultiChips options={EMPLOYMENT_TYPES} labels={EMPLOYMENT_LABELS} value={about.employmentTypes} onChange={(employmentTypes) => set({ employmentTypes })} />
        </Group>
      </div>

      <Group label="Salariu minim" hint="Net. Joburile cu salariu scris sub el nu apar; cele fără salariu scris rămân.">
        <SalaryField value={about.minSalary} onChange={(minSalary) => set({ minSalary })} />
      </Group>

      <Group label="Când poți începe">
        <Pills
          label="Când poți începe"
          value={about.availability}
          onChange={(availability) => set({ availability })}
          options={AVAILABILITY.map((a) => ({ value: a, label: AVAILABILITY_LABELS[a] }))}
        />
      </Group>

      <Group label="Ești student acum?" hint="Joburile „Working Student” și stagiile cer de obicei să fii înmatriculat.">
        <Pills<StudentStatus>
          label="Ești student acum?"
          // Unset until answered: no pill is on.
          value={about.studentStatus as StudentStatus}
          onChange={(studentStatus) => set({ studentStatus })}
          options={STUDENT_STATUS.map((v) => ({ value: v, label: STUDENT_LABELS[v] }))}
        />
      </Group>
    </section>
  );
}

function Group({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1">
        <span className="label">{label}</span>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Check({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-accent" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex flex-col gap-0.5">
        <span className="text-ink">{label}</span>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

function MultiChips<T extends string>({ options, labels, value, onChange }: { options: readonly T[]; labels: Record<T, string>; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            className="chip min-h-11"
            onClick={() => onChange(on ? value.filter((v) => v !== o) : options.filter((x) => x === o || value.includes(x)))}
          >
            {labels[o]}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- places ---------- */

function PlacePicker({ value, onChange }: { value: Place[]; onChange: (v: Place[]) => void }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const chosen = new Set(value.map(placeKey));
  const shown = options.filter((p) => !chosen.has(placeKey(p)));

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      fetch(`/api/places?q=${encodeURIComponent(query)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<Place[]>) : []))
        .then((list) => {
          setOptions(list);
          setActive(0);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 150);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, open]);

  const pick = (p: Place) => {
    onChange([...value, p]);
    setQuery("");
    setActive(0);
    // Closed after each pick, so the list never covers the fields below it; typing opens it again.
    setOpen(false);
    inputRef.current?.focus();
  };

  return (
    <div className="flex flex-col gap-2.5">
      {value.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Locuri alese">
          {value.map((p) => (
            <li key={placeKey(p)}>
              <button
                type="button"
                className="chip min-h-11"
                aria-pressed
                aria-label={`Scoate ${placeLabel(p)}`}
                onClick={() => onChange(value.filter((x) => placeKey(x) !== placeKey(p)))}
              >
                {placeLabel(p)} <span aria-hidden>✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <input
          ref={inputRef}
          className="field"
          role="combobox"
          aria-expanded={open && shown.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined}
          aria-autocomplete="list"
          aria-label="Caută un oraș, o regiune sau o țară"
          placeholder="ex. București, Italia, Remote"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, shown.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              // Only a place from the list can be saved: Enter picks the highlighted one.
              e.preventDefault();
              if (open && shown[active]) pick(shown[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
            } else if (e.key === "Backspace" && !query && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
        />
        {open && (shown.length > 0 || (query.trim().length >= 2 && !loading)) && (
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label="Sugestii"
            className="absolute inset-x-0 top-full z-20 m-0 mt-1 max-h-80 list-none overflow-y-auto border border-line bg-seam p-1 shadow-2xl"
          >
            {shown.map((p, i) => (
              <li
                key={placeKey(p)}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 text-sm ${i === active ? "bg-accent-soft text-ink" : "text-body"}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(p)}
              >
                <span>{placeLabel(p)}</span>
                {(p.type === "remote" || p.type === "eu") && <span className="caption">opțiune</span>}
              </li>
            ))}
            {!shown.length && <li className="px-3 py-3 text-sm text-muted">Niciun loc găsit. Încearcă orașul mare cel mai apropiat sau țara.</li>}
          </ul>
        )}
      </div>
      <p className="caption m-0">Locuri din GeoNames · CC BY 4.0</p>
    </div>
  );
}

/* ---------- languages ---------- */

const LEVEL_LABEL = (l: CefrLevel) => (l === "nativ" ? "Nativ" : l);

function LanguagePicker({ value, onChange }: { value: About["languages"]; onChange: (v: About["languages"]) => void }) {
  const [code, setCode] = useState("");
  const [level, setLevel] = useState<CefrLevel>("B2");
  const levelRef = useRef<HTMLSelectElement>(null);
  const free = LANGUAGES.filter(([c]) => !value.some((l) => l.code === c));
  return (
    <div className="flex flex-col gap-3">
      {value.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Limbi alese">
          {value.map((l) => (
            <li key={l.code} className="neu-sm flex min-h-11 items-center gap-2 pl-3 text-sm">
              <span className="text-ink">{languageName(l.code)}</span>
              <select
                className="min-h-9 cursor-pointer border-0 bg-transparent font-mono text-xs text-ink"
                aria-label={`Nivelul la ${languageName(l.code)}`}
                value={l.level}
                onChange={(e) => onChange(value.map((x) => (x.code === l.code ? { ...x, level: e.target.value as CefrLevel } : x)))}
              >
                {CEFR_LEVELS.map((c) => (
                  <option key={c} value={c}>{LEVEL_LABEL(c)}</option>
                ))}
              </select>
              <button
                type="button"
                className="min-h-11 min-w-11 cursor-pointer border-0 bg-transparent text-muted hover:text-ink"
                aria-label={`Scoate ${languageName(l.code)}`}
                onClick={() => onChange(value.filter((x) => x.code !== l.code))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="field w-auto min-w-48"
          aria-label="Limbă"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            // The language is picked: the level comes next (C2).
            if (e.target.value) levelRef.current?.focus();
          }}
        >
          <option value="">Alege întâi limba…</option>
          {free.map(([c, name]) => (
            <option key={c} value={c}>{name}</option>
          ))}
        </select>
        <select ref={levelRef} className="field w-auto" aria-label="Nivel" value={level} onChange={(e) => setLevel(e.target.value as CefrLevel)}>
          {CEFR_LEVELS.map((c) => (
            <option key={c} value={c}>{LEVEL_LABEL(c)}</option>
          ))}
        </select>
        <button
          type="button"
          className="btn"
          disabled={!code}
          title={code ? undefined : "Alege întâi limba"}
          onClick={() => {
            onChange([...value, { code, level }]);
            setCode("");
          }}
        >
          + Adaugă
        </button>
      </div>
    </div>
  );
}

/* ---------- salary ---------- */

const fmt = (n: number) => fmtNumber(n);

/** Same amount in another currency or period, rounded to that slider's step. */
function convert(s: Salary, currency: Salary["currency"], period: Salary["period"]): Salary {
  const eurMonth = s.amount * EUR_PER[s.currency] * (s.period === "ora" ? HOURS_PER_MONTH : 1);
  const raw = eurMonth / EUR_PER[currency] / (period === "ora" ? HOURS_PER_MONTH : 1);
  const [max, step] = SALARY_RANGE[period][currency];
  return { amount: Math.min(max, Math.round(raw / step) * step), currency, period };
}

function SalaryField({ value, onChange }: { value: Salary; onChange: (s: Salary) => void }) {
  const [max, step] = SALARY_RANGE[value.period][value.currency];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <output className="display text-[40px] leading-none" aria-live="polite">
          {value.amount ? `${fmt(value.amount)} ${value.currency}` : "Fără minim"}
          {value.amount > 0 && <span className="caption ml-2 align-middle">{value.period === "ora" ? "/ oră" : "/ lună"}</span>}
        </output>
        <div className="flex flex-wrap gap-2">
          <Pills label="Moneda" value={value.currency} onChange={(c) => onChange(convert(value, c, value.period))} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
          <Pills
            label="Perioada"
            value={value.period}
            onChange={(p) => onChange(convert(value, value.currency, p))}
            options={[
              { value: "luna", label: "Pe lună" },
              { value: "ora", label: "Pe oră" },
            ]}
          />
        </div>
      </div>
      <input
        type="range"
        className="w-full cursor-pointer accent-accent"
        min={0}
        max={max}
        step={step}
        value={value.amount}
        aria-label="Salariu minim"
        aria-valuetext={value.amount ? `${fmt(value.amount)} ${value.currency} ${value.period === "ora" ? "pe oră" : "pe lună"}` : "Fără minim"}
        onChange={(e) => onChange({ ...value, amount: Number(e.target.value) })}
      />
      <div className="caption flex justify-between">
        <span>0</span>
        <span>{fmt(max)} {value.currency}</span>
      </div>
    </div>
  );
}
