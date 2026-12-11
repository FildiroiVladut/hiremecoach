"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { CvPaper } from "@/components/CvSheet";
import type { Bullet, CvDraft, CvExperience, ExpMode, PoolItem } from "@/lib/tailor/cv";
import { addFromPool, addSkill, cycleText, moveBullet, moveBulletTo, moveExperience, moveSkill, removeBullet, removeSkill, resetSection, setMode, toggleEmphasis } from "@/lib/tailor/edit";
import { textLang, type Lang } from "@/lib/tailor/lang";
import { columnsOf, moveSection, type CvStyle, type SectionId } from "@/lib/tailor/style";
import { polishAction } from "./actions";

/**
 * The CV Atelier's paper, every part fixable by hand (r4 F3): click any text
 * to edit it in place (saved when it loses focus; Enter saves, Esc cancels);
 * the selected line gets the accent outline and a black toolbar under it
 * (B, I, ↑ ↓, ↻ Reformulează, ⇄ Mută, ✓, ✕). Experiences, lines, skills and
 * whole sections drag. All local: the page saves on "Salvează versiunea".
 */

type Edit = (f: (cv: CvDraft) => CvDraft) => void;
type Drag = { kind: "exp"; from: number } | { kind: "bullet"; expId: string; from: number } | { kind: "skill"; from: number } | { kind: "section"; id: SectionId };
/** What the panel's "Adaugă din profil" hands over by drag (it lives outside this component). */
export type DrawerItem = { kind: "pool"; item: PoolItem } | { kind: "hidden"; expId: string };
export const DRAWER_MIME = "application/x-hmc-cv-item";
export interface Contact {
  city: string;
  phone: string;
  email: string;
}

const L = {
  ro: { experience: "Experiență", skills: "Competențe", languages: "Limbi", certificates: "Certificări", kitchens: "Recunoscut de", education: "Educație", summary: "Profil", contact: "Contact" },
  en: { experience: "Experience", skills: "Key skills", languages: "Languages", certificates: "Certificates", kitchens: "Recognised by", education: "Education", summary: "Profile", contact: "Contact" },
};
const MODES: { mode: ExpMode; label: string; title: string }[] = [
  { mode: "full", label: "Complet", title: "Cu rândurile lui" },
  { mode: "line", label: "Un rând", title: "Doar titlul, într-un rând" },
  { mode: "hidden", label: "Ascuns", title: "Nu apare în CV" },
];
const soft = "text-[#5b5e66]";
const tool = `min-h-8 min-w-8 cursor-pointer border-0 bg-transparent px-1.5 font-mono text-sm ${soft} hover:text-[#15171c] disabled:cursor-default disabled:opacity-30`;
const bar = "min-h-7 cursor-pointer border-0 bg-transparent px-2 font-mono text-[10px] uppercase tracking-[0.12em] text-white hover:bg-white/15 disabled:cursor-default disabled:opacity-30";
const MIME = "application/x-hmc-cv";

/** Text edited in place. Saved on blur when it changed; Enter saves, Esc puts the old text back. */
function Editable({
  text,
  onSave,
  onFocus,
  className = "",
  placeholder,
  label,
  allowEmpty = false,
}: {
  text: string;
  onSave: (v: string) => void;
  onFocus?: () => void;
  className?: string;
  placeholder?: string;
  label: string;
  allowEmpty?: boolean;
}) {
  // A new key puts React's text back after the browser changed it and nothing was saved.
  const [nonce, setNonce] = useState(0);
  return (
    <span
      key={`${nonce}:${text}`}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-label={label}
      data-placeholder={placeholder}
      spellCheck
      className={className}
      onFocus={onFocus}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.currentTarget.textContent = text;
          e.currentTarget.blur();
        }
      }}
      onPaste={(e) => {
        // Only text comes in: no fonts or colours from elsewhere.
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
      }}
      onBlur={(e) => {
        const v = (e.currentTarget.textContent ?? "").replace(/\s+/g, " ").trim();
        if (v !== text && (v || allowEmpty)) onSave(v);
        else setNonce((n) => n + 1);
      }}
    >
      {text}
    </span>
  );
}

