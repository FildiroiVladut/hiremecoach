"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { Board, Card, SourceDraw } from "@/lib/jobs/board";
import type { JobScope } from "@/lib/jobs/sources/types";
import { ScopeChips } from "@/components/ScopeChips";
import { mergeCards, placeLine, splitDeck, statusLine, type SourceState } from "@/lib/jobs/feed";
import { adAge } from "@/lib/jobs/freshness";
import { confirmAction, decideAction, drawAction, pasteAction, saveOutreachAction } from "./actions";
import { forCompany, THIN_DECK, type Employer } from "@/lib/jobs/outreach";
import type { HiddenMarket } from "@/lib/jobs/board";
import { planBLine, wantsPlanB, type PlanMode } from "@/lib/jobs/plans";
import type { Tier } from "@/lib/jobs/tiers";
import { FILTERS_KEY, hiddenBy, proposal, readJson, REASONS, SKIPS_KEY, type Filters, type Proposal, type Reason, type SkipLog } from "./filters";

/**
 * The board: one job at a time, scored against the profile. → saves it to the
 * pipeline, ← skips it (a reason is optional), Enter opens the ad. The paste
 * bar takes any link or ad, from any site.
 */

const VERDICT: Record<string, string> = { "Strong shot": "Șansă mare", "Worth a try": "Merită încercat", Stretch: "La limită", "Long shot": "Șansă mică" };
const SOURCE_LINK: Record<string, string> = { remotive: "https://remotive.com", jobicy: "https://jobicy.com", himalayas: "https://himalayas.app" };

