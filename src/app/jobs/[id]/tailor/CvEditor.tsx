"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import type { Bullet, CvDraft, CvExperience, ExpMode, PoolItem } from "@/lib/tailor/cv";
import { addFromPool, addSkill, cycleText, moveBullet, moveExperience, moveSkill, removeBullet, removeSkill, resetSection, setMode, type Section } from "@/lib/tailor/edit";
import { textLang, type Lang } from "@/lib/tailor/lang";
import { polishAction } from "./actions";

/**
 * The CV sheet, every part fixable by hand: drag experiences, bullets and
 * skill chips; Full / One line / Hidden per experience; ↻ on the headline
 * and summary; "Add from profile". All local: the page saves on "Salvează versiunea".
 */

type Edit = (f: (cv: CvDraft) => CvDraft) => void;
type Drag = { kind: "exp"; from: number } | { kind: "bullet"; expId: string; from: number } | { kind: "skill"; from: number } | { kind: "pool"; item: PoolItem } | { kind: "hidden"; expId: string };

const L = {
  ro: { experience: "Experiență", skills: "Competențe", languages: "Limbi", certificates: "Certificări", recognitions: "Bucătării recunoscute", education: "Educație", summary: "Profil" },
  en: { experience: "Experience", skills: "Skills", languages: "Languages", certificates: "Certificates", recognitions: "Recognised kitchens", education: "Education", summary: "Profile" },
};
const MODES: { mode: ExpMode; label: string; title: string }[] = [
  { mode: "full", label: "Complet", title: "Cu rândurile lui" },
  { mode: "line", label: "Un rând", title: "Doar titlul, într-un rând" },
  { mode: "hidden", label: "Ascuns", title: "Nu apare în CV" },
];
const ink = "text-[#15171c]";
const soft = "text-[#5b5e66]";
const tool = `min-h-8 min-w-8 cursor-pointer border-0 bg-transparent px-1.5 font-mono text-sm ${soft} hover:text-[#15171c] disabled:cursor-default disabled:opacity-30`;
const MIME = "application/x-hmc-cv";
/**
 * Quiet editing (B9): the page reads like a CV first. Tools appear on hover or
 * keyboard focus of their own row; on touch a tap marks the role and only that
 * role shows its tools (a tap does not reliably focus a div, so it's state).
 * Hidden tools take no taps.
 */
const quiet = "opacity-0 pointer-events-none transition-opacity duration-150 group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto";
const revealed = "!opacity-100 !pointer-events-auto";

