import { describe, expect, it } from "vitest";
import { isUnder, markOf, radarOf, relevel, skillId, underBy, withMarks, type Evidence, type SkillRating } from "./amprenta";

const ev = (kind: Evidence["kind"], key: string): Evidence => ({ key, kind, title: key, detail: "" });
const skill = (i: number, level = 10 - (i % 10)): Omit<SkillRating, "confirmed" | "userLevel" | "hidden"> => ({
  id: `s${i}`,
  name: `Skill ${i}`,
  level,
  proposed: level,
  selfRating: null,
  evidence: [ev("EXP", "x:a"), ev("CV", "cv:rand")],
});

describe("Amprenta: the model", () => {
  it("5 skills → a radar of 5; 4 → no radar, only the strip", () => {
    expect(radarOf(withMarks([0, 1, 2, 3, 4].map((i) => skill(i)), []))).toMatchObject({ radar: true, outside: [] });
    expect(radarOf(withMarks([0, 1, 2, 3, 4].map((i) => skill(i)), [])).spokes).toHaveLength(5);
    expect(radarOf(withMarks([0, 1, 2, 3].map((i) => skill(i)), [])).radar).toBe(false);
  });

  it("20 skills → the top 16 on the radar, highest first; 4 'în afara amprentei'", () => {
    const r = radarOf(withMarks(Array.from({ length: 20 }, (_, i) => skill(i)), []));
    expect(r.spokes).toHaveLength(16);
    expect(r.outside).toHaveLength(4);
    const levels = r.spokes.map((s) => s.level);
    expect(levels).toEqual([...levels].sort((a, b) => b - a));
    expect(Math.min(...levels)).toBeGreaterThanOrEqual(Math.max(...r.outside.map((s) => s.level)));
  });

  it("a hidden skill leaves the radar and stays in the hidden list", () => {
    const all = withMarks([0, 1, 2, 3, 4, 5].map((i) => skill(i)), [{ skillId: "s0", confirmed: false, userLevel: null, hidden: true, excluded: [], added: [] }]);
    const r = radarOf(all);
    expect(r.spokes.map((s) => s.id)).not.toContain("s0");
    expect(r.hidden.map((s) => s.id)).toEqual(["s0"]);
  });

  it("underrated = level − 2 × self-rating ≥ 3; a corrected level counts", () => {
    const s = { level: 8, userLevel: null, selfRating: 2 };
    expect([isUnder(s), underBy(s)]).toEqual([true, 4]);
    expect(isUnder({ ...s, userLevel: 6 })).toBe(false);
    expect(isUnder({ ...s, selfRating: null })).toBe(false);
  });

  it("excluding a proof lowers the level by its weight; adding one lifts it by 1 at most", () => {
    const items = [ev("EXP", "a"), ev("EXP", "b"), ev("CV", "c")];
    expect(relevel(8, items)).toBe(8);
    expect(relevel(8, items.map((e) => (e.key === "a" ? { ...e, excluded: true } : e)))).toBe(5);
    expect(relevel(8, [...items, { ...ev("CERT", "own:0"), own: true }])).toBe(9);
    expect(relevel(8, items.map((e) => ({ ...e, excluded: true })))).toBe(1);
  });

  it("confirm, correct, exclude, hide, add: all four come back through markOf → withMarks (a reload)", () => {
    const [s] = withMarks([skill(1, 8)], []);
    const edited: SkillRating = {
      ...s,
      confirmed: true,
      userLevel: 9,
      hidden: true,
      evidence: [...s.evidence.map((e) => (e.key === "cv:rand" ? { ...e, excluded: true } : e)), { key: "own:0", kind: "CERT", title: "LLM", detail: "Bristol", own: true }],
    };
    const [back] = withMarks([skill(1, 8)], [markOf(edited)]);
    expect([back.confirmed, back.userLevel, back.hidden]).toEqual([true, 9, true]);
    expect(back.evidence.find((e) => e.key === "cv:rand")?.excluded).toBe(true);
    expect(back.evidence.find((e) => e.own)).toMatchObject({ kind: "CERT", title: "LLM" });
  });

  it("skill ids are stable across diacritics and case", () => {
    expect(skillId("Arbitraj internațional")).toBe(skillId("arbitraj international"));
  });
});
