"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CEFR_LEVELS, CURRENCIES, type CefrLevel, type Currency } from "@/lib/quiz/about";
import { CONTRACT_LABELS, CONTRACTS, COUNTRY_LABELS, REMOTE_LABELS, REMOTE_PREFS, SEARCH_COUNTRIES, SENIORITIES, type SearchCountry, type Seniority, type SimpleProfile } from "@/lib/simple/profile";
import { demoProfileAction, saveProfileAction } from "./actions";
import { ChipInput } from "./ChipInput";

/**
 * The simple flow's only setup screen: upload the CV, then check what was
 * understood and what will be searched, on one page. Nothing is saved until
 * "Caută joburi".
 */
export function StartFlow({ initial }: { initial: SimpleProfile | null }) {
  const [profile, setProfile] = useState<SimpleProfile | null>(initial);
  return profile ? (
    <Confirm profile={profile} onChange={setProfile} onRestart={() => setProfile(null)} />
  ) : (
    <Upload onRead={setProfile} />
  );
}

const CV_MAX_BYTES = 5 * 1024 * 1024;

/** The CV, read here in the browser by the rules in lib/cv/rules: the file is never sent anywhere. */
async function readCvFile(file: File): Promise<SimpleProfile | string> {
  if (file.size > CV_MAX_BYTES) return "Fișierul e prea mare (maxim 5 MB).";
  if (!/\.(pdf|docx|txt|md)$/i.test(file.name)) return "Încarcă CV-ul ca PDF, Word (.docx) sau text.";
  const [{ parseCvFile, toCvImport }, { learned }, { profileFromCv }] = await Promise.all([
    import("@/lib/cv/rules"),
    import("@/lib/cv/rules/learn"),
    import("@/lib/simple/fromCv"),
  ]);
  const parsed = await parseCvFile(file, { learned: learned() });
  if (parsed.scanned) return "CV-ul pare scanat (o poză): nu are text de citit. Încarcă varianta exportată din Word sau Google Docs.";
  return profileFromCv(toCvImport(parsed));
}

function Upload({ onRead }: { onRead: (p: SimpleProfile) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="neu flex flex-col gap-5 p-6">
      <form
        className="flex flex-col items-start gap-4"
        action={(form) =>
          start(async () => {
            setError(null);
            const file = form.get("cv");
            if (!(file instanceof File) || !file.size) return setError("Alege un fișier.");
            try {
              const r = await readCvFile(file);
              if (typeof r === "string") setError(r);
              else onRead(r);
            } catch (e) {
              console.error("CV read failed", e);
              setError("CV-ul nu a putut fi citit. Încearcă alt fișier sau completează direct.");
            }
          })
        }
      >
        <label className="label w-full">
          CV-ul tău (PDF, Word sau text, maxim 5 MB)
          <input name="cv" type="file" accept=".pdf,.docx,.txt,.md,application/pdf" required className="field" disabled={pending} />
        </label>
        <button className="btn-primary" disabled={pending}>
          {pending ? "Citesc CV-ul…" : "Citește CV-ul"}
        </button>
        <p className="m-0 text-sm text-muted">Îl citim aici, în browser. Fișierul nu pleacă nicăieri.</p>
        {error && (
          <p role="alert" className="m-0 text-sm text-danger">
            {error}
          </p>
        )}
      </form>
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <p className="m-0 text-sm text-body">N-ai CV-ul la îndemână?</p>
        <button type="button" className="btn" disabled={pending} onClick={() => onRead(emptyProfile())}>
          Completez eu
        </button>
        <button type="button" className="btn" disabled={pending} onClick={() => start(async () => onRead(await demoProfileAction()))}>
          Profilul de exemplu
        </button>
      </div>
    </section>
  );
}

const emptyProfile = (): SimpleProfile => ({
  person: { name: "", headline: "", seniority: "junior", yearsExperience: 0, languages: [{ code: "ro", level: "nativ" }], skills: [], experiences: [] },
  search: { titles: [], cities: [], country: "ro", remote: "also", contracts: [], minSalary: null, exclude: [] },
});

const SENIORITY_LABELS: Record<Seniority, string> = { intern: "Intern / fără experiență", junior: "Junior", mid: "Mid", senior: "Senior", lead: "Lead / conduce oameni" };