export function CvEditor({
  cv,
  suggested,
  edit,
  readOnly,
  name,
  setName,
  flash,
  ai,
  onSaveAsk,
}: {
  cv: CvDraft;
  suggested: CvDraft;
  edit: Edit;
  readOnly: boolean;
  name: string;
  setName: (s: string) => void;
  flash: string | null;
  ai: boolean;
  onSaveAsk: (a: { expId: string; text: string }) => void;
}) {
  const t = L[cv.lang];
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  // The role last tapped on a touch screen: its tools stay visible (B9).
  const [touched, setTouched] = useState<string | null>(null);
  const full = cv.experiences.map((e, i) => ({ e, i })).filter((x) => x.e.mode === "full");
  const lines = cv.experiences.filter((e) => e.mode === "line");
  const section = "mt-6 mb-2 flex items-baseline justify-between gap-3 border-b border-[#d3d8e0] pb-1 text-sm uppercase tracking-wider";
  const reset = (s: Section) => edit((c) => resetSection(c, suggested, s));

  // Drag sources set what moves; drop targets read it from state (the payload stays in this tab).
  const start = (d: Drag) => (ev: DragEvent) => {
    ev.dataTransfer.setData(MIME, "1");
    ev.dataTransfer.effectAllowed = "move";
    setDrag(d);
  };
  const end = () => {
    setDrag(null);
    setOver(null);
  };
  const dropOn = (target: string, f: (d: Drag) => void) => ({
    onDragOver: (ev: DragEvent) => {
      if (!drag) return;
      ev.preventDefault();
      setOver(target);
    },
    onDragLeave: () => setOver((o) => (o === target ? null : o)),
    onDrop: (ev: DragEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (drag) f(drag);
      end();
    },
  });
  // The whole sheet takes what comes from the drawer: a line or fact joins its own experience.
  const sheetDrop = dropOn("sheet", (d) => {
    if (d.kind === "pool") edit((c) => addFromPool(c, d.item));
    if (d.kind === "hidden") edit((c) => setMode(c, d.expId, "full"));
  });

  return (
    <div className={`grid gap-6 ${readOnly ? "" : "xl:grid-cols-[minmax(0,1fr)_240px]"}`}>
      <div {...(readOnly ? {} : sheetDrop)} className={`flex min-w-0 flex-col text-[15px] leading-relaxed text-[#33363d] ${over === "sheet" ? "outline-2 outline-offset-8 outline-dashed outline-[#15171c]" : ""}`}>
        {readOnly ? (
          <h2 className="m-0 text-2xl">{name || "Numele tău"}</h2>
        ) : (
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Numele tău" aria-label="Numele tău" className={`m-0 border-0 border-b border-dashed border-[#d3d8e0] bg-transparent p-0 text-2xl font-bold ${ink} outline-none placeholder:text-[#9a9ca3] focus:border-[#15171c]`} />
        )}

        {/* ---- headline ---- */}
        <Cyclable
          id="headline"
          text={cv.headline}
          options={suggested.headlines}
          readOnly={readOnly}
          editing={editing === "headline"}
          setEditing={(on) => setEditing(on ? "headline" : null)}
          onSet={(v) => edit((c) => ({ ...c, headline: v }))}
          onReset={cv.headline !== suggested.headline ? () => reset("headline") : undefined}
          className={`m-0 mt-1 ${ink}`}
        />

        {/* ---- summary ---- */}
        <h3 className={section}>{t.summary}</h3>
        <Cyclable
          id="summary"
          text={cv.summary}
          options={suggested.summaries}
          readOnly={readOnly}
          editing={editing === "summary"}
          setEditing={(on) => setEditing(on ? "summary" : null)}
          onSet={(v) => edit((c) => ({ ...c, summary: v }))}
          onReset={cv.summary !== suggested.summary ? () => reset("summary") : undefined}
          className="m-0"
        />

        {/* ---- experiences ---- */}
        <h3 className={section}>
          {t.experience}
          {!readOnly && <ResetBtn onClick={() => reset("experiences")} show={JSON.stringify(cv.experiences) !== JSON.stringify(suggested.experiences)} />}
        </h3>
        {full.map(({ e, i }, k) => (
          <div
            key={e.expId}
            id={`exp-${e.expId}`}
            {...(readOnly ? {} : dropOn(`exp-${e.expId}`, (d) => d.kind === "exp" && edit((c) => moveExperience(c, d.from, i))))}
            onPointerDown={readOnly ? undefined : (ev) => ev.pointerType !== "mouse" && setTouched(e.expId)}
            className={`group/exp relative mb-3 scroll-mt-24 transition-colors duration-500 ${flash === `exp-${e.expId}` ? "bg-[#fff4c2]" : ""} ${over === `exp-${e.expId}` && drag?.kind === "exp" ? "border-t-2 border-[#15171c]" : ""} ${drag?.kind === "exp" && drag.from === i ? "opacity-40" : ""}`}
          >
            <div className="flex items-start justify-between gap-x-4">
              <span className="flex min-w-0 items-start gap-1">
                {!readOnly && (
                  <span draggable onDragStart={start({ kind: "exp", from: i })} onDragEnd={end} title="Trage ca să muți" aria-hidden="true" className={`no-print -ml-6 w-5 cursor-grab select-none text-center ${soft} opacity-0 group-hover/exp:opacity-60`}>
                    ⠿
                  </span>
                )}
                <span className="min-w-0">
                  <strong className={ink}>{e.title}</strong>
                  {/* inline-block: a long company moves under the role whole, not word by word */}
                  {e.org && (
                    <>
                      {" "}
                      <span className="inline-block">· {e.org}</span>
                    </>
                  )}
                </span>
              </span>
              <span className={`shrink-0 whitespace-nowrap text-sm ${soft}`}>{e.period}</span>
            </div>
            {!readOnly && (
              <div className={`no-print absolute -top-8 right-0 z-10 flex items-center gap-2 bg-white px-1 shadow-sm ring-1 ring-[#d3d8e0] opacity-0 pointer-events-none transition-opacity duration-150 group-hover/exp:opacity-100 group-hover/exp:pointer-events-auto group-focus-within/exp:opacity-100 group-focus-within/exp:pointer-events-auto ${touched === e.expId ? revealed : ""}`}>
                <ModeToggle e={e} onMode={(m) => edit((c) => setMode(c, e.expId, m))} />
                <button type="button" className={tool} disabled={k === 0} onClick={() => edit((c) => moveExperience(c, i, full[k - 1].i))} aria-label={`Mută „${e.title}” mai sus`}>
                  ↑
                </button>
                <button type="button" className={tool} disabled={k === full.length - 1} onClick={() => edit((c) => moveExperience(c, i, full[k + 1].i))} aria-label={`Mută „${e.title}” mai jos`}>
                  ↓
                </button>
              </div>
            )}
            <ul className="m-0 mt-1 list-disc pl-5">
              {e.bullets.map((b, bi) => (
                <BulletRow
                  key={`${e.expId}:${bi}:${b.text.slice(0, 12)}`}
                  e={e}
                  b={b}
                  i={bi}
                  readOnly={readOnly}
                  editing={editing === `${e.expId}:${bi}`}
                  setEditing={(on) => setEditing(on ? `${e.expId}:${bi}` : null)}
                  edit={edit}
                  ai={ai}
                  active={touched === e.expId}
                  cvLang={cv.lang}
                  onSaveAsk={onSaveAsk}
                  dragProps={{ draggable: true, onDragStart: start({ kind: "bullet", expId: e.expId, from: bi }), onDragEnd: end }}
                  dropProps={dropOn(`b-${e.expId}-${bi}`, (d) => d.kind === "bullet" && d.expId === e.expId && edit((c) => moveBullet(c, e.expId, d.from, bi)))}
                  dropping={over === `b-${e.expId}-${bi}` && drag?.kind === "bullet"}
                />
              ))}
            </ul>
          </div>
        ))}

        {/* ---- one line per field ---- */}
        {cv.lineGroups
          .map((g) => ({ g, items: lines.filter((e) => (e.group ?? "generic") === g.group) }))
          .filter((x) => x.items.length)
          .map(({ g, items }) => {
            const bullet = items.find((e) => e.lineBullet)?.lineBullet;
            return (
              <div key={g.group} className="group/line mb-3">
                {/* One text run: nothing between the roles that takes width, so "; " never wraps alone. */}
                <p className="m-0">
                  <strong className={ink}>{g.label}:</strong> {items.map((e) => `${e.title}${e.org ? ` · ${e.org}` : ""} (${e.period.replace(/ – /g, "\u00a0–\u2060\u00a0")})`).join("; ")}
                </p>
                {!readOnly && (
                  // Zero height until hovered or reached with Tab: the buttons stay focusable, unlike display:none.
                  <div className="no-print flex max-h-0 flex-wrap gap-x-4 gap-y-1 overflow-hidden group-hover/line:mt-1 group-hover/line:max-h-40 focus-within:mt-1 focus-within:max-h-40">
                    {items.map((e) => (
                      <span key={e.expId} className="inline-flex items-center gap-2 text-xs text-[#55534e]">
                        {e.title}
                        <ModeToggle e={e} small onMode={(m) => edit((c) => setMode(c, e.expId, m))} />
                      </span>
                    ))}
                  </div>
                )}
                {bullet && (
                  <ul className="m-0 mt-1 pl-5">
                    <li>{bullet.text}</li>
                  </ul>
                )}
              </div>
            );
          })}

        {cv.education.length > 0 && (
          <>
            <h3 className={section}>{t.education}</h3>
            {cv.education.map((e, i) => (
              <p key={i} className="m-0">
                <strong className={ink}>{e.title}</strong>
                {e.org && ` · ${e.org}`} <span className={`text-sm ${soft}`}>{e.period}</span>
              </p>
            ))}
          </>
        )}

        {/* ---- skills ---- */}
        <h3 className={section}>
          {t.skills}
          {!readOnly && <ResetBtn onClick={() => reset("skills")} show={cv.skills.join("|") !== suggested.skills.join("|")} />}
        </h3>
        {readOnly ? (
          <p className="m-0">{cv.skills.join(" · ")}</p>
        ) : (
          <Skills cv={cv} edit={edit} start={start} end={end} dropOn={dropOn} over={over} drag={drag} />
        )}
        <p className="m-0 hidden print:block">{cv.skills.join(" · ")}</p>

        {cv.languages.length > 0 && (
          <>
            <h3 className={section}>{t.languages}</h3>
            <p className="m-0">{cv.languages.join(" · ")}</p>
          </>
        )}
        {cv.certificates.length > 0 && (
          <>
            <h3 className={section}>{t.certificates}</h3>
            <p className="m-0">{cv.certificates.join(" · ")}</p>
          </>
        )}
        {/* The places' awards, by place: never the person's own (B9). */}
        {(cv.kitchens?.length ?? 0) > 0 && (
          <>
            <h3 className={section}>{t.recognitions}</h3>
            <p className="m-0">{cv.kitchens!.map((k) => `${k.org} (${k.awards.join(", ")})`).join(" · ")}</p>
          </>
        )}
      </div>

      {!readOnly && <Drawer cv={cv} edit={edit} start={start} end={end} />}
    </div>
  );
}

