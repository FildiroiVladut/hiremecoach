import { fold, sentences } from "@/lib/cv/rules/text";
import type { OccupationGuess, ProvenSkill, SkillSource } from "./title";
import { escoIndex, idfOf, neighbours, stems } from "./index";

/**
 * Skills from ESCO, only with a quote from the CV (round 5, E4). Server only.
 * A skill is proven by an experience when one of its labels covers two thirds
 * of a line's words (one rare word for a one-word label); declared when only
 * the skills section names it; "din studii" when only a course does. Nothing
 * is proven without the line that proves it.
 */

export type { ProvenSkill, SkillSource } from "./title";

export interface SkillInput {
  experiences: {
    id: string;
    kind: string;
    role: string;
    organization: string;
    description?: string;
    result?: string;
    startYear?: number | string | null;
    endYear?: number | string | null;
    ongoing?: boolean;
  }[];
  declared?: { name: string; quote: string }[];
}

/** Quote a line: at most 120 characters, cut at a word, with "…". */
export function quoteOf(line: string, max = 120): string {
  const t = line.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** Labels to try per skill: the Romanian preferred one and every alternative (short ones like "legal research" are what CVs say). */
const LABELS_PER_SKILL = 40;

interface Candidate {
  id: string;
  ro: string;
  sets: Set<string>[];
}

const RARE = 0.7;

function candidateOf(id: string, cache: Map<string, Candidate | null>): Candidate | null {
  if (cache.has(id)) return cache.get(id)!;
  const s = escoIndex().esco.skills.get(id);
  if (!s) {
    cache.set(id, null);
    return null;
  }
  const labels = [...new Set([s.ro ? s.ro.toLowerCase() : "", ...s.labels.slice(0, LABELS_PER_SKILL)].filter(Boolean))];
  const sets = labels
    .map((l) => new Set(stems(l)))
    .filter((t) => t.size > 0 && (t.size > 1 || idfOf([...t][0]).percentile >= RARE));
  const c = sets.length ? { id, ro: capitalize(s.ro ?? s.labels[0]), sets } : null;
  cache.set(id, c);
  return c;
}

const foldLabel = (s: string) => fold(s).replace(/\s+/g, " ").trim();

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Half of a label's words (at least 2 of 3+, 1 of 1–2), one of them rare. */
function loosely(t: Set<string>, line: Set<string>): boolean {
  const hit = [...t].filter((s) => line.has(s));
  return hit.length >= Math.max(1, Math.ceil(0.5 * t.size)) && hit.some((s) => idfOf(s).percentile >= RARE);
}

/** |T ∩ L| ≥ max(1, ⌈0.67·|T|⌉) for one of the skill's labels. */
function covers(c: Candidate, line: Set<string>): boolean {
  for (const t of c.sets) {
    let n = 0;
    for (const s of t) if (line.has(s)) n++;
    if (n >= Math.max(1, Math.ceil(0.67 * t.size))) return true;
  }
  return false;
}

const yearsOf = (e: SkillInput["experiences"][number], now: number) => {
  const start = Number(e.startYear) || 0;
  const end = e.ongoing ? now : Number(e.endYear) || start;
  return start ? Math.max(0.5, end - start + (end === start ? 0.5 : 0)) : 0;
};

/** The same skill said twice ("negociere" / "negociere contracte"): two thirds of the smaller word set shared. */
function sameRoot(a: string, b: string): boolean {
  const x = new Set(stems(a));
  const y = new Set(stems(b));
  if (!x.size || !y.size) return false;
  let n = 0;
  for (const s of x) if (y.has(s)) n++;
  return n >= Math.max(1, Math.ceil((2 / 3) * Math.min(x.size, y.size))) && n >= Math.min(x.size, y.size) * 0.67;
}

export function skillsFromCv(input: SkillInput, occupations: Record<string, OccupationGuess>, now = new Date().getFullYear()): ProvenSkill[] {
  const ix = escoIndex();
  const cache = new Map<string, Candidate | null>();

  // 1. Candidates: the skills of each role's occupation, its two alternatives and its nearest ESCO neighbours
  //    (so a wild card's bridge can be proven by the same lines, P0).
  const ids = new Set<string>();
  const occIds = new Set<string>();
  for (const g of Object.values(occupations)) {
    for (const occId of [g.id, ...g.alternatives.map((a) => a.id)]) occIds.add(occId);
    if (!g.trainee || g.confidence >= 0.75) for (const n of neighbours(g.id, 8)) if (n.jaccard >= 0.08) occIds.add(n.occ.id);
  }
  for (const occId of occIds) {
    const o = ix.byId.get(occId);
    if (o) for (const s of [...o.essential, ...o.optional]) ids.add(s);
  }
  const candidates = [...ids].map((id) => candidateOf(id, cache)).filter((c): c is Candidate => !!c);

  // 2. Lines of each experience (role, sentences of the description, result), with their stems.
  const work = input.experiences.filter((e) => e.kind !== "curs");
  const studies = input.experiences.filter((e) => e.kind === "curs");
  const linesOf = (e: SkillInput["experiences"][number]) =>
    [e.role, ...sentences(e.description ?? "", { clauses: true }), ...(e.result ? [e.result] : [])]
      .map((text) => text.trim())
      .filter((text) => text.length >= 3)
      .map((text) => ({ text, set: new Set(stems(text)) }));

  const found = new Map<string, ProvenSkill & { years: number }>();
  const prove = (c: Candidate, source: SkillSource, quote: string, exp?: { id: string; years: number }) => {
    const prev = found.get(c.id);
    if (!prev) {
      found.set(c.id, { id: c.id, name: c.ro, level: 2, source, quote: quoteOf(quote), experiences: exp ? [exp.id] : [], years: exp?.years ?? 0 });
      return;
    }
    if (exp && !prev.experiences.includes(exp.id)) {
      prev.experiences.push(exp.id);
      prev.years += exp.years;
    }
    // Proof from work wins over a declaration or a course, and keeps its quote.
    if (source === "cv" && prev.source !== "cv") Object.assign(prev, { source, quote: quoteOf(quote) });
  };

  for (const e of work) {
    const exp = { id: e.id, years: yearsOf(e, now) };
    const lines = linesOf(e);
    for (const line of lines) for (const c of candidates) if (covers(c, line.set)) prove(c, "cv", line.text, exp);
    // The role's own occupation: its essential skills are read a little more loosely in its own lines
    // (half of a label's words, one of them rare): "Reprezentare în fața instanțelor" shows "reprezintă clienții în instanță".
    const own = occupations[e.id] && ix.byId.get(occupations[e.id].id);
    if (!own) continue;
    for (const id of own.essential) {
      const c = candidateOf(id, cache);
      if (!c || found.get(id)?.experiences.includes(e.id)) continue;
      const line = lines.find((l) => c.sets.some((t) => loosely(t, l.set)));
      if (line) prove(c, "cv", line.text, exp);
    }
  }
  for (const e of studies) for (const line of linesOf(e)) for (const c of candidates) if (covers(c, line.set)) prove(c, "studies", line.text);

  // 3. The skills section: an ESCO skill when one of its labels matches the item, else the CV's own words.
  //    Either way the work lines are read for it too: "AutoCAD" declared and used on a site is proven.
  for (const d of input.declared ?? []) {
    const item = new Set(stems(d.name));
    if (!item.size) continue;
    const exact = ix.esco.skillByLabel.get(foldLabel(d.name));
    const c =
      (exact && candidateOf(exact.id, cache)) ||
      candidates.find((x) => x.sets.some((t) => t.size === item.size && [...t].every((s) => item.has(s)))) ||
      ({ id: `cv:${foldLabel(d.name)}`, ro: d.name.trim(), sets: [item] } satisfies Candidate);
    // One common word ("support" of "M&A support") proves nothing; a name ESCO never uses ("AutoCAD") or a rare word does.
    const single = item.size === 1 ? idfOf([...item][0]) : null;
    const readable = !single || single.idf === 0 || single.percentile >= RARE;
    for (const e of readable ? work : []) {
      const line = linesOf(e).find((l) => covers(c, l.set));
      if (line) prove(c, "cv", line.text, { id: e.id, years: yearsOf(e, now) });
    }
    if (!found.has(c.id)) prove(c, "declared", d.quote);
  }

  // 4. Levels: proven in two roles or over three years → 4, once → 3; declared or from studies → 2. Never 5 from rules.
  const all = [...found.values()].map(({ years, ...s }) => ({
    ...s,
    level: (s.source !== "cv" ? 2 : s.experiences.length >= 2 || years >= 3 ? 4 : 3) as ProvenSkill["level"],
  }));

  // 5. Near-duplicates: keep the highest level (proof first).
  all.sort((a, b) => b.level - a.level || a.name.length - b.name.length);
  const out: ProvenSkill[] = [];
  for (const s of all) if (!out.some((o) => sameRoot(o.name, s.name))) out.push(s);
  return out;
}
