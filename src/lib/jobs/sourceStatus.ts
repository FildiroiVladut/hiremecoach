import { dbCache } from "./jobStore";
import { JOOBLE_DAILY_MAX, SOURCES, usageDay, type JobCache } from "./sources/index";

/** Jooble's free plan: 100 calls a day (the app itself stops at JOOBLE_DAILY_MAX). */
export const JOOBLE_PLAN = 100;

export interface SourceState {
  id: string;
  name: string;
  /** Every key it needs is set. Keys themselves are never exposed. */
  connected: boolean;
  today: number;
  /** The cap shown next to the count, when the source has one. */
  cap: number | null;
  /** The last call's error, when the last call failed. */
  lastError: string | null;
}

/** One line per fetched source, for /surse and /api/jobs/sources. */
export async function sourceStates(env: Record<string, string | undefined>, now = new Date(), cache: JobCache = dbCache()): Promise<SourceState[]> {
  const day = usageDay(now);
  return Promise.all(
    SOURCES.map(async (s) => {
      const u = await cache.usage(s.id, day);
      return {
        id: s.id,
        name: s.id === "jooble-abroad" ? "Jooble (străinătate)" : s.name,
        connected: !s.needsKey?.some((k) => !env[k]),
        today: u.count,
        cap: s.id.startsWith("jooble") ? JOOBLE_PLAN : null,
        lastError: u.lastError,
      };
    }),
  );
}

/** "Jooble · 37/100 azi", "Careerjet · neconectat", "Jooble · 3/100 azi · nu a răspuns (jooble.org answered 403)". */
export function stateLine(s: SourceState): string {
  if (!s.connected) return `${s.name} · neconectat`;
  const count = s.cap ? `${s.today}/${s.cap} azi` : `${s.today} ${s.today === 1 ? "căutare" : "căutări"} azi`;
  return `${s.name} · ${count}${s.lastError ? ` · nu a răspuns (${s.lastError})` : ""}`;
}

export { JOOBLE_DAILY_MAX };
