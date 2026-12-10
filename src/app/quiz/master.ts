import { bestMatch, combine, monthsOf } from "@/lib/cv/merge";
import { laneFor, STUDY_LANE } from "@/lib/cv/lanes";
import type { Source, SourceEntry } from "@/lib/cv/entry";
import { field } from "@/lib/cv/rules/types";
import { parseLanguages } from "@/lib/quiz/about";
import type { CvImport } from "@/lib/cv/rules";
import { emptyExperience, type Ask, type Draft, type DraftExperience, type DraftIssue, type EditedField } from "./draft";

/**
 * The timeline's data: blocks (experiences) built from the entries of every
 * source. Adding a source merges what's already there; removing one rebuilds
 * the blocks from the sources left. What the person set by hand always stays.
 */

const UNSURE = 0.5;
/** Sentence sources are "txt-…", files "cv-…" and "li-…". */
export const isTextSource = (id: string) => id.startsWith("txt");
const SURE = 0.8;
const PROBABLY = 0.6;
const MONTHS = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "noi", "dec"];

/** "2019-08" → "aug 2019", "2019" → "2019". */
export const pointLabel = (p: string) => (p.length >= 7 ? `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}` : p.slice(0, 4));

/** A block's period as shown: "2019 – 2020", "aug 2019 – mar 2020", "2026 – prezent". */
export function periodLabel(e: Pick<DraftExperience, "startYear" | "startMonth" | "endYear" | "endMonth" | "ongoing">): string {
  if (!e.startYear) return "";
  const start = e.startMonth ? `${MONTHS[e.startMonth - 1]} ${e.startYear}` : e.startYear;
  if (e.ongoing) return `${start} – prezent`;
  const end = e.endMonth ? `${MONTHS[e.endMonth - 1]} ${e.endYear}` : e.endYear;
  return !end || end === start ? start : `${start} – ${end}`;
}

/** A period ("YYYY" or "YYYY-MM" on each end) as draft fields. */
export function periodPatch(start: string | null, end: string | null, ongoing = false): Partial<DraftExperience> {
  return {
    startYear: start?.slice(0, 4) ?? "",
    startMonth: start && start.length >= 7 ? Number(start.slice(5, 7)) : null,
    endYear: ongoing ? "" : (end?.slice(0, 4) ?? ""),
    endMonth: !ongoing && end && end.length >= 7 ? Number(end.slice(5, 7)) : null,
    ongoing,
  };
}

const FIELD_OF: Record<string, EditedField> = {
  kind: "kind",
  role: "role",
  organization: "organization",
  location: "location",
  startYear: "period",
  startMonth: "period",
  endYear: "period",
  endMonth: "period",
  ongoing: "period",
  description: "description",
  result: "description",
};

/** A patch from the person: the fields it touches are theirs from now on. */
export function editedBy(e: DraftExperience, patch: Partial<DraftExperience>): Partial<DraftExperience> {
  const touched = Object.keys(patch)
    .map((k) => FIELD_OF[k])
    .filter(Boolean);
  if (!touched.length) return patch;
  const edited = [...new Set([...(e.edited ?? []), ...touched])];
  const check = e.check ? { ...e.check } : undefined;
  if (check) for (const f of touched) delete check[f as keyof typeof check];
  return { ...patch, edited, check };
}

const shown = (value: string, sure: number, options: string[]) =>
  sure >= UNSURE ? field(value, sure, options) : field("", sure, [...new Set([value, ...options].filter(Boolean))].slice(0, 4));

/** The yes/no questions an entry raises. */
function asksFor(c: ReturnType<typeof combine>, edited: EditedField[]): Ask[] {
  const asks: Ask[] = [];
  if (c.guess && !edited.includes("period")) {
    const { start, end } = c.guess;
    asks.push({
      id: `period:${start}-${end ?? "now"}`,
      type: "period",
      question: `Perioada a fost ${pointLabel(start)} – ${end ? pointLabel(end) : "prezent"}?`,
      why: c.guess.why,
      yes: periodPatch(start, end, end === null),
    });
  }
  if (c.kind === "stagiu" && c.kindSure < SURE && !edited.includes("kind")) {
    asks.push({
      id: "kind:stagiu",
      type: "kind",
      question: "Pare un stagiu. Așa a fost?",
      why: "Un an ca Chef de Partie într-o bucătărie premiată, după ce ai condus bucătării.",
      yes: { kind: "stagiu" },
      no: { kind: "job" },
    });
  }
  return asks;
}

