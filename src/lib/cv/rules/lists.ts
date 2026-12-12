import { BULLET } from "./text";

/** Skills and languages sections: lists, not entries. Carried over from the first CV reader, whose tests cover them. */

const LEVEL = "avansat|mediu|[îi]ncep[ăa]tor|advanced|intermediate|beginner|expert|nativ|native|fluent|[abc][12]";

/** One skills line → names. "·", "•" and "|" lists are split only on those, so "Allergens, special diets" stays whole. */
const splitList = (line: string) => {
  const body = line
    .replace(/^[^:]{2,30}:\s*/, "") // "Tehnic: Python, SQL"
    .replace(new RegExp(`\\s*[-–:]\\s*(${LEVEL})\\b`, "gi"), ""); // "Python - mediu"
  const parts = /[·•|▪●]/.test(body) ? outsideBrackets(body, /\s*[·•|▪●]\s*/) : outsideBrackets(body, /\s*[,;]\s*|\s+-\s+/);
  return parts
    .map((s) => s.replace(BULLET, "").replace(/\s*[(\[].*?[)\]]\s*/g, " ").replace(/[.\s]+$/, "").trim())
    .filter((s) => s.length >= 2 && s.length <= 50 && !/^\d+$/.test(s) && !new RegExp(`^(${LEVEL})$`, "i").test(s));
};

/** "arbitraj internațional (ICC, LCIA, CCIR), FIDIC" → never split inside the brackets. */
function outsideBrackets(s: string, sep: RegExp): string[] {
  const masked = s.replace(/\([^()]*\)|\[[^\]]*\]/g, (m) => "\u0000".repeat(m.length));
  const out: string[] = [];
  let last = 0;
  for (const m of masked.matchAll(new RegExp(sep.source, "g"))) {
    out.push(s.slice(last, m.index));
    last = m.index! + m[0].length;
  }
  out.push(s.slice(last));
  return out;
}

const hasListMark = (l: string) => /[·•|▪●,;]/.test(l);

/** A line inside a skills section that is really another section: "Limbi: …", "Languages: …", "Permis B, C". */
export const LANGUAGE_LINE = /^\s*(?:limbi(?:\s+str[aă]ine)?|languages?|limbi vorbite)\s*:/iu;
const OTHER_LINE = /^\s*(?:permis|driving licen[cs]e|carnet)\b|^\s*atestat\b/iu;
const TOOLS_LINE = /^\s*(?:tools?|instrumente|software|programe|aplica[tț]ii|tech(?:nologies)?)\s*:/iu;

/** Lines of a skills section that are skills (not a languages or licence line). */
export const skillLines = (lines: string[]) => lines.filter((l) => !LANGUAGE_LINE.test(l) && !OTHER_LINE.test(l));

/**
 * Every item of a skills section with the line it came from (≤ 120 characters,
 * cut at a word): the quote that shows it is declared. "Tools:" items are tools.
 */
export function declaredSkills(lines: string[]): { name: string; quote: string; tool?: boolean }[] {
  const joined: string[] = [];
  for (const line of skillLines(lines)) {
    const last = joined[joined.length - 1];
    if (last !== undefined && (/[&,\-–/(]$/.test(last) || /^\p{Ll}/u.test(line) || (last.match(/\(/g)?.length ?? 0) > (last.match(/\)/g)?.length ?? 0))) joined[joined.length - 1] = `${last} ${line}`;
    else joined.push(line);
  }
  const out: { name: string; quote: string; tool?: boolean }[] = [];
  const seen = new Set<string>();
  for (const line of joined) {
    const tool = TOOLS_LINE.test(line);
    for (const name of splitList(line)) {
      const k = name.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ name, quote: quoteAround(line, name), ...(tool ? { tool } : {}) });
    }
  }
  return out.slice(0, 40);
}

/** ≤ 120 characters of the line around a phrase, cut at words. */
export function quoteAround(line: string, phrase: string, max = 120): string {
  const text = line.replace(BULLET, "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const at = Math.max(0, text.toLowerCase().indexOf(phrase.toLowerCase()));
  let from = Math.max(0, at - Math.floor((max - phrase.length) / 2));
  from = from > 0 ? text.indexOf(" ", from) + 1 : 0;
  let cut = text.slice(from, from + max);
  if (from + max < text.length) cut = cut.slice(0, cut.lastIndexOf(" "));
  return `${from > 0 ? "…" : ""}${cut.trim()}${from + max < text.length ? "…" : ""}`;
}

/**
 * A skills section: joins wrapped lines, skips group labels ("Cuisine" above a
 * list), splits the rest. When almost no line has a list mark, each line is
 * one skill: "Allergens, special diets & wellness" stays whole.
 */
export function readSkills(lines: string[], labels: Set<string> = new Set()): string[] {
  lines = lines.filter((l) => !labels.has(l));
  const marked = lines.filter(hasListMark).length;
  if (lines.length >= 4 && marked <= lines.length * 0.25 && lines.every((l) => l.length <= 45)) {
    const seen = new Set<string>();
    return lines
      .map((l) => l.replace(BULLET, "").trim())
      .filter((l) => l.length >= 2 && !seen.has(l.toLowerCase()) && seen.add(l.toLowerCase()))
      .slice(0, 25);
  }
  const joined: string[] = [];
  for (const line of lines) {
    const last = joined[joined.length - 1];
    if (last !== undefined && (/[&,\-–/]$/.test(last) || /^\p{Ll}/u.test(line))) {
      joined[joined.length - 1] = last.endsWith("-") ? last + line : `${last} ${line}`;
    } else joined.push(line);
  }
  const seen = new Set<string>();
  return joined
    .flatMap((line, i) => {
      const next = joined[i + 1];
      const isLabel = !hasListMark(line) && next !== undefined && hasListMark(next) && line.length <= 30;
      return isLabel ? [] : splitList(line);
    })
    .filter((s) => {
      const k = s.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 25);
}

/** A languages section: a line with a level or a separator starts a language, others continue it. */
export function readLanguages(lines: string[]): string {
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(BULLET, "").trim();
    const starts = !out.length || /[·:–\-(|]/.test(line) || new RegExp(`\\b(${LEVEL})\\b`, "i").test(line);
    if (starts) out.push(line);
    else out[out.length - 1] += ` ${line}`;
  }
  return out.join(", ").slice(0, 200);
}