const noSubscribe = () => () => {};
/** G2: Plan A only, Plan A + B, or automatic (B when A is thin). Kept in this browser. */
const PLAN_KEY = "hmc:planMode";
/** SPEC D8: the answers to "Vrei să vezi și joburi de …?", per lane. */
const LANES_KEY = "hmc.jobs.lanes";
/** SPEC D5: the mobility question, once answered "Nu", stays answered. */
const MOBILITY_KEY = "hmc.jobs.mobility";
/** A search site's link: one role, or a small menu with one link per role (Plan B on, or two Plan A roles). */
const firstLink = (l: Board["searchLinks"][number]) => ({ label: l.label, url: l.links[0]?.url ?? "" });
/** A fetched job whose skill part is under this barely touches the profile: out of the deck until asked for. */
const LOW = 15;
const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function JobBoard({ initial }: { initial: Board }) {
  const [board, setBoard] = useState(initial);
  const [cards, setCards] = useState(initial.cards);
  const [filtered, setFiltered] = useState(initial.filtered);
  const [states, setStates] = useState<Record<string, SourceState>>(() => Object.fromEntries(initial.sources.map((s) => [s.id, "wait" as const])));
  const [pasting, setPasting] = useState(false);
  const [pastedId, setPastedId] = useState<number | null>(null);
  const run = useRef(0);
  const deckRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [view, setView] = useState<"deck" | "list">("deck");
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const [lastSkip, setLastSkip] = useState<Card | null>(null);
  const [offer, setOffer] = useState<Proposal | null>(null);
  const [filtersState, setFilters] = useState<Filters | null>(null);
  const stored = useSyncExternalStore(noSubscribe, () => localStorage.getItem(FILTERS_KEY) ?? "{}", () => "{}");
  const filters: Filters = filtersState ?? (JSON.parse(stored) as Filters);
  const paste = useRef<HTMLTextAreaElement>(null);
  const [showLow, setShowLow] = useState(false);
  const [modeState, setModeState] = useState<PlanMode | null>(null);
  const storedMode = useSyncExternalStore(noSubscribe, () => localStorage.getItem(PLAN_KEY) ?? "auto", () => "auto");
  const mode: PlanMode = modeState ?? (["A", "AB"].includes(storedMode) ? (storedMode as PlanMode) : "auto");
  // Plan B in the deck: added by itself because A was thin, or asked for.
  const [planB, setPlanB] = useState<"auto" | "forced" | null>(null);

  // The deck: near and ≥ 50, plus every pasted job. The rest waits in "Aproape potrivite".
  const shown = cards.filter((c) => !hiddenBy(c, filters));
  const { main: deck, far: farAll, low: lowAll } = splitDeck<Card>(shown, LOW);

  // SPEC D8: one tab per lane of the CV. The main lane opens; each other one first asks if the person wants it.
  const storedLanes = useSyncExternalStore(noSubscribe, () => localStorage.getItem(LANES_KEY) ?? "{}", () => "{}");
  const [laneAnswers, setLaneAnswers] = useState<Record<string, boolean> | null>(null);
  const answers: Record<string, boolean> = laneAnswers ?? (JSON.parse(storedLanes) as Record<string, boolean>);
  const laneIds = board.lanes.map((l) => l.domain);
  const laneOf = (c: Card) => (c.field && laneIds.includes(c.field) ? c.field : "other");
  const tabs = [
    ...board.lanes.filter((l, i) => i === 0 || answers[l.domain] !== false),
    ...(board.lanes.length && shown.some((c) => laneOf(c) === "other") ? [{ domain: "other", label: "Altele" }] : []),
  ];
  const [laneState, setLane] = useState<string | null>(null);
  const lane = tabs.find((t) => t.domain === laneState)?.domain ?? tabs[0]?.domain ?? null;
  const asking = lane && lane !== "other" && lane !== board.lanes[0]?.domain && answers[lane] === undefined ? board.lanes.find((l) => l.domain === lane) ?? null : null;
  const inLane = (c: Card) => !lane || laneOf(c) === lane;
  const visible = asking ? [] : deck.filter(inLane);
  const far = farAll.filter(inLane);
  const low = lowAll.filter(inLane);
  const answerLane = (domain: string, yes: boolean) => {
    const next = { ...answers, [domain]: yes };
    localStorage.setItem(LANES_KEY, JSON.stringify(next));
    setLaneAnswers(next);
    if (!yes) setLane(board.lanes[0]?.domain ?? null);
    setIndex(0);
  };
  const storedMobility = useSyncExternalStore(noSubscribe, () => localStorage.getItem(MOBILITY_KEY) ?? "", () => "");
  const [mobilityOff, setMobilityOff] = useState(false);
  const askMobility = board.mobility && !board.scope.abroad && !mobilityOff && storedMobility !== "nu" ? board.mobility : null;
  const current = visible[Math.min(index, visible.length - 1)];
  const focusPaste = () => {
    paste.current?.focus();
    paste.current?.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
  };

  // Every source is asked at once; each one's cards join the deck as it answers.
  const waitAll = (b: Board) => setStates(Object.fromEntries(b.sources.map((s) => [s.id, "wait" as const])));
  const fill = (b: Board, fresh: boolean, plan: Tier = "A"): Promise<Card[] | null> => {
    const id = ++run.current;
    return Promise.all(
      b.sources.map(async (s): Promise<Card[]> => {
        const r = await fetch("/api/jobs/feed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: s.id, scope: b.scope, fresh, plan }) })
          .then((res) => (res.ok ? (res.json() as Promise<SourceDraw | null>) : null))
          .catch(() => null);
        if (id !== run.current) return [];
        setStates((st) => ({ ...st, [s.id]: r && !r.error ? "ok" : "error" }));
        if (!r) return [];
        setCards((all) => mergeCards(all, r.cards));
        setFiltered((all) => mergeCards(all, r.filtered));
        return r.cards;
      }),
    ).then((n) => (id === run.current ? n.flat() : null));
  };
  /** Plan A, then Plan B in the same build when it is asked for or A came back thin. All the cards found, or null when a newer build took over. */
  const build = (b: Board, fresh: boolean, m: PlanMode = mode): Promise<Card[] | null> =>
    fill(b, fresh, "A").then((a) => {
      if (!a || !wantsPlanB(m, a, b.plans.B.length)) return a;
      setPlanB(m === "AB" ? "forced" : "auto");
      waitAll(b);
      return fill(b, fresh, "B").then((more) => (more ? [...a, ...more] : null));
    });
  const chooseMode = (m: PlanMode) => {
    localStorage.setItem(PLAN_KEY, m);
    setModeState(m);
    if (m === "A") {
      setCards((all) => all.filter((c) => c.plan !== "B"));
      setFiltered((all) => all.filter((c) => c.plan !== "B"));
      setPlanB(null);
    } else if (!planB && (m === "AB" || cards.length > 0)) {
      // Plan B now, or back to automatic: ask for B only if it is wanted, without asking for A again.
      if (m === "AB" ? board.plans.B.length > 0 : wantsPlanB("auto", cards, board.plans.B.length)) {
        setPlanB(m === "AB" ? "forced" : "auto");
        waitAll(board);
        void fill(board, false, "B");
      }
    } else if (planB) setPlanB(m === "AB" ? "forced" : planB);
  };
  useEffect(() => {
    // The first fill only; later ones come from draw(). States start at "wait".
    void build(initial, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const draw = (scope: JobScope) =>
    start(async () => {
      const next = await drawAction(scope);
      if (!next) return;
      setBoard(next);
      setCards(next.cards);
      setFiltered(next.filtered);
      setIndex(0);
      setNote(null);
      setStates(Object.fromEntries(next.sources.map((s) => [s.id, "wait" as const])));
      setPlanB(null);
      const n = await build(next, true);
      if (n && n.length === 0) setNote("Niciun job nou acum. Lipește unul găsit pe un site de mai jos.");
    });
  const loading = board.sources.some((s) => states[s.id] === "wait");

  const move = (c: Card, status: "saved" | "skipped", reason?: Reason) => {
    setCards((all) => all.filter((x) => x.jobId !== c.jobId));
    if (status === "skipped") setLastSkip(c);
    else setLastSkip(null);
    void decideAction({ jobId: c.jobId, status, reason, score: c.match.score, pull: c.match.pull });
  };

  const skipReason = (c: Card, reason: Reason) => {
    void decideAction({ jobId: c.jobId, status: "skipped", reason });
    const log = [...readJson<SkipLog[]>(localStorage, SKIPS_KEY, []), { reason, group: c.group, occupation: c.occupation }].slice(-20);
    localStorage.setItem(SKIPS_KEY, JSON.stringify(log));
    setLastSkip(null);
    setOffer(proposal(log, filters, board.city));
  };

  const acceptOffer = (p: Proposal) => {
    localStorage.setItem(FILTERS_KEY, JSON.stringify(p.filters));
    setFilters(p.filters);
    setOffer(null);
    setIndex(0);
  };
  const clearFilters = () => {
    localStorage.removeItem(FILTERS_KEY);
    setFilters({});
  };

  const confirm = (c: Card, label: string, from: string) =>
    start(async () => {
      const next = await confirmAction(c.jobId, label, from);
      if (next) setCards((all) => all.map((x) => (x.jobId === c.jobId ? next : x)));
    });

  const submitPaste = (e?: FormEvent<HTMLFormElement>) => {
    e?.preventDefault();
    const input = paste.current?.value ?? "";
    if (!input.trim() || pasting) return;
    setPasting(true);
    setNote(null);
    pasteAction(input)
      .then((r) => {
        if (r.state === "ok") {
          setCards((all) => [r.card, ...all.filter((x) => x.jobId !== r.card.jobId)]);
          setPastedId(r.card.jobId);
          setIndex(0);
          setView("deck");
          if (paste.current) {
            paste.current.value = "";
            paste.current.style.height = "";
          }
          // On a phone the deck is below the fold: bring the new card up.
          if (window.matchMedia("(max-width: 639px)").matches)
            requestAnimationFrame(() => {
              const el = deckRef.current;
              if (!el) return;
              // Below the sticky nav, not under it.
              const nav = document.querySelector("header.site-header")?.getBoundingClientRect().bottom ?? 0;
              window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - Math.max(0, nav) - 12, behavior: reduced() ? "auto" : "smooth" });
            });
        } else setNote(r.state === "blocked" ? "Site-ul ăsta nu ne lasă să-l citim. Lipește textul anunțului." : "Lipește un link sau tot textul anunțului.");
      })
      .catch(() => setNote("Nu l-am putut citi. Încearcă din nou."))
      .finally(() => setPasting(false));
  };

  // ← skip, → save, Enter open: only when no field has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (view !== "deck" || !current || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, button, a, [contenteditable]")) return;
      if (e.key === "ArrowRight") move(current, "saved");
      else if (e.key === "ArrowLeft") move(current, "skipped");
      else if (e.key === "Enter" && current.url) window.open(current.url, "_blank", "noopener");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="flex flex-col gap-8">
      <form onSubmit={submitPaste} className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <label htmlFor="paste" className="sr-only">
          Lipește un link de job sau tot anunțul
        </label>
        <textarea
          id="paste"
          ref={paste}
          rows={1}
          className="field max-h-64 min-h-14 flex-1 resize-none !text-lg"
          onInput={(e) => {
            // Grows with the ad, up to 16rem: a pasted ad stays readable, and nothing jumps on blur.
            const el = e.currentTarget;
            el.style.height = "auto";
            el.style.height = `${Math.min(el.scrollHeight, 256)}px`;
          }}
          placeholder="Lipește un link de job sau tot anunțul"
          autoComplete="off"
          onKeyDown={(e) => {
            // Ctrl/⌘+Enter sends; Enter alone is a new line in a pasted ad.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submitPaste();
            }
          }}
          onPaste={(e) => {
            // A pasted link goes straight in: no extra click.
            const t = e.clipboardData.getData("text").trim();
            const form = e.currentTarget.form;
            if (/^https?:\/\/\S+$/.test(t)) setTimeout(() => form?.requestSubmit(), 0);
          }}
        />
        <button type="submit" className="btn-primary min-h-14 shrink-0 px-8" disabled={pasting}>
          {pasting ? "Citesc…" : "Potrivește"}
        </button>
      </form>
      {pasting && (
        <div className="-mt-6 flex flex-col gap-1" role="status">
          <div className="paste-progress" aria-hidden="true" />
          <span className="label !text-[9px]">Citesc anunțul și îl potrivesc cu profilul tău…</span>
        </div>
      )}
      {note && (
        <p role="status" className="label m-0 -mt-6 !text-bone">
          {note}
        </p>
      )}

      <div className="flex flex-col gap-4 border-b border-line pb-6">
        <ScopeChips scope={board.scope} onChange={draw} />
        {board.allSources.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Surse">
            <span className="label mr-1 !text-[9px]">Surse:</span>
            {board.allSources.map((s) => {
              // Jooble is two ids (Romania, abroad): one chip turns both.
              const ids = s.name === "Jooble" ? ["jooble", "jooble-abroad"] : [s.id];
              const off = board.scope.off ?? [];
              const lastOn = s.on && board.allSources.filter((x) => x.on).length === 1;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={s.on}
                  disabled={pending || lastOn}
                  title={lastOn ? "Măcar o sursă rămâne pornită" : undefined}
                  onClick={() => draw({ ...board.scope, off: s.on ? [...new Set([...off, ...ids])] : off.filter((x) => !ids.includes(x)) })}
                  className={`min-h-8 px-3 font-mono text-[10px] uppercase tracking-[0.14em] ${s.on ? "bg-bone text-[#0a0a0a]" : "border border-line text-muted line-through hover:text-ink"}`}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span className="label !text-[9px]">Caută și pe:</span>
          {board.searchLinks.map((l) => {
            const links = l.links.filter((x) => x.plan === "A" || planB);
            return links.length > 1 ? (
              <details key={l.label} className="relative">
                <summary className="cursor-pointer list-none border border-line px-3 py-1.5 font-mono text-[11px] text-body hover:text-ink">{l.label} ▾</summary>
                <ul className="absolute left-0 z-10 m-0 mt-1 flex min-w-56 list-none flex-col border border-line bg-[#141312] p-0">
                  {links.map((x) => (
                    <li key={x.role}>
                      <a href={x.url} target="_blank" rel="noopener noreferrer" className="flex justify-between gap-3 px-3 py-2 font-mono text-[11px] text-body no-underline hover:bg-[#1f1e1c] hover:text-ink">
                        <span>{x.role} ↗</span>
                        <span className="text-muted">Plan {x.plan}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <a key={l.label} href={links[0]?.url} target="_blank" rel="noopener noreferrer" className="border border-line px-3 py-1.5 font-mono text-[11px] text-body no-underline hover:text-ink">
                {l.label} ↗
              </a>
            );
          })}
          <button type="button" className="label !text-[9px] underline" onClick={focusPaste}>
            Ai găsit unul? Lipește-l aici
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <p className="label m-0 min-w-0 flex-1 basis-64">
          {!visible.length && loading ? "Caut joburi" : `${visible.length} ${visible.length === 1 ? "job" : "joburi"}`}
          {board.roles.length > 0 ? ` pentru ${board.roles.join(", ")}` : ""}
          {planB === "auto" && board.plans.B.length > 0 && (
            <span className="mt-1 block !text-[9px]" data-plan-b>
              {planBLine(board.plans.A, board.plans.B)}
            </span>
          )}
          {board.narrowed && <span className="mt-1 block !text-[9px]">Căutare restrânsă azi: limită Jooble</span>}
          {board.floorNote && (
            <span className="mt-1 block !text-[9px]" data-floor-note>
              {board.floorNote}{" "}
              <a href="#piata-ascunsa" className="underline">
                Vezi angajatorii ↓
              </a>
            </span>
          )}
          {board.salary && (
            <span className="mt-1 block !text-[9px]" data-salary title="Din anunțurile cu salariu din ultimele 90 de zile. Brutul e trecut în net (× 0,585); unde anunțul nu spune, îl luăm ca net.">
              {board.salary}
            </span>
          )}
          {board.sources.length > 0 && (
            <span className="mt-1 block !text-[9px]" aria-live="polite" data-feed-status>
              <span data-filters>{board.filtersLine}</span> · {statusLine(board.sources.map((s) => ({ name: s.name, state: states[s.id] ?? "wait" })))}
            </span>
          )}
          {cards.length > shown.length && (
            <>
              {" "}
              · {cards.length - shown.length} ascunse de filtrele tale{" "}
              <button type="button" className="underline" onClick={clearFilters}>
                scoate filtrele
              </button>
            </>
          )}
        </p>
        {board.plans.B.length > 0 && (
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Ce planuri caut">
            {([["A", "Plan A"], ["AB", "Plan A + B"]] as const).map(([m, label]) => {
              const on = m === "AB" ? !!planB : !planB;
              return (
                <button key={m} type="button" aria-pressed={on} disabled={pending} onClick={() => chooseMode(m)} className={`min-h-9 px-3 font-mono text-[11px] uppercase tracking-[0.14em] ${on ? "bg-bone text-[#0a0a0a] sel-line" : "text-muted"}`}>
                  {label}
                </button>
              );
            })}
            {mode === "auto" ? (
              <span className="label ml-1 !text-[9px]">auto</span>
            ) : (
              <button type="button" className="label ml-1 !text-[9px] underline" onClick={() => chooseMode("auto")}>
                auto
              </button>
            )}
          </div>
        )}
        <div className="flex shrink-0 gap-1" role="group" aria-label="Vizualizare">
          {(["deck", "list"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-9 px-3 font-mono text-[11px] uppercase tracking-[0.14em] ${view === v ? "bg-bone text-[#0a0a0a] sel-line" : "text-muted"}`}>
              {v === "deck" ? "Pe rând" : "Listă"}
            </button>
          ))}
          <button type="button" className="btn ml-2 min-h-9" disabled={pending} onClick={() => draw(board.scope)}>
            Trage mai multe
          </button>
        </div>
      </div>

      {lastSkip && (
        <div className="tl-toast flex flex-wrap items-center gap-2" role="group" aria-label="De ce l-ai sărit?">
          <span className="label !text-[9px]">De ce? (opțional)</span>
          {REASONS.map(([r, label]) => (
            <button key={r} type="button" className="chip" onClick={() => skipReason(lastSkip, r)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {offer && (
        <div className="flex flex-wrap items-center gap-3 bg-bone p-3 text-[#0a0a0a]" role="alertdialog" aria-label="Filtru propus">
          <span className="font-medium">{offer.text}</span>
          <button type="button" className="bg-[#0a0a0a] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-bone" onClick={() => acceptOffer(offer)}>
            Da, ascunde
          </button>
          <button type="button" className="px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em]" onClick={() => setOffer(null)}>
            Nu
          </button>
        </div>
      )}

      {askMobility && (
        <div className="flex flex-wrap items-center gap-3 border border-line p-4" role="group" aria-label="Joburi în străinătate" data-mobility>
          <span className="text-body">{askMobility.text}</span>
          <button
            type="button"
            className="btn-primary min-h-9"
            disabled={pending}
            onClick={() => draw({ ...board.scope, abroad: true, countries: [...new Set([...board.scope.countries, ...askMobility.countries])] })}
          >
            Da, arată-mi
          </button>
          <button
            type="button"
            className="btn min-h-9"
            onClick={() => {
              localStorage.setItem(MOBILITY_KEY, "nu");
              setMobilityOff(true);
            }}
          >
            Nu
          </button>
        </div>
      )}

      {tabs.length > 1 && (
        <div role="tablist" aria-label="Direcții" className="flex flex-wrap gap-1 border-b border-line" data-lanes>
          {tabs.map((t) => (
            <button
              key={t.domain}
              type="button"
              role="tab"
              aria-selected={t.domain === lane}
              onClick={() => {
                setLane(t.domain);
                setIndex(0);
              }}
              className={`min-h-10 px-4 font-mono text-[11px] uppercase tracking-[0.14em] ${t.domain === lane ? "bg-bone text-[#0a0a0a]" : "text-muted hover:text-ink"}`}
            >
              {t.label}
              {answers[t.domain] === undefined && t.domain !== board.lanes[0]?.domain && t.domain !== "other" ? " ?" : ` (${deck.filter((c) => laneOf(c) === t.domain).length})`}
            </button>
          ))}
        </div>
      )}

      {asking && (
        <div className="flex flex-col items-start gap-3 bg-[#1a1918] p-6" role="group" aria-label={`Joburi de ${asking.label}`} data-lane-question>
          <p className="m-0 text-lg text-ink">
            Din CV reiese că ai lucrat și în {asking.label}. Vrei să vezi și joburi de {asking.label}?
          </p>
          <div className="flex gap-2">
            <button type="button" className="btn-primary" onClick={() => answerLane(asking.domain, true)}>
              Da, arată-mi
            </button>
            <button type="button" className="btn" onClick={() => answerLane(asking.domain, false)}>
              Nu, doar {board.lanes[0]?.label}
            </button>
          </div>
        </div>
      )}

      {!asking && (
      <div ref={deckRef} className="transition-opacity duration-200" style={{ opacity: pasting ? 0.4 : 1 }} aria-busy={pasting || loading}>
        {!visible.length && loading ? (
          <Skeletons />
        ) : view === "deck" ? (
          current ? (
            <JobCard key={current.jobId} c={current} pasted={current.jobId === pastedId} position={`${visible.indexOf(current) + 1} / ${visible.length}`} onSave={() => move(current, "saved")} onSkip={() => move(current, "skipped")} onConfirm={(label, from) => confirm(current, label, from)} />
          ) : (
            <Empty roles={planB ? [...board.roles, ...board.plans.B] : board.roles} searched={board.searched} ejobs={(([l]) => (l ? firstLink(l) : undefined))([board.searchLinks.find((l) => l.label === "eJobs") ?? board.searchLinks[0]])} onPaste={focusPaste} />
          )
        ) : visible.length ? (
          <JobList cards={visible} onPick={(i) => { setIndex(i); setView("deck"); }} />
        ) : (
          <Empty roles={planB ? [...board.roles, ...board.plans.B] : board.roles} searched={board.searched} ejobs={(([l]) => (l ? firstLink(l) : undefined))([board.searchLinks.find((l) => l.label === "eJobs") ?? board.searchLinks[0]])} onPaste={focusPaste} />
        )}
      </div>

      )}

      {board.hidden && <HiddenMarketSection hidden={board.hidden} thin={!loading && visible.length < THIN_DECK} />}

      {far.length + low.length > 0 && (
        <details className="border-t border-line pt-4" data-far>
          <summary className="label cursor-pointer">Aproape potrivite ({far.length + (showLow ? low.length : 0)})</summary>
          <p className="m-0 mt-2 text-sm text-muted">Joburi mult sub nivelul tău, în alt fel de loc, din alte domenii, mai vechi de 45 de zile, cu salariu sub minimul tău sau cu potrivire sub 50. Fiecare spune de ce e aici.</p>
          <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
            {[...far, ...(showLow ? low : [])].map((c) => (
              <li key={c.jobId} className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="min-w-0 text-body">
                  {c.title} · {c.company}
                </a>
                <span className="label !text-[9px] tabular-nums">{c.floor === "below" ? "salariu sub minimul tău · " : c.stale ? "vechi · " : c.relation?.almost ? (c.relation.offContext ? `alt context: ${c.relation.offContext} · ` : "mult sub nivelul tău · ") : c.tooFar ? "alt domeniu · " : c.stated === 0 ? "anunț scurt · " : ""}{c.match.score}</span>
              </li>
            ))}
          </ul>
          {low.length > 0 && (
            <button type="button" className="label mt-3 !text-[9px] underline" aria-pressed={showLow} onClick={() => setShowLow((v) => !v)}>
              {showLow ? `ascunde cele ${low.length}` : `${low.length} ascunse: nu cer nimic din ce ai`}
            </button>
          )}
        </details>
      )}

      {filtered.length > 0 && (
        <details className="border-t border-line pt-4">
          <summary className="label cursor-pointer">Filtrate ({filtered.length})</summary>
          <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
            {filtered.map((c) => (
              <li key={c.jobId} className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-body">
                  {c.title} · {c.company}
                </a>
                <span className="label !text-[9px]">{c.match.hidden}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Three grey cards while the sources answer: the page has a shape from the first paint. */
export function Skeletons() {
  return (
    <div className="flex flex-col gap-3" aria-label="Caut joburi" role="status" data-skeleton>
      {[0, 1, 2].map((i) => (
        <div key={i} className="skeleton grid gap-8 bg-[#1a1918] p-6 sm:p-10 md:grid-cols-[16rem_minmax(0,1fr)]" style={{ animationDelay: `${i * 150}ms` }}>
          <div className="flex flex-col gap-3">
            <span className="h-16 w-24 bg-[#2a2826]" />
            <span className="h-3 w-32 bg-[#2a2826]" />
          </div>
          <div className="flex flex-col gap-3">
            <span className="h-8 w-3/4 bg-[#2a2826]" />
            <span className="h-3 w-1/2 bg-[#2a2826]" />
            <span className="h-3 w-2/3 bg-[#2a2826]" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Empty({ roles, searched, ejobs, onPaste }: { roles: string[]; searched: string; ejobs?: { label: string; url: string }; onPaste: () => void }) {
  return (
    <div className="flex min-h-64 flex-col items-start justify-center gap-4 bg-[#1a1918] p-8" data-empty>
      <p className="display t-page m-0">Încă nimic aproape de tine.</p>
      {roles.length > 0 && (
        <p className="m-0 text-body">
          Am căutat: {roles.join(", ")}
          {searched ? ` · ${searched}` : ""}.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-11" onClick={onPaste}>
          Lipește un anunț
        </button>
        {ejobs && (
          <a href={ejobs.url} target="_blank" rel="noopener noreferrer" className="btn min-h-11 no-underline">
            Caută pe {ejobs.label} ↗
          </a>
        )}
      </div>
    </div>
  );
}

function CountUp({ to }: { to: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let raf = 0;
    if (reduced()) {
      raf = requestAnimationFrame(() => setN(to));
      return () => cancelAnimationFrame(raf);
    }
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 700);
      setN(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{n}</>;
}

function Meter({ score }: { score: number }) {
  const on = Math.round(score / 10);
  return (
    <div className="flex h-8 items-end gap-1" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={`w-2.5 ${i < on ? "bg-bone" : "bg-[#3a3835]"}`} style={{ height: `${40 + i * 6}%` }} />
      ))}
    </div>
  );
}

const PART_NAMES: Record<string, string> = { skills: "Skilluri", years: "Ani", level: "Nivel", lang: "Limbi", place: "Loc" };

function JobCard({ c, pasted, position, onSave, onSkip, onConfirm }: { c: Card; pasted: boolean; position: string; onSave: () => void; onSkip: () => void; onConfirm: (label: string, from: string) => void }) {
  const [dx, setDx] = useState(0);
  const [declined, setDeclined] = useState<string[]>([]);
  const startX = useRef<number | null>(null);
  // Swipe on touch: past 90 px it counts.
  const down = (e: ReactPointerEvent) => {
    if (e.pointerType !== "touch" || (e.target as HTMLElement).closest("button, a")) return;
    startX.current = e.clientX;
  };
  const moveP = (e: ReactPointerEvent) => startX.current !== null && setDx(e.clientX - startX.current);
  const up = () => {
    if (startX.current === null) return;
    startX.current = null;
    if (dx > 90) onSave();
    else if (dx < -90) onSkip();
    setDx(0);
  };
  const m = c.match;
  const place = placeLine(c.location, c.remote);
  const sourceHref = SOURCE_LINK[c.source];
  return (
    <article
      className="deck-in grid touch-pan-y gap-8 bg-[#1a1918] p-6 sm:p-10 md:grid-cols-[16rem_minmax(0,1fr)]"
      style={{ transform: dx ? `translateX(${dx}px) rotate(${dx / 40}deg)` : undefined, transition: dx ? "none" : "transform 200ms" }}
      onPointerDown={down}
      onPointerMove={moveP}
      onPointerUp={up}
      onPointerCancel={up}
      aria-label={`${c.title}, ${c.company}: ${m.score} din 100`}
    >
      <div className="flex flex-col gap-3">
        <span className="label !text-[9px]">
          {position}
          {pasted && <span className="ml-2 bg-bone px-1.5 py-0.5 text-[#0a0a0a]">Lipit acum</span>}
          {c.plan === "B" && <span className="ml-2 border border-bone px-1.5 py-0.5" data-plan-tag>Plan B</span>}
        </span>
        <p className="label m-0 !text-bone">{VERDICT[m.verdict] ?? m.verdict}</p>
        <Meter score={m.score} />
        {m.thin && <p className="label m-0 !text-[9px]">Anunț sumar: scorul e prudent</p>}
        {/* SPEC D7: the verdict up front, the score and its parts at a click. */}
        <details className="mt-1" data-score>
          <summary className="label cursor-pointer !text-[9px]">
            Scor <CountUp to={m.score} /> · detalii
          </summary>
        <dl className="m-0 mt-2 grid grid-cols-[5rem_1fr] gap-y-1 font-mono text-[10px] text-muted" title="— = anunțul nu cere">
          {Object.entries(m.parts).map(([k, v]) => (
            <div key={k} className="contents">
              <dt>{PART_NAMES[k]}</dt>
              <dd className="m-0 tabular-nums">{v === null ? <span aria-label="anunțul nu cere">—</span> : v}</dd>
            </div>
          ))}
        </dl>
        {Object.values(m.parts).includes(null) && <p className="label m-0 !text-[9px]">— = anunțul nu cere</p>}
        </details>
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <div>
          <h2 className="display m-0 text-3xl leading-tight sm:text-4xl">{c.title}</h2>
          {c.relation?.sentence && (
            <p className="m-0 mt-2 text-lg text-ink" data-verdict>
              {c.relation.sentence}
            </p>
          )}
          <p className="m-0 mt-1 text-body">
            {[c.company, place.text, c.salary].filter(Boolean).map((t, i) => (
              <span key={i} title={t === place.text ? place.full : undefined}>
                {i > 0 && " · "}
                {t}
              </span>
            ))}
            {!c.salary && c.salaryEst && (
              <span data-salary-est className="text-muted" title={c.salaryEst.title}>
                {c.company || place.text ? " · " : ""}
                {c.salaryEst.text}
              </span>
            )}
            {c.floor === "near" && (
              <span data-floor-near className="ml-2 inline-block border border-line px-1.5 py-0.5 align-middle font-mono text-[9px] uppercase tracking-[0.12em] text-muted">
                puțin sub minimul tău
              </span>
            )}
          </p>
          <p className="label m-0 mt-1 !text-[9px]">
            {c.credit ? (
              <>
                via{" "}
                {sourceHref ? (
                  <a href={sourceHref} target="_blank" rel="noopener noreferrer" className="underline">
                    {c.credit}
                  </a>
                ) : (
                  c.credit
                )}
              </>
            ) : (
              "lipit de tine"
            )}
            {c.credit ? ` · ${adAge(c.postedAt, new Date())}` : ""}
            {c.foundWith ? ` · găsit cu «${c.foundWith}»` : ""}
            {c.occupation ? ` · ${c.occupation}` : ""}
          </p>
        </div>

        {m.why.length > 0 && (
          <div>
            <p className="label m-0 mb-2">De ce tu</p>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {m.why.map((w, i) => (
                <li key={i} className={i === 3 ? "text-sm text-muted italic" : "text-sm text-body"}>
                  {w}
                </li>
              ))}
            </ul>
          </div>
        )}

        {m.missing.length > 0 && (
          <div>
            <p className="label m-0 mb-2">Ce lipsește</p>
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {m.missing.map((x) =>
                x.maybe && !declined.includes(x.label) ? (
                  <li key={x.skillId} className="flex flex-wrap items-center gap-2 border border-dashed border-bone px-3 py-1.5 text-sm">
                    <span>
                      Poate îl ai: ai lucrat cu {x.maybe}. Confirmi {x.shown ?? x.label}?
                    </span>
                    <button type="button" className="bg-bone px-2 py-0.5 font-mono text-[10px] uppercase text-[#0a0a0a]" onClick={() => onConfirm(x.label, x.maybe!)}>
                      Da
                    </button>
                    <button type="button" className="px-2 py-0.5 font-mono text-[10px] uppercase text-muted" onClick={() => setDeclined((d) => [...d, x.label])}>
                      Nu
                    </button>
                  </li>
                ) : (
                  <li key={x.skillId} className={`px-3 py-1.5 text-sm ${x.must ? "border border-line text-body" : "text-muted"}`}>
                    Nicio dovadă: {x.shown ?? x.label}
                  </li>
                ),
              )}
            </ul>
          </div>
        )}

        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          <button type="button" className="btn min-h-11 flex-1 sm:flex-none" onClick={onSkip}>
            ← Sari
          </button>
          {c.url && (
            <a href={c.url} target="_blank" rel="noopener noreferrer" className="btn min-h-11 flex-1 no-underline sm:flex-none">
              Deschide ↵
            </a>
          )}
          <a href={`/jobs/${c.jobId}/tailor`} className="btn min-h-11 flex-1 no-underline sm:flex-none" title="Un CV și o scrisoare pentru acest job">
            Adaptează CV
          </a>
          <button type="button" className="btn-primary min-h-11 flex-1 sm:flex-none" onClick={onSave}>
            Salvează →
          </button>
        </div>
      </div>
    </article>
  );
}

function JobList({ cards, onPick }: { cards: Card[]; onPick: (i: number) => void }) {
  return (
    <ol className="m-0 flex list-none flex-col p-0">
      {cards.map((c, i) => (
        <li key={c.jobId} className="border-b border-line">
          <button type="button" onClick={() => onPick(i)} className="grid w-full grid-cols-[2rem_minmax(0,1fr)_3rem] items-center gap-4 py-3 text-left sm:grid-cols-[2rem_minmax(0,1fr)_10rem_3rem]">
            <span className="label">{i + 1}</span>
            <span className="min-w-0">
              <span className="block truncate text-ink">
                {c.plan === "B" && <span className="label mr-2 border border-line px-1 py-0.5 !text-[9px]">Plan B</span>}
                {c.title}
              </span>
              <span className="block truncate text-sm text-muted" title={placeLine(c.location, c.remote).full}>{[c.company, placeLine(c.location, c.remote).text].filter(Boolean).join(" · ")}</span>
              {c.relation?.sentence && <span className="block truncate text-sm text-body">{c.relation.sentence}</span>}
            </span>
            <span className="hidden h-1.5 bg-[#3a3835] sm:block">
              <span className="block h-full bg-bone" style={{ width: `${c.match.score}%` }} />
            </span>
            <span className="display text-right text-2xl tabular-nums">{c.match.score}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

const NAME_KEY = "hmc:name";

/**
 * D6 "Piața ascunsă": employers who hire often for the person's role without
 * ads. Open on its own when the deck is thin, or from the D4 note's link.
 */
function HiddenMarketSection({ hidden, thin }: { hidden: HiddenMarket; thin: boolean }) {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    const check = () => window.location.hash === "#piata-ascunsa" && setAsked(true);
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);
  const open = thin || asked;
  return (
    <section id="piata-ascunsa" className="scroll-mt-20 border-t border-line pt-4" data-hidden-market>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="label m-0">Piața ascunsă ({hidden.employers.length})</h2>
        {!thin && (
          <button type="button" className="label !text-[9px] underline" aria-expanded={open} onClick={() => setAsked((v) => !v)}>
            {open ? "ascunde" : "arată angajatorii"}
          </button>
        )}
      </div>
      {open && (
        <>
          <p className="m-0 mt-2 text-sm text-body">Multe posturi de {hidden.role} nu se publică. Firmele astea angajează des pentru rolul tău.</p>
          <ul className="m-0 mt-4 grid list-none grid-cols-1 gap-[3px] p-0 md:grid-cols-2">
            {hidden.employers.map((e) => (
              <EmployerCard key={e.name} employer={e} hidden={hidden} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function EmployerCard({ employer: e, hidden }: { employer: Employer; hidden: HiddenMarket }) {
  const [writing, setWriting] = useState(false);
  const [lang, setLang] = useState<"ro" | "en">("ro");
  const name = useSyncExternalStore(
    () => () => {},
    () => localStorage.getItem(NAME_KEY) ?? "",
    () => "",
  );
  const draft = (l: "ro" | "en") => {
    const m = forCompany(hidden.messages[l], e.placeholder ? (l === "ro" ? "firma voastră" : "your company") : e.name);
    return { subject: m.subject, body: name ? `${m.body}\n${name}` : m.body };
  };
  const [msg, setMsg] = useState(() => draft("ro"));
  const [state, setState] = useState<"idle" | "copied" | "saved" | "error">("idle");
  const [pending, start] = useTransition();
  const pick = (l: "ro" | "en") => (setLang(l), setMsg(draft(l)), setState("idle"));
  return (
    <li className="flex flex-col gap-3 bg-[#161617] p-5" data-employer>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="display text-xl leading-tight text-ink">{e.name}</span>
        {e.placeholder && <span className="border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted">exemplu</span>}
      </div>
      <p className="label m-0 !text-[9px]">
        {e.typeLabel} · {e.city}
      </p>
      <p className="m-0 text-sm text-body">{e.why}</p>
      <div className="flex flex-wrap gap-2">
        {e.url && (
          <a href={e.url} target="_blank" rel="noopener noreferrer" className="btn no-underline">
            Site ↗
          </a>
        )}
        <button type="button" className="btn" aria-expanded={writing} onClick={() => setWriting((v) => !v)}>
          Scrie-le
        </button>
      </div>
      {writing && (
        <div className="flex flex-col gap-2" data-outreach>
          <div className="flex gap-3" role="radiogroup" aria-label="Limba mesajului">
            {(["ro", "en"] as const).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={lang === l} className={`label cursor-pointer border-0 bg-transparent px-1 pb-1 ${lang === l ? "sel-line text-ink" : "text-muted"}`} onClick={() => pick(l)}>
                {l === "ro" ? "Română" : "English"}
              </button>
            ))}
          </div>
          <input className="field" aria-label="Subiect" value={msg.subject} onChange={(ev) => (setMsg({ ...msg, subject: ev.target.value }), setState("idle"))} />
          <textarea className="field min-h-56 font-sans text-sm" aria-label="Mesaj" value={msg.body} onChange={(ev) => (setMsg({ ...msg, body: ev.target.value }), setState("idle"))} />
          <p className="m-0 font-mono text-[10px] text-muted">Nu trimitem nimic de aici: copiază mesajul în emailul tău sau pe formularul de pe site.</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(`${msg.subject}\n\n${msg.body}`).then(() => setState("copied"), () => setState("error"))}>
              {state === "copied" ? "Copiat ✓" : "Copiază"}
            </button>
            {!e.placeholder && (
              <button
                type="button"
                className="btn-primary"
                disabled={pending || state === "saved"}
                onClick={() => start(async () => setState((await saveOutreachAction(e.name, `${msg.subject}\n\n${msg.body}`)) ? "saved" : "error"))}
              >
                {state === "saved" ? "Salvat în Aplicări ✓" : "Salvează în Aplicări"}
              </button>
            )}
            {state === "error" && <span className="font-mono text-[10px] text-muted">Nu a mers. Încearcă din nou.</span>}
          </div>
        </div>
      )}
    </li>
  );
}
