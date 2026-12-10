import { describe, expect, it } from "vitest";
import { hiddenBy, proposal, type SkipLog } from "./filters";

const skip = (reason: SkipLog["reason"], group: string | null = "25"): SkipLog => ({ reason, group, occupation: "software developer" });
const card = { seniority: "mid", location: "Cluj-Napoca", remote: false, salary: null, group: "25" };

describe("skip reasons propose a filter after 3 identical ones", () => {
  it("two are not enough, three are; once on, it's not proposed again", () => {
    expect(proposal([skip("too-far"), skip("too-far")], {}, "Bucuresti")).toBeNull();
    const p = proposal([skip("too-far"), skip("salary"), skip("too-far"), skip("too-far")], {}, "Bucuresti");
    expect(p).toMatchObject({ reason: "too-far", filters: { farFrom: "Bucuresti" } });
    expect(proposal([skip("too-far"), skip("too-far"), skip("too-far")], { farFrom: "Bucuresti" }, "Bucuresti")).toBeNull();
  });
  it("'not my field' counts per occupation group", () => {
    expect(proposal([skip("not-my-field", "25"), skip("not-my-field", "52"), skip("not-my-field", "25")], {}, null)).toBeNull();
    expect(proposal([skip("not-my-field", "25"), skip("not-my-field", "25"), skip("not-my-field", "25")], {}, null)?.filters).toEqual({ groups: ["25"] });
  });
  it("filters hide what they say, remote jobs stay when far", () => {
    expect(hiddenBy(card, { farFrom: "București" })).toBe(true);
    expect(hiddenBy({ ...card, remote: true }, { farFrom: "București" })).toBe(false);
    expect(hiddenBy({ ...card, location: "Bucuresti, RO" }, { farFrom: "București" })).toBe(false);
    expect(hiddenBy({ ...card, seniority: "junior" }, { tooJunior: true })).toBe(true);
    expect(hiddenBy(card, { noSalary: true })).toBe(true);
    expect(hiddenBy(card, { groups: ["25"] })).toBe(true);
    expect(hiddenBy(card, {})).toBe(false);
  });
});
