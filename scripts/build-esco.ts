/**
 * Builds the ESCO data from the CSV download (https://esco.ec.europa.eu, the
 * EU's free classification of occupations and skills). ESCO is read only
 * here, never called at runtime.
 *
 * 1. On the ESCO site, Download → ESCO dataset → CSV, languages Romanian and
 *    English. Unzip both into data/esco-raw/ (git-ignored).
 * 2. npm run cv:esco            (or: npm run cv:esco -- path/to/folder)
 *
 * Writes:
 * - src/lib/cv/rules/dictionaries/esco-occupations.json: occupation labels for
 *   the CV reader, lowercased, without diacritics, up to 5 words.
 * - src/data/esco/occupations.json: { id, isco4, labels, ro, essential, optional },
 *   at most 25 essential and 15 optional skills, the most specific first.
 * - src/data/esco/skills.json: { id, labels, ro, transversal }, only the skills
 *   some occupation uses. Ids are the ESCO UUIDs (shortened); labels RO + EN, folded;
 *   `ro` = the Romanian preferred label as written, for the UI (B4).
 * Ids are the first 8 hex digits of the ESCO UUIDs.
 * Server-only data: import it in route handlers or server code, never in the client.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const OUT = new URL("../src/lib/cv/rules/dictionaries/esco-occupations.json", import.meta.url);
const DATA = new URL("../src/data/esco/", import.meta.url);

const FOLD: Record<string, string> = { ă: "a", â: "a", î: "i", ș: "s", ş: "s", ț: "t", ţ: "t" };
const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ăâîșşțţ]/g, (c) => FOLD[c])
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** A small CSV reader: quoted fields may hold commas, quotes ("") and newlines. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push(cell), (cell = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

const arg = process.argv[2] ?? "data/esco-raw";
const dir = existsSync(arg) && statSync(arg).isDirectory() ? arg : null;
if (!dir) {
  console.error("Usage: npm run cv:esco -- <folder with occupations_ro.csv, occupations_en.csv, skills_*.csv, occupationSkillRelations_en.csv>");
  process.exit(1);
}
const table = (name: string) => {
  const [header, ...rows] = parseCsv(readFileSync(join(dir, name), "utf8"));
  const col = (c: string) => {
    const i = header.indexOf(c);
    if (i < 0) throw new Error(`${name}: no ${c} column`);
    return i;
  };
  return { rows: rows.filter((r) => r.length > 1), col };
};
/** The UUID's first 8 hex digits: unique across ESCO (checked below), and small enough to keep the files under 2 MB gzipped. */
const idOf = (uri: string) => uri.slice(uri.lastIndexOf("/") + 1).slice(0, 8);
/** Preferred label and up to `alts` alternatives, folded, without "(…)" notes; "male/female" forms split. */
const labelsOf = (pref: string, alt: string, alts: number) =>
  [pref, ...alt.split("\n").slice(0, alts)]
    .flatMap((l) => l.split("/"))
    .map((l) => fold(l.replace(/\(.*?\)/g, "")))
    .filter((l) => l.length >= 2);

// ---- occupation labels for the CV reader (as before) ----
const cvLabels = new Set<string>();
// ---- occupations ----
const occ = new Map<string, { id: string; isco4: string; labels: Set<string>; ro?: string }>();
/** The Romanian preferred label as written, for display: the first of "bucătar-șef/bucătăreasă-șefă", no "(…)" note. */
const shown = (pref: string) => pref.split("/")[0].replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim();
for (const lang of ["en", "ro"]) {
  const t = table(`occupations_${lang}.csv`);
  const [uri, isco, pref, alt] = ["conceptUri", "iscoGroup", "preferredLabel", "altLabels"].map(t.col);
  for (const r of t.rows) {
    const id = idOf(r[uri]);
    const o = occ.get(id) ?? { id, isco4: r[isco].slice(0, 4), labels: new Set<string>() };
    if (lang === "ro" && r[pref]) o.ro = shown(r[pref]);
    for (const l of labelsOf(r[pref], r[alt] ?? "", 12)) {
      if (l.split(" ").length <= 8) o.labels.add(l);
      if (l.length >= 3 && l.split(" ").length <= 5) cvLabels.add(l);
    }
    occ.set(id, o);
  }
}

