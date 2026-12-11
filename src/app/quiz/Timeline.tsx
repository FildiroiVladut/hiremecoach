"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { laneName } from "@/lib/cv/lanes";
import { SOURCE_TAG, type Source } from "@/lib/cv/entry";
import type { DraftExperience } from "./draft";
import { monthLabel, packRows, spansOf, type Gap } from "./master";
import { axisOf, initialsOf } from "./timelineAxis";

/**
 * The timeline: one lane per domain, blocks placed by their months. Wide
 * screens read it left to right with a ruler on top; phones read it top to
 * bottom, newest first, with the lanes as columns.
 */

export interface TimelineProps {
  experiences: DraftExperience[];
  lanes: string[];
  /** Domains picked on the dial with nothing on them yet. */
  emptyLanes: string[];
  sources: Source[];
  selected: string | null;
  /** Blocks dropping in, with their delay (ms). */
  dropping: Map<string, number>;
  /** Blocks that just took in another source. */
  absorbing: Set<string>;
  newLanes: Set<string>;
  gaps: Gap[];
  now: Date;
  onSelect: (id: string) => void;
  onConfirm: (id: string) => void;
  onMove: (id: string, lane: string) => void;
  onGap: (gap: Gap) => void;
  onDismissGap: (gap: Gap) => void;
  onPickLane: (lane: string) => void;
}

const SEAM = 3;

/** The short name on a block: the company, else the title. */
export function shortName(e: DraftExperience): string {
  const org = e.organization.split(/\s*,\s*|\s+[–—]\s+/)[0]?.trim() ?? "";
  if (org && !/^(freelance|self-employed|independent)$/i.test(org)) return org;
  // No company yet: the title's first word and the sector, "CRM · fotovoltaice".
  if (e.sector) return `${e.role.split(" ")[0] || "Firmă"} · ${e.sector}`;
  return e.role || "Fără nume";
}

/** "×2 CV+LI", "● CV", "TXT". */
function sourceLine(e: DraftExperience, sources: Source[]) {
  const tags = [
    ...new Set(
      (e.sources ?? []).map(
        (id) => SOURCE_TAG[sources.find((s) => s.id === id)?.kind ?? "text"],
      ),
    ),
  ];
  const n = e.mergedFrom?.length ?? 0;
  return {
    merged: n > 1 ? `×${n}` : "",
    tags: tags.length ? tags.join("+") : "MANUAL",
  };
}

