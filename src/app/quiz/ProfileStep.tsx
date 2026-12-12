"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { profileStrength } from "./strength";
import type { CvImport } from "@/lib/cv/rules";
import type { Source } from "@/lib/cv/entry";
import { laneName, laneOrder, OTHER_LANE, STUDY_LANE } from "@/lib/cv/lanes";
import { BlockPanel } from "./BlockPanel";
import { SpecSheet } from "./SpecSheet";
import { useOccupations } from "./useOccupations";
import { FieldCards } from "./FieldCards";
import { useCountUp } from "./editor";
import { Deck } from "./Deck";
import { langOf } from "@/lib/cv/activities";
import { TimelineTall, TimelineWide } from "./Timeline";
import { isBlank, type Draft, type DraftExperience } from "./draft";
import {
  addCv,
  addSource,
  answerAsk,
  confirmBlock,
  editedBy,
  entryMap,
  gapPeriod,
  gapsOf,
  markParallel,
  monthLabel,
  moveToLane,
  newBlock,
  overlapsFor,
  removeSource,
  resolveConflict,
  sourceId,
  statsOf,
  undoMerge,
  type Added,
  type Gap,
} from "./master";

/**
 * Step 03, "Profil complet": every source on one timeline. CVs and LinkedIn
 * exports go in the slots, anything else is typed on the command line; each
 * drops blocks, merges what's told twice and counts up. Nothing leaves the
 * browser, and nothing is decided without the person: unclear readings come
 * as yes/no questions.
 */

const MAX_FILES = 6;
const MAX_BYTES = 4 * 1024 * 1024;
const MIN_READING_MS = 700;
const TOAST_MS = 6000;
const ACCEPT = ".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain";

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

/** The rules engine, loaded only when something is read, so pdf.js doesn't weigh on the first page. */
/** Keeps a PDF / Word file on the server (cv_files): its id, or null. */
async function keepFile(file: File): Promise<{ id: string; name: string } | null> {
  if (!/\.(pdf|docx)$/i.test(file.name)) return null;
  try {
    const { uploadCv } = await import("@/app/actions");
    const form = new FormData();
    form.set("file", file);
    return await uploadCv(form);
  } catch {
    return null;
  }
}

async function readCv(input: File | string): Promise<CvImport> {
  const [{ parseCvFile, parseCvText, toCvImport }, { learned }] = await Promise.all([import("@/lib/cv/rules"), import("@/lib/cv/rules/learn")]);
  const know = { learned: learned() };
  const parsed = typeof input === "string" ? parseCvText(input, know) : await parseCvFile(input, know);
  return toCvImport(parsed);
}

const shortFile = (name: string) => {
  const base = name.replace(/\.(pdf|docx|txt)$/i, "").replace(/[_-]+/g, " ").trim();
  return base.length > 22 ? `${base.slice(0, 21)}…` : base;
};

function StatTile({ value, label, decimals = 0, first, title }: { value: number; label: string; decimals?: number; first?: boolean; title?: string }) {
  const shown = useCountUp(value);
  const [initial] = useState(value);
  // Keyed by the value: a change remounts the tile, which replays its flash.
  return (
    <div
      key={value}
      title={title}
      className={`w-[7.5rem] p-4 max-sm:w-auto max-sm:flex-1 max-sm:p-3 ${first ? "bg-bone" : "bg-[#1a1918]"} ${value !== initial ? "tl-flash" : ""}`}
    >
      <p className={`display t-num m-0 tabular-nums ${first ? "!text-[#0a0a0a]" : ""}`}>{shown.toFixed(decimals).replace(".", ",")}</p>
      <p className={`caption m-0 mt-1 !text-[9px] ${first ? "!text-[#0a0a0a]" : ""}`}>{label}</p>
    </div>
  );
}

interface Toast {
  text: string;
  undo?: () => void;
}