/** One block from its entries; `prev` keeps the id, the person's edits and answers. */
export function blockFrom(entries: SourceEntry[], prev: DraftExperience): DraftExperience {
  const c = combine(entries);
  const edited = prev.edited ?? [];
  const keep = (f: EditedField) => edited.includes(f);
  const role = shown(c.role, c.roleSure, c.roleOptions);
  const org = shown(c.organization, c.orgSure, c.orgOptions);
  const period = periodPatch(c.start && c.yearOnly ? c.start.slice(0, 4) : c.start, c.end && c.yearOnly ? c.end.slice(0, 4) : c.end, c.ongoing);
  const answered = prev.answered ?? [];
  const asks = [...asksFor(c, edited), ...(prev.asks ?? []).filter((a) => a.type === "same")].filter((a) => !answered.includes(a.id));
  const check = {
    role,
    organization: org,
    // A year-only period is complete as written ("2019 – 2020"): only a period shared by split roles, or none, is unsure.
    period: field(periodLabel({ ...prev, ...period } as DraftExperience), !c.start ? 0 : c.periodSure >= UNSURE + 0.1 ? 0.95 : c.periodSure),
    description: field(c.description, c.description ? SURE : 0),
  };
  for (const f of edited) delete (check as Record<string, unknown>)[f];
  const next: DraftExperience = {
    ...prev,
    kind: keep("kind") ? prev.kind : c.kind,
    role: keep("role") ? prev.role : role.value,
    organization: keep("organization") ? prev.organization : org.value,
    location: keep("location") ? prev.location : c.location,
    sector: c.sector || prev.sector,
    ...(keep("period") ? {} : period),
    description: keep("description") ? prev.description : c.description,
    result: keep("description") ? prev.result : c.result,
    recognitions: c.recognitions,
    fromCv: entries.some((e) => !isTextSource(e.source)),
    check,
    sources: [...new Set(entries.map((e) => e.source))],
    mergedFrom: entries.map((e) => e.id),
    from: c.from,
    asks,
    answered,
  };
  next.lane = prev.laneLocked && prev.lane ? prev.lane : next.kind === "curs" ? STUDY_LANE : laneFor(next);
  next.state = stateOf(next, entries);
  return next;
}

/**
 * confirmed stays; sentences start as new; a block asks for a check when it
 * has a question, or a title, company or period below "probably" (0.6). A
 * "probably" company stays marked "verifică" on its card without stopping anyone.
 */
function stateOf(e: DraftExperience, entries: SourceEntry[]): DraftExperience["state"] {
  if (e.state === "confirmed") return "confirmed";
  const { role, organization, period } = e.check ?? {};
  const unsure = [role, organization, period].some((f) => f && f.confidence < PROBABLY);
  if (entries.length && entries.every((x) => isTextSource(x.source))) return "new";
  return unsure || e.asks?.length ? "check" : "confirmed";
}

/** Every entry of every source, by id. */
export const entryMap = (d: Pick<Draft, "sources">) => new Map(d.sources.flatMap((s) => s.entries.map((e) => [e.id, e] as const)));

const nextId = (exps: DraftExperience[]) => {
  let n = Math.max(0, ...exps.map((e) => Number(e.id.slice(1)) || 0));
  return () => `e${++n}`;
};

const isBlank = (e: DraftExperience) => !e.role.trim() && !e.description.trim() && !e.organization.trim() && !e.mergedFrom?.length;

/** Newest first, as a CV lists them; blocks without a period last. */
export const byStart = (a: DraftExperience, b: DraftExperience) =>
  (Number(b.startYear) || 0) * 12 + (b.startMonth ?? 1) - ((Number(a.startYear) || 0) * 12 + (a.startMonth ?? 1));

export interface Added {
  draft: Draft;
  /** Blocks that took in an entry of the new source: undo splits it out again. */
  merged: { id: string; entry: string }[];
  /** New blocks, in start order (for the drop-in). */
  fresh: string[];
}

