"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition, type KeyboardEvent, type PointerEvent } from "react";
import { changeDirection } from "@/app/actions";
import type { Results } from "@/lib/results";
import { fitScore } from "@/lib/scoring/fit";
import { dismissHint, HINT_MS, hintDue } from "./hint";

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
const LEVEL: Record<string, string> = { intern: "intern", junior: "junior", mid: "mid", senior: "senior" };

function H({ n, title, note }: { n: string; title: string; note?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="label m-0 mb-2">{n}</p>
        <h2 className="m-0 text-[clamp(2.4rem,4vw,3.8rem)]">{title}</h2>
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

export function Chances({ roles: initial, jobs = [] }: { roles: Role[]; jobs?: MapJob[] }) {
  const [roles, setRoles] = useState(initial);
  const [selected, setSelected] = useState(initial[0]?.id ?? 0);
  const [hover, setHover] = useState<number | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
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
  const follow = (id: number) => {
    const r = roles.find((x) => x.id === id);
    if (!r) return;
    setRoles((rs) => rs.map((x) => (x.id === id ? { ...x, following: !x.following } : x)));
    start(() => changeDirection({ id, confirmed: !r.following }));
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

  if (!roles.length) return null;

  // Axes: fit from a little under the lowest to a little over the highest.
  const placed = jobs.filter((j): j is MapJob & { score: number; pull: number } => j.score !== null && j.pull !== null);
  const fits = [...roles.map((r) => r.fit), ...placed.map((j) => j.score)];
  const x0 = Math.floor(Math.min(...fits)) - 4;
  const x1 = Math.max(...fits) + 4;
  const fx = (f: number) => ((f - x0) / (x1 - x0)) * 100;
  const py = (p: number) => 100 - ((p - 0.5) / 5) * 100;
  // Markers on the same row closer than 40 px move apart, keeping the order by fit.
  const nudge = new Map<number, number>();
  for (const r of ranked) {
    const near = ranked.filter((o) => o.id !== r.id && o.pull === r.pull && (Math.abs(fx(o.fit) - fx(r.fit)) * width) / 100 < 40);
    if (near.length) nudge.set(r.id, near.some((o) => o.fit > r.fit || (o.fit === r.fit && o.id < r.id)) ? -1.2 : 1.2);
  }

  const drag = (r: Role) => (e: PointerEvent<HTMLButtonElement>) => {
    const box = plot.current!.getBoundingClientRect();
    const at = (y: number) => Math.min(5, Math.max(1, Math.round(0.5 + (1 - (y - box.top) / box.height) * 5)));
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hint) hideHint();
    let moved = false;
    let last = r.pull;
    const move = (ev: globalThis.PointerEvent) => {
      const p = at(ev.clientY);
      if (p !== last) {
        moved = true;
        last = p;
        setRoles((rs) => rs.map((x) => (x.id === r.id ? { ...x, pull: p } : x)));
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved) {
        setRoles((rs) => rs.map((x) => (x.id === r.id ? { ...x, pull: r.pull } : x)));
        setPull(r.id, last);
      }
      setSelected(r.id);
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

  return (
    <section aria-label="Șanse reale">
      <H n="01 — Șanse reale" title="Potrivire × atracție." note="Dreapta = experiența ta o dovedește. Sus = te atrage (estimat; trage de pătrat ca să corectezi)." />

      <CompactList ranked={ranked} current={current.id} onSelect={select} onPull={setPull} />

      <div className="hidden grid-cols-[2rem_minmax(0,1fr)] gap-2 md:grid">
        <div className="relative">
          <span className="label absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-90 whitespace-nowrap">Atracție →</span>
        </div>
        <div>
          <div ref={plot} className="relative h-[460px] touch-none bg-[#121211]" role="group" aria-label="Harta rolurilor: potrivire pe orizontală, atracție pe verticală">
            {SWEET_FIT < x1 && (
              <div className="absolute bg-[#1f1e1c]" style={{ left: `${fx(Math.max(SWEET_FIT, x0))}%`, right: 0, top: 0, bottom: `${100 - py(SWEET_PULL)}%` }}>
                <span className="label absolute top-3 right-3 !text-bone">Zona bună</span>
              </div>
            )}
            {ticks.filter((f) => f % 2 === 0).map((f) => (
              <span key={f} className="absolute inset-y-0 w-px bg-[#1f1e1c]" style={{ left: `${fx(f)}%` }} />
            ))}
            {[1, 2, 3, 4, 5].map((p) => (
              <span key={p} className="absolute inset-x-0 h-px bg-[#1f1e1c]" style={{ top: `${py(p)}%` }} />
            ))}
            {[1, 2, 3, 4, 5].map((p) => (
              <span key={p} className="label absolute left-2 -translate-y-1/2 !text-[9px]" style={{ top: `${py(p)}%` }}>
                {p}
              </span>
            ))}
            {ranked.map((r, i) => {
              const sweet = isSweet(r);
              const on = r.id === current.id;
              const lit = hover === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-label={`${i + 1}. ${r.role}: potrivire ${r.fit}, atracție ${r.pull} din 5${r.pullEstimated ? " (estimat)" : ""}. Săgeți sus/jos schimbă atracția.`}
                  aria-pressed={on}
                  title={r.pullWhy.join(" · ")}
                  onPointerDown={drag(r)}
                  onKeyDown={keys(r)}
                  onClick={() => setSelected(r.id)}
                  onMouseEnter={() => setHover(r.id)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(r.id)}
                  onBlur={() => setHover(null)}
                  className={`map-marker display absolute flex size-9 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center p-0 text-xl transition-[top,left] duration-300 active:cursor-grabbing ${
                    sweet ? "bg-bone !text-[#0a0a0a]" : r.unexpected ? "border-2 border-dashed border-bone bg-[#121211]" : "border-0 bg-[#3a3835]"
                  } ${on || lit ? "outline-2 outline-offset-4 outline-bone" : ""} ${flash === r.id ? "sweet-flash" : ""} ${hint && i === 0 ? "ghost-drag" : ""}`}
                  style={{ left: `${fx(r.fit) + (nudge.get(r.id) ?? 0)}%`, top: `${py(r.pull)}%`, animationDelay: `${i * 60}ms` }}
                >
                  {i + 1}
                </button>
              );
            })}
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
            {hint && ranked[0] && (
              <HintCallout left={fx(ranked[0].fit) + (nudge.get(ranked[0].id) ?? 0)} top={py(ranked[0].pull)} onClose={hideHint} />
            )}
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
            <span className="label absolute right-0 bg-[#0a0a0a] pl-1 !text-[9px]">Potrivire →</span>
          </div>
        </div>
      </div>

      <div className="hidden md:block">
        <Standings ranked={ranked} current={current.id} hover={hover} onHover={setHover} onSelect={select} onPull={setPull} onFollow={follow} />
      </div>

      <div ref={card} className="mt-6 grid scroll-mt-4 grid-cols-1 gap-[3px] md:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="border-2 border-bone p-6" aria-live="polite">
          <p className="label m-0 !text-bone">
            Selectat · #{rank(current.id)} din {roles.length}
          </p>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <p className="display m-0 text-[clamp(2.2rem,4vw,3rem)]">{current.role}</p>
            <p className="display m-0 text-[clamp(2.2rem,4vw,3rem)] !text-muted tabular-nums">{current.fit}</p>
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
          <button type="button" aria-pressed={current.following} onClick={() => follow(current.id)} className="flex min-h-12 cursor-pointer items-center justify-between border-0 bg-bone px-4 text-[#0a0a0a]">
            <span className="display text-2xl !text-[#0a0a0a]">{current.following ? "✓ Urmărit" : "Urmărește"}</span>
            <span className="font-mono text-xs">F</span>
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
  onHover,
  onSelect,
  onPull,
  onFollow,
}: {
  ranked: Role[];
  current: number;
  hover: number | null;
  onHover: (id: number | null) => void;
  onSelect: (id: number) => void;
  onPull: (id: number, pull: number) => void;
  onFollow: (id: number) => void;
}) {
  const COLS = "md:grid-cols-[5rem_minmax(0,1.3fr)_minmax(0,1fr)_9rem_8rem]";
  return (
    <div className="mt-6">
      <div className={`mb-2 hidden gap-6 px-4 md:grid ${COLS}`} aria-hidden="true">
        {["#", "Rol", "Potrivire", "Atracție", ""].map((t) => (
          <span key={t} className="label !text-[9px]">
            {t}
          </span>
        ))}
      </div>
      <ol className="m-0 flex list-none flex-col gap-[3px] p-0" aria-label="Clasament">
        {ranked.map((r, i) => {
          const top = i === 0;
          const on = r.id === current;
          const lit = hover === r.id;
          return (
            <li
              key={r.id}
              onMouseEnter={() => onHover(r.id)}
              onMouseLeave={() => onHover(null)}
              onClick={(e) => !(e.target as HTMLElement).closest("button") && onSelect(r.id)}
              className={`grid cursor-pointer grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-4 transition-[filter] md:gap-6 ${COLS} ${
                top ? "bg-bone py-6 text-[#0a0a0a]" : "bg-[#1a1918] py-4"
              } ${on ? "outline-2 -outline-offset-2 outline-bone" : ""} ${lit && !on ? "brightness-125" : ""} ${top && on ? "!outline-[#0a0a0a]" : ""}`}
            >
              <span
                className={`display tabular-nums ${top ? "text-5xl !text-[#0a0a0a] md:text-7xl" : "text-4xl !text-transparent md:text-6xl"}`}
                style={top ? undefined : { WebkitTextStroke: "1px var(--color-bone)" }}
              >
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button
                    type="button"
                    onClick={() => onSelect(r.id)}
                    className={`display min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left ${top ? "text-3xl !text-[#0a0a0a] md:text-5xl" : "text-2xl md:text-3xl"}`}
                  >
                    {r.role}
                  </button>
                  {r.unexpected && <span className={`label shrink-0 px-2 py-1 !text-[9px] ${top ? "border border-[#0a0a0a] !text-[#0a0a0a]" : "bg-bone !text-[#0a0a0a]"}`}>Wild card</span>}
                  {r.explore && <span className={`label shrink-0 border px-2 py-1 !text-[9px] ${top ? "border-[#0a0a0a] !text-[#0a0a0a]" : "border-line"}`}>De explorat</span>}
                </div>
                <p className={`m-0 mt-1 truncate text-xs ${top ? "text-[#0a0a0a]/70" : "text-muted"}`}>
                  {r.area} · {LEVEL[r.level] ?? r.level} — {r.why}
                </p>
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
                <span className={`display tabular-nums ${top ? "text-5xl !text-[#0a0a0a] md:text-6xl" : "text-4xl"}`} aria-label={`Potrivire ${r.fit}`}>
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
                aria-pressed={r.following}
                onClick={() => onFollow(r.id)}
                className={`chip justify-self-end text-center ${top ? "!border-[#0a0a0a] !text-[#0a0a0a]" : ""} ${r.following ? (top ? "!bg-[#0a0a0a] !text-bone" : "!bg-bone !text-[#0a0a0a]") : ""}`}
              >
                {r.following ? "✓ Urmărit" : "Urmărește"}
              </button>
              </div>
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
function HintCallout({ left, top, onClose }: { left: number; top: number; onClose: () => void }) {
  const x = left > 50 ? { right: `calc(${100 - left}% - 18px)` } : { left: `calc(${left}% - 18px)` };
  const y = top < 50 ? { bottom: `calc(${100 - top}% + 26px)` } : { top: `calc(${top}% + 26px)` };
  return (
    <div role="note" className="absolute z-10 flex items-center gap-2 bg-bone py-2 pr-1 pl-3 text-[#0a0a0a]" style={{ ...x, ...y }}>
      <span className="label whitespace-nowrap !text-[#0a0a0a]">↕ Trage în sus sau în jos: cât de mult vrei asta?</span>
      <button type="button" onClick={onClose} aria-label="Închide indiciul" className="flex size-7 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-[#0a0a0a]">
        ×
      </button>
    </div>
  );
}
