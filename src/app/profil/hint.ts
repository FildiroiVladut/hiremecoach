/**
 * The first-visit hint on the Fit × Pull map: shown once, until the first
 * real drag, a tap on ×, or 8 seconds. Pure, so it can be tested without a DOM.
 */
export const HINT_KEY = "hmc.hint.pull";
/** The first version of the hint: whoever dismissed it has seen it. */
const OLD_KEY = "hmc.map.hint";
export const HINT_MS = 8000;

export interface HintStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** True on the first visit: nothing stored yet. Without storage (private mode, server) it never shows. */
export function hintDue(store: HintStore | null): boolean {
  try {
    return !!store && store.getItem(HINT_KEY) === null && store.getItem(OLD_KEY) === null;
  } catch {
    return false;
  }
}

export function dismissHint(store: HintStore | null): void {
  try {
    store?.setItem(HINT_KEY, "1");
  } catch {}
}