/**
 * Puts a source's entries on the timeline. Each entry merges into the block
 * it matches (never one that already holds an entry of the same source),
 * starts a block that asks "same as …?", or starts a new block.
 */
export function addSource(d: Draft, source: Source, now = new Date()): Added {
  const map = new Map([...entryMap(d), ...source.entries.map((e) => [e.id, e] as const)]);
  let exps = d.experiences.filter((e) => !isBlank(e));
  const id = nextId(d.experiences);
  const merged: Added["merged"] = [];
  const fresh: string[] = [];
  const ordered = [...source.entries].sort((a, b) => (a.start ?? "9999").localeCompare(b.start ?? "9999"));
  for (const entry of ordered) {
    const candidates = exps.map((e) => ({
      role: e.role,
      organization: e.organization,
      ...spanOf(e),
      blocked: !e.mergedFrom?.length || (e.sources ?? []).includes(source.id),
    }));
    const { decision, index } = bestMatch(entry, candidates, now);
    if (decision === "merge") {
      const target = exps[index];
      const entries = [...(target.mergedFrom ?? []), entry.id].map((x) => map.get(x)).filter((x): x is SourceEntry => !!x);
      exps = exps.map((e, i) => (i === index ? blockFrom(entries, target) : e));
      merged.push({ id: target.id, entry: entry.id });
      continue;
    }
    const block = blockFrom([entry], { ...emptyExperience(id()), enjoyment: 3 });
    if (decision === "ask") {
      const other = exps[index];
      block.asks = [
        ...(block.asks ?? []),
        { id: `same:${other.id}`, type: "same", question: `E același job ca ${[other.role, other.organization].filter(Boolean).join(" · ")}?`, other: other.id },
      ];
      block.state = block.state === "confirmed" ? "check" : block.state;
    }
    exps = [...exps, block];
    fresh.push(block.id);
  }
  return { draft: { ...d, sources: [...d.sources, source], experiences: exps.sort(byStart) }, merged, fresh };
}

/** "YYYY-MM" ends of a block, for comparing it with an entry. */
function spanOf(e: DraftExperience): { start: string | null; end: string | null; ongoing: boolean } {
  if (!e.startYear) return { start: null, end: null, ongoing: false };
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    start: `${e.startYear}-${pad(e.startMonth ?? 1)}`,
    end: e.ongoing ? null : `${e.endYear || e.startYear}-${pad(e.endMonth ?? 12)}`,
    ongoing: e.ongoing,
  };
}

/** Takes a source away: its blocks leave, merged blocks fall back to their other sources. */
export function removeSource(d: Draft, sourceId: string): Draft {
  const source = d.sources.find((s) => s.id === sourceId);
  if (!source) return d;
  const gone = new Set(source.entries.map((e) => e.id));
  const sources = d.sources.filter((s) => s.id !== sourceId);
  const map = entryMap({ sources });
  const experiences = d.experiences.flatMap((e) => {
    if (!e.mergedFrom?.length || !e.mergedFrom.some((x) => gone.has(x))) return [e];
    const left = e.mergedFrom.filter((x) => !gone.has(x)).map((x) => map.get(x)).filter((x): x is SourceEntry => !!x);
    return left.length ? [blockFrom(left, e)] : [];
  });
  return { ...d, sources, experiences: experiences.map((e) => ({ ...e, asks: e.asks?.filter((a) => a.type !== "same" || experiences.some((x) => x.id === a.other)) })) };
}

/** Undo of an automatic merge: the entry leaves the block and gets its own again. */
export function undoMerge(d: Draft, blockId: string, entryId: string): Draft {
  const map = entryMap(d);
  const block = d.experiences.find((e) => e.id === blockId);
  const entry = map.get(entryId);
  if (!block || !entry || !block.mergedFrom?.includes(entryId)) return d;
  const rest = block.mergedFrom.filter((x) => x !== entryId).map((x) => map.get(x)).filter((x): x is SourceEntry => !!x);
  const id = nextId(d.experiences)();
  const alone = blockFrom([entry], { ...emptyExperience(id), enjoyment: 3, answered: [`same:${blockId}`] });
  return {
    ...d,
    experiences: [...d.experiences.flatMap((e) => (e.id !== blockId ? [e] : rest.length ? [blockFrom(rest, e)] : [])), alone].sort(byStart),
  };
}