export function ProfileStep({
  draft,
  onChange,
  onManual,
  index,
  total,
}: {
  draft: Draft;
  onChange: (next: Draft) => void;
  /** No CV, no sentences: straight to the cards. */
  onManual: () => void;
  index: number;
  total: number;
}) {
  const now = useMemo(() => new Date(), []);
  useOccupations(draft, onChange);
  const [selected, setSelected] = useState<string | null>(null);
  // A new block being added one question at a time.
  const [deck, setDeck] = useState<{ id: string; kicker: string; skipType: boolean; before: Draft } | null>(null);
  const [editing, setEditing] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [command, setCommand] = useState("");
  const [targetLane, setTargetLane] = useState<string | null>(null);
  const [dropping, setDropping] = useState(new Map<string, number>());
  const [absorbing, setAbsorbing] = useState(new Set<string>());
  const [newLanes, setNewLanes] = useState(new Set<string>());
  const [toast, setToast] = useState<Toast | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const commandRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach((t) => clearTimeout(t)), []);
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  // "/" reaches the command line from anywhere on the step.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.closest("input, textarea, select, [contenteditable]") !== null);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        commandRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const exps = draft.experiences.filter((e) => e.startYear || e.mergedFrom?.length);
  const placed = exps.filter((e) => e.startYear);
  const undated = exps.filter((e) => !e.startYear);
  const used = [...new Set(placed.map((e) => e.lane ?? OTHER_LANE))];
  const lanes = laneOrder(draft.domains, used).filter((l) => used.includes(l));
  const emptyLanes = draft.domains.filter((d) => !used.includes(d));
  const allLanes = [...new Set([...lanes, ...draft.domains, OTHER_LANE, STUDY_LANE])];
  const stats = statsOf(exps, now);
  const strength = profileStrength(draft, now).percent;
  const gaps = gapsOf(placed, draft.dismissedGaps, now);
  const entries = useMemo(() => entryMap(draft), [draft]);
  const files = draft.sources.filter((s) => s.kind !== "text");
  const texts = draft.sources.filter((s) => s.kind === "text");
  const current = draft.experiences.find((e) => e.id === selected) ?? null;
  const waiting = draft.experiences.filter((e) => e.state === "new" || e.state === "check");

  /** Plays what a source did: new blocks drop in staggered, merged ones pulse, new lanes grow. */
  function play(before: Draft, added: Added) {
    const lanesBefore = new Set(before.experiences.map((e) => e.lane));
    const fresh = added.draft.experiences.filter((e) => added.fresh.includes(e.id));
    const order = [...fresh].sort((a, b) => Number(a.startYear) * 12 + (a.startMonth ?? 1) - (Number(b.startYear) * 12 + (b.startMonth ?? 1)));
    setDropping(new Map(order.map((e, i) => [e.id, Math.min(i * 60, 900)])));
    setAbsorbing(new Set(added.merged.map((m) => m.id)));
    setNewLanes(new Set(fresh.map((e) => e.lane ?? "").filter((l) => !lanesBefore.has(l))));
    later(() => {
      setDropping(new Map());
      setAbsorbing(new Set());
      setNewLanes(new Set());
    }, 1600);
    if (added.merged.length) {
      const first = added.draft.experiences.find((e) => e.id === added.merged[0].id);
      const name = first ? first.organization.split(",")[0] || first.role : "";
      const text = added.merged.length === 1 ? `Unit cu ${name}` : `${added.merged.length} blocuri unite cu ce aveai`;
      showToast({
        text,
        undo: () => {
          let d = added.draft;
          for (const m of added.merged) d = undoMerge(d, m.id, m.entry);
          onChange(d);
        },
      });
    }
  }

  function showToast(t: Toast) {
    setToast(t);
    later(() => setToast((x) => (x === t ? null : x)), TOAST_MS);
  }

  async function readFile(input: File | string, name: string) {
    if (typeof input !== "string") {
      if (input.size > MAX_BYTES) return setError("Fișierul trebuie să aibă sub 4 MB.");
      if (!/\.(pdf|docx|txt)$/i.test(input.name)) return setError("Încarcă un PDF, un document Word (.docx) sau un fișier text.");
    }
    if (files.length >= MAX_FILES) return setError(`Cel mult ${MAX_FILES} fișiere. Scoate unul ca să adaugi altul.`);
    setError(null);
    setReading(name);
    const started = Date.now();
    try {
      // The file is kept on the server while it is read (U8); a failed upload never stops the reading.
      const [data, kept] = await Promise.all([readCv(input), typeof input === "string" ? null : keepFile(input)]);
      const pdf = typeof input !== "string" && /\.pdf$/i.test(input.name) ? { name: input.name, base64: await readBase64(input) } : null;
      await new Promise((r) => setTimeout(r, Math.max(0, MIN_READING_MS - (Date.now() - started))));
      if (data.scanned) {
        setError("PDF-ul e o poză scanată, fără text de citit. Scrie experiențele în linia de comandă, câte una pe rând.");
        return;
      }
      if (!data.entries.length) {
        setError("N-am recunoscut experiențe aici. Verifică dacă perioadele apar ca „2020 – 2022”, sau scrie-le în linia de comandă.");
        return;
      }
      const label = data.source === "linkedin" ? "LinkedIn" : shortFile(name);
      const added = addCv(draft, data, { label, fileName: typeof input === "string" ? undefined : input.name, pdf, fileId: kept?.id, now });
      onChange(added.draft);
      play(draft, added);
      const firstOpen = added.draft.experiences.find((e) => added.fresh.includes(e.id) && e.state === "check");
      if (firstOpen) setSelected(firstOpen.id);
      setPasting(false);
      setPasted("");
    } catch (e) {
      console.error("cv read failed", e);
      setError("Nu am putut deschide fișierul. Încearcă alt format sau lipește textul.");
    } finally {
      setReading(null);
    }
  }

  async function drop(text: string) {
    if (!text.trim()) return;
    const { readFreeText, textLanguage } = await import("@/lib/cv/freetext");
    const id = sourceId(draft, "txt");
    const items = readFreeText(text, { source: id, lang: draft.cv.text.trim() ? textLanguage(draft.cv.text) : "ro", now });
    if (!items.length) return;
    const source: Source = { id, kind: "text", label: text.length > 28 ? `${text.slice(0, 27)}…` : text, addedAt: Date.now(), entries: items };
    const added = addSource(draft, source, now);
    let next = added.draft;
    if (targetLane) for (const f of added.fresh) next = moveToLane(next, f, targetLane);
    onChange(next);
    play(draft, { ...added, draft: next });
    setCommand("");
    setTargetLane(null);
    // A new block opens in the Deck; the type is skipped when the sentence said it plainly.
    const fresh = next.experiences.find((e) => e.id === added.fresh[0]);
    if (fresh) {
      const read = items.find((it) => fresh.mergedFrom?.includes(it.id)) ?? items[0];
      setDeck({ id: fresh.id, kicker: "din ce ai scris", skipType: read.kindSure >= 0.8, before: draft });
      return;
    }
    // A sentence that adds to a block already there opens its panel.
    const target = added.merged[0]?.id;
    if (target) {
      setSelected(target);
      setEditing(false);
    }
  }

  const patch = (id: string, p: Partial<DraftExperience>) =>
    onChange({ ...draft, experiences: draft.experiences.map((e) => (e.id === id ? { ...e, ...editedBy(e, p) } : e)) });

  function onGap(g: Gap) {
    const [next, id] = newBlock(draft, gapPeriod(g));
    onChange(next);
    setDeck({ id, kicker: `umpli golul ${monthLabel(g.from)} – ${monthLabel(g.to)}`, skipType: false, before: draft });
  }

  function addByHand() {
    const [next, id] = newBlock(draft);
    onChange(next);
    setDeck({ id, kicker: "de mână", skipType: false, before: draft });
  }

  const closeDeck = () => {
    const e = deck && draft.experiences.find((x) => x.id === deck.id);
    if (e && isBlank(e)) onChange({ ...draft, experiences: draft.experiences.filter((x) => x.id !== e.id) });
    else if (e) setSelected(e.id);
    setDeck(null);
  };

  function confirm(id: string) {
    onChange(confirmBlock(draft, id));
    const next = waiting.find((e) => e.id !== id);
    if (next && id === selected) setSelected(next.id);
  }

  function next() {
    const list = waiting.filter((e) => e.id !== selected);
    if (list[0]) {
      setSelected(list[0].id);
      setEditing(false);
      panelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  const timeline = {
    experiences: placed,
    lanes,
    emptyLanes,
    sources: draft.sources,
    selected,
    dropping,
    absorbing,
    newLanes,
    gaps,
    now,
    onSelect: (id: string) => {
      setSelected(id);
      setEditing(false);
    },
    onConfirm: confirm,
    onMove: (id: string, lane: string) => onChange(moveToLane(draft, id, lane)),
    onGap,
    onDismissGap: (g: Gap) => onChange({ ...draft, dismissedGaps: [...draft.dismissedGaps, g.key] }),
    onPickLane: (lane: string) => {
      setTargetLane(lane);
      commandRef.current?.focus();
    },
  };

  // Empty slots fill the row of three (one more row once it's full), up to six files.
  const emptySlots = Math.max(0, Math.min(MAX_FILES - files.length, files.length < 3 ? 3 - files.length : 6 - files.length));
  const slotNames = files.length ? ["Export LinkedIn", "Alt CV", "Alt fișier"] : ["CV-ul tău", "Export LinkedIn", "Alt CV"];

  return (
    <div className="flex flex-col gap-8">
      <FieldCards draft={draft} onChange={onChange} />
      <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="caption m-0 mb-4">
            {String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")} — Profil complet
          </p>
          <h1 className="display m-0 text-[clamp(3.4rem,9vw,8.5rem)]">Toată povestea ta.</h1>
          <p className="m-0 mt-4 max-w-xl text-[15px] leading-normal text-body">
            Pune tot ce ai: CV-uri, exportul LinkedIn, ce-ți amintești. Le așezăm pe o singură linie, unim ce se repetă și te întrebăm doar ce nu e clar.
          </p>
        </div>
        <div className="flex" style={{ gap: 3 }} aria-live="polite">
          <StatTile first value={stats.experiences} label="experiențe" />
          <StatTile value={stats.years} decimals={stats.years % 1 ? 1 : 0} label="ani de muncă" />
          <StatTile value={stats.domains} label="domenii" />
          {/* Duplicates joined from several sources; nothing to say when there were none (C3). */}
          {stats.merged > 0 && <StatTile value={stats.merged} label="dubluri unite" />}
          <StatTile value={strength} label="% profil complet" title="Cât de complet e profilul: rol, tip, firmă, perioadă, ce ai făcut, cât ți-a plăcut" />
        </div>
      </header>

      {placed.length > 0 ? (
        <>
          <TimelineWide {...timeline} />
          <TimelineTall {...timeline} />
          {undated.length > 0 && (
            <section aria-label="Fără dată încă" className="-mt-4 flex flex-wrap items-center gap-2 border border-dashed border-bone/40 p-3">
              <span className="caption mr-2">Fără dată încă · alege anii și intră pe linie</span>
              {undated.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  aria-pressed={selected === e.id}
                  className={`chip normal-case outline-dashed outline-1 outline-bone ${selected === e.id ? "sel-line" : ""} ${dropping.has(e.id) ? "tl-drop" : ""}`}
                  onClick={() => {
                    setSelected(e.id);
                    setEditing(false);
                  }}
                >
                  ◌ {e.role || e.organization || "Experiență nouă"}
                </button>
              ))}
            </section>
          )}
        </>
      ) : (
        <div
          className={`flex min-h-[220px] flex-col items-start justify-end gap-2 border-2 border-dashed p-6 ${dragOver ? "border-bone bg-[rgb(235_232_225/0.04)]" : "border-line"}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) readFile(f, f.name);
          }}
        >
          <p className="display m-0 text-[clamp(2.4rem,6vw,4.5rem)] text-muted">{reading ? "Citim" : "Linia e goală"}{reading && <span className="tl-caret">_</span>}</p>
          <p className="caption m-0">{reading ? `${reading} · titluri, perioade, firme · totul în browser` : "Trage CV-ul aici · sau scrie mai jos ce ai lucrat"}</p>
        </div>
      )}

      <section className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]" style={{ gap: 3 }}>
        <div className="flex flex-col gap-6 bg-[#1a1918] p-6 max-sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="caption m-0">{targetLane ? `Următorul bloc merge pe culoarul ${laneName(targetLane)}` : "Spune-o ca unui prieten"}</p>
            <p className="caption m-0">↵ pune un bloc pe linie · „;” pentru mai multe</p>
            <button type="button" className="chip" onClick={addByHand}>
              + Adaugă
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              drop(command);
            }}
            className="flex items-baseline gap-3 border-b-2 border-bone pb-3"
          >
            <span aria-hidden="true" className="font-display text-[clamp(1.4rem,2.4vw,2.1rem)] text-muted">
              &gt;
            </span>
            <label className="sr-only" htmlFor="command">
              Scrie o experiență
            </label>
            <input
              id="command"
              ref={commandRef}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="ospătar la Hilton, 2019 – 2021"
              autoComplete="off"
              className="min-w-0 flex-1 border-0 bg-transparent p-0 font-display text-[clamp(1.4rem,2.4vw,2.1rem)] leading-tight text-bone caret-bone outline-none placeholder:text-[rgb(235_232_225/0.25)] [font-stretch:80%]"
            />
            {!command && (
              <span aria-hidden="true" className="tl-caret font-display text-[clamp(1.4rem,2.4vw,2.1rem)] text-bone">
                _
              </span>
            )}
            <button type="submit" className="btn !min-h-9 shrink-0" disabled={!command.trim()}>
              Pune
            </button>
          </form>
          {texts.length > 0 && (
            <ul className="m-0 -mt-3 flex list-none flex-wrap gap-1.5 p-0" aria-label="Rânduri scrise">
              {texts.map((s) => (
                <li key={s.id}>
                  <button type="button" className="chip !min-h-7 !text-[10px] normal-case" onClick={() => onChange(removeSource(draft, s.id))} aria-label={`Scoate „${s.label}”`}>
                    {s.label} ×
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="grid grid-cols-3 max-sm:grid-cols-2" style={{ gap: 3 }}>
            {files.map((s) => (
              <div key={s.id} className="relative flex min-h-[84px] flex-col justify-between bg-bone p-3 text-[#0a0a0a]">
                <p className="display m-0 truncate pr-6 text-lg !text-[#0a0a0a]">{s.label}</p>
                <p className="caption m-0 !text-[9px] !text-[#0a0a0a]">
                  {s.entries.length} {s.entries.length === 1 ? "rol citit" : "roluri citite"}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onChange(removeSource(draft, s.id));
                    showToast({ text: `${s.label} scos · blocurile lui au plecat` });
                  }}
                  aria-label={`Scoate ${s.label}`}
                  className="absolute right-1 top-1 size-8 cursor-pointer border-0 bg-transparent text-lg text-[#0a0a0a] hover:bg-[#0a0a0a]/10"
                >
                  ×
                </button>
              </div>
            ))}
            {Array.from({ length: emptySlots }, (_, i) => (
              <label
                key={i}
                className="flex min-h-[84px] cursor-pointer flex-col justify-between border border-dashed border-line p-3 transition-colors hover:border-bone focus-within:border-bone"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) readFile(f, f.name);
                }}
              >
                <span className="display text-lg text-muted">{reading && i === 0 ? reading : slotNames[i]}</span>
                <span className="caption !text-[9px]">{reading && i === 0 ? <>citim<span className="tl-caret">_</span></> : "+ trage aici · sau click"}</span>
                <input
                  type="file"
                  accept={ACCEPT}
                  className="sr-only"
                  disabled={!!reading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) readFile(f, f.name);
                    e.target.value = "";
                  }}
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="chip" onClick={() => setPasting((p) => !p)}>
              {pasting ? "Ascunde" : "Lipește un CV ca text"}
            </button>
            {placed.length === 0 && (
              <button type="button" className="chip" onClick={onManual}>
                N-am CV · completez de mână
              </button>
            )}
          </div>
          {pasting && (
            <div className="flex flex-col gap-2">
              <label className="label">
                Textul CV-ului
                <textarea className="field" rows={7} value={pasted} onChange={(e) => setPasted(e.target.value)} />
              </label>
              <button type="button" className="btn self-start" disabled={!pasted.trim() || !!reading} onClick={() => readFile(pasted, "Text lipit")}>
                Citește textul
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="m-0 bg-danger-soft px-4 py-3 text-sm text-danger">
              {error}
            </p>
          )}
        </div>

        <div ref={panelRef}>
          <BlockPanel
            exp={current}
            sources={draft.sources}
            entries={entries}
            lanes={allLanes}
            open={waiting.filter((e) => e.id !== selected).length}
            onPatch={(p) => current && patch(current.id, p)}
            onAnswer={(askId, yes) => {
              if (!current) return;
              const after = answerAsk(draft, current.id, askId, yes);
              onChange(after);
              if (!after.experiences.some((e) => e.id === current.id)) {
                const ask = current.asks?.find((a) => a.id === askId);
                setSelected(ask?.other ?? null);
                if (ask?.other) setAbsorbing(new Set([ask.other]));
              }
            }}
            onResolve={(askId, choice) => current && onChange(resolveConflict(draft, current.id, askId, choice))}
            onConfirm={() => current && confirm(current.id)}
            onEdit={() => setEditing((x) => !x)}
            onRemove={() => {
              if (!current) return;
              const before = draft;
              onChange({ ...draft, experiences: draft.experiences.filter((e) => e.id !== current.id) });
              setSelected(null);
              showToast({ text: `Experiență ștearsă${current.role ? ` · ${current.role}` : ""}`, undo: () => onChange(before) });
            }}
            onSplit={(entryId) => current && onChange(undoMerge(draft, current.id, entryId))}
            onMove={(lane) => current && onChange(moveToLane(draft, current.id, lane))}
            onNext={next}
            clash={current ? overlapsFor(draft, current.id, now)[0] : undefined}
            onParallel={() => {
              const other = current && overlapsFor(draft, current.id, now)[0];
              if (current && other) onChange(markParallel(draft, current.id, other.id));
            }}
          />
        </div>
      </section>

      {editing && current && (
        <SpecSheet
          key={current.id}
          draft={draft}
          exp={current}
          lang={langOf(draft.cv.text || `${current.role} ${current.description}`)}
          onChange={(p) => patch(current.id, p)}
          onLock={() => {
            confirm(current.id);
            setEditing(false);
          }}
          now={now}
        />
      )}

      {toast && (
        <div role="status" className="tl-toast fixed bottom-24 left-1/2 z-30 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-4 bg-bone px-5 py-3 text-[#0a0a0a] shadow-[0_10px_40px_rgb(0_0_0/0.5)]">
          <span className="font-mono text-xs uppercase tracking-[0.12em]">{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              className="cursor-pointer border-0 bg-transparent p-0 font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[#0a0a0a] underline underline-offset-4"
              onClick={() => {
                toast.undo?.();
                setToast(null);
              }}
            >
              anulează
            </button>
          )}
        </div>
      )}
      {deck && (
        <Deck
          key={deck.id}
          draft={draft}
          id={deck.id}
          kicker={deck.kicker}
          skipType={deck.skipType}
          before={deck.before}
          lang={langOf(draft.cv.text || command)}
          onChange={onChange}
          onLock={() => onChange(confirmBlock(draft, deck.id))}
          onAnother={addByHand}
          onCancel={closeDeck}
          now={now}
        />
      )}
    </div>
  );
}
