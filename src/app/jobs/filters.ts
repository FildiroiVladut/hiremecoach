/**
 * Skip reasons teach the board: after three identical ones the app proposes a
 * filter, and only the person's yes turns it on. Kept in localStorage.
 */

export type Reason = "too-junior" | "too-far" | "salary" | "not-my-field";
export const REASONS: [Reason, string][] = [
  ["too-junior", "prea junior"],
  ["too-far", "prea departe"],
  ["salary", "salariul"],
  ["not-my-field", "nu e domeniul meu"],
];

export interface Filters {
  tooJunior?: boolean;
  /** Hide jobs outside this city (remote ones stay). */
  farFrom?: string;
  noSalary?: boolean;
  /** ISCO 2-digit groups to hide. */
  groups?: string[];
}
export interface SkipLog {
  reason: Reason;
  group: string | null;
  occupation: string | null;
}
export interface Proposal {
  reason: Reason;
  text: string;
  filters: Filters;
}

export const FILTERS_KEY = "hmc.jobs.filters";
export const SKIPS_KEY = "hmc.jobs.skips";
/** Same reason this many times in a row of recent skips: propose. */
export const PROPOSE_AFTER = 3;

interface CardLike {
  seniority: string | null;
  location: string;
  remote: boolean;
  salary: string | null;
  group: string | null;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function hiddenBy(c: CardLike, f: Filters): boolean {
  if (f.tooJunior && (c.seniority === "intern" || c.seniority === "junior")) return true;
  if (f.farFrom && !c.remote && !fold(c.location).includes(fold(f.farFrom))) return true;
  if (f.noSalary && !c.salary) return true;
  if (f.groups?.length && c.group && f.groups.includes(c.group)) return true;
  return false;
}

/** A filter to propose after this skip, or null. Not proposed again once it's on. */
export function proposal(log: SkipLog[], current: Filters, city: string | null): Proposal | null {
  const last = log.at(-1);
  if (!last) return null;
  const same = log.filter((l) => l.reason === last.reason && (last.reason !== "not-my-field" || l.group === last.group));
  if (same.length < PROPOSE_AFTER) return null;
  switch (last.reason) {
    case "too-junior":
      return current.tooJunior ? null : { reason: last.reason, text: "Ascunzi joburile de junior și internship?", filters: { ...current, tooJunior: true } };
    case "too-far":
      return !city || current.farFrom ? null : { reason: last.reason, text: `Ascunzi joburile din afara orașului ${city}? (remote rămân)`, filters: { ...current, farFrom: city } };
    case "salary":
      return current.noSalary ? null : { reason: last.reason, text: "Ascunzi joburile care nu spun salariul?", filters: { ...current, noSalary: true } };
    case "not-my-field":
      return !last.group || current.groups?.includes(last.group)
        ? null
        : { reason: last.reason, text: `Ascunzi joburile de felul „${last.occupation ?? "acesta"}”?`, filters: { ...current, groups: [...(current.groups ?? []), last.group] } };
  }
}

export function readJson<T>(storage: Pick<Storage, "getItem">, key: string, fallback: T): T {
  try {
    const v = storage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
