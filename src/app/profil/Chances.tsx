"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition, type KeyboardEvent, type PointerEvent } from "react";
import { wildNoteOf } from "./wildNote";
import { useRouter } from "next/navigation";
import { changeDirection, changeTier } from "@/app/actions";
import { MAX_TIER, type Tier } from "@/lib/jobs/tiers";
import type { Results } from "@/lib/results";
import { fitScore } from "@/lib/scoring/fit";
import { isComboRole } from "@/lib/analysis/comboRoles";
import { isAdjacentRole } from "@/lib/analysis/adjacentRoles";
import { dismissHint, HINT_MS, hintDue } from "./hint";
import { spread } from "./spread";

/**
 * "Real chances": the Fit × Pull map, the Standings under it, and the selected
 * role. Pull can be set by dragging a marker, with ↑/↓ on it, or on a row's
 * segments; it saves at once and the fit follows, as on the server.
 */

type Role = Results["roles"][number];

const SWEET_FIT = 82;
const SWEET_PULL = 3.5;
const isSweet = (r: Role) => r.fit >= SWEET_FIT && r.pull >= SWEET_PULL;
const noSubscribe = () => () => {};
const hintSeen = () => !hintDue(typeof localStorage === "undefined" ? null : localStorage);
/** "F&B / Culinary Manager" → "F&B Manager"-ish: the first part, cut at 22 characters. */
const shortName = (role: string) => {
  const first = role.split(/\s*[/(·]\s*/)[0].trim();
  return first.length > 22 ? `${first.slice(0, 21)}…` : first;
};
const LEVEL: Record<string, string> = { intern: "intern", junior: "junior", mid: "mid", senior: "senior" };

function H({ n, title, note }: { n: string; title: string; note?: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="label m-0 mb-2">{n}</p>
        {/* Room under the line for the comma of Ț/Ș (it sits ~0.4em below the baseline), and above the plot that follows. */}
        <h2 className="t-page relative z-[1] m-0 pb-[0.22em]">{title}</h2>
      </div>
      {note && <p className="label m-0 max-w-xs text-right !text-[9px]">{note}</p>}
    </div>
  );
}

/** A saved job on the map: an outlined square at (match score, pull). */
export interface MapJob {
  id: number;
  title: string;
  company: string;
  score: number | null;
  pull: number | null;
}

export function Chances({ roles: initial, jobs = [], salaries = {} }: { roles: Role[]; jobs?: MapJob[]; salaries?: Record<string, string> }) {
  const [roles, setRoles] = useState(initial);
  const [selected, setSelected] = useState(initial[0]?.id ?? 0);
  const [hover, setHover] = useState<number | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  // While a marker is held: where the pointer is (top, in %), before it snaps to 1–5.
  const [dragging, setDragging] = useState<{ id: number; top: number; pull: number } | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const dragged = useRef(false);
  const [, start] = useTransition();
  const plot = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  // First visit: a hint that the markers move. Gone after the first drag or a tap on ×.
  const seen = useSyncExternalStore(noSubscribe, hintSeen, () => true);
  const [closed, setClosed] = useState(false);
  const hint = !seen && !closed;
  const hideHint = () => {
    setClosed(true);
    dismissHint(localStorage);
  };
  // Gone by itself after 8 seconds, and seen for good.
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => {
      setClosed(true);
      dismissHint(localStorage);
    }, HINT_MS);
    return () => clearTimeout(t);
  }, [hint]);

  useLayoutEffect(() => {
    const el = plot.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Rank by fit, as the server orders them.
  const ranked = [...roles].sort((a, b) => b.fit - a.fit || a.id - b.id);
  const rank = (id: number) => ranked.findIndex((r) => r.id === id) + 1;
  const current = roles.find((r) => r.id === selected) ?? ranked[0];

  const setPull = (id: number, pull: number) => {
    const before = roles.find((r) => r.id === id);
    if (!before || (before.pull === pull && !before.pullEstimated)) return;
    const after = { ...before, pull, pullEstimated: false, pullWhy: ["Setat de tine"], fit: fitScore(before.fitParts, pull) };
    setRoles((rs) => rs.map((r) => (r.id === id ? after : r)));
    if (!isSweet(before) && isSweet(after)) {
      setFlash(id);
      setTimeout(() => setFlash(null), 700);
    }
    start(() => changeDirection({ id, interest: pull }));
  };
  const router = useRouter();
  const follow = (id: number) => {
    const r = roles.find((x) => x.id === id);
    if (!r) return;
    setRoles((rs) => rs.map((x) => (x.id === id ? { ...x, following: !x.following } : x)));
    start(() => changeDirection({ id, confirmed: !r.following }));
  };
  // G1: a direction to Plan A, Plan B or neither. A full plan refuses, with a note.
  const [tierNote, setTierNote] = useState("");
  const putTier = (id: number, tier: Tier | null) => {
    const r = roles.find((x) => x.id === id);
    if (!r || r.tier === tier) return;
    if (tier && roles.filter((x) => x.tier === tier).length >= MAX_TIER[tier]) {
      setTierNote(`Plan ${tier} e plin (max ${MAX_TIER[tier]}). Mută mai întâi un rol din el.`);
      return;
    }
    setTierNote("");
    setRoles((rs) => rs.map((x) => (x.id === id ? { ...x, tier } : x)));
    start(() => changeTier({ role: r.role, tier }));
  };
  // "Caută joburi →": the role is followed (the feed searches followed roles), then /jobs opens with it first.
  const searchJobs = (id: number) => {
    const r = roles.find((x) => x.id === id);
    if (!r) return;
    if (!r.following) setRoles((rs) => rs.map((x) => (x.id === id ? { ...x, following: true } : x)));
    start(async () => {
      if (!r.following) await changeDirection({ id, confirmed: true });
      router.push(`/jobs?roles=${id}`);
    });
  };
  // A click on a marker: the role in the ranking, scrolled to and opened.
  const openRow = (id: number) => {
    setSelected(id);
    setExpanded(id);
    requestAnimationFrame(() => document.getElementById(`rank-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };
  const select = (id: number) => {
    setSelected(id);
    // On a phone the list replaces the map: bring the selected role's card into view.
    if (window.matchMedia("(max-width: 767px)").matches) card.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  // F follows the selected role, unless typing somewhere.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== "f" || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      if (current) follow(current.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // No direction (an analysis that found none): never a dead end, /jobs searches the person's own titles.
  if (!roles.length) {
    return (
      <section className="neu flex max-w-xl flex-col items-start gap-3 rounded-none p-6">
        <h2 className="display m-0 text-3xl">Șanse reale</h2>
        <p className="m-0 text-body">N-am găsit încă direcții sigure din ce ai scris. Căutăm după titlurile tale de până acum, iar după ce mai adaugi o experiență sau un obiectiv, refă analiza.</p>
        <a href="/jobs" className="btn-primary no-underline">Caută joburi după titlurile tale →</a>
      </section>
    );
  }

  // Axes: fit from a little under the lowest to a little over the highest.
  const placed = jobs.filter((j): j is MapJob & { score: number; pull: number } => j.score !== null && j.pull !== null);
  const fits = [...roles.map((r) => r.fit), ...placed.map((j) => j.score)];
  const x0 = Math.floor(Math.min(...fits)) - 4;
  const x1 = Math.max(...fits) + 4;
  const fx = (f: number) => ((f - x0) / (x1 - x0)) * 100;
  const py = (p: number) => 100 - ((p - 0.5) / 5) * 100;
  // Markers on one row closer than 44 px move apart, in order, so every number stays readable; a leader line marks the true spot.
  const shift = spread(
    ranked.map((r) => ({ id: r.id, x: (fx(r.fit) * width) / 100, row: r.pull })),
    44,
    width,
  );
  const nudge = new Map([...shift.entries()].map(([id, px]) => [id, (px / width) * 100]));
  const at = (y: number, box: DOMRect) => Math.min(5, Math.max(1, Math.round(0.5 + (1 - (y - box.top) / box.height) * 5)));

  // Held: the square follows the pointer up and down; let go, it springs to the nearest 1–5 and saves.
  const drag = (r: Role) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const box = plot.current!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hint) hideHint();
    dragged.current = false;
    const y0 = e.clientY;
    const move = (ev: globalThis.PointerEvent) => {
      if (!dragged.current && Math.abs(ev.clientY - y0) < 4) return;
      dragged.current = true;
      const top = Math.min(py(1), Math.max(py(5), ((ev.clientY - box.top) / box.height) * 100));
      setDragging({ id: r.id, top, pull: at(ev.clientY, box) });
    };
    const up = (ev: globalThis.PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDragging(null);
      if (dragged.current) {
        setPull(r.id, at(ev.clientY, box));
        setSelected(r.id);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const keys = (r: Role) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      setPull(r.id, Math.min(5, Math.max(1, (e.key === "ArrowUp" ? Math.floor : Math.ceil)(r.pull) + (e.key === "ArrowUp" ? 1 : -1))));
    }
  };
  const ticks = Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i);

  const wildNote = wildNoteOf(initial);
  return (
    <section aria-label="Șanse reale">
      <H n="01 — Șanse reale" title="Potrivire × atracție." note="Dreapta = experiența ta o dovedește. Sus = te atrage (estimat; trage de pătrat ca să corectezi)." />

      {wildNote && (
        <p className="m-0 mb-3 flex items-center gap-2 text-[13px] text-body">
          <span aria-hidden="true" className="inline-block size-2 shrink-0 rotate-45 bg-bone" />
          {wildNote}
        </p>
      )}
      {hint && <HintLine onClose={hideHint} />}

      <CompactList ranked={ranked} current={current.id} onSelect={select} onPull={setPull} />

      <div className="hidden grid-cols-[2rem_minmax(0,1fr)] gap-2 md:grid">
        <div className="relative">
          <span className="label absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-90 whitespace-nowrap">Atracție →</span>
        </div>
        <div>
          <div ref={plot} className="relative h-[460px] touch-none bg-[#121211]" role="group" aria-label="Harta rolurilor: potrivire pe orizontală, atracție pe verticală">
            {SWEET_FIT < x1 && (
              // A tint, not a block: the grid stays visible through it; the threshold shows on hover.
              <div
                className="group/zone absolute border-b border-l border-dashed border-bone/55"
                style={{
                  left: `${fx(Math.max(SWEET_FIT, x0))}%`,
                  right: 0,
                  top: 0,
                  bottom: `${100 - py(SWEET_PULL)}%`,
                  background: "repeating-linear-gradient(135deg, rgb(235 232 225 / 0.06) 0 1px, transparent 1px 9px)",
                }}
                title={`Zona bună: potrivire ≥ ${SWEET_FIT} și atracție ≥ ${SWEET_PULL}`}
              >
                <span className="absolute top-2 left-2 font-mono text-[9px] uppercase tracking-[0.14em] text-bone/80">Zona bună</span>
                <span className="absolute right-2 bottom-2 font-mono text-[9px] tracking-[0.08em] text-bone/60 opacity-0 transition-opacity group-hover/zone:opacity-100">
                  potrivire ≥ {SWEET_FIT} · atracție ≥ {SWEET_PULL}
                </span>
              </div>
            )}
            {ticks.filter((f) => f % 2 === 0).map((f) => (
              <span key={f} className="pointer-events-none absolute inset-y-0 w-px bg-[#24231f]" style={{ left: `${fx(f)}%` }} />
            ))}
            {[1, 2, 3, 4, 5].map((p) => (
              <span key={p} className="pointer-events-none absolute inset-x-0 h-px bg-[#24231f]" style={{ top: `${py(p)}%` }} />
            ))}
            {[1, 2, 3, 4, 5].map((p) => (
              <span key={p} className="label absolute left-2 -translate-y-1/2 !text-[9px]" style={{ top: `${py(p)}%` }}>
                {p}
              </span>
            ))}
            {ranked.map((r) => {
              // Nudged off its true spot: a 1 px line back to where the fit really is.
              const dx = nudge.get(r.id) ?? 0;
              if (Math.abs(dx) < 0.5 || dragging?.id === r.id) return null;
              const [a, b] = [fx(r.fit), fx(r.fit) + dx].sort((m, n) => m - n);
              return <span key={`lead-${r.id}`} aria-hidden="true" className="pointer-events-none absolute h-px bg-bone/40" style={{ left: `${a}%`, width: `${b - a}%`, top: `calc(${py(r.pull)}% + 20px)` }} />;
            })}
            {ranked.map((r, i) => {
              const sweet = isSweet(r);
              const on = r.id === current.id;
              const held = dragging?.id === r.id;
              const lit = hover === r.id || held;
              const top = held ? dragging.top : py(r.pull);
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-label={`${i + 1}. ${r.role}: potrivire ${r.fit}, atracție ${r.pull} din 5${r.pullEstimated ? " (estimat)" : ""}${r.unexpected ? (isAdjacentRole(r.role) ? ", direcție neașteptată" : isComboRole(r.role) ? ", wild card, combinație" : ", wild card") : ""}. Săgeți sus/jos schimbă atracția; Enter îl deschide în clasament.`}
                  aria-pressed={on}
                  aria-describedby={lit ? "map-tip" : undefined}
                  data-dragging={held || undefined}
                  onPointerDown={drag(r)}
                  onKeyDown={keys(r)}
                  onClick={() => {
                    if (dragged.current) return void (dragged.current = false);
                    openRow(r.id);
                  }}
                  onMouseEnter={() => setHover(r.id)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(r.id)}
                  onBlur={() => setHover(null)}
                  className={`map-marker display absolute flex size-9 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center p-0 text-xl active:cursor-grabbing ${
                    sweet ? "bg-bone !text-[#0a0a0a]" : "bg-[#3a3835]"
                  } ${r.pullEstimated ? "border-2 border-dashed" : "border-2 border-solid"} ${sweet ? "border-[#0a0a0a]/50" : "border-bone/70"} ${
                    lit ? "z-20 scale-110 shadow-[0_8px_20px_rgb(0_0_0/0.6)]" : on ? "z-10" : ""
                  } ${on ? "outline-2 outline-offset-4 outline-bone" : ""} ${flash === r.id ? "sweet-flash" : ""} ${hint && i === 0 ? "ghost-drag" : ""}`}
                  style={{ left: `${fx(r.fit) + (nudge.get(r.id) ?? 0)}%`, top: `${top}%`, animationDelay: `${i * 60}ms` }}
                >
                  {i + 1}
                  {r.unexpected && <span aria-hidden="true" className="absolute -top-1 -right-1 size-2 rotate-45 bg-bone ring-2 ring-[#121211]" />}
                  {/* Wide screens: the top three carry their name, no hover needed. */}
                  {i < 3 && !lit && (
                    <span aria-hidden="true" className={`label pointer-events-none absolute top-1/2 hidden -translate-y-1/2 whitespace-nowrap bg-[#121211]/80 px-1 !text-[9px] !text-bone xl:block ${fx(r.fit) > 80 ? "right-full mr-2" : "left-full ml-2"}`}>
                      {shortName(r.role)}
                    </span>
                  )}
                </button>
              );
            })}
            {(() => {
              // The tooltip of the square under the pointer or the keyboard (or the one held).
              const r = ranked.find((x) => x.id === (dragging?.id ?? hover));
              if (!r) return null;
              const top = dragging?.id === r.id ? dragging.top : py(r.pull);
              const pull = dragging?.id === r.id ? dragging.pull : r.pull;
              const left = fx(r.fit) + (nudge.get(r.id) ?? 0);
              const above = top > 22;
              return (
                <div
                  id="map-tip"
                  role="tooltip"
                  className="pointer-events-none absolute z-30 flex flex-col gap-0.5 bg-bone px-3 py-2 whitespace-nowrap text-[#0a0a0a] shadow-[0_8px_24px_rgb(0_0_0/0.5)]"
                  style={{
                    left: `${left}%`,
                    top: `${top}%`,
                    transform: `translate(${left > 75 ? "calc(-100% + 18px)" : left < 25 ? "-18px" : "-50%"}, ${above ? "calc(-100% - 30px)" : "30px"})`,
                  }}
                >
                  <span className="display text-lg leading-none !text-[#0a0a0a]">{r.role}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em]">
                    {r.fit} · {pull}/5{r.pullEstimated && dragging?.id !== r.id ? " · estimat" : ""}
                  </span>
                </div>
              );
            })()}
            {placed.map((j) => (
              <a
                key={`job-${j.id}`}
                href="/pipeline"
                title={`${[j.title, j.company].filter(Boolean).join(" · ")}: potrivire ${j.score}, atracție ${j.pull}`}
                aria-label={`Job salvat: ${[j.title, j.company].filter(Boolean).join(", ")}. Potrivire ${j.score}, atracție ${j.pull} din 5.`}
                className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 border-[1.5px] border-bone bg-transparent hover:bg-bone"
                style={{ left: `${fx(j.score)}%`, top: `${py(j.pull)}%` }}
              />
            ))}
          </div>
          <div className="relative mt-1 h-3" aria-hidden="true">
            {ticks.map((f) => (
              <span key={f} className={`absolute top-0 ${f % 2 === 0 ? "h-3 w-[2px] bg-bone" : "h-1.5 w-px bg-[#4a4844]"}`} style={{ left: `${fx(f)}%` }} />
            ))}
          </div>
          <div className="relative mt-1 h-4" aria-hidden="true">
            {ticks.filter((f) => f % 4 === 0).map((f) => (
              <span key={f} className="label absolute -translate-x-1/2 !text-[9px]" style={{ left: `${fx(f)}%` }}>
                {f}
              </span>
            ))}
          </div>
          {/* Under the tick values, never on top of the last one. */}
          <p className="label m-0 mt-2 text-right !text-[9px]" aria-hidden="true">
            Potrivire →
          </p>
          <div className="mt-1 flex flex-row flex-wrap justify-end gap-x-4 font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
            <span>
              <span aria-hidden="true" className="mr-1 inline-block size-2.5 border border-dashed border-bone align-middle" /> estimat
            </span>
            <span>
              <span aria-hidden="true" className="mr-1 inline-block size-2.5 border border-solid border-bone align-middle" /> setat de tine
            </span>
            <span>
              <span aria-hidden="true" className="mr-1 inline-block size-2 rotate-45 bg-bone align-middle" /> wild card
            </span>
          </div>
        </div>
      </div>

      <div className="hidden md:block">
        <Standings
          salaries={salaries}
          ranked={ranked}
          current={current.id}
          hover={hover}
          expanded={expanded}
          onHover={setHover}
          onSelect={(id) => {
            select(id);
            setExpanded((x) => (x === id ? null : id));
          }}
          onPull={setPull}
          onSearch={searchJobs}
        />
      </div>

      <div ref={card} className="mt-6 grid scroll-mt-4 grid-cols-1 gap-[3px] md:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="border-2 border-bone p-6" aria-live="polite">
          <p className="label m-0 !text-bone">
            Selectat · #{rank(current.id)} din {roles.length}
          </p>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <p className="display t-page m-0">{current.role}</p>
            <p className="display t-page m-0 !text-muted tabular-nums">{current.fit}</p>
          </div>
          <p className="m-0 mt-3 text-lg">{current.why}</p>
          <p className="label m-0 mt-3">Lipsește: {current.gap}</p>
        </div>
        <div className="flex flex-col justify-between gap-4 bg-[#1a1918] p-6">
          <div>
            <p className="label m-0">Cât te atrage?</p>
            <div className="mt-3 flex h-16 items-end gap-[3px]" role="radiogroup" aria-label={`Cât te atrage ${current.role}`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={current.pull === n}
                  aria-label={`${n} din 5`}
                  onClick={() => setPull(current.id, n)}
                  className={`flex-1 cursor-pointer border-0 p-0 ${n <= current.pull ? "bg-bone" : "bg-[#2b2a27] hover:bg-[#34332f]"}`}
                  style={{ height: `${20 + n * 16}%` }}
                />
              ))}
            </div>
            <p className="label m-0 mt-2 !text-[9px]">{current.pullEstimated ? `estimat ${current.pull}/5` : `${current.pull}/5`}</p>
          </div>
          <div>
            <div className="grid grid-cols-3 gap-[3px]" role="radiogroup" aria-label={`Plan pentru ${current.role}`}>
              {([["A", "Plan A"], ["B", "Plan B"], [null, "Niciunul"]] as const).map(([t, label]) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={current.tier === t}
                  onClick={() => putTier(current.id, t)}
                  className={`display min-h-9 cursor-pointer border-0 px-2 text-[14px] ${current.tier === t ? "sel-line bg-bone text-[#0a0a0a]" : "bg-[#2b2a27] text-bone hover:bg-[#34332f]"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="label m-0 mt-2 !text-[9px]" role="status">
              {tierNote || (current.tier === "A" ? "Principal: îl căutăm primul" : current.tier === "B" ? "Deschis și la: căutat când Plan A are puține joburi" : "Nu e în niciun plan")}
            </p>
          </div>
          <button type="button" onClick={() => searchJobs(current.id)} className="flex min-h-12 cursor-pointer items-center justify-between border-0 bg-bone px-4 text-[#0a0a0a]">
            <span className="display text-2xl !text-[#0a0a0a]">Caută joburi →</span>
          </button>
          <button type="button" aria-pressed={current.following} onClick={() => follow(current.id)} className="label -mt-2 cursor-pointer self-start border-0 bg-transparent p-0 !text-[9px] underline">
            {current.following ? "✓ urmărit · F ca să nu-l mai urmărești" : "F · urmărește fără să cauți acum"}
          </button>
        </div>
      </div>
    </section>
  );
}

function Standings({
  ranked,
  current,
  hover,
  expanded,
  onHover,
  onSelect,
  onPull,
  onSearch,
  salaries,
}: {
  salaries: Record<string, string>;
  ranked: Role[];
  current: number;
  hover: number | null;
  expanded: number | null;
  onHover: (id: number | null) => void;
  onSelect: (id: number) => void;
  onPull: (id: number, pull: number) => void;
  onSearch: (id: number) => void;
}) {
  const COLS = "md:grid-cols-[5rem_minmax(0,1.3fr)_minmax(0,1fr)_9rem_7rem] min-[1400px]:grid-cols-[5rem_minmax(0,1.3fr)_minmax(0,1fr)_9rem_10.5rem]";
  // FLIP: when a pull change re-sorts the ranking, each row glides from where it was.
  const list = useRef<HTMLOListElement>(null);
  const before = useRef(new Map<string, number>());
  const order = ranked.map((r) => r.id).join(",");
  useLayoutEffect(() => {
    const rows = [...(list.current?.children ?? [])] as HTMLElement[];
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const el of rows) {
      const was = before.current.get(el.id);
      const dy = was === undefined ? 0 : was - el.offsetTop;
      if (dy && !still) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    }
    before.current = new Map(rows.map((el) => [el.id, el.offsetTop]));
  }, [order, expanded]);
  return (
    <div className="mt-6">
      <div className={`mb-2 hidden gap-6 px-4 md:grid ${COLS}`} aria-hidden="true">
        {["#", "Rol", "Potrivire", "Atracție", ""].map((t) => (
          <span key={t} className="label !text-[9px]">
            {t}
          </span>
        ))}
      </div>
      <ol ref={list} className="m-0 flex list-none flex-col gap-[3px] p-0" aria-label="Clasament">
        {ranked.map((r, i) => {
          const top = i === 0;
          const on = r.id === current;
          const lit = hover === r.id;
          return (
            <li
              key={r.id}
              id={`rank-${r.id}`}
              onMouseEnter={() => onHover(r.id)}
              onMouseLeave={() => onHover(null)}
              onClick={(e) => !(e.target as HTMLElement).closest("button") && onSelect(r.id)}
              className={`grid cursor-pointer grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-4 transition-[filter] md:gap-6 ${COLS} ${
                top ? "bg-bone py-6 text-[#0a0a0a]" : "bg-[#1a1918] py-4"
              } ${on ? "sel-row" : ""} ${lit && !on ? "brightness-125" : ""} ${lit ? "translate-x-1" : ""} scroll-mt-24 transition-[filter,translate] duration-200`}
            >
              <span
                className={`display t-num tabular-nums ${top ? "!text-[#0a0a0a]" : "!text-transparent"}`}
                style={top ? undefined : { WebkitTextStroke: "1px var(--color-bone)" }}
              >
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button
                    type="button"
                    onClick={() => onSelect(r.id)}
                    className={`display min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left ${top ? "text-2xl !text-[#0a0a0a] md:text-[30px]" : "text-xl md:text-2xl"}`}
                  >
                    {r.role}
                  </button>
                  {r.tier && <span className={`label shrink-0 border px-2 py-1 !text-[9px] ${top ? "border-[#0a0a0a] !text-[#0a0a0a]" : "border-bone"}`} title={r.tier === "A" ? "Principal" : "Deschis și la"}>Plan {r.tier}</span>}
                  {r.unexpected && <span className={`label shrink-0 px-2 py-1 !text-[9px] ${top ? "border border-[#0a0a0a] !text-[#0a0a0a]" : "bg-bone !text-[#0a0a0a]"}`}>{isAdjacentRole(r.role) ? "Direcție neașteptată" : isComboRole(r.role) ? "Wild card · combinație" : "Wild card"}</span>}
                  {r.explore && <span className={`label shrink-0 border px-2 py-1 !text-[9px] ${top ? "border-[#0a0a0a] !text-[#0a0a0a]" : "border-line"}`}>De explorat</span>}
                </div>
                <p className={`m-0 mt-1 truncate text-xs ${top ? "text-[#0a0a0a]/70" : "text-muted"}`}>
                  {r.area} · {LEVEL[r.level] ?? r.level} — {r.why}
                </p>
                {salaries[r.role] && (
                  <p data-salary className={`m-0 mt-1 truncate font-mono text-[9px] tracking-wider ${top ? "text-[#0a0a0a]/60" : "text-muted"}`} title={salaries[r.role]}>
                    {salaries[r.role].slice(r.role.length + 3).replace("sursă: ", "")}
                  </p>
                )}
                {r.pullWhy.length > 0 && (
                  <p className={`m-0 mt-1 truncate font-mono text-[9px] uppercase tracking-wider ${top ? "text-[#0a0a0a]/60" : "text-muted"}`} title={r.pullWhy.join(" · ")}>
                    Atracție: {r.pullWhy.join(" · ")}
                  </p>
                )}
              </div>
              <div className="col-span-2 flex items-center gap-4 md:col-span-1">
                <div className="flex flex-1 gap-[2px] md:gap-[3px]" aria-hidden="true">
                  {Array.from({ length: 20 }, (_, k) => (
                    <span
                      key={k}
                      className={`fit-seg h-5 flex-1 md:h-6 ${k < Math.round(r.fit / 5) ? (top ? "bg-[#0a0a0a]" : "bg-bone") : top ? "bg-[#0a0a0a]/15" : "bg-[#2b2a27]"}`}
                      style={{ animationDelay: `${k * 25}ms` }}
                    />
                  ))}
                </div>
                <span className={`display t-num tabular-nums ${top ? "!text-[#0a0a0a]" : ""}`} aria-label={`Potrivire ${r.fit}`}>
                  {r.fit}
                </span>
              </div>
              <div className="col-span-2 flex items-center justify-between gap-4 md:contents">
              <div className="w-40 md:w-auto">
                <div className="flex gap-[3px]" role="radiogroup" aria-label={`Atracție pentru ${r.role}`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={r.pull === n}
                      aria-label={`${n} din 5`}
                      onClick={() => onPull(r.id, n)}
                      className={`h-5 flex-1 cursor-pointer border-0 p-0 ${n <= r.pull ? (top ? "bg-[#0a0a0a]" : "bg-bone") : top ? "bg-[#0a0a0a]/15" : "bg-[#2b2a27] hover:bg-[#34332f]"}`}
                      style={n - 0.5 === r.pull ? { background: `linear-gradient(90deg, ${top ? "#0a0a0a" : "var(--color-bone)"} 50%, ${top ? "rgb(10 10 10 / 0.15)" : "#2b2a27"} 50%)` } : undefined}
                    />
                  ))}
                </div>
                <p className={`label m-0 mt-1 !text-[9px] ${top ? "!text-[#0a0a0a]/60" : ""}`}>{r.pullEstimated ? `est. ${r.pull}/5` : `${r.pull}/5`}</p>
              </div>
              <button
                type="button"
                onClick={() => onSearch(r.id)}
                title={r.following ? "Urmărit: îl căutăm în joburi" : "Îl urmărim și căutăm joburi pentru el"}
                className={`chip justify-self-end whitespace-nowrap text-center ${top ? "!border-[#0a0a0a] !text-[#0a0a0a]" : ""} ${r.following ? (top ? "!bg-[#0a0a0a] !text-bone" : "!bg-bone !text-[#0a0a0a]") : ""}`}
              >
                {r.following ? "✓ " : ""}
                <span className="min-[1400px]:hidden">Joburi →</span>
                <span className="hidden min-[1400px]:inline">Caută joburi →</span>
              </button>
              </div>
              {expanded === r.id && (
                <div className={`col-span-full grid gap-2 border-t pt-3 text-sm md:grid-cols-3 ${top ? "border-[#0a0a0a]/20 text-[#0a0a0a]" : "border-line text-body"}`}>
                  <p className="m-0">
                    <span className={`label mr-2 !text-[9px] ${top ? "!text-[#0a0a0a]/60" : ""}`}>De ce</span>
                    {r.why}
                  </p>
                  <p className="m-0">
                    <span className={`label mr-2 !text-[9px] ${top ? "!text-[#0a0a0a]/60" : ""}`}>Lipsește</span>
                    {r.gap}
                  </p>
                  <p className="m-0">
                    <span className={`label mr-2 !text-[9px] ${top ? "!text-[#0a0a0a]/60" : ""}`}>Atracție {r.pullEstimated ? "estimată" : "setată de tine"}</span>
                    {r.pullWhy.join(" · ")}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Under 768px the map gives way to this list: rank, role, a fit bar, and the pull as five dots to tap. */
function CompactList({
  ranked,
  current,
  onSelect,
  onPull,
}: {
  ranked: Role[];
  current: number;
  onSelect: (id: number) => void;
  onPull: (id: number, pull: number) => void;
}) {
  return (
    <ol className="m-0 flex list-none flex-col gap-[3px] p-0 md:hidden" aria-label="Rolurile, după potrivire">
      {ranked.map((r, i) => {
        const on = r.id === current;
        return (
          <li key={r.id} className={`grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-3 py-3 ${on ? "bg-bone text-[#0a0a0a]" : "bg-[#1a1918]"}`}>
            <span className={`display text-2xl tabular-nums ${on ? "!text-[#0a0a0a]" : ""}`}>{i + 1}</span>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(r.id)}
              className={`flex min-w-0 cursor-pointer flex-col items-start gap-1 border-0 bg-transparent p-0 text-left ${on ? "!text-[#0a0a0a]" : ""}`}
            >
              <span className={`display w-full truncate text-xl ${on ? "!text-[#0a0a0a]" : ""}`}>{r.role}</span>
              {isSweet(r) && <span className={`label !text-[9px] ${on ? "!text-[#0a0a0a]" : "!text-bone"}`}>Zona bună</span>}
            </button>
            <span aria-hidden="true" />
            <div className="flex min-w-0 items-center gap-3">
              <div className={`h-2 flex-1 ${on ? "bg-[#0a0a0a]/15" : "bg-[#2b2a27]"}`} aria-hidden="true">
                <div className={`h-full ${on ? "bg-[#0a0a0a]" : "bg-bone"}`} style={{ width: `${r.fit}%` }} />
              </div>
              <span className={`w-7 text-right font-mono text-sm tabular-nums ${on ? "text-[#0a0a0a]" : ""}`} aria-label={`Potrivire ${r.fit}`}>
                {r.fit}
              </span>
              <div className="flex" role="radiogroup" aria-label={`Atracție pentru ${r.role}${r.pullEstimated ? " (estimată)" : ""}`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={r.pull === n}
                    aria-label={`${n} din 5`}
                    onClick={() => onPull(r.id, n)}
                    className="flex size-7 cursor-pointer items-center justify-center border-0 bg-transparent p-0"
                  >
                    <span
                      className={`size-2.5 rounded-full ${
                        n <= r.pull ? (on ? "bg-[#0a0a0a]" : "bg-bone") : n - 0.5 === r.pull ? (on ? "bg-[#0a0a0a]/50" : "bg-bone/50") : on ? "border border-[#0a0a0a]/40" : "border border-[#4a4844]"
                      } ${r.pullEstimated && n <= r.pull ? "opacity-70" : ""}`}
                    />
                  </button>
                ))}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Bone callout by marker #1, toward the empty side: above it when it sits high, below when low; it never covers marker #2 on the same row. */
/** Under the title, never over the plot: the legend and "Zona bună" stay readable. Gone after the first drag. */
function HintLine({ onClose }: { onClose: () => void }) {
  return (
    <div role="note" className="mb-3 hidden w-fit items-center gap-2 bg-bone py-2 pr-1 pl-3 text-[#0a0a0a] md:flex">
      <span className="label whitespace-nowrap !text-[#0a0a0a]">↕ Trage în sus sau în jos: cât de mult vrei asta?</span>
      <button type="button" onClick={onClose} aria-label="Închide indiciul" className="flex size-7 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-[#0a0a0a]">
        ×
      </button>
    </div>
  );
}
