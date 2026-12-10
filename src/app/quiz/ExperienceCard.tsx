"use client";

import { useEffect, useRef } from "react";
import { Pills, Rating } from "@/components/controls";
import type { Field } from "@/lib/cv/rules";
import { ymLabel } from "@/lib/cv/rules/dates";
import { EXPERIENCE_KINDS, type ExperienceKind } from "@/lib/quiz/schema";
import type { DraftExperience, DraftIssue, ExperienceCheck } from "./draft";

export const KIND_LABELS: Record<ExperienceKind, string> = {
  job: "Job",
  freelance: "Freelance",
  stagiu: "Stagiu",
  proiect: "Proiect personal",
  voluntariat: "Voluntariat",
  curs: "Curs / studii",
  altceva: "Altceva",
};

const SURE = 0.8;
const UNSURE = 0.5;

type CheckKey = keyof ExperienceCheck;
export type FocusField = "period" | "description" | null;

/** Lazily loaded so the quiz's first page doesn't carry the CV rules. */
const remember = (value: string, role: "company" | "title") =>
  import("@/lib/cv/rules/learn").then(({ learn }) => learn(role === "company" ? value.split(",")[0] : value, role));

/** A field label that says how sure the CV reading was: nothing, a dot and "verifică", or a question with options. */
function Checked({
  label,
  question,
  check,
  value,
  onPick,
  children,
}: {
  label: string;
  question?: string;
  check?: Field;
  value: string;
  onPick?: (v: string) => void;
  children: React.ReactNode;
}) {
  const unsure = check && check.confidence < SURE && check.confidence >= UNSURE;
  const ask = check && check.confidence < UNSURE && !value && check.candidates.length > 0 && onPick;
  return (
    <div className="label">
      <span className="flex items-center gap-2">
        {label}
        {unsure && (
          <span className="flex items-center gap-1.5 text-ink">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-bone" />
            verifică
          </span>
        )}
      </span>
      {ask && (
        <div className="flex flex-col gap-2 normal-case tracking-normal">
          <span className="font-sans text-sm text-ink">{question}</span>
          <div className="flex flex-wrap gap-2">
            {check.candidates.map((c) => (
              <button key={c} type="button" className="chip" onClick={() => onPick(c)}>
                {c}
              </button>
            ))}
          </div>
        </div>
      )}
      {children}
    </div>
  );
}

export function ExperienceCard({
  exp,
  canRemove,
  focus,
  onChange,
  onRemove,
}: {
  exp: DraftExperience;
  canRemove: boolean;
  focus: FocusField;
  onChange: (patch: Partial<DraftExperience>) => void;
  onRemove: () => void;
}) {
  const periodRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus === "period") periodRef.current?.focus();
    if (focus === "description") descRef.current?.focus();
  }, [focus]);

  const check = exp.check ?? {};
  /** An edited field is sure from now on. */
  const settle = (keys: CheckKey[], patch: Partial<DraftExperience>) => {
    const next = { ...check };
    for (const k of keys) delete next[k];
    onChange({ ...patch, check: Object.keys(next).length ? next : undefined });
  };
  /** Picking an option fills the field, and that fragment stops being offered for the other field. */
  const pick = (key: "role" | "organization", value: string) => {
    const other: "role" | "organization" = key === "role" ? "organization" : "role";
    const next = { ...check };
    delete next[key];
    if (next[other]) next[other] = { ...next[other]!, candidates: next[other]!.candidates.filter((c) => c !== value) };
    remember(value, key === "role" ? "title" : "company");
    onChange({ [key]: value, check: Object.keys(next).length ? next : undefined });
  };
  const questions = (["role", "organization"] as const).filter((k) => check[k] && check[k]!.confidence < UNSURE && !exp[k]).length;

  return (
    <section aria-label={exp.role || "Experiență nouă"} className="neu flex flex-col gap-5 p-6">
      {exp.fromCv && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-bone bg-accent-soft px-4 py-3 text-sm text-ink">
          <span>
            Citit din CV.{" "}
            {questions ? `${questions === 1 ? "O întrebare" : `${questions} întrebări`} mai jos; ` : ""}
            verifică câmpurile marcate și alege cât ți-a plăcut.
          </span>
          <button type="button" className="btn" onClick={() => onChange({ fromCv: false, check: undefined })}>
            E corect
          </button>
        </div>
      )}
      <Pills
        label="Tipul experienței"
        value={exp.kind}
        onChange={(kind) => onChange({ kind })}
        options={EXPERIENCE_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <Checked label="Rol / titlu" question="Care e postul?" check={check.role} value={exp.role} onPick={(v) => pick("role", v)}>
          <input
            className="field"
            value={exp.role}
            placeholder="ex. Agent vânzări B2B"
            onChange={(ev) => settle(["role"], { role: ev.target.value })}
            onBlur={(ev) => exp.fromCv && ev.target.value.trim() && remember(ev.target.value, "title")}
          />
        </Checked>
        <Checked label="Organizație" question="Care e firma?" check={check.organization} value={exp.organization} onPick={(v) => pick("organization", v)}>
          <input
            className="field"
            value={exp.organization}
            placeholder="opțional"
            onChange={(ev) => settle(["organization"], { organization: ev.target.value })}
            onBlur={(ev) => exp.fromCv && ev.target.value.trim() && remember(ev.target.value, "company")}
          />
        </Checked>
        <Checked label="Perioadă" check={check.period} value="x">
          <div className="flex items-center gap-2">
            <input
              ref={periodRef}
              className="field"
              inputMode="numeric"
              aria-label="Anul de început"
              placeholder="2022"
              value={exp.startYear}
              onChange={(ev) => settle(["period"], { startYear: ev.target.value.replace(/\D/g, "").slice(0, 4) })}
            />
            <span aria-hidden="true">–</span>
            <input
              className="field disabled:opacity-50"
              inputMode="numeric"
              aria-label="Anul de final"
              placeholder="2024"
              disabled={exp.ongoing}
              value={exp.ongoing ? "" : exp.endYear}
              onChange={(ev) => settle(["period"], { endYear: ev.target.value.replace(/\D/g, "").slice(0, 4) })}
            />
          </div>
          <label className="flex items-center gap-2 font-sans text-[13px] normal-case tracking-normal text-body">
            <input type="checkbox" className="size-4 accent-bone" checked={exp.ongoing} onChange={(ev) => settle(["period"], { ongoing: ev.target.checked })} />
            În prezent
          </label>
        </Checked>
        <label className="label">
          Rezultat principal în cifre
          <input className="field" value={exp.result} placeholder="ex. +38% vânzări în primul an" onChange={(ev) => onChange({ result: ev.target.value })} />
        </label>
      </div>
      <Checked label="Ce ai făcut efectiv?" check={check.description} value={exp.description || "x"}>
        <textarea
          ref={descRef}
          className="field"
          rows={3}
          value={exp.description}
          placeholder={check.description && !exp.description ? "Spune într-o propoziție ce ai făcut acolo." : undefined}
          onChange={(ev) => settle(["description"], { description: ev.target.value })}
        />
      </Checked>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-2">
          <span className="caption">Cât ți-a plăcut?</span>
          <Rating label="Cât ți-a plăcut" value={exp.enjoyment} onChange={(enjoyment) => onChange({ enjoyment })} />
        </div>
        {canRemove && (
          <button type="button" onClick={onRemove} className="btn text-danger!">
            Șterge
          </button>
        )}
      </div>
    </section>
  );
}