/** A yes or no to one of a block's questions. "Same as …? yes" merges the two blocks. */
export function answerAsk(d: Draft, blockId: string, askId: string, yes: boolean): Draft {
  const block = d.experiences.find((e) => e.id === blockId);
  const ask = block?.asks?.find((a) => a.id === askId);
  if (!block || !ask) return d;
  const answered = [...(block.answered ?? []), askId];
  if (ask.type === "same" && yes && ask.other) {
    const other = d.experiences.find((e) => e.id === ask.other);
    if (other) {
      const map = entryMap(d);
      const entries = [...(other.mergedFrom ?? []), ...(block.mergedFrom ?? [])].map((x) => map.get(x)).filter((x): x is SourceEntry => !!x);
      return { ...d, experiences: d.experiences.filter((e) => e.id !== blockId).map((e) => (e.id === other.id ? blockFrom(entries, e) : e)) };
    }
  }
  const patch = (yes ? ask.yes : ask.no) ?? {};
  const asks = block.asks!.filter((a) => a.id !== askId);
  const changed: DraftExperience = { ...block, ...editedBy(block, patch), asks, answered };
  const { role, organization, period } = changed.check ?? {};
  const unsure = [role, organization, period].some((f) => f && f.confidence < PROBABLY);
  if (changed.state === "check" && !asks.length && !unsure) changed.state = "confirmed";
  return { ...d, experiences: d.experiences.map((e) => (e.id === blockId ? changed : e)) };
}

/** The person confirms a block as it is: what's left to check is accepted. */
export function confirmBlock(d: Draft, blockId: string): Draft {
  return {
    ...d,
    experiences: d.experiences.map((e) => (e.id === blockId ? { ...e, state: "confirmed" as const, fromCv: false } : e)),
  };
}

/** Moves a block to another lane; it stays there whatever the keywords say. */
export const moveToLane = (d: Draft, blockId: string, lane: string): Draft => ({
  ...d,
  experiences: d.experiences.map((e) => (e.id === blockId ? { ...e, lane, laneLocked: true } : e)),
});

// ---------- the timeline's geometry ----------

/** A block's months [from, to] on the timeline; a year-only period spans its whole years. */
export function blockMonths(e: DraftExperience, now = new Date()): [number, number] | null {
  const s = spanOf(e);
  return monthsOf(s, now);
}

export interface Gap {
  key: string;
  from: number;
  to: number;
}

/** Spans over 6 months with no block on any lane, between the first block and today. */
export function gapsOf(exps: DraftExperience[], dismissed: string[] = [], now = new Date()): Gap[] {
  const spans = exps
    .filter((e) => e.kind !== "curs")
    .map((e) => blockMonths(e, now))
    .filter((x): x is [number, number] => !!x)
    .sort((a, b) => a[0] - b[0]);
  const gaps: Gap[] = [];
  let reach = spans[0]?.[1] ?? 0;
  for (const [from, to] of spans.slice(1)) {
    if (from - reach - 1 > 6) gaps.push({ key: `${reach + 1}|${from - 1}`, from: reach + 1, to: from - 1 });
    reach = Math.max(reach, to);
  }
  const today = now.getFullYear() * 12 + now.getMonth();
  if (spans.length && today - reach > 6) gaps.push({ key: `${reach + 1}|${today}`, from: reach + 1, to: today });
  return gaps.filter((g) => !dismissed.includes(g.key));
}

export const monthLabel = (m: number) => `${MONTHS[m % 12]} ${Math.floor(m / 12)}`;

export interface Stats {
  experiences: number;
  years: number;
  domains: number;
  merged: number;
}

/** The four tiles: blocks, years covered (overlaps counted once), lanes in use, blocks told by 2+ sources. */
export function statsOf(exps: DraftExperience[], now = new Date()): Stats {
  const covered = new Set<number>();
  for (const e of exps) {
    if (e.kind === "curs") continue;
    const m = blockMonths(e, now);
    if (m) for (let i = m[0]; i <= m[1]; i++) covered.add(i);
  }
  const work = exps.filter((e) => e.kind !== "curs" && (e.startYear || e.role));
  return {
    experiences: work.length,
    years: Math.round((covered.size / 12) * 10) / 10,
    domains: new Set(work.filter((e) => e.startYear).map((e) => e.lane ?? "")).size,
    merged: exps.filter((e) => (e.mergedFrom?.length ?? 0) > 1).length,
  };
}

