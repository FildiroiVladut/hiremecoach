import { BULLET } from "./text";

/** Skills and languages sections: lists, not entries. Carried over from the first CV reader, whose tests cover them. */

const LEVEL = "avansat|mediu|[îi]ncep[ăa]tor|advanced|intermediate|beginner|expert|nativ|native|fluent|[abc][12]";

/** One skills line → names. "·", "•" and "|" lists are split only on those, so "Allergens, special diets" stays whole. */
const splitList = (line: string) => {
  const body = line
    .replace(/^[^:]{2,30}:\s*/, "") // "Tehnic: Python, SQL"
    .replace(new RegExp(`\\s*[-–:]\\s*(${LEVEL})\\b`, "gi"), ""); // "Python - mediu"
  const parts = /[·•|▪●]/.test(body) ? body.split(/\s*[·•|▪●]\s*/) : body.split(/\s*[,;]\s*|\s+-\s+/);
  return parts
    .map((s) => s.replace(BULLET, "").replace(/\s*[(\[].*?[)\]]\s*/g, " ").trim())
    .filter((s) => s.length >= 2 && s.length <= 50 && !/^\d+$/.test(s) && !new RegExp(`^(${LEVEL})$`, "i").test(s));
};

const hasListMark = (l: string) => /[·•|▪●,;]/.test(l);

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
