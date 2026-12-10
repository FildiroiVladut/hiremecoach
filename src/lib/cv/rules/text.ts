/** Text helpers shared by the CV rules. */

const FOLD: Record<string, string> = {
  ă: "a", â: "a", î: "i", ș: "s", ş: "s", ț: "t", ţ: "t",
  Ă: "a", Â: "a", Î: "i", Ș: "s", Ş: "s", Ț: "t", Ţ: "t",
  é: "e", è: "e", ê: "e", ë: "e", á: "a", à: "a", ä: "a", ö: "o", ó: "o", ü: "u", ú: "u", í: "i", ç: "c", ñ: "n",
};

/**
 * Lowercase without diacritics, one character for one character, so an index
 * found in the folded text points at the same place in the original.
 */
export const fold = (s: string) => {
  let out = "";
  for (const ch of s) {
    const f = FOLD[ch] ?? ch.toLowerCase();
    out += f.length === ch.length ? f : ch;
  }
  return out;
};

export const BULLET = /^[•·\-–*▪●◦■►>○✓]\s*/;

export const trimPunct = (s: string) => s.replace(/^[|,–—\-·:;/\s]+|[|,–—\-·:;/\s]+$/g, "").trim();

export const collapse = (s: string) => s.replace(/[ \t ]+/g, " ").trim();

/** Escapes a phrase for a RegExp. */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A matcher for whole words or phrases in folded text. `\b` breaks on Romanian
 * letters, so the edges are "not a letter" lookarounds with the u flag.
 */
export const wordsMatcher = (words: readonly string[], { prefix = false } = {}) => {
  const sorted = [...new Set(words.map(fold))].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![\\p{L}\\d])(?:${sorted.map(esc).join("|")})${prefix ? "" : "(?![\\p{L}\\d])"}`, "u");
  return (text: string) => re.test(fold(text));
};

export const countMatcher = (words: readonly string[]) => {
  const sorted = [...new Set(words.map(fold))].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![\\p{L}\\d])(?:${sorted.map(esc).join("|")})(?![\\p{L}\\d])`, "gu");
  return (text: string) => fold(text).match(re)?.length ?? 0;
};

export const isAllCaps = (s: string) => /\p{Lu}/u.test(s) && s === s.toUpperCase() && !/\p{Ll}/u.test(s);

export const words = (s: string) => s.split(/\s+/).filter(Boolean);
