"use client";

import { useId, useState } from "react";

/** A list of short texts: each one a chip with ×, a field to add more (Enter or comma). */
export function ChipInput({
  label,
  values,
  onChange,
  placeholder,
  max,
  hint,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  max: number;
  hint?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const add = (raw = draft) => {
    const v = raw.replace(/\s+/g, " ").trim();
    setDraft("");
    if (!v || values.length >= max || values.some((x) => x.toLowerCase() === v.toLowerCase())) return;
    onChange([...values, v]);
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="label">
        {label}
      </label>
      {hint && <p className="m-0 text-sm text-muted">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {values.map((v) => (
          <span key={v} className="chip inline-flex items-center gap-2 normal-case tracking-normal text-ink" style={{ boxShadow: "inset 0 0 0 1px var(--color-line)" }}>
            {v}
            <button
              type="button"
              aria-label={`Scoate ${v}`}
              className="cursor-pointer border-0 bg-transparent p-0 text-muted hover:text-ink"
              onClick={() => onChange(values.filter((x) => x !== v))}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      {values.length < max && (
        <input
          id={id}
          className="field"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => {
            const v = e.target.value;
            if (v.endsWith(",")) add(v.slice(0, -1));
            else setDraft(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={() => add()}
        />
      )}
    </div>
  );
}