export function CvEditor({
  cv,
  suggested,
  edit,
  name,
  setName,
  contact,
  setContact,
  style,
  setStyle,
  photo,
  onPhotoFile,
  onPages,
  flash,
  ai,
  onSaveAsk,
}: {
  cv: CvDraft;
  suggested: CvDraft;
  edit: Edit;
  name: string;
  setName: (s: string) => void;
  contact: Contact;
  setContact: (c: Contact) => void;
  style: CvStyle;
  setStyle: (s: CvStyle) => void;
  photo: string | null;
  onPhotoFile: (f: File) => void;
  onPages?: (n: number) => void;
  flash: string | null;
  ai: boolean;
  onSaveAsk: (a: { expId: string; text: string }) => void;
}) {
  const t = L[cv.lang];
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const full = cv.experiences.map((e, i) => ({ e, i })).filter((x) => x.e.mode === "full");
  const lines = cv.experiences.filter((e) => e.mode === "line");
  const cols = columnsOf(style);
  const inBar = (id: SectionId) => cols.side.includes(id);

  // Drag sources set what moves; drop targets read it from state (the payload stays in this tab).
  const start = (d: Drag) => (ev: DragEvent) => {
    ev.dataTransfer.setData(MIME, "1");
    ev.dataTransfer.effectAllowed = "move";
    ev.stopPropagation();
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
      ev.stopPropagation();
      setOver(target);
    },
    onDragLeave: () => setOver((o) => (o === target ? null : o)),
    onDrop: (ev: DragEvent) => {
      if (!drag) return;
      ev.preventDefault();
      ev.stopPropagation();
      f(drag);
      end();
    },
  });
  // The paper takes what comes from the panel's drawer: a line or fact joins its own experience.
  const sheetDrop = {
    onDragOver: (ev: DragEvent) => {
      if (!ev.dataTransfer.types.includes(DRAWER_MIME)) return;
      ev.preventDefault();
      setOver("sheet");
    },
    onDragLeave: () => setOver((o) => (o === "sheet" ? null : o)),
    onDrop: (ev: DragEvent) => {
      const raw = ev.dataTransfer.getData(DRAWER_MIME);
      if (!raw) return;
      ev.preventDefault();
      const d = JSON.parse(raw) as DrawerItem;
      if (d.kind === "pool") edit((c) => addFromPool(c, d.item));
      if (d.kind === "hidden") edit((c) => setMode(c, d.expId, "full"));
      setOver(null);
    },
  };

  /** A section's heading: drag it onto another heading to swap their places. A call, not a component: a new component type each render would remount the heading mid-drag. */
  const head = (id: SectionId, label: string, extra?: ReactNode) => (
    <h3
      {...dropOn(`sec-${id}`, (d) => d.kind === "section" && setStyle(moveSection(style, d.id, id)))}
      className={`cv-h group/h flex items-baseline justify-between gap-2 ${over === `sec-${id}` && drag?.kind === "section" ? "!border-b-2 !border-b-[#15171c]" : ""}`}
    >
      <span className="flex items-baseline gap-1">
        <span draggable onDragStart={start({ kind: "section", id })} onDragEnd={end} title="Trage secțiunea ca s-o muți" aria-hidden="true" className="no-print -ml-4 w-3 cursor-grab select-none text-[#9a9ca3] opacity-0 group-hover/h:opacity-100">
          ⠿
        </span>
        {label}
      </span>
      {extra}
    </h3>
  );

  const contactLines = (
    <>
      {(["city", "phone", "email"] as const).map((k) => (
        <Editable
          key={k}
          text={contact[k]}
          allowEmpty
          label={k === "city" ? "Oraș" : k === "phone" ? "Telefon" : "Email"}
          placeholder={k === "city" ? "+ oraș" : k === "phone" ? "+ telefon" : "+ email"}
          onSave={(v) => setContact({ ...contact, [k]: v })}
          className={`block ${contact[k] ? "" : "no-print"}`}
        />
      ))}
    </>
  );

  const sections: Record<SectionId, () => ReactNode> = {
    contact: () =>
      inBar("contact") ? (
        <section key="contact">
          {head("contact", t.contact)}
          {contactLines}
        </section>
      ) : null,
    summary: () => (
      <section key="summary">
        {head("summary", t.summary)}
        <Block id="summary" sel={sel} setSel={setSel} flash={flash}>
          <Editable text={cv.summary} label={t.summary} onFocus={() => setSel("summary")} onSave={(v) => edit((c) => ({ ...c, summary: v }))} />
          {sel === "summary" && (
            <Toolbar>
              <button type="button" className={bar} disabled={suggested.summaries.length < 2} onClick={() => edit((c) => ({ ...c, summary: cycleText(c.summary, suggested.summaries) }))}>
                ↻ Reformulează
              </button>
              {cv.summary !== suggested.summary && (
                <button type="button" className={bar} onClick={() => edit((c) => resetSection(c, suggested, "summary"))}>
                  ⟲ Sugestia
                </button>
              )}
            </Toolbar>
          )}
        </Block>
      </section>
    ),
    experience: () => (
      <section key="experience">
        {head("experience", t.experience, <ResetBtn onClick={() => edit((c) => resetSection(c, suggested, "experiences"))} show={JSON.stringify(cv.experiences) !== JSON.stringify(suggested.experiences)} />)}
        {full.map(({ e, i }, k) => (
          <div
            key={e.expId}
            id={`exp-${e.expId}`}
            {...dropOn(`exp-${e.expId}`, (d) => d.kind === "exp" && edit((c) => moveExperience(c, d.from, i)))}
            className={`cv-block group/exp relative scroll-mt-24 transition-colors duration-500 ${flash === `exp-${e.expId}` ? "bg-[#fff4c2]" : ""} ${over === `exp-${e.expId}` && drag?.kind === "exp" ? "border-t-2 border-[#15171c]" : ""} ${drag?.kind === "exp" && drag.from === i ? "opacity-40" : ""}`}
          >
            <div className="flex items-baseline justify-between gap-x-4">
              <span className="flex min-w-0 items-baseline gap-1">
                <span draggable onDragStart={start({ kind: "exp", from: i })} onDragEnd={end} title="Trage ca să muți" aria-hidden="true" className={`no-print -ml-5 w-4 cursor-grab select-none text-center ${soft} opacity-0 group-hover/exp:opacity-60`}>
                  ⠿
                </span>
                <span className="min-w-0">
                  <strong className="text-[#15171c]">{e.title}</strong>
                  {e.org && (
                    <>
                      {" · "}
                      <span className="cv-acc inline-block font-semibold">{e.org}</span>
                    </>
                  )}
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap text-[0.88em] text-[#777]">{e.period}</span>
            </div>
            <div className="no-print absolute -top-8 right-0 z-10 flex items-center gap-2 bg-white px-1 opacity-0 shadow-sm ring-1 ring-[#d3d8e0] transition-opacity duration-150 pointer-events-none group-hover/exp:pointer-events-auto group-hover/exp:opacity-100 group-focus-within/exp:pointer-events-auto group-focus-within/exp:opacity-100">
              <ModeToggle e={e} onMode={(m) => edit((c) => setMode(c, e.expId, m))} />
              <button type="button" className={tool} disabled={k === 0} onClick={() => edit((c) => moveExperience(c, i, full[k - 1].i))} aria-label={`Mută „${e.title}” mai sus`}>
                ↑
              </button>
              <button type="button" className={tool} disabled={k === full.length - 1} onClick={() => edit((c) => moveExperience(c, i, full[k + 1].i))} aria-label={`Mută „${e.title}” mai jos`}>
                ↓
              </button>
            </div>
            <ul className="m-0 mt-0.5 list-disc pl-[1.1em]">
              {e.bullets.map((b, bi) => (
                <BulletRow
                  key={`${e.expId}:${bi}:${b.text.slice(0, 12)}`}
                  e={e}
                  b={b}
                  i={bi}
                  others={full.filter((x) => x.e.expId !== e.expId).map((x) => x.e)}
                  sel={sel}
                  setSel={setSel}
                  edit={edit}
                  ai={ai}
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
        {/* One line per off-field group: one text run, so "; " never wraps alone. */}
        {cv.lineGroups
          .map((g) => ({ g, items: lines.filter((e) => (e.group ?? "generic") === g.group) }))
          .filter((x) => x.items.length)
          .map(({ g, items }) => {
            const bullet = items.find((e) => e.lineBullet)?.lineBullet;
            return (
              <div key={g.group} className="cv-block group/line">
                <p className="m-0">
                  <strong className="text-[#15171c]">{g.label}:</strong> {items.map((e) => `${e.title}${e.org ? ` · ${e.org}` : ""} (${e.period.replace(/ – /g, " –⁠ ")})`).join("; ")}
                </p>
                <div className="no-print flex max-h-0 flex-wrap gap-x-4 gap-y-1 overflow-hidden group-hover/line:mt-1 group-hover/line:max-h-40 focus-within:mt-1 focus-within:max-h-40">
                  {items.map((e) => (
                    <span key={e.expId} className="inline-flex items-center gap-2 text-xs text-[#55534e]">
                      {e.title}
                      <ModeToggle e={e} small onMode={(m) => edit((c) => setMode(c, e.expId, m))} />
                    </span>
                  ))}
                </div>
                {bullet && (
                  <ul className="m-0 mt-0.5 pl-[1.1em]">
                    <li>{bullet.text}</li>
                  </ul>
                )}
              </div>
            );
          })}
      </section>
    ),
    skills: () => (
      <section key="skills">
        {head("skills", t.skills, <ResetBtn onClick={() => edit((c) => resetSection(c, suggested, "skills"))} show={cv.skills.join("|") !== suggested.skills.join("|")} />)}
        <Skills cv={cv} edit={edit} start={start} end={end} dropOn={dropOn} over={over} drag={drag} column={inBar("skills")} />
      </section>
    ),
    languages: () =>
      cv.languages.length > 0 ? (
        <section key="languages">
          {head("languages", t.languages)}
          <List items={cv.languages} column={inBar("languages")} />
        </section>
      ) : null,
    education: () =>
      cv.education.length > 0 ? (
        <section key="education">
          {head("education", t.education)}
          {cv.education.map((e, i) => (
            <p key={i} className="m-0">
              <strong className="text-[#15171c]">{e.title}</strong>
              {inBar("education") ? <br /> : " · "}
              {e.org}
              {e.org && e.period ? ", " : ""}
              <span className="text-[#777]">{e.period}</span>
            </p>
          ))}
        </section>
      ) : null,
    certificates: () =>
      cv.certificates.length > 0 ? (
        <section key="certificates">
          {head("certificates", t.certificates)}
          <List items={cv.certificates} column={inBar("certificates")} />
        </section>
      ) : null,
    // The places' awards, by place: never the person's own (B9).
    kitchens: () =>
      (cv.kitchens?.length ?? 0) > 0 ? (
        <section key="kitchens">
          {head("kitchens", t.kitchens)}
          <List items={cv.kitchens!.map((k) => `${k.org} (${k.awards.join(", ")})`)} column={inBar("kitchens")} />
        </section>
      ) : null,
  };

  const header = (
    <header className="flex items-start justify-between gap-6">
      <div className="min-w-0 flex-1">
        <h2 className="cv-name m-0">
          <Editable text={name} label="Numele tău" placeholder="Numele tău" onSave={setName} />
        </h2>
        <Block id="headline" sel={sel} setSel={setSel} flash={flash} className="mt-1.5">
          <Editable text={cv.headline} label="Titlul" className="text-[1.15em] font-bold text-[#15171c]" onFocus={() => setSel("headline")} onSave={(v) => edit((c) => ({ ...c, headline: v }))} />
          {sel === "headline" && (
            <Toolbar>
              <button type="button" className={bar} disabled={suggested.headlines.length < 2} onClick={() => edit((c) => ({ ...c, headline: cycleText(c.headline, suggested.headlines) }))}>
                ↻ Reformulează
              </button>
              {cv.headline !== suggested.headline && (
                <button type="button" className={bar} onClick={() => edit((c) => resetSection(c, suggested, "headline"))}>
                  ⟲ Sugestia
                </button>
              )}
            </Toolbar>
          )}
        </Block>
        {/* One column: contact goes under the title, on one line. */}
        {!inBar("contact") && style.sections.find((s) => s.id === "contact")?.on && (
          <p className="m-0 mt-1 flex flex-wrap gap-x-3 text-[0.92em] text-[#555]">{contactLines}</p>
        )}
      </div>
      {style.layout === "coloana" && <PhotoSlot photo={photo} shape={style.photo} onFile={onPhotoFile} size={104} />}
    </header>
  );

  return (
    <div
      {...sheetDrop}
      onPointerDown={(ev) => !(ev.target as HTMLElement).closest("[data-block]") && setSel(null)}
      className={over === "sheet" ? "outline-2 outline-offset-8 outline-dashed outline-[#ebe8e1]" : ""}
    >
      <CvPaper
        style={style}
        onPages={onPages}
        side={
          <>
            {style.layout !== "coloana" && <PhotoSlot photo={photo} shape={style.photo} onFile={onPhotoFile} size={118} />}
            {cols.side.map((id) => sections[id]())}
          </>
        }
        main={
          <>
            {header}
            {cols.main.map((id) => sections[id]())}
          </>
        }
      />
    </div>
  );
}

/** A selectable block: the accent outline when selected; its toolbar sits under it. */
function Block({ id, sel, setSel, flash, className = "", children }: { id: string; sel: string | null; setSel: (s: string) => void; flash: string | null; className?: string; children: ReactNode }) {
  return (
    <div data-block id={id} onPointerDown={() => setSel(id)} className={`relative scroll-mt-24 transition-colors duration-500 ${sel === id ? "sel-card" : ""} ${flash === id ? "bg-[#fff4c2]" : ""} ${className}`}>
      {children}
    </div>
  );
}

/** The small black toolbar under a selected block. Never printed. */
function Toolbar({ children }: { children: ReactNode }) {
  return (
    <span role="toolbar" aria-label="Unelte pentru rând" className="no-print absolute top-full left-0 z-20 mt-1.5 flex items-stretch divide-x divide-white/15 bg-[#111] font-sans text-white shadow-[0_8px_24px_rgb(0_0_0/0.35)]">
      {children}
    </span>
  );
}

function ResetBtn({ onClick, show }: { onClick: () => void; show: boolean }) {
  if (!show) return null;
  return (
    <button type="button" onClick={onClick} className={`no-print cursor-pointer border-0 bg-transparent p-0 font-mono text-[9px] normal-case tracking-normal ${soft} underline hover:text-[#15171c]`}>
      resetează la sugestie
    </button>
  );
}

function List({ items, column }: { items: string[]; column: boolean }) {
  return column ? (
    <ul className="m-0 list-none p-0">
      {items.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  ) : (
    <p className="m-0">{items.join(" · ")}</p>
  );
}

/** The photo's place on the paper: click or drop a picture; "Schimbă" on hover. Empty, it never prints. */
function PhotoSlot({ photo, shape, onFile, size }: { photo: string | null; shape: CvStyle["photo"]; onFile: (f: File) => void; size: number }) {
  const input = useRef<HTMLInputElement>(null);
  const [hot, setHot] = useState(false);
  if (shape === "fara") return null;
  const round = shape === "rotunda" ? "rounded-full" : "";
  return (
    <button
      type="button"
      onClick={() => input.current?.click()}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.stopPropagation();
        setHot(true);
      }}
      onDragLeave={() => setHot(false)}
      onDrop={(e) => {
        const f = e.dataTransfer.files?.[0];
        if (!f) return;
        e.preventDefault();
        e.stopPropagation();
        setHot(false);
        onFile(f);
      }}
      aria-label={photo ? "Schimbă poza" : "Adaugă o poză"}
      className={`group/photo relative mx-auto mb-5 shrink-0 cursor-pointer overflow-hidden border-0 p-0 ${round} ${photo ? "" : "no-print border border-dashed border-[#9a9ca3] bg-white/60"} ${hot ? "ring-2 ring-[#15171c]" : ""}`}
      style={{ width: size, height: size, ...(photo ? { backgroundImage: `url(${photo})`, backgroundSize: "cover", backgroundPosition: "center" } : {}) }}
    >
      {!photo && <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#5b5e66]">+ Poză</span>}
      {photo && (
        <span className="no-print absolute inset-x-0 bottom-0 bg-[#111] py-1 text-center font-mono text-[9px] uppercase tracking-[0.14em] text-white opacity-0 transition-opacity group-hover/photo:opacity-100 group-focus-visible/photo:opacity-100">
          Schimbă
        </span>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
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

function BulletRow({
  e,
  b,
  i,
  others,
  sel,
  setSel,
  edit,
  ai,
  cvLang,
  onSaveAsk,
  dragProps,
  dropProps,
  dropping,
}: {
  e: CvExperience;
  b: Bullet;
  i: number;
  /** The other experiences shown in full: where "⇄ Mută" can send the line. */
  others: CvExperience[];
  sel: string | null;
  setSel: (s: string | null) => void;
  edit: Edit;
  ai: boolean;
  cvLang: Lang;
  onSaveAsk: (a: { expId: string; text: string }) => void;
  dragProps: { draggable: boolean; onDragStart: (ev: DragEvent) => void; onDragEnd: () => void };
  dropProps: object;
  dropping: boolean;
}) {
  const id = `${e.expId}:${i}`;
  const on = sel === id;
  const [polish, setPolish] = useState<{ text: string | null; loading: boolean } | null>(null);
  // The "⇄ Mută" menu belongs to the selected line: it closes when the selection moves on.
  const [movingOpen, setMoving] = useState(false);
  const moving = movingOpen && on;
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
  const own = textLang(b.text);

  return (
    <li
      {...dropProps}
      data-block
      onPointerDown={() => setSel(id)}
      className={`group relative ${b.state === "proposed" ? soft : ""} ${b.bold ? "font-bold" : ""} ${b.italic ? "italic" : ""} ${on ? "sel-card" : ""} ${dropping ? "border-t-2 border-[#15171c]" : ""}`}
    >
      <span {...dragProps} title="Trage ca să muți" aria-hidden="true" className="no-print absolute top-0 -left-8 cursor-grab select-none px-1 opacity-0 group-hover:opacity-60">
        ⠿
      </span>
      <Editable
        text={b.text}
        label="Rând din experiență"
        onFocus={() => setSel(id)}
        onSave={(v) => {
          set((x) => ({ ...x, text: v, state: "confirmed", hasFact: /\d/.test(v) }));
          onSaveAsk({ expId: e.expId, text: v });
        }}
      />
      {own && own !== cvLang && (
        <span className="no-print ml-1.5 align-middle font-mono text-[9px] tracking-[0.1em] text-[#8a8780]" title={own === "en" ? "Rând în engleză: editează-l ca să-l scrii în limba CV-ului" : "Line in Romanian: edit it to rewrite it in the CV's language"}>
          {own.toUpperCase()}
        </span>
      )}
      {on && (
        <Toolbar>
          <button type="button" className={`${bar} font-bold`} aria-pressed={!!b.bold} onClick={() => edit((c) => toggleEmphasis(c, e.expId, i, "bold"))} title="Îngroșat">
            B
          </button>
          <button type="button" className={`${bar} italic`} aria-pressed={!!b.italic} onClick={() => edit((c) => toggleEmphasis(c, e.expId, i, "italic"))} title="Cursiv">
            I
          </button>
          <button type="button" className={bar} disabled={i === 0} onClick={() => (edit((c) => moveBullet(c, e.expId, i, i - 1)), setSel(`${e.expId}:${i - 1}`))} aria-label="Mută mai sus">
            ↑
          </button>
          <button type="button" className={bar} disabled={i === e.bullets.length - 1} onClick={() => (edit((c) => moveBullet(c, e.expId, i, i + 1)), setSel(`${e.expId}:${i + 1}`))} aria-label="Mută mai jos">
            ↓
          </button>
          <button type="button" className={bar} onClick={cycle} disabled={nextAlt < 0} title="Altă formulare din profil">
            ↻ Reformulează
          </button>
          <span className="relative flex">
            <button type="button" className={bar} disabled={!others.length} aria-expanded={moving} onClick={() => setMoving((m) => !m)} title="Mută rândul la altă experiență">
              ⇄ Mută
            </button>
            {moving && (
              <span role="menu" className="absolute top-full left-0 z-30 mt-1 flex min-w-48 flex-col bg-[#111] py-1 shadow-lg">
                {others.map((o) => (
                  <button
                    key={o.expId}
                    type="button"
                    role="menuitem"
                    className="cursor-pointer border-0 bg-transparent px-3 py-1.5 text-left text-[12px] text-white hover:bg-white/15"
                    onClick={() => {
                      edit((c) => moveBulletTo(c, e.expId, i, o.expId));
                      setSel(null);
                    }}
                  >
                    {o.title}
                    {o.org ? ` · ${o.org}` : ""}
                  </button>
                ))}
              </span>
            )}
          </span>
          <button type="button" className={bar} aria-pressed={b.state === "confirmed"} onClick={() => set((x) => ({ ...x, state: x.state === "confirmed" ? "proposed" : "confirmed" }))} title="Confirmă rândul">
            {b.state === "confirmed" ? "✓ Confirmat" : "✓"}
          </button>
          {ai && (
            <button
              type="button"
              title="Șlefuiește formularea (AI, trimite doar acest rând)"
              className={bar}
              onClick={async () => {
                setPolish({ text: null, loading: true });
                setPolish({ text: await polishAction(b.text), loading: false });
              }}
            >
              AI
            </button>
          )}
          <button
            type="button"
            title="Scoate rândul (rămâne în „Adaugă din profil”)"
            className={bar}
            onClick={() => {
              edit((c) => removeBullet(c, e.expId, i));
              setSel(null);
            }}
          >
            ✕
          </button>
        </Toolbar>
      )}
      {polish && (
        <span className={`no-print flex flex-col gap-1 border-l-2 border-[#15171c] pl-3 text-sm ${on ? "mt-10" : "mt-1"}`}>
          {polish.loading ? (
            <span className={soft}>Caut o formulare mai bună…</span>
          ) : polish.text ? (
            <>
              <span className={`${soft} line-through`}>{b.text}</span>
              <span className="text-[#15171c]">{polish.text}</span>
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

/** Skills: a list in the bar, one line in a single column. × removes, drag reorders, "+" opens the profile's other skills. */
function Skills({
  cv,
  edit,
  start,
  end,
  dropOn,
  over,
  drag,
  column,
}: {
  cv: CvDraft;
  edit: Edit;
  start: (d: Drag) => (ev: DragEvent) => void;
  end: () => void;
  dropOn: (target: string, f: (d: Drag) => void) => object;
  over: string | null;
  drag: Drag | null;
  column: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <ul className={`m-0 list-none p-0 ${column ? "flex flex-col" : "flex flex-wrap gap-x-1"}`}>
        {cv.skills.map((k, i) => (
          <li
            key={k}
            draggable
            onDragStart={start({ kind: "skill", from: i })}
            onDragEnd={end}
            {...dropOn(`s-${i}`, (d) => d.kind === "skill" && edit((c) => moveSkill(c, d.from, i)))}
            className={`group/s flex cursor-grab items-center gap-1 ${over === `s-${i}` && drag?.kind === "skill" ? "border-t-2 border-[#15171c]" : ""}`}
          >
            {column ? `• ${k}` : `${k}${i < cv.skills.length - 1 ? " ·" : ""}`}
            <button type="button" onClick={() => edit((c) => removeSkill(c, k))} aria-label={`Scoate ${k}`} className={`no-print ${tool} !min-h-5 !min-w-0 max-w-0 overflow-hidden !px-0 !text-[11px] group-hover/s:max-w-6 group-hover/s:!px-0.5 focus-visible:max-w-6`}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`no-print self-start cursor-pointer border border-dashed border-[#9a9ca3] bg-transparent px-2 py-0 text-[0.9em] ${soft} hover:border-[#15171c] hover:text-[#15171c]`}>
        {open ? "Închide" : "+ Adaugă"}
      </button>
      {open && (
        <div className="no-print flex flex-col gap-1 border-l-2 border-[#d3d8e0] pl-2">
          {cv.skillPool.length ? (
            <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
              {cv.skillPool.map((k) => (
                <li key={k}>
                  <button type="button" onClick={() => edit((c) => addSkill(c, k))} className={`cursor-pointer border border-[#d3d8e0] bg-white px-1.5 py-0 text-[0.9em] ${soft} hover:text-[#15171c]`}>
                    + {k}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <span className={`text-[0.9em] ${soft}`}>Toate sunt deja în CV.</span>
          )}
        </div>
      )}
    </div>
  );
}

/** "Adaugă din profil" (in the panel's Secțiuni tab): hidden experiences, unused lines and facts. Drag onto the paper, or press +. */
export function ProfileDrawer({ cv, edit }: { cv: CvDraft; edit: Edit }) {
  const hidden = cv.experiences.filter((e) => e.mode === "hidden");
  const byExp = new Map<string, PoolItem[]>();
  for (const p of cv.pool) byExp.set(p.expId, [...(byExp.get(p.expId) ?? []), p]);
  const title = (id: string) => cv.experiences.find((e) => e.expId === id)?.title ?? "";
  const carry = (d: DrawerItem) => (ev: DragEvent) => {
    ev.dataTransfer.setData(DRAWER_MIME, JSON.stringify(d));
    ev.dataTransfer.effectAllowed = "copy";
  };
  const item = "flex cursor-grab items-start gap-2 border border-line p-2 text-[13px] leading-snug text-body hover:border-bone";
  const plus = "min-h-6 min-w-6 shrink-0 cursor-pointer border-0 bg-transparent px-1 font-mono text-sm text-muted hover:text-ink";
  return (
    <section className="flex flex-col gap-3" aria-label="Adaugă din profil">
      <p className="caption m-0 !text-[10px]">Adaugă din profil · trage pe CV</p>
      {hidden.length > 0 && (
        <Group label="Experiențe ascunse">
          {hidden.map((e) => (
            <li key={e.expId} draggable onDragStart={carry({ kind: "hidden", expId: e.expId })} className={item}>
              <span className="flex-1">
                <strong className="text-ink">{e.title}</strong>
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
            <li key={p.text} draggable onDragStart={carry({ kind: "pool", item: p })} className={item}>
              <span className="flex-1">
                {p.kind === "fact" && <span className="mr-1 font-mono text-[10px] uppercase text-muted">fapt</span>}
                {p.text}
              </span>
              <button type="button" className={plus} onClick={() => edit((c) => addFromPool(c, p))} aria-label="Adaugă în CV">
                +
              </button>
            </li>
          ))}
        </Group>
      ))}
      {!hidden.length && !cv.pool.length && <p className="m-0 text-sm text-muted">Tot ce e în profil e deja în CV.</p>}
    </section>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="m-0 font-sans text-xs font-bold text-ink">{label}</h4>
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