function Confirm({ profile, onChange, onRestart }: { profile: SimpleProfile; onChange: (p: SimpleProfile) => void; onRestart: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const person = (patch: Partial<SimpleProfile["person"]>) => onChange({ ...profile, person: { ...profile.person, ...patch } });
  const search = (patch: Partial<SimpleProfile["search"]>) => onChange({ ...profile, search: { ...profile.search, ...patch } });
  const p = profile.person;
  const s = profile.search;

  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveProfileAction(profile);
      if ("error" in r) setError(r.error);
      else router.push("/cauta");
    });

  return (
    <div className="flex flex-col gap-6">
      <section className="neu flex flex-col gap-5 p-6" aria-labelledby="about-you">
        <div className="flex flex-col gap-1">
          <h2 id="about-you" className="m-0 text-xl">Ce am înțeles despre tine</h2>
          <p className="m-0 text-sm text-body">Corectează orice e greșit: căutarea pornește de aici.</p>
        </div>
        <label className="label">
          Pe scurt
          <input className="field" value={p.headline} maxLength={160} onChange={(e) => person({ headline: e.target.value })} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="label">
            Nivel
            <select className="field" value={p.seniority} onChange={(e) => person({ seniority: e.target.value as Seniority })}>
              {SENIORITIES.map((l) => (
                <option key={l} value={l}>
                  {SENIORITY_LABELS[l]}
                </option>
              ))}
            </select>
          </label>
          <label className="label">
            Ani de experiență
            <input
              className="field"
              type="number"
              min={0}
              max={60}
              value={p.yearsExperience}
              onChange={(e) => person({ yearsExperience: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })}
            />
          </label>
        </div>
        <ChipInput label="Skilluri" values={p.skills} onChange={(skills) => person({ skills })} placeholder="Adaugă un skill și apasă Enter" max={40} />
        <Languages value={p.languages} onChange={(languages) => person({ languages })} />
        {p.experiences.length > 0 && (
          <details className="text-sm text-body">
            <summary className="label cursor-pointer">Experiențe citite din CV ({p.experiences.length})</summary>
            <ul className="mt-3 flex list-none flex-col gap-3 p-0">
              {p.experiences.map((e, i) => (
                <li key={i}>
                  <span className="text-ink">{e.title}</span>
                  {e.company && ` · ${e.company}`} · <span className="text-muted">{e.period}</span>
                  {e.summary && <p className="m-0 mt-1">{e.summary}</p>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="neu flex flex-col gap-5 p-6" aria-labelledby="what-you-want">
        <div className="flex flex-col gap-1">
          <h2 id="what-you-want" className="m-0 text-xl">Ce cauți</h2>
          <p className="m-0 text-sm text-body">Tot ce alegi aici e filtru strict: un job care nu se potrivește nu apare deloc.</p>
        </div>
        <ChipInput
          label="Posturi"
          values={s.titles}
          onChange={(titles) => search({ titles })}
          placeholder="ex. Frontend Developer"
          max={5}
          hint="Cum apar în anunțuri, și în limba țării (ex. Chef, Bucătar, Cuoco). Un job al cărui titlu n-are niciun cuvânt din ele nu apare."
        />
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <label className="label">
            Țara
            <select className="field" value={s.country} onChange={(e) => search({ country: e.target.value as SearchCountry })}>
              {SEARCH_COUNTRIES.map((c) => (
                <option key={c} value={c}>
                  {COUNTRY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
          <ChipInput
            label="Orașe"
            values={s.cities}
            onChange={(cities) => search({ cities })}
            placeholder="ex. Cluj-Napoca"
            max={5}
            hint={s.country === "ro" ? "Gol = toată țara." : "În afara României căutăm în toată țara, apoi păstrăm doar orașele de aici. Gol = toată țara."}
          />
        </div>
        <Pills
          label="Remote"
          options={REMOTE_PREFS.map((v) => ({ value: v, label: REMOTE_LABELS[v] }))}
          value={[s.remote]}
          onToggle={(remote) => search({ remote })}
        />
        <Pills
          label="Tip de contract (niciunul ales = oricare)"
          options={CONTRACTS.map((v) => ({ value: v, label: CONTRACT_LABELS[v] }))}
          value={s.contracts}
          onToggle={(c) => search({ contracts: s.contracts.includes(c) ? s.contracts.filter((x) => x !== c) : [...s.contracts, c] })}
        />
        <Salary value={s.minSalary} onChange={(minSalary) => search({ minSalary })} />
        <ChipInput
          label="Nu vreau joburi care conțin"
          values={s.exclude}
          onChange={(exclude) => search({ exclude })}
          placeholder="ex. call center"
          max={10}
          hint="Cuvinte întregi, căutate în titlu și în anunț."
        />
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={pending || !s.titles.length} onClick={save}>
          {pending ? "Salvez…" : "Caută joburi"} <span className="arrow">→</span>
        </button>
        <button type="button" className="btn" disabled={pending} onClick={onRestart}>
          Încarcă alt CV
        </button>
        {!s.titles.length && <p className="m-0 text-sm text-warn-ink">Adaugă cel puțin un post.</p>}
        {error && (
          <p role="alert" className="m-0 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function Pills<T extends string>({ label, options, value, onToggle }: { label: string; options: { value: T; label: string }[]; value: readonly T[]; onToggle: (v: T) => void }) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="label mb-2">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" className="chip" aria-pressed={value.includes(o.value)} onClick={() => onToggle(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const LANG_NAMES: Record<string, string> = { ro: "Română", en: "Engleză", ru: "Rusă", fr: "Franceză", de: "Germană", it: "Italiană", es: "Spaniolă", uk: "Ucraineană", hu: "Maghiară" };

function Languages({ value, onChange }: { value: SimpleProfile["person"]["languages"]; onChange: (v: SimpleProfile["person"]["languages"]) => void }) {
  const [code, setCode] = useState("");
  const [level, setLevel] = useState<CefrLevel>("B2");
  const add = () => {
    const c = code.trim().toLowerCase();
    if (!/^[a-z]{2,3}$/.test(c) || value.some((l) => l.code === c)) return;
    onChange([...value, { code: c, level }]);
    setCode("");
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="label">Limbi</span>
      <p className="m-0 text-sm text-muted">Un job care cere o limbă la un nivel cu mult peste al tău nu apare.</p>
      <div className="flex flex-wrap gap-2">
        {value.map((l, i) => (
          <span key={l.code} className="chip inline-flex items-center gap-2 normal-case tracking-normal text-ink" style={{ boxShadow: "inset 0 0 0 1px var(--color-line)" }}>
            {LANG_NAMES[l.code] ?? l.code.toUpperCase()}
            <select
              aria-label={`Nivel ${LANG_NAMES[l.code] ?? l.code}`}
              className="border-0 bg-transparent text-ink"
              value={l.level}
              onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, level: e.target.value as CefrLevel } : x)))}
            >
              {CEFR_LEVELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button type="button" aria-label={`Scoate ${l.code}`} className="cursor-pointer border-0 bg-transparent p-0 text-muted hover:text-ink" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              ×
            </button>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="label">
          Cod limbă
          <input className="field w-28" value={code} maxLength={3} placeholder="de" onChange={(e) => setCode(e.target.value)} />
        </label>
        <label className="label">
          Nivel
          <select className="field w-28" value={level} onChange={(e) => setLevel(e.target.value as CefrLevel)}>
            {CEFR_LEVELS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn" onClick={add}>
          Adaugă
        </button>
      </div>
    </div>
  );
}

function Salary({ value, onChange }: { value: SimpleProfile["search"]["minSalary"]; onChange: (v: SimpleProfile["search"]["minSalary"]) => void }) {
  // Currency and period are kept here too, so picking them before typing a sum isn't lost.
  const [draft, setDraft] = useState<{ amount: number; currency: Currency; period: "luna" | "ora" }>(value ?? { amount: 0, currency: "RON", period: "luna" });
  const current = value ?? draft;
  const set = (patch: Partial<typeof current>) => {
    const next = { ...current, ...patch };
    setDraft(next);
    onChange(next.amount > 0 ? next : null);
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="label">Salariu minim (gol = oricât)</span>
      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Suma"
          className="field w-40"
          type="number"
          min={0}
          value={value ? value.amount : ""}
          placeholder="ex. 6000"
          onChange={(e) => set({ amount: Math.max(0, Number(e.target.value) || 0) })}
        />
        <select aria-label="Moneda" className="field w-28" value={current.currency} onChange={(e) => set({ currency: e.target.value as Currency })}>
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select aria-label="Pe" className="field w-36" value={current.period} onChange={(e) => set({ period: e.target.value as "luna" | "ora" })}>
          <option value="luna">pe lună</option>
          <option value="ora">pe oră</option>
        </select>
      </div>
      <p className="m-0 text-sm text-muted">Filtrează doar anunțurile care spun salariul.</p>
    </div>
  );
}
