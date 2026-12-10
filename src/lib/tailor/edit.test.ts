import { describe, expect, it } from "vitest";
import type { CvDraft, CvExperience } from "./cv";
import { addFromPool, addSkill, cycleText, moveBullet, moveExperience, moveSkill, removeBullet, removeSkill, resetSection, setMode } from "./edit";

const b = (text: string) => ({ text, reqIds: [], hasFact: false, alternatives: [], state: "proposed" as const });
const exp = (expId: string, bullets: string[], mode: CvExperience["mode"] = "full"): CvExperience => ({ expId, title: expId, org: "", kind: "job", period: "", relevance: 0, group: "it", onField: true, mode, collapsed: mode !== "full", bullets: bullets.map(b), lineBullet: null });
const base: CvDraft = {
  lang: "ro", headline: "A", headlines: ["A", "B", "C"], summary: "S1", summaries: ["S1", "S2"], years: 1, domain: "", jobGroup: "25",
  experiences: [exp("x", ["x1", "x2", "x3"]), exp("y", ["y1"]), exp("k", ["k1"], "hidden")], lineGroups: [], education: [],
  skills: ["HTML", "SQL", "Excel"], skillPool: ["Italian cuisine"], languages: [], certificates: [], recognitions: [], coverage: [], proposals: [],
  pool: [{ kind: "fact", expId: "k", text: "Served 200 covers a night", reqIds: [], hasFact: true }], notes: [],
};

describe("hand edits", () => {
  it("reorder experiences, bullets and skills", () => {
    expect(moveExperience(base, 1, 0).experiences.map((e) => e.expId)).toEqual(["y", "x", "k"]);
    expect(moveBullet(base, "x", 2, 0).experiences[0].bullets.map((x) => x.text)).toEqual(["x3", "x1", "x2"]);
    expect(moveSkill(base, 0, 2).skills).toEqual(["SQL", "Excel", "HTML"]);
    expect(moveExperience(base, 9, 0)).toBe(base);
  });
  it("modes: full / one line / hidden", () => {
    const h = setMode(base, "x", "hidden");
    expect(h.experiences[0]).toMatchObject({ mode: "hidden", collapsed: true });
    expect(setMode(h, "x", "full").experiences[0]).toMatchObject({ mode: "full", collapsed: false });
  });
  it("add from profile: into its own experience, shown in full, out of the pool; removing puts it back", () => {
    const a = addFromPool(base, base.pool[0]);
    expect(a.experiences[2]).toMatchObject({ mode: "full" });
    expect(a.experiences[2].bullets.map((x) => x.text)).toEqual(["k1", "Served 200 covers a night"]);
    expect(a.pool).toEqual([]);
    const r = removeBullet(a, "k", 1);
    expect(r.pool.map((p) => p.text)).toEqual(["Served 200 covers a night"]);
  });
  it("skills: remove to the pool, add from it, no duplicates", () => {
    const r = removeSkill(base, "SQL");
    expect(r.skills).toEqual(["HTML", "Excel"]);
    expect(r.skillPool).toEqual(["SQL", "Italian cuisine"]);
    expect(addSkill(r, "SQL").skills).toEqual(["HTML", "Excel", "SQL"]);
    expect(addSkill(base, "html")).toBe(base);
  });
  it("↻ cycles the suggestions; a hand-written text starts the cycle over", () => {
    expect(cycleText("A", base.headlines)).toBe("B");
    expect(cycleText("C", base.headlines)).toBe("A");
    expect(cycleText("mine", base.headlines)).toBe("A");
  });
  it("reset one section, keep the rest", () => {
    const edited = removeSkill(setMode({ ...base, headline: "Mine" }, "x", "hidden"), "SQL");
    const r = resetSection(edited, base, "skills");
    expect(r.skills).toEqual(base.skills);
    expect(r.headline).toBe("Mine");
    expect(r.experiences[0].mode).toBe("hidden");
  });
});