function Block({
  e,
  props,
  style,
  narrow,
  vertical,
  register,
  onKey,
}: {
  e: DraftExperience;
  props: TimelineProps;
  style: React.CSSProperties;
  narrow: boolean;
  vertical: boolean;
  register: (el: HTMLButtonElement | null) => void;
  onKey: (ev: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const state = e.state ?? "confirmed";
  const isNew = state === "new";
  const selected = props.selected === e.id;
  const delay = props.dropping.get(e.id);
  const { merged, tags } = sourceLine(e, props.sources);
  const role = e.role || "Rol de ales";
  const org = shortName(e) !== e.role ? shortName(e) : "";
  const label = `${e.role || "Rol de ales"}${e.organization ? ` · ${e.organization}` : ""}, ${e.startYear}${e.ongoing ? " – prezent" : e.endYear && e.endYear !== e.startYear ? ` – ${e.endYear}` : ""}${state === "check" ? ", de verificat" : isNew ? ", bloc nou" : ""}`;
  return (
    <button
      ref={register}
      type="button"
      draggable
      onDragStart={(ev) => {
        ev.dataTransfer.setData("text/x-block", e.id);
        ev.dataTransfer.effectAllowed = "move";
      }}
      onClick={() => props.onSelect(e.id)}
      onKeyDown={onKey}
      aria-label={label}
      aria-pressed={selected}
      title={label}
      className={`group absolute z-[2] flex cursor-pointer flex-col justify-between border-0 text-left hover:z-30 focus-visible:z-30 ${narrow ? "items-center justify-center overflow-visible" : "overflow-hidden"} transition-[outline-color,filter] duration-150 hover:brightness-110 focus-visible:outline-offset-[3px] ${
        vertical ? "px-1.5 py-1" : "px-2 py-1.5"
      } ${
        isNew
          ? "bg-[rgb(235_232_225/0.04)] text-bone outline-2 -outline-offset-2 outline-dashed outline-bone"
          : `bg-bone text-[#0a0a0a] ${vertical ? "border-b-[3px]" : "border-r-[3px]"} border-[#121211]`
      } ${selected ? "!outline-2 !outline-offset-[3px] !outline-solid !outline-bone" : ""} ${delay !== undefined ? "tl-drop" : ""} ${
        props.absorbing.has(e.id) ? "tl-absorb" : ""
      }`}
      style={{
        ...style,
        animationDelay: delay !== undefined ? `${delay}ms` : undefined,
      }}
    >
      {narrow ? (
        <>
          <span className={`display block text-[12px] leading-none ${isNew ? "!text-bone" : "!text-[#0a0a0a]"}`}>{initialsOf(role)}</span>
          {/* Too narrow for its name: the full label floats over the lane on hover or focus. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-full left-1/2 mb-1 hidden w-max max-w-[16rem] -translate-x-1/2 flex-col bg-bone px-2 py-1 text-left text-[#0a0a0a] shadow-[0_6px_18px_rgb(0_0_0/0.6)] group-hover:flex group-focus-visible:flex"
          >
            <span className="display text-[14px] leading-tight !text-[#0a0a0a]">{role}</span>
            {org && <span className="font-mono text-[10px] text-[#0a0a0a]/70">{org}</span>}
          </span>
        </>
      ) : (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={`display block truncate leading-none ${vertical ? "text-[12px]" : "text-[15px]"} ${isNew ? "!text-bone" : "!text-[#0a0a0a]"}`}>{role}</span>
          {org && <span className={`block truncate font-mono text-[10px] leading-tight ${isNew ? "text-bone/80" : "text-[#0a0a0a]/70"}`}>{org}</span>}
        </span>
      )}
      {!narrow && (
        <span
          className={`truncate font-mono text-[9px] tracking-[0.08em] ${isNew ? "text-bone" : "text-[#0a0a0a]/60"}`}
        >
          {merged && (
            <b key={merged} className="tl-pop mr-1 font-semibold">
              {merged}
            </b>
          )}
          {state === "check" && <span aria-hidden="true">● </span>}
          {tags}
        </span>
      )}
    </button>
  );
}

/** Blocks by lane, oldest first, for moving with the arrow keys. */
function useKeys(props: TimelineProps, orientation: "h" | "v") {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const byLane = props.lanes.map((lane) =>
    props.experiences
      .filter((e) => e.lane === lane)
      .map((e) => ({ e, m: spansOf(props.experiences, props.now).get(e.id) ?? null }))
      .filter((x): x is { e: DraftExperience; m: [number, number] } => !!x.m)
      .sort((a, b) => a.m[0] - b.m[0]),
  );
  const go = (id: string) => {
    refs.current.get(id)?.focus();
    props.onSelect(id);
  };
  const onKey =
    (e: DraftExperience) => (ev: KeyboardEvent<HTMLButtonElement>) => {
      const li = props.lanes.indexOf(e.lane ?? "");
      const row = byLane[li] ?? [];
      const i = row.findIndex((x) => x.e.id === e.id);
      const mid = row[i] ? (row[i].m[0] + row[i].m[1]) / 2 : 0;
      // Wide: ←/→ move in time, ↑/↓ change lane. Phone (newest on top): ↑/↓ move in time, ←/→ change lane.
      const keys =
        orientation === "h"
          ? {
              prev: "ArrowLeft",
              next: "ArrowRight",
              up: "ArrowUp",
              down: "ArrowDown",
            }
          : {
              prev: "ArrowDown",
              next: "ArrowUp",
              up: "ArrowLeft",
              down: "ArrowRight",
            };
      let target: string | undefined;
      if (ev.key === keys.prev) target = row[i - 1]?.e.id;
      else if (ev.key === keys.next) target = row[i + 1]?.e.id;
      else if (ev.key === keys.up || ev.key === keys.down) {
        const step = ev.key === keys.up ? -1 : 1;
        for (
          let l = li + step;
          l >= 0 && l < byLane.length && !target;
          l += step
        ) {
          const near = [...byLane[l]].sort(
            (a, b) =>
              Math.abs((a.m[0] + a.m[1]) / 2 - mid) -
              Math.abs((b.m[0] + b.m[1]) / 2 - mid),
          )[0];
          target = near?.e.id;
        }
      } else if (ev.key === "c" || ev.key === "C") {
        ev.preventDefault();
        props.onConfirm(e.id);
        return;
      } else return;
      ev.preventDefault();
      if (target) go(target);
    };
  const register = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) refs.current.set(id, el);
    else refs.current.delete(id);
  };
  return { onKey, register };
}

function range(props: TimelineProps) {
  const years = props.experiences.map((e) => Number(e.startYear));
  return axisOf(years, spansOf(props.experiences, props.now).values(), props.now);
}

/** The width of an element in px, kept up to date: a block under 72 px shows initials. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}
const NARROW_PX = 72;

function dropProps(lane: string, onMove: TimelineProps["onMove"]) {
  return {
    onDragOver: (ev: React.DragEvent) => {
      if (ev.dataTransfer.types.includes("text/x-block")) {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "move";
      }
    },
    onDrop: (ev: React.DragEvent) => {
      const id = ev.dataTransfer.getData("text/x-block");
      if (id) {
        ev.preventDefault();
        onMove(id, lane);
      }
    },
  };
}

// ---------- wide: left to right ----------

export function TimelineWide(props: TimelineProps) {
  const { y0, y1, pct, nowM, zoomFrom } = range(props);
  const { onKey, register } = useKeys(props, "h");
  const [ruler, trackPx] = useWidth<HTMLDivElement>();
  const years = Array.from({ length: y1 - y0 }, (_, i) => y0 + i);
  return (
    <section aria-label="Cronologia experiențelor" className="max-md:hidden">
      <div className="grid grid-cols-[10rem_minmax(0,1fr)]">
        <div />
        <div ref={ruler} className="relative h-10" aria-hidden="true">
          {zoomFrom !== null && (
            // The axis is not linear after here: the last year is magnified.
            <span className="caption absolute bottom-0 -translate-x-1/2 bg-[#0a0a0a] px-0.5 !text-[13px] !text-bone" style={{ left: `${pct(zoomFrom)}%` }} title="Ultimul an e mărit de 3 ori">
              ≈
            </span>
          )}
          {Array.from({ length: (y1 - y0) * 4 + 1 }, (_, i) => (
            <span
              key={i}
              className={`absolute bottom-0 ${i % 4 === 0 ? "h-4 w-[2px] bg-bone" : "h-2 w-px bg-[#4a4844]"}`}
              style={{ left: `${pct(y0 * 12 + i * 3)}%` }}
            />
          ))}
          {years.map((y) => (
            <span
              key={y}
              className="caption absolute top-0 !text-[10px]"
              style={{ left: `calc(${pct(y * 12)}% + 6px)` }}
            >
              {y}
            </span>
          ))}
          <span
            className="caption absolute top-0 -translate-x-full !text-[10px] !text-bone"
            style={{ left: `calc(${pct(nowM)}% - 4px)` }}
          >
            acum
          </span>
          <span
            className="absolute bottom-0 h-6 w-[2px] bg-bone"
            style={{ left: `${pct(nowM)}%` }}
          />
        </div>
      </div>

      <div className="flex flex-col" style={{ gap: SEAM }}>
        <div className="relative flex flex-col" style={{ gap: SEAM }}>
          {props.lanes.map((lane) => {
            const items = props.experiences.filter((e) => e.lane === lane);
            const spans = spansOf(props.experiences, props.now);
            const rows = packRows(items, props.now, spans);
            const n = Math.max(1, ...[...rows.values()].map((r) => r + 1));
            const height = n === 1 ? 112 : 16 + n * 52;
            return (
              <div
                key={lane}
                className={`grid grid-cols-[10rem_minmax(0,1fr)] ${props.newLanes.has(lane) ? "tl-lane-in" : ""}`}
                style={{ gap: SEAM }}
              >
                <div className="flex flex-col justify-center bg-[#1a1918] px-4">
                  <p className="display m-0 text-2xl">{laneName(lane)}</p>
                  <p className="caption m-0 mt-1 !text-[9px]">
                    {items.length} {items.length === 1 ? "rol" : "roluri"}
                  </p>
                </div>
                <div
                  className="relative bg-[#121211]"
                  style={{ height }}
                  {...dropProps(lane, props.onMove)}
                >
                  {years.map((y) => (
                    <span
                      key={y}
                      aria-hidden="true"
                      className="absolute inset-y-0 w-px bg-[#1f1e1c]"
                      style={{ left: `${pct(y * 12)}%` }}
                    />
                  ))}
                  {items.map((e) => {
                    const m = spans.get(e.id);
                    if (!m) return null;
                    const left = pct(m[0]);
                    const width = Math.max(0.6, pct(m[1] + 1) - left);
                    const r = rows.get(e.id) ?? 0;
                    const vertical =
                      n === 1
                        ? { top: 12, bottom: 12 }
                        : { top: 8 + r * 52, height: 46 };
                    return (
                      <Block
                        key={e.id}
                        e={e}
                        props={props}
                        narrow={trackPx ? (width / 100) * trackPx < NARROW_PX : width < 4}
                        vertical={false}
                        register={register(e.id)}
                        onKey={onKey(e)}
                        style={{
                          left: `${left}%`,
                          width: `${width}%`,
                          ...vertical,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
          {/* Gaps: across every lane, under the blocks. */}
          <div
            className="pointer-events-none absolute right-0 top-0 z-[1]"
            style={{ left: `calc(10rem + ${SEAM}px)`, bottom: 0 }}
          >
            {props.gaps.map((g) => {
              const left = pct(g.from);
              const width = pct(g.to + 1) - left;
              const roomy = width > 9;
              return (
                <div
                  key={g.key}
                  className="tl-gap absolute inset-y-0"
                  style={{ left: `${left}%`, width: `${width}%` }}
                >
                  <div
                    className={`pointer-events-auto absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 ${roomy ? "" : "w-max"}`}
                  >
                    <button
                      type="button"
                      onClick={() => props.onGap(g)}
                      className="cursor-pointer border-0 bg-[#0a0a0a] px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-bone shadow-[inset_0_0_0_1px_var(--color-bone)] hover:bg-bone hover:text-[#0a0a0a]"
                      aria-label={`Ce s-a întâmplat între ${monthLabel(g.from)} și ${monthLabel(g.to)}?`}
                    >
                      {roomy ? "+ ce s-a întâmplat aici?" : "+ ?"}
                    </button>
                    <button
                      type="button"
                      onClick={() => props.onDismissGap(g)}
                      className="cursor-pointer border-0 bg-transparent font-mono text-[9px] uppercase tracking-[0.14em] text-muted hover:text-bone"
                    >
                      pauză · ascunde
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div
          className="grid grid-cols-[10rem_minmax(0,1fr)]"
          style={{ gap: SEAM }}
        >
          <div className="flex items-center border border-dashed border-line px-4">
            <p className="caption m-0">+ Culoar</p>
          </div>
          <div className="flex min-h-12 flex-wrap items-center gap-2 border border-dashed border-line px-4 py-2">
            {props.emptyLanes.length ? (
              <>
                <span className="caption mr-2">
                  Domenii de pe roată, fără roluri:
                </span>
                {props.emptyLanes.map((l) => (
                  <button
                    key={l}
                    type="button"
                    className="chip"
                    onClick={() => props.onPickLane(l)}
                    {...dropProps(l, props.onMove)}
                  >
                    + {laneName(l)}
                  </button>
                ))}
              </>
            ) : (
              <span className="caption">
                Trage un bloc aici, pe alt culoar, sau alege un domeniu pe roată
                la pasul 01
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- phone: top to bottom, newest first ----------

const PX_PER_YEAR = 64;

export function TimelineTall(props: TimelineProps) {
  const { y0, y1, nowM } = range(props);
  const { onKey, register } = useKeys(props, "v");
  const top = (m: number) => ((y1 * 12 - m) / 12) * PX_PER_YEAR;
  const height = (y1 - y0) * PX_PER_YEAR;
  const years = Array.from({ length: y1 - y0 }, (_, i) => y1 - 1 - i);
  // One lane at a time (B5): tabs above, swipe or ←/→ between them. A selected block brings its lane up.
  const [picked, setPicked] = useState<string | null>(null);
  const selectedLane = props.experiences.find((e) => e.id === props.selected)?.lane ?? null;
  const [lastSelected, setLastSelected] = useState(props.selected);
  if (lastSelected !== props.selected) {
    setLastSelected(props.selected);
    if (selectedLane) setPicked(selectedLane);
  }
  // Fullest lane first: "HoReCa 11 · Software 2 · Studii 1".
  const count = (l: string) => props.experiences.filter((e) => e.lane === l).length;
  const tabs = [...props.lanes].sort((a, b) => count(b) - count(a));
  const lane = picked && tabs.includes(picked) ? picked : (tabs[0] ?? null);
  const at = lane ? tabs.indexOf(lane) : -1;
  const go = (k: number) => tabs[k] && setPicked(tabs[k]);
  const swipe = useRef<number | null>(null);
  return (
    <section aria-label="Cronologia experiențelor" className="md:hidden">
      {props.lanes.length > 1 && (
        <div role="tablist" aria-label="Culoare" className="mb-2 flex flex-wrap gap-[3px]">
          {tabs.map((l, k) => {
            const n = count(l);
            return (
              <button
                key={l}
                type="button"
                role="tab"
                id={`tl-tab-${l}`}
                aria-selected={l === lane}
                aria-controls="tl-lane"
                tabIndex={l === lane ? 0 : -1}
                onClick={() => go(k)}
                onKeyDown={(ev) => {
                  if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
                    ev.preventDefault();
                    const j = (k + (ev.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
                    go(j);
                    document.getElementById(`tl-tab-${tabs[j]}`)?.focus();
                  }
                }}
                className={`min-h-11 cursor-pointer border-0 px-3 font-mono text-[11px] uppercase tracking-[0.12em] ${l === lane ? "bg-bone text-[#0a0a0a]" : "bg-[#1a1918] text-body"}`}
              >
                {laneName(l)} {n}
              </button>
            );
          })}
        </div>
      )}
      <div
        className="touch-pan-y pb-2"
        id="tl-lane"
        role={props.lanes.length > 1 ? "tabpanel" : undefined}
        aria-labelledby={lane && props.lanes.length > 1 ? `tl-tab-${lane}` : undefined}
        onPointerDown={(ev) => {
          if (ev.pointerType === "touch") swipe.current = ev.clientX;
        }}
        onPointerUp={(ev) => {
          if (swipe.current === null) return;
          const dx = ev.clientX - swipe.current;
          swipe.current = null;
          if (Math.abs(dx) > 50) go(Math.min(tabs.length - 1, Math.max(0, at + (dx < 0 ? 1 : -1))));
        }}
        onPointerCancel={() => (swipe.current = null)}
      >
        <div
          className="flex w-full"
        >
          <div className="sticky left-0 z-[3] w-11 shrink-0 bg-[#0a0a0a]">
            <div className="h-14" />
            <div className="relative" style={{ height }} aria-hidden="true">
              {years.map((y) => (
                <span
                  key={y}
                  className="caption absolute left-0 !text-[10px]"
                  style={{ top: top(y * 12) - 16 }}
                >
                  {y}
                </span>
              ))}
              <span
                className="caption absolute left-0 !text-[9px] !text-bone"
                style={{ top: Math.max(0, top(nowM) - 14) }}
              >
                acum
              </span>
            </div>
          </div>
          {props.lanes.filter((l) => l === lane).map((lane) => {
            const items = props.experiences.filter((e) => e.lane === lane);
            const spans = spansOf(props.experiences, props.now);
            const rows = packRows(items, props.now, spans);
            const n = Math.max(1, ...[...rows.values()].map((r) => r + 1));
            return (
              <div
                key={lane}
                className={`flex min-w-0 flex-1 flex-col ${props.newLanes.has(lane) ? "tl-lane-in" : ""}`}
                style={{ marginLeft: SEAM }}
              >
                <div className="sticky top-0 z-[3] flex h-14 flex-col justify-center bg-[#1a1918] px-2">
                  <p className="display m-0 truncate text-lg">
                    {laneName(lane)}
                  </p>
                  <p className="caption m-0 !text-[9px]">
                    {items.length} {items.length === 1 ? "rol" : "roluri"}
                  </p>
                </div>
                <div
                  className="relative bg-[#121211]"
                  style={{ height }}
                  {...dropProps(lane, props.onMove)}
                >
                  {years.map((y) => (
                    <span
                      key={y}
                      aria-hidden="true"
                      className="absolute inset-x-0 h-px bg-[#1f1e1c]"
                      style={{ top: top((y + 1) * 12) }}
                    />
                  ))}
                  {props.gaps.map((g) => (
                    <div
                      key={g.key}
                      className="tl-gap absolute inset-x-0 z-[1]"
                      style={{
                        top: top(g.to + 1),
                        height: top(g.from) - top(g.to + 1),
                      }}
                    />
                  ))}
                  {items.map((e) => {
                    const m = spans.get(e.id);
                    if (!m) return null;
                    const r = rows.get(e.id) ?? 0;
                    const h = Math.max(22, top(m[0]) - top(m[1] + 1));
                    return (
                      <Block
                        key={e.id}
                        e={e}
                        props={props}
                        narrow={h < 34}
                        vertical
                        register={register(e.id)}
                        onKey={onKey(e)}
                        style={{
                          top: top(m[1] + 1),
                          height: h,
                          left: `calc(${(r / n) * 100}% + 3px)`,
                          width: `calc(${100 / n}% - 6px)`,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {props.gaps.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {props.gaps.map((g) => (
            <div key={g.key} className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="chip"
                onClick={() => props.onGap(g)}
              >
                + {monthLabel(g.from)} – {monthLabel(g.to)}: ce s-a întâmplat?
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => props.onDismissGap(g)}
              >
                pauză
              </button>
            </div>
          ))}
        </div>
      )}
      {props.emptyLanes.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border border-dashed border-line p-3">
          <span className="caption w-full">+ Culoar · domenii fără roluri</span>
          {props.emptyLanes.map((l) => (
            <button
              key={l}
              type="button"
              className="chip"
              onClick={() => props.onPickLane(l)}
            >
              + {laneName(l)}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
