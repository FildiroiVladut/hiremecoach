"use client";

import { useRef, useState } from "react";
import { CORE_FIELDS } from "@/data/esco/fields";

/** A slice of the Dial: one of the 12 core fields, or one the person added (round 5, W2). */
export interface DialField {
  id: string;
  short: string;
  name: string;
  roles: string;
  core: boolean;
}

/*
 * The domain picker as a physical dial: a solid donut of 12–16 slices separated by
 * dark seams, inside a bezel ring with tick marks. A selected slice fills with
 * bone and lights up its arc of the bezel, so the choice reads twice. Nothing
 * moves on hover or selection: the dial stays still and heavy.
 */

const R_IN = 112;
const R_OUT = 272;
const SEAM = 3;
const BEZEL_IN = 292;
const BEZEL_OUT = 312;
const LABEL_R = (R_IN + R_OUT) / 2 + 10;

const IDLE = "#1a1918";
const HOT = "#2b2a27";
const LABEL_IDLE = "#b9b5ad";
const TICK = "#4a4844";

const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;
const pt = (r: number, deg: number) => `${(r * Math.cos(rad(deg))).toFixed(2)} ${(r * Math.sin(rad(deg))).toFixed(2)}`;

/** An arc at radius r from a0 to a1 (the dashed mark of an added slice). */
function arcPath(a0: number, a1: number, r: number) {
  return `M ${pt(r, a0)} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${pt(r, a1)}`;
}

/** Annular slice from angle a0 to a1 (degrees clockwise from 12 o'clock). */
function slicePath(a0: number, a1: number, rIn: number, rOut: number) {
  const large = a1 - a0 > 180 ? 1 : 0;
  return [
    `M ${pt(rOut, a0)}`,
    `A ${rOut} ${rOut} 0 ${large} 1 ${pt(rOut, a1)}`,
    `L ${pt(rIn, a1)}`,
    `A ${rIn} ${rIn} 0 ${large} 0 ${pt(rIn, a0)}`,
    "Z",
  ].join(" ");
}

/**
 * `className` sizes the dial (default: as big as the quiz step allows).
 * `fields`: the slices, the core 12 by default; an added slice (not core)
 * carries a dashed inner arc and a long bezel tick, and its hub offers ✕ SCOATE.
 */