/** The collapsed card. */
export function ExperienceRow({ exp, onOpen }: { exp: DraftExperience; onOpen: () => void }) {
  const open = exp.check ? Object.values(exp.check).filter((f) => f && f.confidence < SURE).length : 0;
  return (
    <section className="neu flex flex-wrap items-center justify-between gap-3 px-6 py-4">
      <div>
        <p className="m-0 font-semibold text-ink">
          {KIND_LABELS[exp.kind]} · {exp.role || "Post de ales"}
          {exp.organization && <span className="font-normal text-body"> · {exp.organization}</span>}
        </p>
        <p className="m-0 mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
          {exp.startYear || "?"}
          {exp.ongoing ? " – prezent" : exp.endYear && exp.endYear !== exp.startYear ? ` – ${exp.endYear}` : ""} · plăcere {exp.enjoyment}/5
          {exp.fromCv && <span className="chip bg-accent-soft text-ink">{open ? `din CV · ${open} de verificat` : "din CV"}</span>}
        </p>
      </div>
      <button type="button" className="btn" onClick={onOpen}>
        Editează
      </button>
    </section>
  );
}

/** Questions about the history read from the CV: gaps, overlaps, entries with nothing about what was done. */
export function HistoryIssues({
  issues,
  experiences,
  onAddGap,
  onFocus,
  onDismiss,
}: {
  issues: DraftIssue[];
  experiences: DraftExperience[];
  onAddGap: (from: string, to: string) => void;
  onFocus: (id: string, field: FocusField) => void;
  onDismiss: (issue: DraftIssue) => void;
}) {
  const byId = new Map(experiences.map((e) => [e.id, e]));
  const name = (id: string) => byId.get(id)?.role || byId.get(id)?.organization || "experiența fără titlu";
  const open = issues.filter((i) =>
    i.type === "gap" ? true : i.type === "overlap" ? byId.has(i.a) && byId.has(i.b) : byId.has(i.id) && !byId.get(i.id)!.description.trim(),
  );
  if (!open.length) return null;
  return (
    <section aria-label="Întrebări despre istoric" className="flex flex-col gap-2">
      <p className="caption m-0">Întrebări despre istoric</p>
      {open.map((issue) => (
        <div key={JSON.stringify(issue)} className="neu-in flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-ink">
          {issue.type === "gap" && (
            <>
              <span>
                Ce ai făcut între {ymLabel(issue.from)} și {ymLabel(issue.to)}?
              </span>
              <span className="flex flex-wrap gap-2">
                <button type="button" className="chip" onClick={() => onAddGap(issue.from, issue.to)}>
                  Adaug experiența
                </button>
                <button type="button" className="chip" onClick={() => onDismiss(issue)}>
                  Nimic de adăugat
                </button>
              </span>
            </>
          )}
          {issue.type === "overlap" && (
            <>
              <span>
                Au fost în același timp „{name(issue.a)}” și „{name(issue.b)}”?
              </span>
              <span className="flex flex-wrap gap-2">
                <button type="button" className="chip" onClick={() => onDismiss(issue)}>
                  Da
                </button>
                <button type="button" className="chip" onClick={() => onFocus(issue.b, "period")}>
                  Corectez datele
                </button>
              </span>
            </>
          )}
          {issue.type === "no-summary" && (
            <>
              <span>Spune într-o propoziție ce ai făcut la „{name(issue.id)}”.</span>
              <button type="button" className="chip" onClick={() => onFocus(issue.id, "description")}>
                Scriu acum
              </button>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
