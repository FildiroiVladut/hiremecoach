import { halfYears, yearsIn } from "@/lib/cv/years";
import { PROBABLY, settled } from "./questions";
import { cleanSkills } from "@/lib/skills/valid";
import { metricOf, strongestFact, type Fact } from "@/lib/cv/facts";
import { factPhrases } from "@/lib/tailor/factPhrase";
import { handoversOf, monthSpans, onlySharedYear, sharedShare, type Period } from "@/lib/dates/handover";
import { bestMatch, combine, monthsOf, normOrg, orgScore, overlap, titleScore } from "@/lib/cv/merge";
import { GROUP_TITLE, groupedRoles } from "@/lib/cv/rules/group";
import { fold } from "@/lib/cv/rules/text";
import type { Field } from "@/lib/cv/rules";
import PLACES from "@/lib/cv/rules/dictionaries/places.json";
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
  return { ...patch, edited, check, ...("result" in patch ? { metricProposed: false } : {}) };
}

const shown = (value: string, sure: number, options: string[]) =>
  sure >= UNSURE ? field(value, sure, options) : field("", sure, [...new Set([value, ...options].filter(Boolean))].slice(0, 4));

/** A suggested period that only repeats what the sources already say ("2019 – 2020" again) is no question. */
function samePeriod(g: { start: string; end: string | null }, c: ReturnType<typeof combine>) {
  const at = (p: string | null) => (p === null ? null : c.yearOnly ? p.slice(0, 4) : p);
  return g.start === at(c.start) && g.end === (c.ongoing ? null : at(c.end));
}

