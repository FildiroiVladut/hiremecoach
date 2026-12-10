import { describe, expect, it } from "vitest";
import { dismissHint, HINT_KEY, hintDue, type HintStore } from "./hint";

const memory = (): HintStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

describe("P3: first-visit hint on the map", () => {
  it("shows on the first visit and not after it is dismissed", () => {
    const s = memory();
    expect(hintDue(s)).toBe(true);
    dismissHint(s);
    expect(hintDue(s)).toBe(false);
  });
  it("a drag (which dismisses it) sets hmc.hint.pull", () => {
    const s = memory();
    dismissHint(s); // what the marker's pointerdown calls
    expect(s.data.get(HINT_KEY)).toBe("1");
  });
  it("never shows without storage or after the earlier hint was dismissed", () => {
    expect(hintDue(null)).toBe(false);
    const s = memory();
    s.setItem("hmc.map.hint", "1");
    expect(hintDue(s)).toBe(false);
    const broken: HintStore = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(hintDue(broken)).toBe(false);
    expect(() => dismissHint(broken)).not.toThrow();
  });
});
