import { loadEsco, type Esco, type EscoOccupation } from "@/lib/jobs/esco";
import { FIELDS, fieldOfIsco, type FieldId } from "@/data/esco/fields";
import { fold } from "@/lib/cv/rules/text";

/**
 * The ESCO occupation index (round 5, E1). Server only: it reads the ESCO
 * JSON (several MB); import it from server actions, route handlers and server
 * components, never from a "use client" file. Built lazily on first use and
 * kept in the module.
 */

// ---------- stems ----------

const STOP = new Set(
  (
    "a ai al ale am and ani are as at au by ca cu cum de del din dintre du e el ea ei este et for from i if in into is it la le lui mai my no nu o of on or ori pe per pt sa se si sub sunt the their this to un una unei unor unui va was we which who with your " +
    "pentru prin catre fara despre dupa intre peste etc ce cea cel cei cele care acest aceasta acestor"
  ).split(" "),
);

/** Folded word → its stem: stopwords and words under 3 letters drop, the rest cut to 6 characters ("interpret" ≠ "international"). */
export function stem(word: string): string | null {
  const w = fold(word).replace(/[^\p{L}\d]/gu, "");
  if (w.length < 3 || STOP.has(w)) return null;
  return w.length > 6 ? w.slice(0, 6) : w;
}

export const stems = (text: string): string[] => foldedStems(fold(text));

/** Stems of text that is already folded (ESCO labels are): no second pass over every character. */
const memo = new Map<string, string | null>();
function foldedStems(text: string): string[] {
  const out: string[] = [];
  for (const w of text.split(/[^a-z\d\p{L}]+/u)) {
    if (w.length < 3) continue;
    let st = memo.get(w);
    if (st === undefined) {
      st = STOP.has(w) ? null : w.length > 6 ? w.slice(0, 6) : w;
      memo.set(w, st);
    }
    if (st) out.push(st);
  }
  return out;
}

// ---------- the index ----------

export interface Occupation {
  id: string;
  /** Romanian preferred label, as written (or the English one when ESCO has none). */
  ro: string;
  /** English preferred label (folded). */
  en: string;
  isco4: string;
  field: FieldId;
  labels: string[];
  essential: string[];
  optional: string[];
}

interface Index {
  esco: Esco;
  list: Occupation[];
  byId: Map<string, Occupation>;
  /** Folded label → occupations, preferred labels first. */
  byTitle: Map<string, Occupation[]>;
  /** Folded label → each occupation with the label's rank in its list (0 = preferred) and whether it is a preferred label (EN or RO). */
  titleRanks: Map<string, { occ: Occupation; rank: number; preferred: boolean }[]>;
  /** The label's stems joined ("sef de santier" and "sef santier" → "sef santie"): titles written with or without small words. */
  byStemKey: Map<string, { occ: Occupation; rank: number; preferred: boolean }[]>;
  idf: Map<string, number>;
  /** stem → [occupation index, weight × idf], for scoring a context against every occupation at once. */
  postings: Map<string, [number, number][]>;
  norms: Float64Array;
  skillSets: Set<string>[];
  neighbours: Map<string, { id: string; jaccard: number; shared: string[] }[]>;
  /** For search: every label with its occupation, folded. */
  labels: { label: string; occ: number; preferred: boolean }[];
  /** IDF values sorted, for percentiles (E4). */
  idfSorted: number[];
}