function ResetBtn({ onClick, show }: { onClick: () => void; show: boolean }) {
  if (!show) return null;
  return (
    <button type="button" onClick={onClick} className={`no-print cursor-pointer border-0 bg-transparent p-0 font-mono text-[10px] normal-case tracking-normal ${soft} underline hover:text-[#15171c]`}>
      resetează la sugestie
    </button>
  );
}

/** Full / One line / Hidden: the Deck's segmented switch, in ink on paper. */
function ModeToggle({ e, onMode, small }: { e: CvExperience; onMode: (m: ExpMode) => void; small?: boolean }) {
  return (
    <span role="radiogroup" aria-label={`Cum apare „${e.title}”`} className="inline-flex border border-[#d3d8e0]">
      {MODES.map((m) => (
        <button
          key={m.mode}
          type="button"
          role="radio"
          aria-checked={e.mode === m.mode}
          title={m.title}
          onClick={() => onMode(m.mode)}
          className={`cursor-pointer border-0 font-mono uppercase tracking-wider transition-colors ${small ? "px-1.5 py-0 text-[9px]" : "px-2 py-0.5 text-[10px]"} ${e.mode === m.mode ? "bg-[#15171c] text-white" : `bg-transparent ${soft} hover:text-[#15171c]`}`}
        >
          {small ? m.label.slice(0, 1) : m.label}
        </button>
      ))}
    </span>
  );
}

/** Headline and summary: click to edit, ↻ for the next suggestion. */
function Cyclable({
  id,
  text,
  options,
  readOnly,
  editing,
  setEditing,
  onSet,
  onReset,
  className,
}: {
  id: string;
  text: string;
  options: string[];
  readOnly: boolean;
  editing: boolean;
  setEditing: (on: boolean) => void;
  onSet: (v: string) => void;
  onReset?: () => void;
  className: string;
}) {
  if (editing) return <EditBox value={text} onCancel={() => setEditing(false)} onSave={(v) => (onSet(v), setEditing(false))} />;
  return (
    <p className={`group ${className}`} id={id}>
      {readOnly ? (
        text
      ) : (
        <span role="button" tabIndex={0} onClick={() => setEditing(true)} onKeyDown={(e) => e.key === "Enter" && setEditing(true)} className="cursor-text rounded-sm hover:bg-[#f1f2f4]" title="Click ca să editezi">
          {text}
        </span>
      )}
      {!readOnly && (
        <span className={`no-print ml-2 inline-flex gap-0.5 align-middle ${quiet}`}>
          <button type="button" className={tool} onClick={() => setEditing(true)} title="Editează">
            ✎
          </button>
          <button type="button" className={tool} disabled={options.length < 2} onClick={() => onSet(cycleText(text, options))} title={`Altă variantă (${options.length})`}>
            ↻
          </button>
          {onReset && (
            <button type="button" className={tool} onClick={onReset} title="Resetează la sugestie">
              ⟲
            </button>
          )}
        </span>
      )}
    </p>
  );
}

function BulletRow({
  e,
  b,
  i,
  readOnly,
  editing,
  setEditing,
  edit,
  ai,
  active,
  cvLang,
  onSaveAsk,
  dragProps,
  dropProps,
  dropping,
}: {
  e: CvExperience;
  b: Bullet;
  i: number;
  readOnly: boolean;
  editing: boolean;
  setEditing: (on: boolean) => void;
  edit: Edit;
  ai: boolean;
  /** Touch: this bullet's role was tapped, so its tools show. */
  active: boolean;
  cvLang: Lang;
  onSaveAsk: (a: { expId: string; text: string }) => void;
  dragProps: { draggable: boolean; onDragStart: (ev: DragEvent) => void; onDragEnd: () => void };
  dropProps: object;
  dropping: boolean;
}) {
  const [polish, setPolish] = useState<{ text: string | null; loading: boolean } | null>(null);
  const set = (f: (x: Bullet) => Bullet) => edit((c) => ({ ...c, experiences: c.experiences.map((x) => (x.expId !== e.expId ? x : { ...x, bullets: x.bullets.map((y, k) => (k === i ? f(y) : y)) })) }));
  // ↻: the next alternative not already shown in this experience, with what it proves.
  const shown = e.bullets.map((x) => x.text);
  const alts = b.alternatives.map((text, k) => ({ text, reqIds: b.altReqIds?.[k] ?? [] }));
  const nextAlt = alts.findIndex((a) => !shown.includes(a.text));
  const cycle = () =>
    set((x) => {
      const next = alts[nextAlt];
      const rest = [...alts.slice(0, nextAlt), ...alts.slice(nextAlt + 1), { text: x.text, reqIds: x.reqIds }];
      return { ...x, text: next.text, reqIds: next.reqIds, hasFact: /\d/.test(next.text), alternatives: rest.map((a) => a.text), altReqIds: rest.map((a) => a.reqIds), state: "proposed" };
    });

  if (editing)
    return (
      <li>
        <EditBox
          value={b.text}
          onCancel={() => setEditing(false)}
          onSave={(v) => {
            set((x) => ({ ...x, text: v, state: "confirmed", hasFact: /\d/.test(v) }));
            setEditing(false);
            if (v !== b.text) onSaveAsk({ expId: e.expId, text: v });
          }}
        />
      </li>
    );
  return (
    <li {...(readOnly ? {} : dropProps)} className={`group relative ${b.state === "proposed" && !readOnly ? soft : ""} ${dropping ? "border-t-2 border-[#15171c]" : ""}`}>
      {!readOnly && (
        <span {...dragProps} title="Trage ca să muți" aria-hidden="true" className="no-print absolute top-0 -left-9 cursor-grab select-none px-1 opacity-0 group-hover:opacity-60">
          ⠿
        </span>
      )}
      {b.text}
      {(() => {
        const own = textLang(b.text);
        return own && own !== cvLang ? (
          <span className="no-print ml-1.5 align-middle font-mono text-[9px] tracking-[0.1em] text-[#8a8780]" title={own === "en" ? "Rând în engleză: ✎ ca să-l scrii în limba CV-ului" : "Line in Romanian: ✎ to rewrite it in the CV's language"}>
            {own.toUpperCase()}
          </span>
        ) : null;
      })()}
      {!readOnly && (
        // Floats over the next line until needed, so hidden tools leave no gaps; in line for the tapped role.
        <span className={`no-print absolute top-full right-0 z-10 inline-flex shrink-0 gap-0.5 bg-white shadow-sm ring-1 ring-[#d3d8e0] ${quiet} ${active ? `${revealed} !static ml-2 align-middle !shadow-none !ring-0` : ""}`}>
          <button type="button" className={`${tool} ${b.state === "confirmed" ? "!text-[#15171c]" : ""}`} onClick={() => set((x) => ({ ...x, state: x.state === "confirmed" ? "proposed" : "confirmed" }))} aria-pressed={b.state === "confirmed"} title="Confirmă">
            ✓
          </button>
          <button type="button" className={tool} onClick={() => setEditing(true)} title="Editează">
            ✎
          </button>
          <button type="button" className={tool} onClick={cycle} disabled={nextAlt < 0} title="Altă variantă">
            ↻
          </button>
          {ai && (
            <button
              type="button"
              title="Șlefuiește formularea (AI, trimite doar acest rând)"
              className={`${tool} !text-xs`}
              onClick={async () => {
                setPolish({ text: null, loading: true });
                setPolish({ text: await polishAction(b.text), loading: false });
              }}
            >
              AI
            </button>
          )}
          <button type="button" title="Scoate rândul (rămâne în „Din profil”)" className={tool} onClick={() => edit((c) => removeBullet(c, e.expId, i))}>
            ×
          </button>
        </span>
      )}
      {polish && (
        <span className="no-print mt-1 flex flex-col gap-1 border-l-2 border-[#15171c] pl-3 text-sm">
          {polish.loading ? (
            <span className={soft}>Caut o formulare mai bună…</span>
          ) : polish.text ? (
            <>
              <span className={`${soft} line-through`}>{b.text}</span>
              <span className={ink}>{polish.text}</span>
              <span className="flex gap-2">
                <button
                  type="button"
                  className="cursor-pointer border-0 bg-[#15171c] px-3 py-1 font-mono text-xs uppercase text-white"
                  onClick={() => {
                    const v = polish.text!;
                    set((x) => ({ ...x, text: v, alternatives: [...x.alternatives, x.text], altReqIds: [...(x.altReqIds ?? x.alternatives.map(() => [])), x.reqIds], state: "confirmed" }));
                    setPolish(null);
                  }}
                >
                  Accept
                </button>
                <button type="button" className="cursor-pointer border border-[#d3d8e0] bg-transparent px-3 py-1 font-mono text-xs uppercase text-[#33363d]" onClick={() => setPolish(null)}>
                  Respinge
                </button>
              </span>
            </>
          ) : (
            <span className={soft}>
              Nimic mai bun de propus.{" "}
              <button type="button" className="cursor-pointer border-0 bg-transparent p-0 underline" onClick={() => setPolish(null)}>
                OK
              </button>
            </span>
          )}
        </span>
      )}
    </li>
  );
}

/** Skills as chips: × removes, drag reorders, "+" opens the profile's other skills. */
function Skills({
  cv,
  edit,
  start,
  end,
  dropOn,
  over,
  drag,
}: {
  cv: CvDraft;
  edit: Edit;
  start: (d: Drag) => (ev: DragEvent) => void;
  end: () => void;
  dropOn: (target: string, f: (d: Drag) => void) => object;
  over: string | null;
  drag: Drag | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="no-print flex flex-col gap-2">
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {cv.skills.map((k, i) => (
          <li
            key={k}
            draggable
            onDragStart={start({ kind: "skill", from: i })}
            onDragEnd={end}
            {...dropOn(`s-${i}`, (d) => d.kind === "skill" && edit((c) => moveSkill(c, d.from, i)))}
            className={`flex cursor-grab items-center gap-1 border border-[#d3d8e0] bg-white py-0.5 pr-0.5 pl-2 text-sm ${over === `s-${i}` && drag?.kind === "skill" ? "border-l-2 border-l-[#15171c]" : ""}`}
          >
            {k}
            <button type="button" onClick={() => edit((c) => removeSkill(c, k))} aria-label={`Scoate ${k}`} className={`${tool} !min-h-6 !min-w-6 !px-1`}>
              ×
            </button>
          </li>
        ))}
        <li>
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`cursor-pointer border border-dashed border-[#9a9ca3] bg-transparent px-2.5 py-0.5 text-sm ${soft} hover:border-[#15171c] hover:text-[#15171c]`}>
            {open ? "Închide" : "+ Adaugă"}
          </button>
        </li>
      </ul>
      {open && (
        <div className="flex flex-col gap-1 border-l-2 border-[#d3d8e0] pl-3">
          <span className={`font-mono text-[10px] uppercase tracking-wider ${soft}`}>Din profilul tău</span>
          {cv.skillPool.length ? (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {cv.skillPool.map((k) => (
                <li key={k}>
                  <button type="button" onClick={() => edit((c) => addSkill(c, k))} className={`cursor-pointer border border-[#d3d8e0] bg-[#f7f7f8] px-2 py-0.5 text-sm ${soft} hover:text-[#15171c]`}>
                    + {k}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <span className={`text-sm ${soft}`}>Toate sunt deja în CV.</span>
          )}
        </div>
      )}
    </div>
  );
}

/** "Add from profile": hidden experiences, unused lines and facts. Drag onto the sheet, or press +. */
function Drawer({ cv, edit, start, end }: { cv: CvDraft; edit: Edit; start: (d: Drag) => (ev: DragEvent) => void; end: () => void }) {
  const hidden = cv.experiences.filter((e) => e.mode === "hidden");
  const byExp = new Map<string, PoolItem[]>();
  for (const p of cv.pool) byExp.set(p.expId, [...(byExp.get(p.expId) ?? []), p]);
  const title = (id: string) => cv.experiences.find((e) => e.expId === id)?.title ?? "";
  const item = "flex cursor-grab items-start gap-2 border border-[#d3d8e0] bg-[#f7f7f8] p-2 text-sm leading-snug text-[#33363d] hover:border-[#15171c]";
  const plus = `${tool} !min-h-6 !min-w-6 shrink-0 !px-1`;
  return (
    <aside className="no-print flex flex-col gap-4 xl:sticky xl:top-24 xl:max-h-[calc(100vh-8rem)] xl:self-start xl:overflow-y-auto" aria-label="Adaugă din profil">
      <p className={`m-0 font-mono text-[10px] uppercase tracking-wider ${soft}`}>Adaugă din profil · trage în CV</p>
      {hidden.length > 0 && (
        <Group label="Experiențe ascunse">
          {hidden.map((e) => (
            <li key={e.expId} draggable onDragStart={start({ kind: "hidden", expId: e.expId })} onDragEnd={end} className={item}>
              <span className="flex-1">
                <strong className={ink}>{e.title}</strong>
                {e.org && ` · ${e.org}`}
              </span>
              <button type="button" className={plus} onClick={() => edit((c) => setMode(c, e.expId, "full"))} aria-label={`Arată ${e.title}`}>
                +
              </button>
            </li>
          ))}
        </Group>
      )}
      {[...byExp.entries()].map(([expId, items]) => (
        <Group key={expId} label={title(expId)}>
          {items.map((p) => (
            <li key={p.text} draggable onDragStart={start({ kind: "pool", item: p })} onDragEnd={end} className={item}>
              <span className="flex-1">
                {p.kind === "fact" && <span className="mr-1 font-mono text-[10px] uppercase">fapt</span>}
                {p.text}
              </span>
              <button type="button" className={plus} onClick={() => edit((c) => addFromPool(c, p))} aria-label="Adaugă în CV">
                +
              </button>
            </li>
          ))}
        </Group>
      ))}
      {!hidden.length && !cv.pool.length && <p className={`m-0 text-sm ${soft}`}>Tot ce e în profil e deja în CV.</p>}
    </aside>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className={`m-0 text-xs font-bold ${ink}`}>{label}</h4>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">{children}</ul>
    </section>
  );
}

export function EditBox({ value, onSave, onCancel }: { value: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <span className="no-print flex flex-col gap-2">
      <textarea
        ref={ref}
        value={v}
        rows={Math.max(2, Math.ceil(v.length / 80))}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSave(v.trim());
        }}
        className="w-full resize-y border border-[#d3d8e0] bg-white p-2 text-[#15171c]"
      />
      <span className="flex gap-2">
        <button type="button" className="cursor-pointer border-0 bg-[#15171c] px-3 py-1.5 font-mono text-xs uppercase text-white" onClick={() => v.trim() && onSave(v.trim())}>
          Salvează
        </button>
        <button type="button" className="cursor-pointer border border-[#d3d8e0] bg-transparent px-3 py-1.5 font-mono text-xs uppercase text-[#33363d]" onClick={onCancel}>
          Renunță
        </button>
      </span>
    </span>
  );
}
