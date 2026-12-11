import type { Pack } from "./pack";
import type { RoleLite } from "./feed";
import { adjacentTitles } from "@/lib/analysis/adjacentRoles";

/**
 * D1: what the sources are asked. A direction is searched with its pack titles
 * in Romanian and English, then a neighbour role and a hotel / resort search
 * when there is room, all inside Jooble's budget. Local rules, no AI.
 */

/** Queries a feed build may send to Jooble. */
export const MAX_QUERIES = 6;
/** Under this many Jooble calls left today, only the top queries run. */
export const LOW_BUDGET = 20;
export const NARROW_QUERIES = 2;
/** The directions searched by fit, before the followed ones are added. */
export const TOP_ROLES = 3;

export interface SearchQuery {
  keywords: string;
  /** The direction it searches for. */
  role: string;
  fit: number;
  kind: "title" | "neighbour" | "venue";
}

/** Lower case, no diacritics, punctuation as spaces: "Sous-chef" and "sous chef" are the same words. */
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const kebab = (s: string) => fold(s).replace(/ /g, "-");
const letters = (s: string) => fold(s).replace(/ /g, "").length;

/** The top directions by fit, then every followed one; each title once. */
export function pickDirections(roles: readonly RoleLite[], max = TOP_ROLES): RoleLite[] {
  const out: RoleLite[] = [];
  const add = (r: RoleLite) => !out.some((x) => fold(x.role) === fold(r.role)) && out.push(r);
  for (const r of [...roles].sort((a, b) => b.fit - a.fit)) if (out.length < max) add(r);
  roles.filter((r) => r.following).forEach(add);
  return out;
}

export interface ResolvedRole {
  pack: Pack;
  id: string;
  role: NonNullable<Pack["roles"]>[string];
}

/**
 * A direction's text to a pack role: the longest alias or title found in it as
 * whole words, if it covers at least half of its letters ("Executive & Head
 * Chef" → head-chef; "Chef R&D / dezvoltare meniuri" stays itself).
 */
export function resolveRole(text: string, packs: readonly Pack[]): ResolvedRole | null {
  const hay = ` ${fold(text)} `;
  const total = letters(text);
  let best: ResolvedRole | null = null;
  let len = 0;
  for (const pack of packs) {
    const roles = pack.roles ?? {};
    const names: [string, string][] = [
      ...Object.entries(pack.titleAliases).map(([alias, canon]) => [alias, kebab(canon)] as [string, string]),
      ...Object.entries(roles).flatMap(([id, r]) => [...r.titles.ro, ...r.titles.en].map((t) => [t, id] as [string, string])),
    ];
    for (const [name, id] of names) {
      const n = fold(name);
      if (!roles[id] || !n || !hay.includes(` ${n} `)) continue;
      const l = letters(n);
      if (l > len && l * 2 >= total) [best, len] = [{ pack, id, role: roles[id] }, l];
    }
  }
  return best;
}

/** An unknown role is searched as written, without "(…)" and after the first "/". */
const plain = (role: string) => role.replace(/\([^)]*\)/g, " ").split("/")[0].replace(/\s+/g, " ").trim() || role.trim();

/**
 * The queries for a profile, best first: every direction's Romanian title, the
 * English title of the top two, a hotel / resort search, a neighbour role, then
 * the other English titles, until `max`. Then ordered by the direction's fit.
 */
export function buildQueries(roles: readonly RoleLite[], packs: readonly Pack[], max = MAX_QUERIES, lang: QueryLang = "ro"): SearchQuery[] {
  if (lang === "en") return englishQueries(roles, packs, max);
  const dirs = pickDirections(roles).map((d) => ({ d, r: resolveRole(d.role, packs) }));
  const taken = new Set(dirs.flatMap(({ r }) => (r ? [r.id] : [])));
  const out: (SearchQuery & { order: number })[] = [];
  const add = (keywords: string | undefined, d: RoleLite, kind: SearchQuery["kind"]) => {
    if (!keywords || out.length >= max || out.some((q) => fold(q.keywords) === fold(keywords))) return;
    out.push({ keywords, role: d.role, fit: d.fit, kind, order: out.length });
  };
  // An adjacent role (D5) carries its own titles.
  const own = (d: RoleLite) => adjacentTitles(d.role);
  dirs.forEach(({ d, r }) => add(r ? r.role.titles.ro[0] : (own(d)?.ro[0] ?? plain(d.role)), d, "title"));
  dirs.slice(0, 2).forEach(({ d, r }) => add(r?.role.titles.en[0] ?? own(d)?.en[0], d, "title"));
  const venue = dirs.find(({ r }) => r?.pack.id === "hospitality" && r.role.venue?.length);
  if (venue) add(venue.r!.role.venue![0], venue.d, "venue");
  const top = dirs.find(({ r }) => r);
  const near = top?.r!.role.neighbours.find((n) => !taken.has(n));
  if (top && near) add(top.r!.pack.roles![near].titles.ro[0], top.d, "neighbour");
  dirs.slice(2).forEach(({ d, r }) => add(r?.role.titles.en[0] ?? own(d)?.en[0], d, "title"));
  return out.sort((a, b) => b.fit - a.fit || a.order - b.order).map(({ keywords, role, fit, kind }) => ({ keywords, role, fit, kind }));
}

