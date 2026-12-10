/**
 * Builds the occupations dictionary for the CV reader from ESCO, the EU's
 * free classification of occupations (https://esco.ec.europa.eu).
 *
 * 1. On the ESCO site, Download → ESCO dataset → format CSV, languages
 *    Romanian and English. Unzip; each language has an occupations_xx.csv.
 * 2. npm run cv:esco -- path/to/occupations_ro.csv path/to/occupations_en.csv
 *
 * Writes src/lib/cv/rules/dictionaries/esco-occupations.json: preferred and
 * alternative labels, lowercased, without diacritics, up to 5 words. ESCO is
 * read only here, never called at runtime.
 */
import { readFileSync, writeFileSync } from "node:fs";

const OUT = new URL("../src/lib/cv/rules/dictionaries/esco-occupations.json", import.meta.url);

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

const files = process.argv.slice(2);
if (!files.length) {
  console.error("Usage: npm run cv:esco -- occupations_ro.csv occupations_en.csv");
  process.exit(1);
}

const labels = new Set<string>();
for (const file of files) {
  const [header, ...rows] = parseCsv(readFileSync(file, "utf8"));
  const pref = header.indexOf("preferredLabel");
  const alt = header.indexOf("altLabels");
  if (pref < 0) throw new Error(`${file}: no preferredLabel column`);
  for (const r of rows) {
    for (const raw of [r[pref] ?? "", ...(alt >= 0 ? (r[alt] ?? "").split("\n") : [])]) {
      const l = fold(raw.replace(/\(.*?\)/g, ""));
      if (l.length >= 3 && l.split(" ").length <= 5) labels.add(l);
    }
  }
}
writeFileSync(OUT, JSON.stringify([...labels].sort()) + "\n");
console.log(`${labels.size} occupation labels → ${OUT.pathname}`);
