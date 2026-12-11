"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PACKS } from "@/data/packs";
import { pickPacks } from "@/lib/jobs/pack";
import { skillRo } from "@/lib/labels";
import type { Draft, DraftSkill } from "./draft";
import { LikedBars } from "./editor";
import { applyProposals, farFromEvidence, skillEvidence } from "./skills";

/**
 * "Raftul" (B3): the skills step as a deck. One skill at a time, its evidence
 * under it and what the evidence says as a ghost bar; the person answers with
 * the same five bars as "Cât ți-a plăcut" (or keys 1–5). Each answer lands in a
 * small wall at the bottom. Del = not mine, → = skip. Years are not edited
 * here: they come from the experiences.
 */

const SELF = ["Abia am început", "Mă descurc", "Bun", "Foarte bun", "Printre cei mai buni"];
/** After this many answers the rest can take what their evidence says. */
const ENOUGH = 5;

export function SkillShelf({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const skills = draft.skills;
  const evidence = useMemo(() => skills.map((s) => skillEvidence(s, draft)), [skills, draft]);
  const firstOpen = () => Math.max(0, skills.findIndex((s) => s.selfRating === null));
  const [at, setAt] = useState(firstOpen);
  const [leaving, setLeaving] = useState(false);
  const [held, setHeld] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const card = useRef<HTMLDivElement>(null);
  const i = Math.min(at, Math.max(0, skills.length - 1));
  const s = skills[i];
  const ev = evidence[i];
  const answered = skills.filter((x) => x.selfRating !== null).length;
  const answeredByPerson = skills.filter((x) => x.selfRating !== null && !x.proposed).length;
  const done = skills.length > 0 && answered === skills.length;

  const patch = (k: number, p: Partial<DraftSkill>) => onChange({ ...draft, skills: skills.map((x, j) => (j === k ? { ...x, ...p } : x)) });
  /** The next card still open after k, wrapping round; k itself when it is the last. */
  const nextOpen = (k: number, list: DraftSkill[] = skills) => {
    for (let step = 1; step <= list.length; step++) {
      const j = (k + step) % list.length;
      if (list[j].selfRating === null) return j;
    }
    return Math.min(k + 1, list.length - 1);
  };
  const advance = (list: DraftSkill[] = skills) => {
    const go = () => {
      setAt(nextOpen(i, list));
      setLeaving(false);
      setHeld(null);
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return go();
    setLeaving(true);
    setTimeout(go, 220);
  };

  const answer = (n: number) => {
    if (!s) return;
    const next = skills.map((x, j) => (j === i ? { ...x, selfRating: n, proposed: false } : x));
    onChange({ ...draft, skills: next });
    // Far from the evidence: stay, and offer one line of proof.
    if (farFromEvidence(n, ev.proposed)) return setHeld(n);
    advance(next);
  };
  const notMine = () => {
    if (!s) return;
    const next = skills.filter((_, j) => j !== i);
    onChange({ ...draft, skills: next });
    setHeld(null);
    setAt(Math.min(i, Math.max(0, next.length - 1)));
  };
  const skip = () => advance();
  const add = () => {
    const name = newName.trim();
    if (!name) return;
    onChange({ ...draft, skills: [...skills, { name, years: "", selfRating: null }] });
    setAt(skills.length);
    setNewName("");
    setAdding(false);
  };

  // 1–5 answer, Del removes, → skips; not while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !s || adding) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      const n = Number(e.key);
      if (n >= 1 && n <= 5) answer(n);
      else if (e.key === "Delete") notMine();
      else if (e.key === "ArrowRight") skip();
      else if (e.key === "Enter" && held !== null) advance();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The pack's skills, for "+ Adaugă skill".
  const suggestions = useMemo(() => {
    const have = new Set(skills.map((x) => x.name.toLowerCase()));
    const names = pickPacks({ domains: draft.domains }, PACKS).flatMap((p) => Object.values(p.skillAliases));
    return [...new Set(names)].filter((n) => !have.has(n.toLowerCase())).slice(0, 80);
  }, [skills, draft.domains]);

  return (
    <section className="flex flex-col gap-5" aria-label="Cât de bun ești">
      <div className="flex flex-col gap-2">
        <h2 className="display m-0 text-[clamp(2.4rem,6vw,4rem)] leading-none">Cât de bun ești?</h2>
        <p className="m-0 text-body">Le-am găsit în experiențele tale. Tu spui doar cât îți dai.</p>
        <div className="mt-1 flex items-center gap-3">
          <span className="label tabular-nums" aria-live="polite">
            {answered} din {skills.length}
          </span>
          <div className="flex flex-1 gap-[3px]" aria-hidden="true">
            {skills.map((x, j) => (
              <span
                key={j}
                className={`h-1.5 flex-1 ${x.selfRating === null ? "bg-[#2b2a27]" : x.proposed ? "bg-bone/40" : "bg-bone"} ${j === i && !done ? "outline-1 outline-offset-2 outline-bone" : ""}`}
              />
            ))}
          </div>
        </div>
      </div>

      {skills.length === 0 ? (
        <p className="m-0 text-sm text-muted">Încă niciun skill. Poți sări peste pas: le deducem din experiențe.</p>
      ) : done && held === null ? (
        <div className="flex flex-col items-start gap-3 bg-[#1a1918] p-6 sm:p-10">
          <p className="display m-0 text-3xl">Gata, raftul e plin.</p>
          <p className="m-0 text-sm text-body">Le poți schimba: apasă pe o plăcuță de jos.</p>
        </div>
      ) : (
        s && (
          <div ref={card} key={i} className={`${leaving ? "deck-out" : "deck-in"} grid gap-6 bg-[#1a1918] p-6 sm:p-10 md:grid-cols-[minmax(0,1fr)_18rem]`}>
            <div className="flex min-w-0 flex-col gap-3">
              <span className="label !text-[9px] tabular-nums">
                {i + 1} / {skills.length}
              </span>
              <p className="display m-0 text-[clamp(2rem,5vw,3.4rem)] leading-[0.95] break-words" title={skillRo(s.name, PACKS) !== s.name ? s.name : undefined}>
                {skillRo(s.name, PACKS)}
              </p>
              <p className="m-0 font-mono text-xs text-muted">{ev.line ? `din ${ev.line}` : "Nicio experiență nu-l arată încă."}</p>
              {ev.proposed !== null && <p className="label m-0 !text-[9px]">Dovezile spun: {ev.proposed}</p>}
              {held !== null && (
                <div className="mt-2 flex flex-col gap-2 border-l-2 border-bone pl-3">
                  <p className="m-0 text-sm text-ink">
                    Îți dai {held}, dovezile spun {ev.proposed}. Adaugă un exemplu?
                  </p>
                  <input
                    className="field"
                    placeholder="ex. am format 4 bucătari pe paste proaspete"
                    value={s.example ?? ""}
                    maxLength={300}
                    onChange={(e) => patch(i, { example: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        advance();
                      }
                    }}
                    aria-label={`Un exemplu pentru ${skillRo(s.name, PACKS)} (opțional)`}
                  />
                  <button type="button" className="btn self-start" onClick={() => advance()}>
                    Mai departe →
                  </button>
                </div>
              )}
            </div>
            <div className="flex flex-col gap-3">
              <div className="hidden sm:block">
                <LikedBars value={s.proposed ? null : s.selfRating} onChange={answer} label={`Cât îți dai la ${skillRo(s.name, PACKS)}`} names={SELF} ghost={ev.proposed} hint="1–5 pe tastatură" box={144} />
              </div>
              <div className="sm:hidden">
                <LikedBars value={s.proposed ? null : s.selfRating} onChange={answer} label={`Cât îți dai la ${skillRo(s.name, PACKS)}`} names={SELF} ghost={ev.proposed} hint="atinge o bară" box={48} step={0.2} base={0.2} />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn min-h-11 flex-1" onClick={notMine} title="Tasta Del">
                  Nu e al meu
                </button>
                <button type="button" className="btn min-h-11 flex-1" onClick={skip} title="Tasta →">
                  Sari →
                </button>
              </div>
            </div>
          </div>
        )
      )}

      <div className="flex flex-wrap items-center gap-2">
        {answeredByPerson >= ENOUGH && answered < skills.length && (
          <button type="button" className="btn-primary min-h-11" onClick={() => onChange(applyProposals(draft))}>
            Am terminat · aplică propunerile la restul
          </button>
        )}
        {adding ? (
          <form
            className="flex flex-1 flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input className="field min-w-48 flex-1" list="shelf-skills" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="ex. Negociere" aria-label="Skill nou" />
            <datalist id="shelf-skills">
              {suggestions.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <button type="submit" className="btn min-h-11">
              Adaugă
            </button>
            <button type="button" className="btn min-h-11" onClick={() => setAdding(false)}>
              Renunță
            </button>
          </form>
        ) : (
          <button type="button" className="btn min-h-11" onClick={() => setAdding(true)}>
            + Adaugă skill
          </button>
        )}
      </div>

      {/* The wall being built: one tile per skill, filled to the answer. A tap opens it again. Hidden on a phone: the strip above says the same. */}
      {skills.length > 0 && (
        <div className="hidden grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-[3px] sm:grid" aria-label="Zidul tău, pe măsură ce răspunzi">
          {skills.map((x, j) => (
            <button
              key={`${x.name}-${j}`}
              type="button"
              onClick={() => {
                setAt(j);
                setHeld(null);
              }}
              aria-label={`${skillRo(x.name, PACKS)}: ${x.selfRating === null ? "fără răspuns" : `${x.selfRating} din 5${x.proposed ? ", propus" : ""}`}`}
              className={`flex h-24 cursor-pointer flex-col justify-between gap-2 border-0 bg-[#121211] p-2 text-left ${j === i ? "outline-1 outline-bone" : ""}`}
            >
              <span className="line-clamp-2 font-mono text-[10px] leading-tight text-body">
                {skillRo(x.name, PACKS)}
                {x.proposed ? " · propus" : ""}
              </span>
              <span aria-hidden="true" className="relative block h-8 w-full bg-[#1f1e1c]">
                {x.selfRating !== null && <span className={`absolute inset-x-0 bottom-0 ${x.proposed ? "bg-bone/30" : "bg-bone"}`} style={{ height: `${x.selfRating * 20}%` }} />}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