export function DomainDial({
  selected,
  onToggle,
  fields = CORE_FIELDS,
  onRemove,
  hub,
  className = "max-w-[min(640px,calc(100vh-180px))]",
}: {
  selected: string[];
  onToggle: (id: string) => void;
  fields?: readonly DialField[];
  onRemove?: (id: string) => void;
  /** A line for a slice's hub ("JURIDIC · AVOCAT" when an occupation seeded it). */
  hub?: (id: string) => string | null;
  className?: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const step = 360 / fields.length;
  const fontSize = fields.length > 12 ? 22 : 25;
  const activeDomain = fields.find((d) => d.id === active);
  const count = selected.length;
  const holeShare = `${Math.round(((R_IN * 2 - 28) / 640) * 100)}%`;
  // Leaving a slice waits a moment, so the pointer or Tab can reach its hub's ✕ SCOATE.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hold = (id: string) => {
    if (timer.current) clearTimeout(timer.current);
    setActive(id);
  };
  const leave = (id: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setActive((a) => (a === id ? null : a)), 250);
  };

  return (
    <div className={`@container relative mx-auto aspect-square w-full select-none ${className}`}>
      <svg viewBox="-320 -320 640 640" className="h-full w-full overflow-visible" role="group" aria-label="Domenii de lucru">
        <g aria-hidden="true">
          <circle r={302} fill="none" stroke="var(--color-line)" strokeWidth={22} />
          {Array.from({ length: 72 }, (_, k) => {
            const major = k % 6 === 0;
            return (
              <line
                key={k}
                x1={0}
                y1={-(major ? 288 : 294)}
                x2={0}
                y2={-312}
                transform={`rotate(${k * 5})`}
                stroke={major ? "var(--color-bone)" : TICK}
                strokeWidth={major ? 2 : 1}
              />
            );
          })}
        </g>
        {fields.map((d, i) => {
          const a0 = i * step;
          const a1 = a0 + step;
          const mid = a0 + step / 2;
          const on = selected.includes(d.id);
          const hot = active === d.id;
          // On the left half the label turns over so it never reads upside down.
          const flip = mid > 180;
          return (
            <g
              key={d.id}
              role="checkbox"
              aria-checked={on}
              aria-label={d.core ? d.name : `${d.name} (adăugat de tine; Delete îl scoate)`}
              tabIndex={0}
              onClick={() => onToggle(d.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onToggle(d.id);
                } else if ((e.key === "Delete" || e.key === "Backspace") && !d.core && onRemove) {
                  e.preventDefault();
                  onRemove(d.id);
                }
              }}
              onMouseEnter={() => hold(d.id)}
              onMouseLeave={() => leave(d.id)}
              onFocus={() => hold(d.id)}
              onBlur={() => leave(d.id)}
              className="dial-slice cursor-pointer outline-none"
              style={{ animation: `segment-in 0.5s ${d.core ? i * 45 : 0}ms both` }}
            >
              <path
                d={slicePath(a0, a1, R_IN, R_OUT)}
                fill={on ? "var(--color-bone)" : hot ? HOT : IDLE}
                stroke="var(--color-seam)"
                strokeWidth={SEAM}
                strokeLinejoin="round"
                // The others re-angle when a slice comes or goes (W2): the path's shape eases, the dial itself stays still.
                style={{ transition: "fill 0.2s, d 0.3s ease", d: `path("${slicePath(a0, a1, R_IN, R_OUT)}")` } as React.CSSProperties}
              />
              {!d.core && (
                <g aria-hidden="true">
                  <path d={arcPath(a0 + 2, a1 - 2, R_IN + 10)} fill="none" stroke="var(--color-line)" strokeWidth={1.5} strokeDasharray="2 5" />
                  <line x1={0} y1={-284} x2={0} y2={-312} transform={`rotate(${mid})`} stroke="var(--color-bone)" strokeWidth={2} />
                </g>
              )}
              {on && <path d={slicePath(a0 + 0.6, a1 - 0.6, BEZEL_IN, BEZEL_OUT)} fill="var(--color-bone)" aria-hidden="true" />}
              {/* Selection accent (F0): an inner stroke, kept clear of the seams. */}
              {on && (
                <path
                  d={slicePath(a0 + 1, a1 - 1, R_IN + 4, R_OUT - 4)}
                  fill="none"
                  stroke="var(--acc)"
                  strokeWidth={3}
                  strokeLinejoin="round"
                  aria-hidden="true"
                />
              )}
              <text
                transform={`rotate(${mid - 90 + (flip ? 180 : 0)}) translate(${flip ? -LABEL_R : LABEL_R} 0)`}
                textAnchor="middle"
                dominantBaseline="central"
                fill={on ? "var(--color-seam)" : hot ? "var(--color-bone)" : LABEL_IDLE}
                style={{
                  fontFamily: "var(--font-archivo)",
                  fontStretch: "62%",
                  fontWeight: 800,
                  fontSize,
                  letterSpacing: "0.01em",
                  transition: "fill 0.2s",
                }}
              >
                {d.short.toUpperCase()}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="flex flex-col items-center text-center" style={{ width: holeShare }} aria-live="polite">
          {activeDomain ? (
            <>
              <span className="display text-[5.6cqw]">{activeDomain.name}</span>
              <span className="caption mt-2 text-[9px]! leading-relaxed">{hub?.(activeDomain.id) ?? activeDomain.roles}</span>
              {!activeDomain.core && onRemove && (
                <span className="pointer-events-auto mt-2 font-mono text-[9px] uppercase tracking-[.08em] text-muted">
                  Adăugat de tine ·{" "}
                  <button
                    type="button"
                    className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[9px] uppercase tracking-[.08em] text-bone underline-offset-4 hover:underline focus-visible:underline"
                    onMouseEnter={() => hold(activeDomain.id)}
                    onMouseLeave={() => leave(activeDomain.id)}
                    onFocus={() => hold(activeDomain.id)}
                    onBlur={() => leave(activeDomain.id)}
                    onClick={() => {
                      onRemove(activeDomain.id);
                      setActive(null);
                    }}
                  >
                    ✕ Scoate
                  </button>
                </span>
              )}
            </>
          ) : (
            <>
              <span className="display text-[16cqw] tabular-nums">{String(count).padStart(2, "0")}</span>
              <span className="caption mt-1">{count === 1 ? "domeniu" : "domenii"}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