/** The yes/no questions an entry raises. */
function asksFor(c: ReturnType<typeof combine>, edited: EditedField[]): Ask[] {
  const asks: Ask[] = [];
  if (c.guess && !edited.includes("period") && !samePeriod(c.guess, c)) {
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

/**
 * The block's result: the sources' own, else a metric proposed from the
 * strongest fact ("15 persoane"), which stays proposed until the person taps
 * ✓ or edits it. An accepted proposal stays accepted when the block rebuilds.
 */
function metricFor(c: ReturnType<typeof combine>, prev: DraftExperience, kept: boolean): Pick<DraftExperience, "result" | "metricProposed"> {
  if (kept) return { result: prev.result, metricProposed: prev.metricProposed };
  // A short result is the person's number ("~400 de oferte pe lună"). A CV sentence is not: it stays in the description (see blockFrom).
  if (c.result && !isSentence(c.result)) return { result: c.result, metricProposed: undefined };
  const result = numberPhrase(c.facts ?? []);
  if (!result) return { result: "", metricProposed: undefined };
  return { result, metricProposed: !(prev.result === result && prev.metricProposed === false) };
}

/** A whole CV bullet, not a number: six words or more. */
const isSentence = (s: string) => s.trim().split(/\s+/).length >= 6;

/** "o brigadă de 15 oameni · 100+ porții pe zi": the facts in Romanian, never the sentence they came from (B4). */
export function numberPhrase(facts: readonly Fact[]): string {
  const ro = factPhrases(facts, "ro", 2);
  if (ro.length) return ro.join(" · ");
  const best = strongestFact([...facts]);
  return best && best.kind !== "people" && best.kind !== "count" && best.kind !== "volume" ? metricOf(best) : "";
}

/** The description, with a CV result sentence kept in it (once) when the "Un număr" field takes only its number. */
const withResult = (description: string, result: string) =>
  !result || !isSentence(result) || fold(description).includes(fold(result).slice(0, 40)) ? description : [description.trim(), result.trim()].filter(Boolean).join("\n");

/** One block from its entries; `prev` keeps the id, the person's edits and answers. */
export function blockFrom(entries: SourceEntry[], prev: DraftExperience): DraftExperience {
  const c = combine(entries);
  const edited = prev.edited ?? [];
  const keep = (f: EditedField) => edited.includes(f);
  const role = shown(c.role, c.roleSure, c.roleOptions);
  const org = shown(c.organization, c.orgSure, c.orgOptions);
  const period = periodPatch(c.start && c.yearOnly ? c.start.slice(0, 4) : c.start, c.end && c.yearOnly ? c.end.slice(0, 4) : c.end, c.ongoing);
  const answered = prev.answered ?? [];
  const asks = [...asksFor(c, edited), ...(prev.asks ?? []).filter((a) => a.type === "same" || a.type === "conflict")].filter((a) => !answered.includes(a.id));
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
    // An unsure title is proposed (its best reading), flagged in `check` for the person to confirm: never a blank that blocks the step.
    role: keep("role") ? prev.role : role.value || role.candidates[0] || "",
    organization: keep("organization") ? prev.organization : org.value,
    location: keep("location") ? prev.location : c.location,
    sector: c.sector || prev.sector,
    ...(keep("period") ? {} : period),
    description: keep("description") ? prev.description : withResult(c.description, c.result),
    ...metricFor(c, prev, keep("description")),
    facts: c.facts,
    recognitions: c.recognitions,
    container: c.container,
    ...(c.secondedFrom ? { secondedFrom: c.secondedFrom } : {}),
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
export function addSource(input: Draft, source: Source, now = new Date()): Added {
  // What was in the profile before sources existed takes part like any source.
  const d = adoptSaved(input);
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
    if (decision === "conflict") {
      // One job, two periods: no second block, a question on the first.
      const target = exps[index];
      const ask: Ask = {
        id: `conflict:${entry.id}`,
        type: "conflict",
        question: `${shortOrg(target.organization) || target.role}: ce perioadă e corectă?`,
        entry: entry.id,
        periods: [periodLabel(target), entryPeriod(entry)],
      };
      exps = exps.map((e, i) => (i === index ? { ...e, asks: [...(e.asks ?? []), ask], state: e.state === "confirmed" ? "check" : e.state } : e));
      continue;
    }
    const block = blockFrom([entry], emptyExperience(id()));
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
  const kept = pruneContainers(exps, now);
  return {
    draft: { ...d, sources: [...d.sources, source], experiences: kept.sort(byStart) },
    merged: merged.filter((m) => kept.some((e) => e.id === m.id)),
    fresh: fresh.filter((f) => kept.some((e) => e.id === f)),
  };
}

const shortOrg = (o: string) => o.split(/\s*,\s*|\s+·\s+/)[0]?.trim() ?? "";

/** An entry's period as shown: "2022 – 2024". */
function entryPeriod(e: SourceEntry): string {
  return periodLabel({ ...(periodPatch(e.yearOnly ? (e.start?.slice(0, 4) ?? null) : e.start, e.yearOnly ? (e.end?.slice(0, 4) ?? null) : e.end, e.ongoing) as DraftExperience) });
}

/**
 * Containers ("Earlier career", "Fine-dining placements, Italy") leave once
 * other blocks hold their jobs: a stage container when another stage shares
 * its time, a career container when every role it lists (or, listing none,
 * some other job in its years) is on the timeline.
 */
export function pruneContainers(exps: DraftExperience[], now = new Date()): DraftExperience[] {
  const real = exps.filter((e) => !e.container);
  return exps.filter((c) => {
    if (!c.container) return true;
    const span = spanOf(c);
    const meets = (e: DraftExperience) => overlap(span, spanOf(e), now) > 0;
    if (c.kind === "stagiu") return !real.some((e) => e.kind === "stagiu" && meets(e));
    const listed = groupedRoles(c.description, 1);
    if (listed?.length) return !listed.every((r) => real.some((e) => orgScore(e.organization, r.organization || r.role) >= 0.88 || titleScore(e.role, r.role) >= 0.95 && meets(e)));
    return !real.some((e) => e.kind !== "curs" && meets(e) && !(e.sources ?? []).every((x) => (c.sources ?? []).includes(x)));
  });
}

/** The person's pick between two periods of one job, or "both": two stints, two blocks. */
export function resolveConflict(d: Draft, blockId: string, askId: string, choice: "a" | "b" | "both"): Draft {
  const block = d.experiences.find((e) => e.id === blockId);
  const ask = block?.asks?.find((a) => a.id === askId);
  const map = entryMap(d);
  const entry = ask?.entry ? map.get(ask.entry) : undefined;
  if (!block || !ask || !entry) return d;
  const answered = [...(block.answered ?? []), askId];
  const asks = (block.asks ?? []).filter((a) => a.id !== askId);
  if (choice === "both") {
    const alone = blockFrom([entry], emptyExperience(nextId(d.experiences)()));
    const rest = { ...block, asks, answered };
    rest.state = settle(rest);
    return { ...d, experiences: [...d.experiences.map((e) => (e.id === blockId ? rest : e)), alone].sort(byStart) };
  }
  const entries = [...(block.mergedFrom ?? []), entry.id].map((x) => map.get(x)).filter((x): x is SourceEntry => !!x);
  const period =
    choice === "a"
      ? { startYear: block.startYear, startMonth: block.startMonth, endYear: block.endYear, endMonth: block.endMonth, ongoing: block.ongoing }
      : periodPatch(entry.yearOnly ? (entry.start?.slice(0, 4) ?? null) : entry.start, entry.yearOnly ? (entry.end?.slice(0, 4) ?? null) : entry.end, entry.ongoing);
  const base: DraftExperience = { ...block, ...period, asks, answered, edited: [...new Set([...(block.edited ?? []), "period" as const])] };
  const next = blockFrom(entries, base);
  next.state = settle(next);
  return { ...d, experiences: d.experiences.map((e) => (e.id === blockId ? next : e)).sort(byStart) };
}

/** check (or an answered new block) → confirmed once nothing is open (B6). */
const settle = settled;

// ---------- the profile saved before sources ----------

const PLACEMENTS = /placements|stag(?:e|ii)\b|internships/i;
const placeSet = new Set([...PLACES.cities, ...PLACES.countries].map((x) => fold(x)));

/** "Barko, Râmnicu Vâlcea" → ["Barko", "Râmnicu Vâlcea"], when the tail is a known place. */
function orgAndPlace(org: string): [string, string] {
  const parts = org.split(/\s*,\s*/);
  let i = parts.length;
  while (i > 1 && placeSet.has(fold(parts[i - 1]))) i--;
  return i < parts.length ? [parts.slice(0, i).join(", "), parts.slice(i).join(", ")] : [org, ""];
}

/**
 * Experiences saved before the timeline (typed, or from an older CV import)
 * become a "Profil salvat" source, so they merge with every CV like any other
 * source. What the person typed stays theirs; an old grouped entry
 * ("Chef de Partie · Cook" at "Kaiamo · Koketerie") becomes its jobs.
 */
export function adoptSaved(input: Draft): Draft {
  // Skills saved by older readers may hold sidebar fragments ("Bucharest", "000+ guests"): they go.
  const d = { ...input, skills: cleanSkills(input.skills ?? []) };
  const legacy = d.experiences.filter((e) => !e.mergedFrom?.length && !isBlank(e));
  if (!legacy.length) return { ...d, experiences: d.experiences.filter((e) => !isBlank(e) || e.mergedFrom?.length) };
  const sid = sourceId(d, "saved");
  const entries: SourceEntry[] = [];
  const id = nextId(d.experiences);
  const blocks: DraftExperience[] = [];
  for (const e of legacy) {
    // A year-only period stays year-only: no January or December made up for it.
    const start = e.startYear ? (e.startMonth ? `${e.startYear}-${String(e.startMonth).padStart(2, "0")}` : e.startYear) : null;
    const endY = e.ongoing ? "" : e.endYear || e.startYear;
    const end = endY ? (e.endMonth ? `${endY}-${String(e.endMonth).padStart(2, "0")}` : endY) : null;
    const typed = !e.fromCv;
    const sure = (f?: Field) => (typed ? 0.9 : (f?.confidence ?? 0.8));
    const base = (role: string, org: string, extra: Partial<SourceEntry> = {}): SourceEntry => {
      const [organization, location] = orgAndPlace(org);
      return {
        id: `${sid}:${entries.length}`,
        source: sid,
        kind: e.kind,
        kindSure: 0.9,
        role,
        roleSure: role ? sure(e.check?.role) : 0,
        roleOptions: e.check?.role?.candidates ?? [],
        organization,
        orgSure: organization ? sure(e.check?.organization) : 0,
        orgOptions: e.check?.organization?.candidates ?? [],
        location: e.location || location,
        sector: e.sector ?? "",
        start,
        end: e.ongoing ? null : end,
        ongoing: e.ongoing,
        yearOnly: !e.startMonth && !e.endMonth,
        periodSure: start ? (typed ? 0.9 : Math.min(0.7, e.check?.period?.confidence ?? 0.7)) : 0,
        description: e.description,
        result: e.result,
        recognitions: e.recognitions ?? [],
        ...extra,
      };
    };
    const roles = e.role.split(/\s+·\s+/);
    const orgs = e.organization.split(/\s+·\s+/);
    if (roles.length > 1 && roles.length === orgs.length) {
      // An old grouped entry: its jobs, sharing its years until a CV says better.
      roles.forEach((r, i) => {
        const x = base(r.trim(), orgs[i].trim(), { periodSure: 0.5, description: "" });
        entries.push(x);
        blocks.push(blockFrom([x], { ...emptyExperience(i === 0 ? e.id : id()), enjoyment: e.enjoyment }));
      });
      continue;
    }
    const container = GROUP_TITLE.test(e.role.trim()) || PLACEMENTS.test(`${e.role} ${e.organization}`);
    const x = base(e.role, e.organization, container ? { container: true, kind: PLACEMENTS.test(`${e.role} ${e.organization}`) ? "stagiu" : e.kind } : {});
    entries.push(x);
    // Fields the person typed (or corrected after an import: they left its check) stay theirs.
    const edited: EditedField[] = typed ? ["role", "organization", "period", "description"] : (["role", "organization", "period", "description"] as const).filter((f) => e.check && !e.check[f]);
    blocks.push(blockFrom([x], { ...e, organization: x.organization, location: x.location, edited, state: undefined, check: undefined }));
  }
  const source: Source = { id: sid, kind: "saved", label: "Profil salvat", addedAt: 0, entries };
  // An old profile may tell a job twice (two imports, or a grouped card next to its jobs): those become one block.
  const map = new Map(entries.map((x) => [x.id, x] as const));
  const merged: DraftExperience[] = [];
  for (const b of blocks) {
    const { decision, index } = bestMatch({ role: b.role, organization: b.organization, ...spanOf(b) }, merged.map((m) => ({ role: m.role, organization: m.organization, ...spanOf(m) })));
    if (decision !== "merge") {
      merged.push(b);
      continue;
    }
    const target = merged[index];
    const all = [...(target.mergedFrom ?? []), ...(b.mergedFrom ?? [])].map((x) => map.get(x)).filter((x): x is SourceEntry => !!x);
    merged[index] = blockFrom(all, { ...target, edited: [...new Set([...(target.edited ?? []), ...(b.edited ?? [])])] });
  }
  const others = d.experiences.filter((e) => e.mergedFrom?.length);
  return { ...d, sources: [source, ...d.sources], experiences: pruneContainers([...others, ...merged]).sort(byStart) };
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
  const live = (a: Ask) => (a.type === "same" ? experiences.some((x) => x.id === a.other) : a.type === "conflict" ? !gone.has(a.entry ?? "") : true);
  return { ...d, sources, experiences: experiences.map((e) => ({ ...e, asks: e.asks?.filter(live) })) };
}

/** Undo of an automatic merge: the entry leaves the block and gets its own again. */
export function undoMerge(d: Draft, blockId: string, entryId: string): Draft {
  const map = entryMap(d);
  const block = d.experiences.find((e) => e.id === blockId);
  const entry = map.get(entryId);
  if (!block || !entry || !block.mergedFrom?.includes(entryId)) return d;
  const rest = block.mergedFrom.filter((x) => x !== entryId).map((x) => map.get(x)).filter((x): x is SourceEntry => !!x);
  const id = nextId(d.experiences)();
  const alone = blockFrom([entry], { ...emptyExperience(id), answered: [`same:${blockId}`] });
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
  changed.state = settle(changed);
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
const periodOfBlock = (e: DraftExperience): Period | null => {
  const y = Number(e.startYear);
  if (!y) return null;
  return { startYear: y, startMonth: e.startMonth, endYear: e.ongoing ? null : Number(e.endYear) || y, endMonth: e.ongoing ? null : e.endMonth, handoverMonth: e.handoverMonth };
};

/**
 * The months each block covers, year-only handovers split (see dates/handover):
 * "2023 – 2025 · 2025 – prezent" sits on one row and counts 2025 once.
 * Courses never hand over to jobs.
 */
export function spansOf(exps: DraftExperience[], now = new Date()): Map<string, [number, number]> {
  const work = exps.filter((e) => e.kind !== "curs");
  const out = new Map<string, [number, number]>();
  monthSpans(work.map(periodOfBlock), now).forEach((s, i) => s && out.set(work[i].id, s));
  for (const e of exps) if (e.kind === "curs") {
    const m = blockMonths(e, now);
    if (m) out.set(e.id, m);
  }
  return out;
}

/**
 * Asked as parallel: half of the shorter block shared, or, where both dates
 * that meet are month-precise, 2+ shared months (one shared month is a handover).
 */
function realOverlap(a: DraftExperience, b: DraftExperience, x: [number, number] | null, y: [number, number] | null): boolean {
  if (!x || !y) return false;
  if (sharedShare(x, y) >= 0.5) return true;
  const [first, next] = x[0] <= y[0] ? [a, b] : [b, a];
  const precise = !!next.startMonth && (!!first.endMonth || first.ongoing);
  return precise && Math.min(x[1], y[1]) - Math.max(x[0], y[0]) + 1 >= 2;
}

/** The handover out of this block, if its end year is the next block's start year: for the "exact month?" chip. */
export function handoverFrom(exps: DraftExperience[], id: string): { next: DraftExperience; year: number; month: number; confirmed: boolean } | null {
  const work = exps.filter((e) => e.kind !== "curs");
  const h = handoversOf(work.map(periodOfBlock)).find((x) => work[x.first].id === id);
  return h ? { next: work[h.next], year: h.year, month: h.month, confirmed: h.confirmed } : null;
}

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
  const all = spansOf(exps, now);
  const spans = exps
    .filter((e) => e.kind !== "curs")
    .map((e) => all.get(e.id))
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

/** The four tiles: blocks, years of paid work (counted the one way every screen counts), lanes in use, blocks told by 2+ sources. */
export function statsOf(exps: DraftExperience[], now = new Date()): Stats {
  const work = exps.filter((e) => e.kind !== "curs" && (e.startYear || e.role));
  const periods = work.flatMap((e) => {
    const p = periodOfBlock(e);
    return p ? [{ ...p, kind: e.kind, role: e.role, organization: e.organization }] : [];
  });
  return {
    experiences: work.length,
    years: halfYears(yearsIn(periods, "career", [], now)),
    domains: new Set(work.filter((e) => e.startYear).map((e) => e.lane ?? "")).size,
    merged: exps.filter((e) => (e.mergedFrom?.length ?? 0) > 1).length,
  };
}

/** Sub-rows inside a lane, so blocks that overlap in time never cover each other. */
export function packRows(exps: DraftExperience[], now = new Date(), spans = spansOf(exps, now)): Map<string, number> {
  const rows: number[] = [];
  const out = new Map<string, number>();
  const sorted = exps
    .map((e) => ({ e, m: spans.get(e.id) ?? null }))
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
export function sourceId(d: Pick<Draft, "sources">, prefix: "cv" | "li" | "txt" | "saved"): string {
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
  {
    label,
    fileName,
    pdf = null,
    fileId,
    now = new Date(),
  }: { label: string; fileName?: string; pdf?: { name: string; base64: string } | null; fileId?: string | null; now?: Date },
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
  // Gaps and overlaps show on the timeline itself (hatches, sub-rows); only "nothing about what you did" is asked.
  const issues: DraftIssue[] = data.issues.flatMap((issue): DraftIssue[] => {
    if (issue.type === "no-summary") {
      const x = blockOf(issue.entry);
      return x ? [{ type: "no-summary", id: x }] : [];
    }
    return [];
  });
  const have = new Set(d.skills.map((s) => s.name.trim().toLowerCase()));
  const skills = data.skills.filter((s) => !have.has(s.name.trim().toLowerCase())).map((s) => ({ name: s.name, years: s.years, selfRating: null }));
  return {
    ...added,
    draft: {
      ...added.draft,
      about: { ...d.about, languages: d.about.languages.length ? d.about.languages : parseLanguages(data.languages) },
      skills: [...d.skills, ...skills],
      cv: {
        // The text always, the PDF too when there is one (U8): "CV vs realitate" compares the text, never an empty one.
        ...d.cv,
        text: d.cv.text.trim() || data.text,
        ...(pdf && !d.cv.pdfBase64 ? { pdfName: pdf.name, pdfBase64: pdf.base64 } : {}),
        ...(fileId && !d.cv.fileId ? { fileId } : {}),
        // What the CV says about the person as a whole fills an empty slot only (U7): headline, profile paragraph, skills section.
        ...(!d.cv.headline && data.headline ? { headline: data.headline } : {}),
        ...(!d.cv.summary && data.summary ? { summary: data.summary } : {}),
        ...(data.declared?.length ? { declared: mergeDeclared(d.cv.declared ?? [], data.declared) } : {}),
      },
      cvIssues: [...d.cvIssues.filter((i) => i.type === "no-summary"), ...issues],
      cvSource: data.source,
    },
  };
}

/** Skills section items of several CVs, once each by name. */
function mergeDeclared(a: NonNullable<Draft["cv"]["declared"]>, b: NonNullable<Draft["cv"]["declared"]>) {
  const seen = new Set(a.map((x) => x.name.toLowerCase()));
  return [...a, ...b.filter((x) => !seen.has(x.name.toLowerCase()))].slice(0, 40);
}

/** The whole CV in one call: "replace" starts the timeline over, "add" keeps what's there. */
export function applyCvImport(d: Draft, data: CvImport, mode: "replace" | "add", pdf: { name: string; base64: string } | null, now = new Date()): Draft {
  const base = mode === "replace" ? { ...d, sources: [], experiences: [], cvIssues: [] } : d;
  return addCv(base, data, { label: pdf?.name ?? "CV", pdf, now }).draft;
}

/** Blocks that still tell the same job twice (same company, shared time): should be none. */
export function duplicates(exps: DraftExperience[], now = new Date()): string[] {
  const out: string[] = [];
  exps.forEach((a, i) =>
    exps.slice(i + 1).forEach((b) => {
      const same = normOrg(a.organization) && normOrg(a.organization) === normOrg(b.organization);
      if (same && overlap(spanOf(a), spanOf(b), now) > 0) out.push(`${a.organization} ×2`);
    }),
  );
  return out;
}

/**
 * Blocks sharing at least half of the shorter one's months with this one, that
 * the person hasn't already called parallel. Courses run alongside work by
 * nature and are never asked about.
 */
export function overlapsFor(d: Draft, id: string, now = new Date()): DraftExperience[] {
  const a = d.experiences.find((e) => e.id === id);
  if (!a || !a.startYear || a.kind === "curs") return [];
  const spans = spansOf(d.experiences, now);
  return d.experiences.filter(
    (b) =>
      b.id !== a.id &&
      b.startYear &&
      b.kind !== "curs" &&
      !a.parallelWith?.includes(b.id) &&
      !b.parallelWith?.includes(a.id) &&
      !secondedPair(a, b) &&
      !onlySharedYear(periodOfBlock(a)!, periodOfBlock(b)!, now) &&
      realOverlap(a, b, spans.get(a.id) ?? null, spans.get(b.id) ?? null),
  );
}


/** A secondment and the firm that sent the person run in parallel by nature: never asked. */
export function secondedPair(a: Pick<DraftExperience, "organization" | "secondedFrom">, b: Pick<DraftExperience, "organization" | "secondedFrom">): boolean {
  const from = (x: typeof a, y: typeof a) => {
    const s = normOrg(x.secondedFrom ?? "");
    const o = normOrg(y.organization);
    return !!s && !!o && (o.includes(s) || s.includes(o));
  };
  return from(a, b) || from(b, a);
}

/** "Yes, in parallel": stored on both blocks, so neither asks again. */
export function markParallel(d: Draft, a: string, b: string): Draft {
  const add = (e: DraftExperience, other: string) => ({ ...e, parallelWith: [...new Set([...(e.parallelWith ?? []), other])] });
  return { ...d, experiences: d.experiences.map((e) => (e.id === a ? add(e, b) : e.id === b ? add(e, a) : e)) };
}

/** A fresh block for the Deck: a gap's months, or nothing yet. Returns the draft and the new id. */
export function newBlock(d: Draft, preset: Partial<DraftExperience> = {}): [Draft, string] {
  const id = nextId(d.experiences)();
  const e = { ...emptyExperience(id), state: "new" as const, ...preset };
  return [{ ...d, experiences: [...d.experiences, { ...e, lane: e.lane ?? laneFor(e) }] }, id];
}

/** "Mon YYYY" month numbers of a gap as draft fields. */
export function gapPeriod(g: Gap): Partial<DraftExperience> {
  const ym = (n: number) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
  return periodPatch(ym(g.from), ym(g.to));
}
