"use client";

/** Small neumorphic controls shared by the quiz and the results page. */

export function Pills<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`min-h-11 cursor-pointer rounded-none border-0 px-4 text-[13px] ${
              on ? "sel-line bg-[rgb(255_255_255/0.04)] font-semibold text-accent-ink" : "neu-sm text-body"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** 1–5 rating as round buttons. `fill` lights every value up to the chosen one. */
export function Rating({
  label,
  value,
  onChange,
  size = 44,
  fill = false,
  disabled = false,
}: {
  label: string;
  value: number | null;
  onChange: (n: number) => void;
  size?: number;
  fill?: boolean;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center gap-2">
      {[1, 2, 3, 4, 5].map((n) => {
        const on = value !== null && (fill ? n <= value : n === value);
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${label}: ${n} din 5`}
            disabled={disabled}
            onClick={() => onChange(n)}
            style={{ width: size, height: size }}
            className={`cursor-pointer rounded-full border-0 text-sm font-semibold disabled:cursor-wait ${
              on ? "neu-accent-in" : "neu-sm text-body"
            }`}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}