let cached: Index | null = null;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function build(): Index {
  const t0 = Date.now();
  const esco = loadEsco();
  const raw = [...esco.occupations.values()];
  const list: Occupation[] = raw.map((o: EscoOccupation) => ({
    id: o.id,
    ro: capitalize(o.ro ?? o.labels[0]),
    en: o.labels[0],
    isco4: o.isco4,
    field: fieldOfIsco(o.isco4, o.labels[0]),
    labels: o.labels,
    essential: o.essential,
    optional: o.optional,
  }));
  const byId = new Map(list.map((o) => [o.id, o]));

  // Preferred labels first: the English one (labels[0]) and the Romanian one ("avocat" is Avocat before it is a consultant's other name).
  const byTitle = new Map<string, Occupation[]>();
  const isPreferred = (o: Occupation, l: string, i: number) => i === 0 || l === fold(o.ro);
  for (const pass of [0, 1])
    for (const o of list)
      o.labels.forEach((l, i) => {
        if (isPreferred(o, l, i) !== (pass === 0)) return;
        const arr = byTitle.get(l) ?? [];
        if (!arr.includes(o)) arr.push(o);
        byTitle.set(l, arr);
      });

  // Skill label stems, once per skill.
  const skillStems = new Map<string, Set<string>>();
  const skillBag = (id: string) => {
    let s = skillStems.get(id);
    if (!s) {
      s = new Set(esco.skills.get(id)?.labels.flatMap(foldedStems) ?? []);
      skillStems.set(id, s);
    }
    return s;
  };

  const bags: Map<string, number>[] = list.map((o) => {
    const bag = new Map<string, number>();
    const add = (s: string, w: number) => bag.set(s, (bag.get(s) ?? 0) + w);
    for (const st of new Set(o.labels.flatMap(foldedStems))) add(st, 3);
    for (const id of o.essential) for (const st of skillBag(id)) add(st, 1);
    for (const id of o.optional) for (const st of skillBag(id)) add(st, 0.4);
    return bag;
  });
  const df = new Map<string, number>();
  for (const bag of bags) for (const s of bag.keys()) df.set(s, (df.get(s) ?? 0) + 1);
  const N = list.length;
  const idf = new Map([...df].map(([s, n]) => [s, Math.log(N / n)]));
  const postings = new Map<string, [number, number][]>();
  const norms = new Float64Array(N);
  bags.forEach((bag, i) => {
    let sq = 0;
    for (const [s, w] of bag) {
      const v = w * (idf.get(s) ?? 0);
      sq += v * v;
      const p = postings.get(s) ?? [];
      p.push([i, v]);
      postings.set(s, p);
    }
    norms[i] = Math.sqrt(sq) || 1;
  });

  const labels = list.flatMap((o, occ) => o.labels.map((l, i) => ({ label: l, occ, preferred: isPreferred(o, l, i) })));
  const titleRanks = new Map<string, { occ: Occupation; rank: number; preferred: boolean }[]>();
  const byStemKey = new Map<string, { occ: Occupation; rank: number; preferred: boolean }[]>();
  for (const o of list)
    o.labels.forEach((l, rank) => {
      const hit = { occ: o, rank, preferred: isPreferred(o, l, rank) };
      for (const [map, key] of [[titleRanks, l], [byStemKey, foldedStems(l).join(" ")]] as const) {
        if (!key) continue;
        const arr = map.get(key) ?? [];
        if (!arr.some((x) => x.occ === o)) arr.push(hit);
        map.set(key, arr);
      }
    });
  const idfSorted = [...idf.values()].sort((a, b) => a - b);
  const index: Index = {
    esco,
    list,
    byId,
    byTitle,
    titleRanks,
    byStemKey,
    idf,
    postings,
    norms,
    skillSets: list.map((o) => new Set([...o.essential, ...o.optional])),
    neighbours: new Map(),
    labels,
    idfSorted,
  };
  if (process.env.ESCO_TIMING) console.log(`esco index built in ${Date.now() - t0} ms`);
  return index;
}

export function escoIndex(): Index {
  cached ??= build();
  return cached;
}

// ---------- queries ----------

export const occupation = (id: string) => escoIndex().byId.get(id);

/** Exact folded label → occupations (preferred-label matches first). */
export const byTitle = (label: string): Occupation[] => escoIndex().byTitle.get(fold(label).replace(/\s+/g, " ").trim()) ?? [];

/**
 * Occupations that have this exact title as a label, best first: a preferred
 * label, then the label's rank in the occupation's list. Falls back to the
 * same words without the small ones ("șef de șantier" = "șef șantier").
 */
/**
 * Everyday titles that ESCO's stems misread: "account" and "accounting" share a stem,
 * so "Account Manager" read as Contabil-șef. Each one is looked up as the title it means.
 */
const TITLE_ALIASES: Record<string, string> = {
  "account manager": "sales account manager",
  "key account manager": "sales account manager",
  "account executive": "sales account manager",
  "customer support agent": "customer service representative",
  "customer support specialist": "customer service representative",
  "customer support representative": "customer service representative",
  "customer support": "customer service representative",
  "customer care agent": "customer service representative",
  "customer success manager": "client relations manager",
};

export function titleHits(label: string): { occ: Occupation; rank: number; preferred: boolean }[] {
  const ix = escoIndex();
  const folded = fold(label).replace(/\s+/g, " ").trim();
  const key = TITLE_ALIASES[folded] ?? folded;
  const hits = ix.titleRanks.get(key) ?? ix.byStemKey.get(stems(key).join(" ")) ?? [];
  return [...hits].sort((a, b) => Number(b.preferred) - Number(a.preferred) || a.rank - b.rank);
}

/** The IDF of a stem (0 when unknown) and its percentile among all stems (E4: no "manage" or "client" alone). */
export function idfOf(s: string): { idf: number; percentile: number } {
  const ix = escoIndex();
  const v = ix.idf.get(s) ?? 0;
  const sorted = ix.idfSorted;
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return { idf: v, percentile: sorted.length ? lo / sorted.length : 0 };
}

