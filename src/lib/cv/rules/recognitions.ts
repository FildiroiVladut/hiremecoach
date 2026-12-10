/**
 * Recognitions of a kitchen or a person (guides, awards). CVs often set them
 * in spaced-out capitals ("G A M B E R O  R O S S O"), which PDF text gives
 * back with every letter apart: they are rebuilt here from this list.
 */

/** Spelling as shown; matched without spaces, case or diacritics. Longest first. */
const KNOWN = [
  "50 Best Discovery",
  "World's 50 Best",
  "MICHELIN Guide",
  "MICHELIN Star",
  "Bib Gourmand",
  "Gambero Rosso",
  "Jeunes Restaurateurs",
  "Gault&Millau",
  "Gault & Millau",
  "Relais & Châteaux",
  "Slow Food",
  "3 Toques",
  "2 Toques",
  "1 Toque",
  "50 Best",
  "MICHELIN",
  "JRE",
];

const squash = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[\s’']/g, "").toLowerCase();
const KEYS = KNOWN.map((k) => [squash(k), k.replace("Gault & Millau", "Gault&Millau")] as const).sort((a, b) => b[0].length - a[0].length);

const SEP = /(\s*[·–—|]\s*)/;

/** "M I C H E L I N G U I D E" → "MICHELIN Guide"; text that isn't spaced out, or names nothing known, is left alone. */
export function unspace(text: string): string {
  const tokens = text.split(/\s+/).filter(Boolean);
  const singles = tokens.filter((t) => [...t].length <= 2).length;
  if (tokens.length < 6 || singles / tokens.length < 0.7) return text;
  let found = false;
  const out = text.split(SEP).map((part, i) => {
    if (i % 2) return part.trim() === "|" ? " | " : ` ${part.trim()} `;
    const s = squash(part);
    const names: string[] = [];
    let rest = "";
    for (let at = 0; at < s.length; ) {
      const hit = KEYS.find(([k]) => s.startsWith(k, at));
      if (hit) {
        if (rest) names.push(rest.toUpperCase());
        rest = "";
        names.push(hit[1]);
        at += hit[0].length;
        found = true;
      } else rest += s[at++];
    }
    if (rest) names.push(rest.toUpperCase());
    return names.join(" · ");
  });
  return found ? out.join("").replace(/\s+/g, " ").trim() : text;
}

/** A line that only lists recognitions: "Gambero Rosso · JRE – Jeunes Restaurateurs". */
export function recognitionsIn(line: string): string[] | null {
  const parts = line.split(/\s*[·–—|,]\s*/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const names = parts.map((p) => KEYS.find(([k]) => k === squash(p))?.[1]);
  return names.every(Boolean) ? (names as string[]) : null;
}

/** Every known recognition a text names, in order: "Sicily MICHELIN GUIDE Ran the…" → ["MICHELIN Guide"]. */
export function recognitionsMentioned(text: string): string[] {
  const s = squash(text);
  const found: [number, string][] = [];
  for (const [k, shown] of KEYS) {
    const at = s.indexOf(k);
    // A longer name already found here wins ("MICHELIN Guide" over "MICHELIN").
    if (at >= 0 && !found.some(([i, f]) => at >= i && at < i + squash(f).length)) found.push([at, shown]);
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, n]) => n);
}
