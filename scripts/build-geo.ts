/**
 * Builds the bundled places list (src/lib/geo/places.json) from GeoNames,
 * free under CC BY 4.0 (https://www.geonames.org). Download from
 * https://download.geonames.org/export/dump/: cities15000.zip (unzip it),
 * countryInfo.txt and admin1CodesASCII.txt, then:
 *
 *   npm run geo:build -- path/to/folder
 *
 * Each row: [type, name, countryCode, lat, lng, population, extra search terms].
 * Romanian and Moldovan places keep their Romanian spelling (comma-below ș/ț);
 * countries carry their Romanian name too, so "Italia" finds Italy.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("Usage: npm run geo:build -- <folder with cities15000.txt, countryInfo.txt, admin1CodesASCII.txt>");
  process.exit(1);
}
const OUT = new URL("../src/lib/geo/places.json", import.meta.url);

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const comma = (s: string) => s.replace(/ş/g, "ș").replace(/Ş/g, "Ș").replace(/ţ/g, "ț").replace(/Ţ/g, "Ț");
const RO_LETTERS = /[ăâîșțĂÂÎȘȚ]/;
const LATIN = /^[\p{Script=Latin}\s'’.\-–()]+$/u;
/** Exonyms GeoNames keeps in English. */
const RO_NAMES: Record<string, string> = { Bucharest: "București", Chisinau: "Chișinău" };
const round = (n: number) => Math.round(n * 1000) / 1000;

type Row = [type: "city" | "country" | "region", name: string, cc: string, lat: number, lng: number, pop: number, terms: string];
const rows: Row[] = [];

// Cities
const regionSum = new Map<string, { lat: number; lng: number; pop: number }>();
for (const line of readFileSync(join(dir, "cities15000.txt"), "utf8").split("\n")) {
  const f = line.split("\t");
  if (f.length < 15) continue;
  const [, name, ascii, alternates, lat, lng] = f;
  const cc = f[8];
  const admin1 = f[10];
  const pop = Number(f[14]) || 0;
  let display = name;
  const alts = alternates ? alternates.split(",") : [];
  if (cc === "RO" || cc === "MD") {
    display = RO_NAMES[name] ?? comma(name);
    if (!RO_LETTERS.test(display)) {
      const ro = alts.map(comma).find((a) => RO_LETTERS.test(a) && fold(a) === fold(display));
      if (ro) display = ro;
    }
  }
  // Big cities are searched under their other Latin names too ("Bukarest", "Munich").
  const terms = new Set([fold(ascii), fold(name)]);
  if (pop >= 500_000) for (const a of alts) if (LATIN.test(a)) terms.add(fold(a));
  terms.delete(fold(display));
  rows.push(["city", display, cc, round(Number(lat)), round(Number(lng)), pop, [...terms].join("|")]);
  const key = `${cc}.${admin1}`;
  const s = regionSum.get(key) ?? { lat: 0, lng: 0, pop: 0 };
  const w = Math.max(pop, 1);
  regionSum.set(key, { lat: s.lat + Number(lat) * w, lng: s.lng + Number(lng) * w, pop: s.pop + w });
}

// Regions (first-level: județe, raioane, states…), placed at their cities' weighted centre.
for (const line of readFileSync(join(dir, "admin1CodesASCII.txt"), "utf8").split("\n")) {
  const [code, name, ascii] = line.split("\t");
  if (!code || !name) continue;
  const s = regionSum.get(code);
  if (!s) continue;
  const cc = code.split(".")[0];
  let display = cc === "RO" || cc === "MD" ? comma(name) : name;
  display = display.replace(/ County$/, "").replace(/^Raionul /, "").replace(/^Municipiul /, "");
  rows.push(["region", display, cc, round(s.lat / s.pop), round(s.lng / s.pop), s.pop, fold(ascii)]);
}

// Countries, with their Romanian name.
const ro = new Intl.DisplayNames("ro", { type: "region" });
for (const line of readFileSync(join(dir, "countryInfo.txt"), "utf8").split("\n")) {
  if (!line || line.startsWith("#")) continue;
  const f = line.split("\t");
  const cc = f[0];
  const name = f[4];
  const pop = Number(f[7]) || 0;
  const roName = ro.of(cc) ?? name;
  const capital = rows.find((r) => r[0] === "city" && r[2] === cc && fold(r[1]) === fold(f[5] ?? ""));
  const centre = capital ?? rows.filter((r) => r[0] === "city" && r[2] === cc).sort((a, b) => b[5] - a[5])[0];
  if (!centre) continue;
  rows.push(["country", roName, cc, centre[3], centre[4], pop, fold(name) === fold(roName) ? "" : fold(name)]);
}

rows.sort((a, b) => b[5] - a[5]);
writeFileSync(OUT, "[\n" + rows.map((r) => JSON.stringify(r)).join(",\n") + "\n]\n");
console.log(`${rows.length} places → ${OUT.pathname}`);
