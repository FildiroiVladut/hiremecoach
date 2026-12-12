"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  isUnder,
  markOf,
  radarOf,
  relevel,
  shownLevel,
  SOURCE_LABEL,
  tierOf,
  underBy,
  type Evidence,
  type EvidenceKind,
  type SkillRating,
} from "@/lib/amprenta";
import type { SkillMark } from "@/lib/amprenta";

/*
 * "Amprenta ta" (round 5): the skills as a radar, one spoke per skill, the
 * proven shape in bone and the self-rated one dashed in the selection accent;
 * a bone side panel checks one skill at a time (confirm, correct the level,
 * drop a proof, add one, hide); a strip under both lists them all. Every mark
 * is saved per skill id, so it survives a reload and a re-analysis.
 */

const C = 300;
const R = 200;
const rOf = (l: number) => 40 + (l / 10) * (R - 40);
const INK = "#111";
const DIM_LINE = "#2c2c30";
const RING = "#222226";
const RING_OUT = "#3a3a3f";
const MUTED = "#8a8780";
const KINDS: EvidenceKind[] = ["EXP", "CERT", "CV", "TEXT"];

const cut = (s: string, n = 20) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const live = (s: SkillRating) => s.evidence.filter((e) => !e.excluded);

/** The aria-label of a spoke: "Arbitraj internațional, 9 din 10, 3 dovezi, te subestimezi cu 3". */
export function spokeLabel(s: SkillRating): string {
  const n = live(s).length;
  return `${s.name}, ${shownLevel(s)} din 10, ${n} ${n === 1 ? "dovadă" : "dovezi"}${isUnder(s) ? `, te subestimezi cu ${underBy(s)}` : ""}${s.confirmed ? ", confirmat" : ""}`;
}

function SourceTag({ kind, onBone = false }: { kind: EvidenceKind; onBone?: boolean }) {
  const base = "inline-block whitespace-nowrap border px-1.5 py-0.5 text-center font-mono text-[8.5px] uppercase tracking-[.14em]";
  const look = {
    EXP: onBone ? "border-[#111] bg-[#111] text-bone" : "border-[#242427] bg-[#242427] text-ink",
    CERT: onBone ? "border-dashed border-[#1113] text-[#333]" : "border-dashed border-[#3a3a3f] text-ink",
    CV: onBone ? "border-[#1113] text-[#333]" : "border-[#3a3a3f] text-muted",
    TEXT: "",
  }[kind];
  return (
    <span className={`${base} ${look}`} style={kind === "TEXT" ? { borderColor: "var(--acc)", color: onBone ? "#b33a00" : "var(--acc)" } : undefined}>
      {SOURCE_LABEL[kind]}
    </span>
  );
}

