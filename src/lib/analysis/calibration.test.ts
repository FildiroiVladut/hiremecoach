import { describe, expect, it } from "vitest";
import type { Experience } from "@/lib/quiz/schema";
import { capTop, evidenceLine, type ScoredSkill } from "./build";
import { estimatePull, goalKind } from "./demo";
import { recognitionName, recognitionsOf } from "./recognitions";

const exp = (p: Partial<Experience>): Experience => ({
  id: "e1", kind: "job", role: "Chef", organization: "", startYear: 2020, endYear: 2021, description: "", result: "", enjoyment: null, ...p,
});
const skill = (name: string, level: number, keys: string[] = []): ScoredSkill => ({
  name, category: "Creativ", level, selfRating: null, inferred: false, calibration: null, marketDemand: "medie", evidenceNote: "", experienceKeys: keys,
});

describe("rating cap", () => {
  it("keeps 9-10 for at most 15% of skills, the strongest first", () => {
    const byId = new Map([["a", exp({ id: "a", startYear: 2015, endYear: 2025 })], ["b", exp({ id: "b", startYear: 2024, endYear: 2025 })]]);
    const skills = [skill("A", 9, ["a"]), skill("B", 9, ["b"]), skill("C", 10), ...Array.from({ length: 10 }, (_, i) => skill(`x${i}`, 5))];
    capTop(skills, byId);
    expect(skills.filter((s) => s.level >= 9).map((s) => s.name)).toEqual(["C"]); // 13 skills → 1 at the top
    expect(skills.find((s) => s.name === "A")!.level).toBe(8);
  });
  it("with 14 skills two may stay, ordered by years of evidence", () => {
    const byId = new Map([["a", exp({ id: "a", startYear: 2015, endYear: 2025 })], ["b", exp({ id: "b", startYear: 2024, endYear: 2025 })]]);
    const skills = [skill("short", 9, ["b"]), skill("long", 9, ["a"]), skill("one", 9), ...Array.from({ length: 11 }, (_, i) => skill(`x${i}`, 4))];
    capTop(skills, byId);
    expect(skills.filter((s) => s.level >= 9).map((s) => s.name).sort()).toEqual(["long", "short"]);
  });
});

describe("stale skills", () => {
  it("unused for over five years stays at 5 or below", async () => {
    const { evidenceLevel } = await import("@/lib/scoring/evidence");
    const facts = { paidYears: 3, hasPractice: true, quantified: true, leadershipTitle: false, recognition: false, lastUsedYear: 2020, ledOrTaught: false };
    expect(evidenceLevel(8, facts, 2026)).toBe(5);
    expect(evidenceLevel(8, { ...facts, lastUsedYear: 2022 }, 2026)).toBeGreaterThan(5);
  });
});

describe("evidence line", () => {
  it("is title · org for two experiences, newest first, then +n", () => {
    const line = evidenceLine([
      exp({ role: "Line cook", organization: "Grano, Bucharest", endYear: 2018 }),
      exp({ role: "Head Chef", organization: "Shanti", endYear: 2024 }),
      exp({ role: "Sous Chef", organization: "Barko", endYear: 2021 }),
    ]);
    expect(line).toBe("Head Chef · Shanti, Sous Chef · Barko +1");
  });
});

describe("recognitions", () => {
  it("names come from the dictionary", () => {
    expect(recognitionName("Michelin star")).toBe("MICHELIN Guide");
    expect(recognitionName("Bib Gourmand 2024")).toBe("MICHELIN Guide");
    expect(recognitionName("JRE – Jeunes Restaurateurs")).toBe("JRE");
    expect(recognitionName("Kitchen leadership")).toBeNull();
  });
  it("each one says where, and details like toques stay", () => {
    const r = recognitionsOf([
      exp({ organization: "Kaiamo, Bucharest", endYear: 2019, recognitions: ["Gault&Millau 3 toques", "JRE"] }),
      exp({ organization: "La Ripa", endYear: 2026, recognitions: ["Gambero Rosso", "JRE"] }),
    ]);
    expect(r).toEqual([
      { name: "Gambero Rosso", where: "La Ripa · 2026" },
      { name: "JRE", where: "La Ripa, Kaiamo" },
      { name: "Gault&Millau · 3 toques", where: "Kaiamo · 2019" },
    ]);
  });
});

describe("pull estimate", () => {
  const base = { liked: [], dialRank: null, sinceInLane: null, stepDelta: null, adjacent: false, ownTrade: false, goal: null, mentioned: false } as const;
  it("is the rounded average liking in the domain, +1 when the goals name the role", () => {
    expect(estimatePull({ ...base, liked: [4, 3] })).toBe(4);
    expect(estimatePull({ ...base, liked: [4, null], mentioned: true })).toBe(5);
    expect(estimatePull({ ...base, liked: [5], mentioned: true })).toBe(5);
    expect(estimatePull(base)).toBe(3);
  });
  it("without ratings, the dial, the lane's recency and the goal spread the roles", () => {
    const trade = { ...base, dialRank: 0, sinceInLane: 0, stepDelta: 0, ownTrade: true };
    expect(estimatePull({ ...trade, heldRecently: true })).toBe(5);
    expect(estimatePull(trade)).toBe(4);
    expect(estimatePull({ ...trade, adjacent: true, stepDelta: null })).toBe(3);
    expect(estimatePull({ ...base, dialRank: 1, sinceInLane: 6 })).toBe(3);
    expect(estimatePull({ ...base, dialRank: -1 })).toBe(2);
    expect(estimatePull({ ...base, dialRank: 1, goal: "change" })).toBe(5);
    expect(estimatePull({ ...trade, goal: "change" })).toBe(4);
    expect(estimatePull({ ...base, liked: [1, 2], dialRank: -1, sinceInLane: 8 })).toBe(1);
  });
  it("reads the goal step", () => {
    expect([goalKind(""), goalKind("Vreau să devin Executive Chef"), goalKind("Vreau să mă reorientez, să schimb domeniul"), goalKind("Un job stabil")]).toEqual([null, "grow", "change", "steady"]);
    expect(goalKind("Să avansez la un rol de conducere")).toBe("grow");
  });
});
