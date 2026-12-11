import { bucharestParts } from "@/lib/dates";

/**
 * D2: how old an ad is and whether it is still open. Pure: the HEAD request
 * itself lives in adCheck.ts; this only reads its answer.
 */

/** Older than this, an ad waits in "Prea departe" with the reason "vechi". */
export const STALE_DAYS = 45;
/** A saved or pasted ad's page is asked again at most this often. */
export const CHECK_EVERY_MS = 24 * 3600_000;

const DAY = 86_400_000;

/** Calendar days between two instants, both read on Bucharest's wall clock. */
export function daysAgo(at: Date | string, now: Date): number {
  const day = (d: Date | string) => {
    const w = bucharestParts(new Date(d));
    return Date.UTC(w.year, w.month - 1, w.day);
  };
  return Math.round((day(now) - day(at)) / DAY);
}

/** "azi", "ieri", "acum 3 zile", "acum 5 săpt."; no date → "dată necunoscută". */
export function adAge(postedAt: string | null | undefined, now: Date): string {
  if (!postedAt || Number.isNaN(new Date(postedAt).getTime())) return "dată necunoscută";
  const d = Math.max(0, daysAgo(postedAt, now));
  if (d === 0) return "azi";
  if (d === 1) return "ieri";
  if (d < 14) return `acum ${d} zile`;
  return `acum ${Math.floor(d / 7)} săpt.`;
}

/** Posted more than STALE_DAYS ago. No date is not old: we do not know. */
export const isStale = (postedAt: string | null | undefined, now: Date) => !!postedAt && daysAgo(postedAt, now) > STALE_DAYS;

/** The ad says until when it runs (JSON-LD `validThrough`) and that day is behind us. */
export function isExpired(job: { validThrough?: string }, now: Date): boolean {
  if (!job.validThrough) return false;
  const t = new Date(job.validThrough).getTime();
  return !Number.isNaN(t) && t < now.getTime();
}

export type AdState = "open" | "closed" | "unknown";

/** Pages a board sends you to when the ad is gone: its home, a list of jobs, a search. */
const LISTING = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:jobs?|locuri-de-munca|joburi|cariere|careers?|search|cauta|anunturi|oferte)?\/?$/i;

/**
 * What a HEAD answer says about the ad: 404 / 410 → closed; a redirect to the
 * site's home or a job list → closed; another redirect or 2xx → open.
 * Anything else (403, 405, 5xx, a timeout) proves nothing: unknown.
 */
export function classifyHead(status: number, location: string | null, url: string): AdState {
  if (status === 404 || status === 410) return "closed";
  if (status >= 200 && status < 300) return "open";
  if (status >= 300 && status < 400 && location) {
    let from: URL, to: URL;
    try {
      from = new URL(url);
      to = new URL(location, url);
    } catch {
      return "unknown";
    }
    const path = to.pathname.replace(/\/+$/, "") || "/";
    // Only the ad's path changed in case or slash: the same page.
    if (to.host === from.host && path.toLowerCase() === (from.pathname.replace(/\/+$/, "") || "/").toLowerCase()) return "open";
    if (LISTING.test(path) || (to.host === from.host && from.pathname.startsWith(`${path}/`) && !to.search)) return "closed";
    return "open";
  }
  return "unknown";
}

/** Asked in the last 24 h: not again yet. */
export const checkedRecently = (checkedAt: Date | null, now: Date) => !!checkedAt && now.getTime() - checkedAt.getTime() < CHECK_EVERY_MS;
