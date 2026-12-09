"use client";

import { useActionState, useState, useTransition } from "react";
import { changeDirection } from "@/app/actions";
import {
  addPosting,
  addSource,
  applyJob,
  changeSource,
  editLetter,
  hideJob,
  moveStage,
  prepareJob,
  searchNow,
  updateThresholds,
  type FormState,
} from "@/app/joburi/actions";

/** Client pieces for the jobs, sources and applications pages. */

function Feedback({ state }: { state: FormState }) {
  if (!state) return null;
  return state.error ? (
    <p role="alert" className="m-0 text-sm text-warn-ink">{state.error}</p>
  ) : (
    <p role="status" className="m-0 text-sm text-accent-ink">{state.ok}</p>
  );
}

/** A button that runs a server action and shows a short error if it throws. */
export function ActionButton({
  run,
  children,
  pendingLabel,
  className = "btn",
}: {
  run: () => Promise<void>;
  children: React.ReactNode;
  pendingLabel?: string;
  className?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            try {
              await run();
            } catch {
              setError("Nu a mers. Încearcă din nou.");
            }
          })
        }
      >
        {pending ? (pendingLabel ?? "Se lucrează…") : children}
      </button>
      {error && <span role="alert" className="text-xs text-warn-ink">{error}</span>}
    </span>
  );
}

export function SearchButton({ disabledReason }: { disabledReason: string | null }) {
  const [state, action, pending] = useActionState(searchNow, undefined);
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <button className="btn-primary" disabled={pending || Boolean(disabledReason)}>
        {pending ? "Caut joburi…" : "Caută joburi acum"}
      </button>
      {disabledReason && !state && <p className="m-0 text-sm text-muted">{disabledReason}</p>}
      <Feedback state={state} />
    </form>
  );
}

export function ManualPostingForm({ sources }: { sources: { id: number; name: string }[] }) {
  const [state, action, pending] = useActionState(addPosting, undefined);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <label className="label">
        Titlul jobului
        <input name="title" className="field" required placeholder="ex. Sales Engineer" />
      </label>
      <label className="label">
        Compania
        <input name="company" className="field" required />
      </label>
      <label className="label">
        Locația
        <input name="location" className="field" placeholder="ex. București" />
      </label>
      <label className="label">
        Salariu (dacă e trecut)
        <input name="salary" className="field" placeholder="ex. 2000–2500 EUR" />
      </label>
      <label className="label">
        Linkul anunțului
        <input name="url" type="url" className="field" placeholder="https://…" />
      </label>
      <label className="label">
        Unde l-ai găsit
        <select name="sourceId" className="field" defaultValue="">
          <option value="">Altundeva</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm text-body sm:col-span-2">
        <input type="checkbox" name="remote" className="size-4 accent-accent" /> Jobul e remote
      </label>
      <label className="label sm:col-span-2">
        Textul anunțului
        <textarea name="description" className="field min-h-40" required placeholder="Lipește aici tot anunțul: ce cere, ce oferă, cum se aplică." />
      </label>
      <div className="flex flex-col items-start gap-2 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Notez jobul…" : "Adaugă și notează"}</button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function JobActions({ matchId, hasDocs, applied }: { matchId: number; hasDocs: boolean; applied: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {!hasDocs && <ActionButton run={() => prepareJob(matchId)} pendingLabel="Pregătesc…">Pregătește CV-ul</ActionButton>}
      {!applied && <ActionButton run={() => hideJob(matchId)} pendingLabel="Ascund…">Nu mă interesează</ActionButton>}
    </div>
  );
}

export function ApplyButton({ matchId, label }: { matchId: number; label: string }) {
  return (
    <ActionButton run={() => applyJob(matchId)} className="btn-primary" pendingLabel="Salvez…">
      {label}
    </ActionButton>
  );
}

export function RegenerateButton({ matchId, label = "Generează din nou" }: { matchId: number; label?: string }) {
  return <ActionButton run={() => prepareJob(matchId)} pendingLabel="Generez…">{label}</ActionButton>;
}

export function LetterEditor({ matchId, letter }: { matchId: number; letter: string }) {
  const [text, setText] = useState(letter);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const words = text.split(/\s+/).filter(Boolean).length;
  return (
    <div className="flex flex-col gap-2">
      <textarea
        aria-label="Scrisoarea de intenție"
        className="field min-h-72 leading-relaxed"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setSaved(false);
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <span className={`text-xs ${words < 150 || words > 250 ? "text-warn-ink" : "text-muted"}`}>{words} cuvinte (ținta: 150–250)</span>
        <button
          type="button"
          className="btn"
          disabled={pending || text === letter}
          onClick={() =>
            start(async () => {
              await editLetter(matchId, text);
              setSaved(true);
            })
          }
        >
          {pending ? "Salvez…" : "Salvează ca versiune nouă"}
        </button>
        {saved && <span role="status" className="text-xs text-accent-ink">Salvat.</span>}
      </div>
    </div>
  );
}

