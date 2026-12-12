"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PACKS } from "@/data/packs";
import { skillRo } from "@/lib/labels";
import type { Draft, DraftExperience, DraftSkill } from "./draft";
import { LikedBars } from "./editor";
import { applyProposals, farFromEvidence, mainConcept, skillEvidence, suggestSkills } from "./skills";
import { SOURCE_CHIP, type ProvenSkill } from "@/lib/esco/title";

/**
 * "Raftul" (B3): the skills step as a deck. One skill at a time, its evidence
 * under it and what the evidence says as a ghost bar; the person answers with
 * the same five bars as "Cât ți-a plăcut" (or keys 1–5). Each answer lands in a
 * small grid at the bottom. Del = not mine, → = skip. Years are not edited
 * here: they come from the experiences. A tile of the grid opens an editor in
 * place (name, level, proof, delete); under the grid, "Poate și" offers up to
 * five skills from the person's own fields (r4 E5).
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
  const [editing, setEditing] = useState<number | null>(null);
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
      if (e.metaKey || e.ctrlKey || e.altKey || !s || adding || editing !== null) return;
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

  // "Poate și": from the person's own fields, weighted by their work there.
  const suggestions = useMemo(() => suggestSkills(draft, PACKS), [draft]);
  const suggest = (name: string) => onChange({ ...draft, skills: [...skills, { name, years: "", selfRating: null }] });
  const proofs = draft.experiences.filter((e) => e.kind !== "curs" && (e.role.trim() || e.organization.trim()));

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
            <input className="field min-w-48 flex-1" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="ex. Negociere" aria-label="Skill nou" />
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

      {/* The grid being built: one tile per skill, filled to the answer. A click opens the tile's editor in place. */}
      {skills.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-[3px] sm:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]" aria-label="Skillurile tale, pe măsură ce răspunzi">
          {skills.map((x, j) =>
            editing === j ? (
              <SkillEditor
                key={`${x.name}-${j}`}
                skill={x}
                proofs={proofs}
                onSave={(p) => {
                  patch(j, p);
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
                onDelete={() => {
                  onChange({ ...draft, skills: skills.filter((_, k) => k !== j) });
                  setEditing(null);
                  setAt((a) => Math.max(0, a > j ? a - 1 : a));
                }}
              />
            ) : (
            <button
              key={`${x.name}-${j}`}
              type="button"
              onClick={() => {
                setEditing(j);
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
            ),
          )}
        </div>
      )}

      <FromCv draft={draft} onChange={onChange} />

      {suggestions.length > 0 && (
        <p className="m-0 text-sm text-muted">
          Poate și:{" "}
          {suggestions.map((n, k) => (
            <span key={n}>
              {k > 0 && <span aria-hidden="true"> · </span>}
              <button type="button" onClick={() => suggest(n)} className="cursor-pointer border-0 bg-transparent p-0 text-sm text-muted underline-offset-4 hover:text-bone hover:underline focus-visible:text-bone focus-visible:underline" aria-label={`Adaugă ${skillRo(n, PACKS)}`}>
                {skillRo(n, PACKS)}
              </button>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

/** One skill edited where its tile was: name, level 1–5, the experience that proves it, delete. Enter saves, Esc cancels. */
function SkillEditor({
  skill,
  proofs,
  onSave,
  onCancel,
  onDelete,
}: {
  skill: DraftSkill;
  proofs: DraftExperience[];
  onSave: (p: Partial<DraftSkill>) => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(skillRo(skill.name, PACKS));
  const [level, setLevel] = useState<number | null>(skill.proposed ? null : skill.selfRating);
  const [from, setFrom] = useState(skill.from ?? "");
  const save = () => {
    const typed = name.trim();
    // The Romanian label shown for a pack skill keeps the pack's own name underneath.
    const kept = !typed || typed === skillRo(skill.name, PACKS) ? skill.name : typed;
    onSave({ name: kept, selfRating: level, proposed: level === null ? skill.proposed : false, from: from || undefined });
  };
  return (
    <form
      className="col-span-full flex flex-col gap-3 bg-[#1a1918] p-3 outline-1 outline-bone sm:col-span-3"
      aria-label={`Editezi ${skillRo(skill.name, PACKS)}`}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label="Numele skillului" maxLength={80} />
      <div role="radiogroup" aria-label="Nivel, 1–5" className="flex gap-[3px]">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={level === n}
            title={SELF[n - 1]}
            onClick={() => setLevel(n)}
            className={`min-h-11 flex-1 cursor-pointer border-0 font-mono text-sm ${level === n ? "bg-bone text-[#0a0a0a]" : "bg-[#2b2a27] text-bone hover:bg-[#34332f]"}`}
          >
            {n}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1">
        <span className="label !text-[9px]">Ce o dovedește</span>
        <select className="field" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">Din experiențe, automat</option>
          {proofs.map((e) => (
            <option key={e.id} value={e.id}>
              {[e.role, e.organization.split(/\s*,\s*/)[0]].filter(Boolean).join(" · ")}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary min-h-11">
          Salvează ↵
        </button>
        <button type="button" className="btn min-h-11" onClick={onCancel}>
          Renunță
        </button>
        <button type="button" className="btn ml-auto min-h-11" onClick={onDelete}>
          Șterge
        </button>
      </div>
    </form>
  );
}

/**
 * "Din CV-ul tău" (round 5, E4): the skills the CV shows, each with its source
 * chip and the line that shows it. The person adds or dismisses each; nothing
 * counts as proven without its quote.
 */
function FromCv({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const [all, setAll] = useState(false);
  const taken = new Set(draft.skills.flatMap((s) => [s.name.trim().toLowerCase(), mainConcept(s.name)]).filter(Boolean));
  const open = (draft.escoSkills ?? []).filter((s) => !draft.escoDismissed?.includes(s.id) && !taken.has(s.name.toLowerCase()) && !taken.has(mainConcept(s.name) ?? "\u0000"));
  if (!open.length) return null;
  const shown = all ? open : open.slice(0, 8);
  const add = (s: ProvenSkill) =>
    onChange({ ...draft, skills: [...draft.skills, { name: s.name, years: "", selfRating: null, source: s.source, quote: s.quote, ...(s.experiences[0] ? { from: s.experiences[0] } : {}) }] });
  const dismiss = (s: ProvenSkill) => onChange({ ...draft, escoDismissed: [...(draft.escoDismissed ?? []), s.id] });
  return (
    <section aria-label="Din CV-ul tău" className="flex flex-col gap-1">
      <p className="caption m-0">Din CV-ul tău · {open.length}</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((s) => (
          <li key={s.id} className="flex items-start gap-3 border-t border-line py-2">
            <span className="mt-0.5 shrink-0 font-mono text-[9px] tracking-[.08em] text-muted">{SOURCE_CHIP[s.source]}</span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[14px] text-bone">{s.name}</span>
              <span className="truncate font-mono text-[10px] text-muted" title={s.quote}>
                „{s.quote}”
              </span>
            </span>
            <button type="button" className="chip !min-h-7 !text-[10px]" onClick={() => add(s)} aria-label={`Adaugă ${s.name}`}>
              + Adaugă
            </button>
            <button type="button" className="chip !min-h-7 !text-[10px]" onClick={() => dismiss(s)} aria-label={`Nu, fără ${s.name}`}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      {open.length > shown.length && (
        <button type="button" className="self-start font-mono text-[10px] text-muted underline underline-offset-4" onClick={() => setAll(true)}>
          Arată toate {open.length}
        </button>
      )}
    </section>
  );
}