/** `onSave` is the server action that stores one skill's marks (passed in by the page). */
export function Amprenta({ skills: initial, onSave }: { skills: SkillRating[]; onSave: (m: SkillMark) => Promise<void> }) {
  const [skills, setSkills] = useState(initial);
  const { spokes, outside, hidden, radar } = useMemo(() => radarOf(skills), [skills]);
  const order = useMemo(() => [...spokes, ...outside], [spokes, outside]);
  const [selId, setSelId] = useState<string | null>(order[0]?.id ?? hidden[0]?.id ?? null);
  const [hover, setHover] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [flash, setFlash] = useState(false);
  const [failed, setFailed] = useState(false);
  const [, start] = useTransition();
  const radarRef = useRef<SVGSVGElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 639px)");
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);

  // The old anchor (#zidul) still lands here.
  useEffect(() => {
    if (window.location.hash === "#zidul") {
      window.history.replaceState(null, "", "#amprenta");
      document.getElementById("amprenta")?.scrollIntoView();
    }
  }, []);

  if (!skills.length) return null;
  const sel = skills.find((s) => s.id === selId) ?? order[0] ?? skills[0];
  const visible = skills.filter((s) => !s.hidden);
  const nOk = visible.filter((s) => s.confirmed).length;
  const nEv = visible.reduce((a, s) => a + live(s).length, 0);
  const nUnder = visible.filter(isUnder).length;
  const index = order.findIndex((s) => s.id === sel.id);

  const save = (next: SkillRating) => {
    setSkills((all) => all.map((s) => (s.id === next.id ? next : s)));
    setFailed(false);
    start(async () => {
      try {
        await onSave(markOf(next));
      } catch {
        setFailed(true);
      }
    });
  };
  const withEvidence = (s: SkillRating, evidence: Evidence[]) => save({ ...s, evidence, level: relevel(s.proposed, evidence) });

  const confirm = (s: SkillRating) => {
    save({ ...s, confirmed: true });
    const after = [...order.slice(index + 1), ...order.slice(0, Math.max(0, index))].find((x) => !x.confirmed && x.id !== s.id);
    if (after) setSelId(after.id);
    else if (!s.confirmed && nOk + 1 >= visible.length) {
      setFlash(true);
      setTimeout(() => setFlash(false), 1400);
    }
  };
  const setLevel = (s: SkillRating, l: number | null) => save({ ...s, userLevel: l === s.level ? null : l });
  const hide = (s: SkillRating) => {
    save({ ...s, hidden: true, confirmed: false });
    const next = order[index + 1] ?? order[index - 1];
    if (next) setSelId(next.id);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!order.length) return;
    const at = Math.max(0, index);
    if (e.key === "ArrowRight" || e.key === "ArrowDown") setSelId(order[(at + 1) % order.length].id);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") setSelId(order[(at - 1 + order.length) % order.length].id);
    else if (/^[0-9]$/.test(e.key)) setLevel(sel, e.key === "0" ? 10 : Number(e.key));
    else if (e.key === "Enter") confirm(sel);
    else if (e.key === "h" || e.key === "H") hide(sel);
    else return;
    e.preventDefault();
  };

  const N = spokes.length;
  const pt = (i: number, r: number): [number, number] => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / N;
    return [C + Math.cos(a) * r, C + Math.sin(a) * r];
  };
  const poly = (f: (s: SkillRating) => number) => spokes.map((s, i) => pt(i, rOf(f(s))).map((v) => v.toFixed(1)).join(",")).join(" ");
  const avg = N ? spokes.reduce((a, s) => a + shownLevel(s), 0) / N : 0;
  const lvl = shownLevel(sel);

  return (
    <section id="amprenta" aria-label="Amprenta ta: skilluri, notate pe dovezi" className="scroll-mt-20">
      {/* Header: the title on the left, the stat strip on the right. */}
      <div className="mb-8 flex flex-wrap items-end justify-between gap-6 max-sm:flex-col max-sm:items-stretch">
        <div className="min-w-0 max-w-[560px]">
          <p className="label m-0 mb-2">02 — Skilluri, notate pe dovezi</p>
          <h2 className="t-page m-0">Amprenta ta.</h2>
          <p className="m-0 mt-3 text-[14px] leading-relaxed text-muted">
            Forma asta e doar a ta: fiecare spiță e un skill, notat pe dovezi. Rombul e nivelul dovedit, linia portocalie e cum te-ai văzut tu. Atinge o spiță ca s-o verifici.
          </p>
        </div>
        <div className="flex gap-[3px] max-sm:grid max-sm:grid-cols-3">
          {[
            [visible.length, "skilluri"],
            [nEv, "dovezi"],
            [nUnder, "te subestimezi"],
          ].map(([n, label]) => (
            <div key={label} className="flex min-w-24 flex-col gap-1.5 border border-[#2c2c30] bg-[#131314] px-4 py-3.5 max-sm:min-w-0 max-sm:p-2.5">
              <b className="display text-[40px] leading-none max-sm:text-[30px]">{n}</b>
              <span className="label !text-[9px]">{label}</span>
            </div>
          ))}
          <div className={`flex min-w-44 flex-col gap-1.5 bg-bone px-4 py-3.5 text-[#111] max-sm:col-span-3 max-sm:flex-row max-sm:items-center max-sm:gap-3 max-sm:p-2.5 ${flash ? "amp-flash" : ""}`} aria-live="polite">
            <span className="font-mono text-[9px] uppercase tracking-[.18em] text-[#555]">{visible.length && nOk === visible.length ? "Amprentă confirmată" : "confirmate"}</span>
            <b className="display text-[40px] leading-none text-[#111] max-sm:text-[30px]">
              {nOk}
              <em className="text-[24px] not-italic text-[#888]">/{visible.length}</em>
            </b>
            <div className="flex gap-[2px] max-sm:flex-1" aria-hidden="true">
              {visible.map((s, i) => (
                <i key={s.id} className={`h-1.5 flex-1 ${i < nOk ? "bg-[#111]" : "bg-[#1112]"}`} />
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-[3px] lg:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* Radar */}
        <div className="relative flex min-w-0 items-center border border-[#2c2c30] bg-[radial-gradient(circle_at_50%_50%,#1b1b1e_0,#0d0d0e_70%)] p-6 pb-24 max-sm:order-1 max-sm:px-1 max-sm:pt-2 max-sm:pb-16">
          {radar ? (
            <svg
              ref={radarRef}
              // A phone draws no labels, so the radar takes the whole width.
              viewBox={narrow ? "48 48 504 504" : "-130 0 860 600"}
              className="block h-auto w-full outline-none focus-visible:outline-1 focus-visible:outline-bone"
              role="listbox"
              tabIndex={0}
              aria-label="Amprenta ta. Săgețile mută selecția, 1–9 și 0 setează nivelul, Enter confirmă, H ascunde."
              aria-activedescendant={`amp-${sel.id}`}
              onKeyDown={onKey}
            >
              <g aria-hidden="true">
                {Array.from({ length: 120 }, (_, k) => {
                  const a = (k * Math.PI) / 60;
                  const L = k % 10 === 0 ? 14 : 6;
                  const r0 = R + 46;
                  return <line key={k} x1={C + Math.cos(a) * r0} y1={C + Math.sin(a) * r0} x2={C + Math.cos(a) * (r0 - L)} y2={C + Math.sin(a) * (r0 - L)} stroke={k % 10 === 0 ? "#5c5b58" : DIM_LINE} strokeWidth={1} />;
                })}
                {[2, 4, 6, 8, 10].map((l) => (
                  <g key={l}>
                    <circle cx={C} cy={C} r={rOf(l)} fill="none" stroke={l === 10 ? RING_OUT : RING} strokeDasharray={l === 10 ? undefined : "2 4"} />
                    <text x={C + 4} y={C - rOf(l) + 12} fontSize={10} fill="#5c5b58" className="font-mono">
                      {l}
                    </text>
                  </g>
                ))}
              </g>
              <polygon className="amp-proven" points={poly(shownLevel)} fill="rgb(235 232 225 / 0.08)" stroke="var(--color-bone)" strokeWidth={1.5} aria-hidden="true" />
              <polygon className="amp-self" points={poly((s) => (s.selfRating ? s.selfRating * 2 : shownLevel(s)))} fill="none" stroke="var(--acc)" strokeWidth={1.5} strokeDasharray="4 4" aria-hidden="true" />
              {spokes.map((s, i) => {
                const l = shownLevel(s);
                const on = s.id === sel.id;
                const hot = hover === s.id;
                const [x, y] = pt(i, rOf(l));
                const [x0, y0] = pt(i, 40);
                const [x1, y1] = pt(i, R);
                const [tx, ty] = pt(i, R + 66);
                const anchor = Math.abs(tx - C) < 20 ? "middle" : tx > C ? "start" : "end";
                const d = on ? 13 : 9;
                return (
                  <g
                    key={s.id}
                    id={`amp-${s.id}`}
                    role="option"
                    aria-selected={on}
                    aria-label={spokeLabel(s)}
                    className="cursor-pointer"
                    onClick={() => setSelId(s.id)}
                    onMouseEnter={() => setHover(s.id)}
                    onMouseLeave={() => setHover((h) => (h === s.id ? null : h))}
                  >
                    {/* A wide transparent hit line, so a thin spoke is easy to tap. */}
                    <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="transparent" strokeWidth={22} />
                    <line x1={x0} y1={y0} x2={x1} y2={y1} stroke={on || hot ? "var(--color-bone)" : DIM_LINE} strokeWidth={on ? 2 : 1} />
                    <line x1={x0} y1={y0} x2={x} y2={y} stroke="var(--color-bone)" strokeWidth={on ? 6 : 3} opacity={on ? 1 : hot ? 0.85 : 0.55} />
                    {live(s).map((e, k) => {
                      const [ex, ey] = pt(i, R + 22 + k * 7);
                      return <circle key={e.key} cx={ex} cy={ey} r={2.4} fill={e.kind === "EXP" ? "var(--color-bone)" : "none"} stroke={MUTED} />;
                    })}
                    <rect className="amp-diamond" x={x - d} y={y - d} width={d * 2} height={d * 2} fill={on ? "var(--acc)" : "var(--color-bone)"} transform={`rotate(45 ${x} ${y})`} />
                    <text x={x} y={y + (on ? 5 : 4)} textAnchor="middle" fontSize={on ? 14 : 11} fill={INK} className="amp-svg-display">
                      {l}
                    </text>
                    <g className="max-sm:hidden">
                      <text x={tx} y={ty + 5} textAnchor={anchor} fontSize={on ? 21 : 17} fill={on || hot ? "var(--color-bone)" : MUTED} className="amp-svg-display">
                        {cut(s.name)}
                        {s.confirmed ? " ✓" : ""}
                      </text>
                      {isUnder(s) && (
                        <text x={tx} y={ty + 21} textAnchor={anchor} fontSize={11} fill="var(--acc)" className="font-mono" letterSpacing={1.5}>
                          +{underBy(s)} TE SUBESTIMEZI
                        </text>
                      )}
                    </g>
                  </g>
                );
              })}
              <g aria-hidden="true">
                <circle cx={C} cy={C} r={36} fill="#09090a" stroke={RING_OUT} />
                <text x={C} y={C + 4} textAnchor="middle" fontSize={26} fill="var(--color-bone)" className="amp-svg-display">
                  {avg.toFixed(1)}
                </text>
                <text x={C} y={C + 18} textAnchor="middle" fontSize={8} fill={MUTED} className="font-mono" letterSpacing={1.5}>
                  MEDIE
                </text>
              </g>
            </svg>
          ) : (
            <p className="m-0 py-16 text-center text-[15px] text-muted">Adaugă experiențe ca să-ți vezi amprenta.</p>
          )}
          {radar && (
            <div className="absolute bottom-5 left-6 flex flex-col gap-1.5 max-sm:bottom-3 max-sm:left-3.5 max-sm:flex-row max-sm:flex-wrap max-sm:gap-2.5" aria-hidden="true">
              <span className="label flex items-center gap-2 !text-[9.5px]">
                <i className="inline-block h-2.5 w-[18px] bg-bone" />
                Dovedit
              </span>
              <span className="label flex items-center gap-2 !text-[9.5px]">
                <i className="inline-block w-[18px]" style={{ borderTop: "2px dashed var(--acc)" }} />
                Cum te-ai notat tu
              </span>
              <span className="label flex items-center gap-2 !text-[9.5px]">
                <i className="inline-block size-1.5 rounded-full bg-bone" />O dovadă
              </span>
            </div>
          )}
        </div>

        {/* Side panel */}
        <div className="flex min-w-0 flex-col bg-bone p-[26px] text-[#111] max-sm:order-3 max-sm:p-[18px]" aria-live="polite">
          <p className="m-0 font-mono text-[10.5px] uppercase tracking-[.18em] text-[#555]">
            {sel.hidden ? "Skill ascuns" : `Skill ${index + 1} din ${order.length}`} · {tierOf(lvl)}
          </p>
          <h3 className="display m-0 mt-2.5 mb-1 text-[52px] text-[#111] leading-[.92] [overflow-wrap:anywhere] max-sm:text-[40px]">{sel.name}</h3>
          <div className="mt-3.5 mb-1.5 flex items-end gap-4">
            <span className="display text-[120px] leading-[.8] text-[#111] max-sm:text-[92px]">{lvl}</span>
            <span className="pb-2 font-mono text-[10.5px] uppercase leading-[1.8] tracking-[.14em] text-[#555]">
              din 10, {sel.userLevel !== null ? "corectat de tine" : "din dovezi"}
              <br />
              {sel.selfRating ? (
                <>
                  tu ai zis{" "}
                  <b className="font-medium text-[#111]">
                    {sel.selfRating}/5 ≈ {sel.selfRating * 2}
                  </b>
                </>
              ) : (
                "nu te-ai notat"
              )}
              {sel.userLevel !== null && (
                <>
                  <br />
                  <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[10.5px] uppercase tracking-[.14em] text-[#111] underline underline-offset-4" onClick={() => setLevel(sel, null)}>
                    ↺ revino la propunere ({sel.level})
                  </button>
                </>
              )}
            </span>
          </div>
          {isUnder(sel) && (
            <p className="m-0 mt-1 bg-[#111] px-3 py-2.5 text-[12.5px] text-bone">
              <b className="font-semibold" style={{ color: "var(--acc)" }}>Te subestimezi cu {underBy(sel)} puncte.</b> Pe CV scrie-l mai sus; e printre punctele tale tari.
            </p>
          )}
          <div className="mt-3 mb-[18px] flex gap-[3px]" role="radiogroup" aria-label="Nivelul tău, 1–10">
            {Array.from({ length: 10 }, (_, k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={k + 1 === lvl}
                aria-label={`Nivel ${k + 1}`}
                onClick={() => setLevel(sel, k + 1)}
                className={`grid h-[30px] flex-1 cursor-pointer place-items-center border-0 p-0 font-mono text-[9.5px] ${k < lvl ? "bg-[#111] text-bone" : "bg-[#1112] text-[#111]"} `}
                style={sel.selfRating && k === sel.selfRating * 2 - 1 ? { boxShadow: "inset 0 -3px 0 var(--acc)" } : undefined}
              >
                {k + 1}
              </button>
            ))}
          </div>
          <p className="m-0 mb-1 font-mono text-[10.5px] uppercase tracking-[.18em] text-[#555]">De unde vine nota</p>
          {sel.evidence.length === 0 && <p className="m-0 border-t border-[#1112] py-2.5 text-[12px] text-[#555]">Nicio dovadă încă. Adaugă una.</p>}
          {sel.evidence.map((e) => (
            <div key={e.key} className={`group grid grid-cols-[70px_minmax(0,1fr)_auto] items-start gap-2.5 border-t border-[#1112] py-2.5 ${e.excluded ? "opacity-45" : ""}`}>
              <SourceTag kind={e.kind} onBone />
              <div className="min-w-0">
                {e.experienceId ? (
                  <Link href={`/quiz?edit=${encodeURIComponent(e.experienceId)}`} className="text-[13px] font-semibold text-[#111] underline-offset-4 hover:underline">
                    {e.title}
                  </Link>
                ) : (
                  <b className="text-[13px] font-semibold">{e.title}</b>
                )}
                <p className={`m-0 text-[12px] text-[#555] ${e.excluded ? "line-through" : ""}`}>{e.detail}</p>
              </div>
              <button
                type="button"
                onClick={() => withEvidence(sel, e.own && !e.excluded ? sel.evidence.filter((x) => x.key !== e.key) : sel.evidence.map((x) => (x.key === e.key ? { ...x, excluded: !x.excluded } : x)))}
                className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[9px] uppercase tracking-[.12em] text-[#555] underline-offset-4 hover:underline [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100"
              >
                {e.excluded ? "readu" : e.own ? "șterge" : "nu se aplică"}
              </button>
            </div>
          ))}
          {adding && (
            <AddProof
              onCancel={() => setAdding(false)}
              onAdd={(p) => {
                setAdding(false);
                withEvidence(sel, [...sel.evidence, { ...p, key: `own:${sel.evidence.filter((x) => x.own).length}`, own: true }]);
              }}
            />
          )}
          <div className="mt-auto flex flex-wrap gap-1.5 pt-[18px]">
            <button type="button" className="cursor-pointer border border-[#111] bg-[#111] px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-bone" onClick={() => (sel.hidden ? save({ ...sel, hidden: false }) : confirm(sel))}>
              {sel.hidden ? "Arată din nou" : sel.confirmed ? "✓ Confirmat" : "✓ Corect, confirm"}
            </button>
            <button type="button" className="cursor-pointer border border-[#111] bg-transparent px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-[#111]" onClick={() => setAdding(true)} disabled={adding}>
              + Dovadă
            </button>
            {!sel.hidden && (
              <button type="button" className="cursor-pointer border border-[#111] bg-transparent px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-[#111]" onClick={() => hide(sel)}>
                Ascunde
              </button>
            )}
          </div>
          {failed && <p className="m-0 mt-2 font-mono text-[10px] text-[#a33]">Nu am putut salva. Încearcă din nou.</p>}
        </div>

        {/* Strip: every skill, the navigation on a phone. */}
        <div className="flex gap-[3px] overflow-x-auto lg:col-span-2 max-sm:sticky max-sm:top-[69px] max-sm:z-10 max-sm:order-2 max-sm:bg-[#09090a]" aria-label="Toate skillurile">
          {[...order, ...hidden].map((s) => {
            const on = s.id === sel.id;
            const off = outside.includes(s);
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                aria-label={spokeLabel(s) + (s.hidden ? ", ascuns" : off ? ", în afara amprentei" : "")}
                onClick={() => setSelId(s.id)}
                className={`min-w-[84px] flex-1 cursor-pointer border px-2.5 py-2 text-left ${on ? "border-bone bg-bone text-[#111]" : "border-[#2c2c30] bg-[#131314] text-ink"} ${s.hidden ? "opacity-40" : ""}`}
              >
                <b className={`display block text-[24px] leading-none ${on ? "text-[#111]" : ""}`}>
                  {shownLevel(s)}
                  {s.confirmed && <span className="ml-1 text-[14px] text-[#cfe8c9]">✓</span>}
                </b>
                <small className={`block truncate text-[10.5px] ${on ? "text-[#555]" : "text-muted"}`}>{s.name}</small>
                {(off || s.hidden) && <small className="block font-mono text-[8px] uppercase tracking-[.12em] text-muted">{s.hidden ? "arată" : "în afara amprentei"}</small>}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function AddProof({ onAdd, onCancel }: { onAdd: (p: { kind: EvidenceKind; title: string; detail: string }) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<EvidenceKind>("EXP");
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const field = "w-full border-0 border-b border-[#1114] bg-transparent py-1 text-[13px] text-[#111] outline-none focus:border-[#111]";
  return (
    <form
      className="flex flex-col gap-2 border-t border-[#1112] py-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) onAdd({ kind, title: title.trim().slice(0, 120), detail: detail.trim().slice(0, 240) });
      }}
    >
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Tipul dovezii">
        {KINDS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={k === kind} onClick={() => setKind(k)} className={`cursor-pointer border px-2 py-1 font-mono text-[9px] uppercase tracking-[.12em] ${k === kind ? "border-[#111] bg-[#111] text-bone" : "border-[#1113] bg-transparent text-[#333]"}`}>
            {SOURCE_LABEL[k]}
          </button>
        ))}
      </div>
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titlu (ex. Senior Associate · DVA)" aria-label="Titlul dovezii" className={field} />
      <input value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Ce arată (ex. Counsel în 4 arbitraje ICC)" aria-label="Detaliu" className={field} />
      <div className="flex gap-2">
        <button type="submit" className="cursor-pointer border border-[#111] bg-[#111] px-3 py-1.5 font-mono text-[9.5px] uppercase tracking-[.14em] text-bone">
          Adaugă
        </button>
        <button type="button" onClick={onCancel} className="cursor-pointer border-0 bg-transparent font-mono text-[9.5px] uppercase tracking-[.14em] text-[#555]">
          Renunță
        </button>
      </div>
    </form>
  );
}
