import RECOGNITIONS from "@/lib/cv/dictionaries/recognitions.json";
import { fold } from "@/lib/cv/rules/text";
import type { Experience } from "@/lib/quiz/schema";
import { awardsOf } from "./proof";

/**
 * Guides and awards of the places someone worked at: proof of the level, shown
 * on the player card, never skills. Each one says where it was.
 */

export interface Recognition {
  name: string;
  /** "'Nni Lausta · 2026", or "La Ripa, Kaiamo" when several places carry it. */
  where: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const DICT = (RECOGNITIONS as { name: string; patterns: string[] }[]).map((r) => ({
  name: r.name,
  re: new RegExp(`(?<![\\p{L}\\d])(?:${r.patterns.map((p) => escape(fold(p))).join("|")})(?![\\p{L}\\d])`, "u"),
}));

/** The dictionary name a text names, if any: "Michelin star" → "MICHELIN Guide". */
export function recognitionName(text: string): string | null {
  const f = fold(text);
  return DICT.find((r) => r.re.test(f))?.name ?? null;
}

/** Details worth keeping next to the name: "3 toques", "Discovery". */
function detail(name: string, texts: string[]): string {
  const f = fold(texts.join(" "));
  if (name === "Gault&Millau") {
    const t = f.match(/(\d)\s*toques?/);
    if (t) return ` · ${t[1]} toques`;
  }
  if (name === "50 Best" && /discovery/.test(f)) return " Discovery";
  return "";
}

const place = (e: Experience) => e.organization.split(/\s*,\s*/)[0] || e.role;

export function recognitionsOf(experiences: Experience[]): Recognition[] {
  const found = new Map<string, { texts: string[]; at: Experience[] }>();
  for (const e of experiences) {
    for (const t of awardsOf(e)) {
      const name = recognitionName(t);
      if (!name) continue;
      const r = found.get(name) ?? { texts: [], at: [] };
      r.texts.push(t);
      if (!r.at.includes(e)) r.at.push(e);
      found.set(name, r);
    }
  }
  return DICT.flatMap(({ name }) => {
    const r = found.get(name);
    if (!r) return [];
    const at = [...r.at].sort((a, b) => (b.endYear ?? 9999) - (a.endYear ?? 9999));
    const where = at.length === 1 ? `${place(at[0])} · ${at[0].endYear ?? at[0].startYear}` : at.slice(0, 2).map(place).join(", ") + (at.length > 2 ? ` +${at.length - 2}` : "");
    return [{ name: name + detail(name, r.texts), where }];
  });
}