// ---- skills ----
const transversal = new Set(table("transversalSkillsCollection_en.csv").rows.map((r) => idOf(r[1] ?? "")));
const skill = new Map<string, { id: string; labels: Set<string>; reuse: string; ro?: string }>();
for (const lang of ["en", "ro"]) {
  const t = table(`skills_${lang}.csv`);
  const [uri, reuse, pref, alt] = ["conceptUri", "reuseLevel", "preferredLabel", "altLabels"].map(t.col);
  for (const r of t.rows) {
    const id = idOf(r[uri]);
    const s = skill.get(id) ?? { id, labels: new Set<string>(), reuse: r[reuse] };
    if (lang === "ro" && r[pref]) s.ro = shown(r[pref]);
    for (const l of labelsOf(r[pref], r[alt] ?? "", 4)) s.labels.add(l);
    skill.set(id, s);
  }
}
const SPECIFIC: Record<string, number> = { "occupation-specific": 0, "sector-specific": 1, "cross-sector": 2 };
const rank = (id: string) => (transversal.has(id) ? 4 : (SPECIFIC[skill.get(id)?.reuse ?? ""] ?? 3));

// ---- relations ----
const rel = table("occupationSkillRelations_en.csv");
const [ou, rt, su] = ["occupationUri", "relationType", "skillUri"].map(rel.col);
const links = new Map<string, { essential: string[]; optional: string[] }>();
for (const r of rel.rows) {
  const l = links.get(idOf(r[ou])) ?? { essential: [], optional: [] };
  (r[rt] === "essential" ? l.essential : l.optional).push(idOf(r[su]));
  links.set(idOf(r[ou]), l);
}
const pick = (ids: string[], max: number) =>
  ids
    .map((id, i) => ({ id, i }))
    .sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i)
    .slice(0, max)
    .map((x) => x.id);

const occupations = [...occ.values()]
  .map((o) => ({ id: o.id, isco4: o.isco4, labels: [...o.labels], ...(o.ro ? { ro: o.ro } : {}), essential: pick(links.get(o.id)?.essential ?? [], 25), optional: pick(links.get(o.id)?.optional ?? [], 15) }))
  .filter((o) => o.essential.length);
const used = new Set(occupations.flatMap((o) => [...o.essential, ...o.optional]));
const skills = [...skill.values()].filter((s) => used.has(s.id)).map((s) => ({ id: s.id, labels: [...s.labels], ...(s.ro ? { ro: s.ro } : {}), transversal: transversal.has(s.id) }));

for (const [what, ids] of [["occupation", [...occ.keys()]], ["skill", [...skill.keys()]]] as const) {
  if (new Set(ids).size !== ids.length) throw new Error(`Two ${what} ids share their first 8 digits: lengthen idOf`);
}
mkdirSync(DATA, { recursive: true });
writeFileSync(OUT, JSON.stringify([...cvLabels].sort()) + "\n");
for (const [name, data] of [["occupations.json", occupations], ["skills.json", skills]] as const) {
  const text = JSON.stringify(data);
  const gz = gzipSync(text).length;
  if (gz > 2 * 1024 * 1024) throw new Error(`${name}: ${(gz / 1048576).toFixed(2)} MB gzipped, over 2 MB`);
  writeFileSync(new URL(name, DATA), text + "\n");
  console.log(`${name}: ${data.length} entries, ${(text.length / 1048576).toFixed(2)} MB, ${(gz / 1048576).toFixed(2)} MB gzipped`);
}
console.log(`${cvLabels.size} occupation labels → ${OUT.pathname}`);
