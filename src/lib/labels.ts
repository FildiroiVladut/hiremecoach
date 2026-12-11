import { fold } from "@/lib/cv/rules/text";
import type { Pack } from "@/lib/jobs/pack";

/**
 * Romanian names for skills and requirements in a Romanian UI (B4). The
 * source name is kept where it is stored; only what is shown changes. A name
 * is translated when it is a pack skill (or one of its aliases, at 0.85
 * similarity or better), or an ESCO skill with a Romanian label; else it is
 * shown as written.
 */

const norm = (s: string) => fold(s).replace(/[^\p{L}\d+#.]+/gu, " ").trim();

/** Dice similarity on letter pairs: 1 = same, 0 = nothing shared. */
export function similarity(a: string, b: string): number {
  const [x, y] = [norm(a), norm(b)];
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const pairs = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const [px, py] = [pairs(x), pairs(y)];
  let both = 0;
  for (const [k, n] of px) both += Math.min(n, py.get(k) ?? 0);
  return (2 * both) / (x.length - 1 + (y.length - 1));
}

export const MATCH = 0.85;

/** Canonical pack skill → Romanian, and every alias → its canonical name: built once per pack list. */
function index(packs: readonly Pack[]) {
  const ro = new Map<string, string>();
  const canon = new Map<string, string>();
  for (const p of packs) {
    for (const [en, r] of Object.entries(p.skillRo ?? {})) ro.set(norm(en), r);
    for (const [alias, en] of Object.entries(p.skillAliases)) {
      canon.set(norm(alias), en);
      canon.set(norm(en), en);
    }
  }
  return { ro, canon };
}
const cache = new WeakMap<readonly Pack[], ReturnType<typeof index>>();
const indexOf = (packs: readonly Pack[]) => cache.get(packs) ?? (cache.set(packs, index(packs)), cache.get(packs)!);

/** One name (no "&"): its Romanian name, or null when none is close enough. */
function one(name: string, packs: readonly Pack[]): string | null {
  const { ro, canon } = indexOf(packs);
  const n = norm(name);
  const exact = ro.get(n) ?? (canon.has(n) ? ro.get(norm(canon.get(n)!)) : undefined);
  if (exact) return exact;
  let best: { r: string; s: number } | null = null;
  for (const [alias, en] of canon) {
    const r = ro.get(norm(en));
    if (!r) continue;
    const s = similarity(n, alias);
    if (s >= MATCH && (!best || s > best.s)) best = { r, s };
  }
  return best?.r ?? null;
}

const capital = (s: string) => (s ? s[0].toLocaleUpperCase("ro-RO") + s.slice(1) : s);

/**
 * A skill as the Romanian UI shows it. "Fresh pasta & Italian" → "Paste
 * proaspete și bucătărie italiană" only when every part has a Romanian name;
 * else the name as written.
 */
export function skillRo(name: string, packs: readonly Pack[]): string {
  const whole = one(name, packs);
  if (whole) return capital(whole);
  const parts = name.split(/\s*(?:&|,|\/|\+|\band\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return name;
  const ro = parts.map((p) => one(p, packs));
  if (!ro.every(Boolean)) return name;
  // "Fine dining & fine-dining service" → one "Fine dining", not "Fine dining și fine dining".
  const distinct = ro.filter((r, i) => ro.findIndex((x) => x!.toLocaleLowerCase("ro-RO") === r!.toLocaleLowerCase("ro-RO")) === i) as string[];
  return capital(distinct.map((r, i) => (i ? r.charAt(0).toLocaleLowerCase("ro-RO") + r.slice(1) : r)).join(" și "));
}

/** A job's requirement: the ESCO Romanian label for an ESCO skill, else the pack's Romanian name, else as written. */
export function reqRo(req: { skillId: string; label: string }, packs: readonly Pack[], escoRo?: (id: string) => string | undefined): string {
  const fromEsco = !req.skillId.startsWith("alias:") ? escoRo?.(req.skillId) : undefined;
  return fromEsco ?? one(req.label, packs) ?? req.label;
}