/**
 * Every occupation scored against a context bag (stem → weight), TF-IDF cosine
 * on the occupation side: the best `k`, highest first.
 */
export function scoreContext(context: Map<string, number>, k = 10, filter?: (o: Occupation) => boolean): { occ: Occupation; score: number }[] {
  const ix = escoIndex();
  const acc = new Map<number, number>();
  for (const [s, w] of context) {
    const idf = ix.idf.get(s);
    if (!idf) continue;
    for (const [i, v] of ix.postings.get(s) ?? []) acc.set(i, (acc.get(i) ?? 0) + w * idf * v);
  }
  return [...acc]
    .map(([i, sc]) => ({ occ: ix.list[i], score: sc / ix.norms[i] }))
    .filter((x) => !filter || filter(x.occ))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** Occupations that share the most skills (Jaccard over essential + optional), with the shared skill ids. */
export function neighbours(id: string, k = 20): { occ: Occupation; jaccard: number; shared: string[] }[] {
  const ix = escoIndex();
  let list = ix.neighbours.get(id);
  if (!list) {
    const i = ix.list.findIndex((o) => o.id === id);
    if (i < 0) return [];
    const mine = ix.skillSets[i];
    list = [];
    ix.skillSets.forEach((other, j) => {
      if (j === i || !other.size) return;
      const shared: string[] = [];
      for (const s of mine) if (other.has(s)) shared.push(s);
      if (!shared.length) return;
      const jaccard = shared.length / (mine.size + other.size - shared.length);
      list!.push({ id: ix.list[j].id, jaccard, shared });
    });
    list.sort((a, b) => b.jaccard - a.jaccard);
    list = list.slice(0, 60);
    ix.neighbours.set(id, list);
  }
  return list.slice(0, k).map((n) => ({ occ: ix.byId.get(n.id)!, jaccard: n.jaccard, shared: n.shared }));
}

const trigrams = (s: string) => {
  const t = `  ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
};
const dice = (a: Set<string>, b: Set<string>) => {
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return (2 * n) / (a.size + b.size || 1);
};

let labelTrigrams: Set<string>[] | null = null;

export interface SearchHit {
  id: string;
  label: string;
  field: FieldId;
  score: number;
}

/**
 * Occupations by what someone types ("avo" → Avocat): a label that starts with
 * the query wins, then a word of a label that does, then trigram similarity.
 * One hit per occupation, labelled in Romanian.
 */
export function search(q: string, k = 7): SearchHit[] {
  const query = fold(q).replace(/\s+/g, " ").trim();
  if (query.length < 2) return [];
  const ix = escoIndex();
  const qt = trigrams(query);
  labelTrigrams ??= ix.labels.map((l) => trigrams(l.label));
  const best = new Map<number, number>();
  for (const [i, { label, occ, preferred }] of ix.labels.entries()) {
    let s = 0;
    if (label === query) s = 4;
    else if (label.startsWith(query)) s = 3 - label.length / 200;
    else if (label.includes(` ${query}`)) s = 2 - label.length / 200;
    else if (query.length >= 3) {
      const d = dice(qt, labelTrigrams[i]);
      if (d >= 0.3) s = d;
    }
    if (!s) continue;
    if (preferred) s += 0.05;
    if (s > (best.get(occ) ?? 0)) best.set(occ, s);
  }
  return [...best]
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([i, score]) => ({ id: ix.list[i].id, label: ix.list[i].ro, field: ix.list[i].field, score }));
}

/** Fields by name ("jur" → Juridic), with how many occupations each holds. */
export function searchFields(q: string): { id: FieldId; name: string; count: number }[] {
  const query = fold(q).trim();
  const counts = fieldCounts();
  return FIELDS.filter((f) => !query || fold(f.name).includes(query) || fold(f.short).startsWith(query) || fold(f.roles).includes(query)).map((f) => ({
    id: f.id,
    name: f.name,
    count: counts[f.id] ?? 0,
  }));
}

let countsCache: Record<string, number> | null = null;
export function fieldCounts(): Record<string, number> {
  if (!countsCache) {
    countsCache = {};
    for (const o of escoIndex().list) countsCache[o.field] = (countsCache[o.field] ?? 0) + 1;
  }
  return countsCache;
}

/** An ESCO skill's Romanian label (as written), or its English one. */
export function skillLabel(id: string): string {
  const s = escoIndex().esco.skills.get(id);
  return s ? capitalize(s.ro ?? s.labels[0]) : id;
}