/** Romanian sources get RO + EN titles; boards abroad and remote ones, English only (G3). */
export type QueryLang = "ro" | "en";

/**
 * G3: the same search for a board outside Romania: each direction's English
 * titles, then an English neighbour. No hotel search: its words are Romanian.
 */
function englishQueries(roles: readonly RoleLite[], packs: readonly Pack[], max: number): SearchQuery[] {
  const dirs = pickDirections(roles).map((d) => ({ d, r: resolveRole(d.role, packs) }));
  const taken = new Set(dirs.flatMap(({ r }) => (r ? [r.id] : [])));
  const out: (SearchQuery & { order: number })[] = [];
  const add = (keywords: string | undefined, d: RoleLite, kind: SearchQuery["kind"]) => {
    if (!keywords || out.length >= max || out.some((q) => fold(q.keywords) === fold(keywords))) return;
    out.push({ keywords, role: d.role, fit: d.fit, kind, order: out.length });
  };
  const titles = (d: RoleLite, r: ResolvedRole | null) => r?.role.titles.en ?? adjacentTitles(d.role)?.en ?? [plain(d.role)];
  dirs.forEach(({ d, r }) => add(titles(d, r)[0], d, "title"));
  dirs.slice(0, 2).forEach(({ d, r }) => add(titles(d, r)[1], d, "title"));
  const top = dirs.find(({ r }) => r);
  const near = top?.r!.role.neighbours.find((n) => !taken.has(n));
  if (top && near) add(top.r!.pack.roles![near].titles.en[0], top.d, "neighbour");
  return out.sort((a, b) => b.fit - a.fit || a.order - b.order).map(({ keywords, role, fit, kind }) => ({ keywords, role, fit, kind }));
}

/**
 * The queries one source gets. Jooble shares MAX_QUERIES calls a build between
 * Romania and abroad (each abroad query costs one call per country), and runs
 * only the top ones when the day's budget is low. The company boards take no
 * keywords: they run once. Every other source is free and gets them all.
 */
export function queriesFor(sourceId: string, queries: readonly SearchQuery[], opts: { joobleLeft: number; abroadCountries: number }): SearchQuery[] {
  if (sourceId === "ats") return queries.slice(0, 1);
  if (!sourceId.startsWith("jooble")) return [...queries];
  const narrow = opts.joobleLeft < LOW_BUDGET;
  const abroad = opts.abroadCountries > 0;
  if (sourceId === "jooble") return queries.slice(0, narrow ? NARROW_QUERIES : abroad ? MAX_QUERIES / 2 : MAX_QUERIES);
  if (!abroad) return [];
  return queries.slice(0, narrow ? 1 : Math.max(1, Math.floor(MAX_QUERIES / 2 / opts.abroadCountries)));
}

/** True when today's Jooble budget cuts the search: the header says so. */
export const narrowed = (joobleLeft: number) => joobleLeft < LOW_BUDGET;

const CITY: Record<string, string> = { bucharest: "bucuresti", "bucuresti sector": "bucuresti" };
const cityOf = (location: string) => {
  const c = fold(location.split(/[,;|(]/)[0] ?? "").replace(/ \d+$/, "");
  return CITY[c] ?? c;
};

/** The same ad posted twice, on two sources or under two ids: title, company and city. */
export const adKey = (j: { title: string; company: string; location: string }) => `${fold(j.title)}|${fold(j.company)}|${cityOf(j.location)}`;

/** Each ad once: first by (source, id), then by title + company + city. The first one kept wins. */
export function dedupeJobs<J extends { source: string; externalId: string; title: string; company: string; location: string }>(jobs: readonly J[]): J[] {
  const ids = new Set<string>();
  const ads = new Set<string>();
  return jobs.filter((j) => {
    const id = `${j.source}|${j.externalId}`;
    const ad = adKey(j);
    if (ids.has(id) || (j.company && ads.has(ad))) return false;
    ids.add(id);
    ads.add(ad);
    return true;
  });
}