/** Sub-rows inside a lane, so blocks that overlap in time never cover each other. */
export function packRows(exps: DraftExperience[], now = new Date()): Map<string, number> {
  const rows: number[] = [];
  const out = new Map<string, number>();
  const sorted = exps
    .map((e) => ({ e, m: blockMonths(e, now) }))
    .filter((x): x is { e: DraftExperience; m: [number, number] } => !!x.m)
    .sort((a, b) => a.m[0] - b.m[0] || b.m[1] - a.m[1]);
  for (const { e, m } of sorted) {
    let row = rows.findIndex((end) => end < m[0]);
    if (row < 0) row = rows.push(m[1]) - 1;
    else rows[row] = m[1];
    out.set(e.id, row);
  }
  return out;
}

// ---------- a CV as a source ----------

/** A fresh source id of a kind: "cv-1", "li-2", "txt-3". */
export function sourceId(d: Pick<Draft, "sources">, prefix: "cv" | "li" | "txt"): string {
  const n = Math.max(0, ...d.sources.map((s) => Number(s.id.split("-")[1]) || 0)) + 1;
  return `${prefix}-${n}`;
}

/**
 * Puts what was read from a CV on the timeline. Skills are only ever added,
 * languages only fill an empty list, and the CV text is kept for the analysis
 * when there is none yet: nothing the person typed is lost.
 */
export function addCv(
  d: Draft,
  data: CvImport,
  { label, fileName, pdf = null, now = new Date() }: { label: string; fileName?: string; pdf?: { name: string; base64: string } | null; now?: Date },
): Added {
  const kind = data.source === "linkedin" ? "linkedin" : "cv";
  const id = sourceId(d, kind === "linkedin" ? "li" : "cv");
  const source: Source = {
    id,
    kind,
    label,
    fileName,
    addedAt: now.getTime(),
    entries: data.entries.map((e, i) => ({ ...e, id: `${id}:${i}`, source: id })),
  };
  const added = addSource(d, source, now);
  const exps = added.draft.experiences;
  const blockOf = (i: number) => exps.find((e) => e.mergedFrom?.includes(`${id}:${i}`))?.id;
  // Gaps show on the timeline itself; the other questions point at blocks.
  const issues: DraftIssue[] = data.issues.flatMap((issue): DraftIssue[] => {
    if (issue.type === "overlap") {
      const [a, b] = [blockOf(issue.a), blockOf(issue.b)];
      return a && b && a !== b ? [{ type: "overlap", a, b }] : [];
    }
    if (issue.type === "no-summary") {
      const x = blockOf(issue.entry);
      return x ? [{ type: "no-summary", id: x }] : [];
    }
    return [];
  });
  const have = new Set(d.skills.map((s) => s.name.trim().toLowerCase()));
  const skills = data.skills.filter((s) => !have.has(s.name.trim().toLowerCase())).map((s) => ({ name: s.name, years: s.years, selfRating: 3 }));
  return {
    ...added,
    draft: {
      ...added.draft,
      about: { ...d.about, languages: d.about.languages.length ? d.about.languages : parseLanguages(data.languages) },
      skills: [...d.skills, ...skills],
      cv: pdf && !d.cv.pdfBase64 ? { ...d.cv, pdfName: pdf.name, pdfBase64: pdf.base64 } : { ...d.cv, text: d.cv.text.trim() || data.text },
      cvIssues: [...d.cvIssues.filter((i) => i.type !== "gap"), ...issues],
      cvSource: data.source,
    },
  };
}

/** The whole CV in one call: "replace" starts the timeline over, "add" keeps what's there. */
export function applyCvImport(d: Draft, data: CvImport, mode: "replace" | "add", pdf: { name: string; base64: string } | null, now = new Date()): Draft {
  const base = mode === "replace" ? { ...d, sources: [], experiences: [], cvIssues: [] } : d;
  return addCv(base, data, { label: pdf?.name ?? "CV", pdf, now }).draft;
}
