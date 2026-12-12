"use client";

import { OccupationProposal } from "./OccupationProposal";
import { PROBABLY, sureLine } from "./questions";
import { useState } from "react";
import { laneName } from "@/lib/cv/lanes";
import type { Field } from "@/lib/cv/rules";
import type { Source, SourceEntry } from "@/lib/cv/entry";
import { AskCards, FollowUp, OverlapCard } from "./AskCards";
import { KIND_LABELS } from "./ExperienceRow";
import type { DraftExperience, EditedField } from "./draft";
import { isTextSource, periodLabel } from "./master";

/** At or above this a field is sure; between PROBABLY and it, it only says "verifică". */
const SURE = 0.8;

/** Where a field came from, in the person's words. */
function fromLabel(id: string | undefined, sources: Source[]) {
  if (!id) return "scris de tine";
  if (isTextSource(id)) return "din textul tău";
  const s = sources.find((x) => x.id === id);
  return s ? `din ${s.label}` : "din CV";
}

function Tile({
  label,
  value,
  mono,
  check,
  from,
  question,
  onSet,
}: {
  label: string;
  value: string;
  mono?: boolean;
  check?: Field;
  from: string;
  question: string;
  onSet?: (v: string) => void;
}) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const unsure = !value || (check !== undefined && check.confidence < PROBABLY);
  const probably = !unsure && check !== undefined && check.confidence < SURE;
  const options = (check?.candidates ?? []).filter((c) => c && c !== value).slice(0, 3);
  return (
    <div className="flex min-w-0 flex-col gap-1 bg-[#1a1918] p-3">
      <p className="caption m-0 !text-[9px]">{label}</p>
      <p className={`m-0 min-h-5 truncate text-sm text-ink ${mono ? "font-mono" : ""}`}>{value || "—"}</p>
      {unsure ? (
        <p className="caption m-0 !text-[9px] !text-bone">● {question}</p>
      ) : probably ? (
        <p className="caption m-0 flex flex-wrap items-center gap-2 !text-[9px]">
          ◐ probabil · {from}
          {onSet && (
            <button type="button" className="chip !min-h-6 !px-1.5 !py-0 !text-[9px]" onClick={() => onSet(value)}>
              e corect
            </button>
          )}
        </p>
      ) : (
        <p className="caption m-0 !text-[9px]">✓ {from}</p>
      )}
      {unsure && onSet && (
        <div className="mt-1 flex flex-wrap gap-1.5">
          {options.map((o) => (
            <button key={o} type="button" className="chip !min-h-7 !px-2 !py-0.5 !text-[10px] normal-case" onClick={() => onSet(o)}>
              {o}
            </button>
          ))}
          {typing ? (
            <input
              autoFocus
              className="field !px-2 !py-1 text-sm"
              value={text}
              aria-label={label}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && text.trim()) {
                  onSet(text.trim());
                  setTyping(false);
                  setText("");
                }
                if (e.key === "Escape") setTyping(false);
              }}
              onBlur={() => setTyping(false)}
            />
          ) : (
            <button type="button" className="chip !min-h-7 !px-2 !py-0.5 !text-[10px]" onClick={() => setTyping(true)}>
              scriu eu
            </button>
          )}
          {value && check && (
            <button type="button" className="chip !min-h-7 !px-2 !py-0.5 !text-[10px]" onClick={() => onSet(value)}>
              e corect
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function BlockPanel({
  exp,
  sources,
  entries,
  lanes,
  open,
  onPatch,
  onAnswer,
  onResolve,
  onConfirm,
  onEdit,
  onRemove,
  onSplit,
  onMove,
  onNext,
  clash,
  onParallel,
}: {
  exp: DraftExperience | null;
  sources: Source[];
  entries: Map<string, SourceEntry>;
  lanes: string[];
  /** How many blocks still wait for a yes or a check. */
  open: number;
  onPatch: (patch: Partial<DraftExperience>) => void;
  onAnswer: (askId: string, yes: boolean) => void;
  onResolve: (askId: string, choice: "a" | "b" | "both") => void;
  onConfirm: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onSplit: (entryId: string) => void;
  onMove: (lane: string) => void;
  onNext: () => void;
  /** Another block with the same years, not yet called parallel. */
  clash?: DraftExperience;
  onParallel?: () => void;
}) {
  if (!exp) {
    return (
      <div className="flex min-h-[260px] flex-col justify-between border-2 border-dashed border-line p-6">
        <p className="caption m-0">Niciun bloc ales</p>
        <p className="display m-0 text-[clamp(2rem,3.4vw,3rem)] text-muted">
          Încarcă un CV sau
          <br />
          scrie un rând.
        </p>
        <p className="caption m-0">Click pe un bloc · ←→ pe culoar · ↑↓ între culoare · C confirmă · / linia de comandă</p>
      </div>
    );
  }
  const check = exp.check ?? {};
  const from = (f: EditedField) => (exp.edited?.includes(f) ? "scris de tine" : fromLabel(exp.from?.[f], sources));
  const isNew = exp.state === "new";
  const period = periodLabel(exp);
  return (
    <div className="flex flex-col gap-4 border-2 border-bone p-6" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="caption m-0 !text-bone">
          {isNew ? "Experiență nouă · " : ""}
          {laneName(exp.lane ?? "")} · {KIND_LABELS[exp.kind]}
        </p>
        <p className="caption m-0">{sureLine(exp)}</p>
      </div>
      <p className="display m-0 text-[clamp(2rem,3.2vw,2.75rem)] break-words">{exp.role || "Rol de ales"}</p>

      {exp.recognitions && exp.recognitions.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Recunoașteri">
          {exp.recognitions.map((r) => (
            <li key={r} className="chip bg-bone !text-[10px] text-[#0a0a0a]">
              ★ {r}
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-[3px] max-sm:grid-cols-1">
        {(!exp.role || (check.role && check.role.confidence < PROBABLY)) && (
          <Tile label="Rol" value={exp.role} check={check.role} from={from("role")} question="ce rol aveai?" onSet={(role) => onPatch({ role })} />
        )}
        {/* A missing company or period is asked once, by the follow-up card below, not by its tile too. */}
        {(exp.organization || exp.edited?.includes("organization")) && <Tile
          label="Firma"
          value={exp.organization || (exp.sector ? `o firmă de ${exp.sector}` : "")}
          check={exp.organization ? check.organization : { value: "", confidence: 0, candidates: check.organization?.candidates ?? [] }}
          from={from("organization")}
          question={exp.sector ? "cum se numea?" : "unde a fost?"}
          onSet={(organization) => onPatch({ organization })}
        />}
        {exp.startYear && (
          <Tile label="Perioada" value={period} mono check={check.period} from={from("period")} question="când a fost? · Editează" />
        )}
        {exp.location && <Tile label="Locul" value={exp.location} from={from("location")} question="" />}
      </div>

      <FollowUp exp={exp} onPatch={onPatch} />
      <AskCards exp={exp} onAnswer={onAnswer} onResolve={onResolve} />
      {exp.occupation?.ask && <OccupationProposal role={exp.role} occupation={exp.occupation} onChange={(occupation) => onPatch({ occupation })} />}
      {clash && onParallel && <OverlapCard other={clash} onParallel={onParallel} onFix={onEdit} />}

      {(exp.mergedFrom?.length ?? 0) > 1 && (
        <div className="flex flex-col gap-1.5">
          <p className="caption m-0 flex items-center gap-2">
            <span className="tl-pop bg-bone px-1.5 py-0.5 font-semibold text-[#0a0a0a]">UNIT</span>
            din {exp.mergedFrom!.length} surse · „Desparte” anulează
          </p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {exp.mergedFrom!.map((id, i) => {
              const e = entries.get(id);
              return (
                <li key={id} className="flex items-center justify-between gap-2 text-[13px] text-body">
                  <span className="truncate">
                    {fromLabel(e?.source, sources).replace(/^din /, "")} · {e?.role || "—"}
                    {e?.organization ? ` · ${e.organization}` : ""}
                  </span>
                  {i > 0 && (
                    <button type="button" className="chip !min-h-7 !text-[10px]" onClick={() => onSplit(id)}>
                      Desparte
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <label className="caption flex items-center gap-2">
        Culoar
        <select
          className="field !w-auto !py-1.5 text-sm"
          value={exp.lane ?? ""}
          onChange={(e) => onMove(e.target.value)}
        >
          {lanes.map((l) => (
            <option key={l} value={l}>
              {laneName(l)}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="chip" aria-pressed={exp.state === "confirmed"} onClick={onConfirm}>
          {exp.state === "confirmed" ? "✓ Confirmat" : "Confirmă · C"}
        </button>
        <button type="button" className="chip" onClick={onEdit}>
          Editează
        </button>
        <button type="button" className="chip !text-danger" onClick={onRemove}>
          Șterge
        </button>
        {open > 0 && (
          <button type="button" className="btn-primary ml-auto !min-h-9 !px-4" onClick={onNext}>
            Următorul de verificat · {open} <span aria-hidden="true" className="arrow">→</span>
          </button>
        )}
      </div>
    </div>
  );
}