export const STAGE_LABEL: Record<string, string> = {
  gasit: "Găsit",
  pregatit: "Pregătit",
  aplicat: "Aplicat",
  raspuns: "Răspuns",
  interviu: "Interviu",
  oferta: "Ofertă",
  respins: "Respins",
  fara_raspuns: "Fără răspuns",
};

export function StageSelect({ applicationId, stage, label }: { applicationId: number; stage: string; label: string }) {
  const [pending, start] = useTransition();
  const [value, setValue] = useState(stage);
  return (
    <select
      aria-label={`Stadiul pentru ${label}`}
      className="field py-2 text-[13px]"
      value={value}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value;
        setValue(next);
        start(() => moveStage(applicationId, next));
      }}
    >
      {Object.entries(STAGE_LABEL)
        .filter(([k]) => k !== "gasit" && k !== "pregatit")
        .map(([k, v]) => (
          <option key={k} value={k}>{v}</option>
        ))}
    </select>
  );
}

export function SourceButtons({ id, status }: { id: number; status: string }) {
  const [pending, start] = useTransition();
  const set = (s: "acceptat" | "respins") => start(() => changeSource(id, s));
  return (
    <div className="flex gap-2" role="group" aria-label="Decizia pentru sursă">
      <button type="button" aria-pressed={status === "acceptat"} disabled={pending} onClick={() => set("acceptat")}
        className={`min-h-10 cursor-pointer rounded-[10px] border-0 px-3.5 text-[13px] ${status === "acceptat" ? "neu-in font-semibold text-accent-ink" : "neu-sm text-body"}`}>
        {status === "acceptat" ? "✓ Acceptată" : "Acceptă"}
      </button>
      <button type="button" aria-pressed={status === "respins"} disabled={pending} onClick={() => set("respins")}
        className={`min-h-10 cursor-pointer rounded-[10px] border-0 px-3.5 text-[13px] ${status === "respins" ? "neu-in font-semibold text-muted" : "neu-sm text-body"}`}>
        {status === "respins" ? "Respinsă" : "Respinge"}
      </button>
    </div>
  );
}

export function AddSourceForm() {
  const [state, action, pending] = useActionState(addSource, undefined);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <label className="label min-w-48 flex-1">
        Nume
        <input name="name" className="field" placeholder="ex. Cariere Acme" required />
      </label>
      <label className="label min-w-64 flex-[2]">
        Link
        <input name="url" type="url" className="field" placeholder="https://…" required />
      </label>
      <button className="btn" disabled={pending}>Adaugă sursa</button>
      <div className="basis-full"><Feedback state={state} /></div>
    </form>
  );
}

export function ThresholdsForm({ alert, auto, dailyLimit }: { alert: number; auto: number; dailyLimit: number }) {
  const [state, action, pending] = useActionState(updateThresholds, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="label">
          Prag de alertă
          <input name="alert" type="number" min={60} max={99} defaultValue={alert} className="field" />
          <span className="text-xs font-normal text-muted">De la el în sus primești alertă cu CV-ul gata. Între 60 și prag: rezumat zilnic.</span>
        </label>
        <label className="label">
          Prag de aplicare automată
          <input name="auto" type="number" min={70} max={100} defaultValue={auto} className="field" />
          <span className="text-xs font-normal text-muted">Minimum 70 și mereu peste pragul de alertă.</span>
        </label>
        <label className="label">
          Limită zilnică
          <input name="dailyLimit" type="number" min={0} max={25} defaultValue={dailyLimit} className="field" />
          <span className="text-xs font-normal text-muted">Aplicări automate pe zi, maximum 25.</span>
        </label>
      </div>
      <div className="flex flex-col items-start gap-2">
        <button className="btn" disabled={pending}>Salvează pragurile</button>
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function AutoApplyToggle({ id, on, disabledReason }: { id: number; on: boolean; disabledReason: string | null }) {
  const [pending, start] = useTransition();
  const [value, setValue] = useState(on);
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={value}
        disabled={pending || Boolean(disabledReason)}
        onClick={() => {
          const next = !value;
          setValue(next);
          start(() => changeDirection({ id, autoApply: next }));
        }}
        className={`min-h-10 cursor-pointer rounded-[10px] border-0 px-3.5 text-[13px] disabled:cursor-not-allowed disabled:opacity-60 ${value ? "neu-in font-semibold text-accent-ink" : "neu-sm text-body"}`}
      >
        {value ? "Aplicare automată" : "Doar alertă"}
      </button>
      {disabledReason && <span className="text-xs text-muted">{disabledReason}</span>}
    </div>
  );
}
