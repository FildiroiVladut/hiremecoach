import { fragmentKey, type Role } from "./entries";

/**
 * What this person corrected, so the next CV they read gets it right: a
 * fragment ("Grano") and the role they gave it (company). Kept in this
 * browser only, never sent anywhere. Newest wins, at most 500.
 */

export const LEARN_KEY = "hmc.cv.learned";
const MAX = 500;

type Store = Pick<Storage, "getItem" | "setItem">;

const browserStore = (): Store | null => (typeof localStorage === "undefined" ? null : localStorage);

function load(store: Store | null): [string, Role][] {
  try {
    const raw = store?.getItem(LEARN_KEY);
    const list = raw ? (JSON.parse(raw) as [string, Role][]) : [];
    return Array.isArray(list) ? list.filter((x) => Array.isArray(x) && typeof x[0] === "string") : [];
  } catch {
    return [];
  }
}

/** Remembers that `fragment` is a company, a position or a location. */
export function learn(fragment: string, role: Role, store: Store | null = browserStore()) {
  const key = fragmentKey(fragment);
  if (!store || key.length < 2 || key.length > 80) return;
  const list = load(store).filter(([k]) => k !== key);
  list.push([key, role]);
  store.setItem(LEARN_KEY, JSON.stringify(list.slice(-MAX)));
}

/** Everything learned so far, for the next reading. */
export function learned(store: Store | null = browserStore()): Map<string, Role> {
  return new Map(load(store));
}
