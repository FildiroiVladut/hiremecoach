import { expect } from "vitest";
import { toAnswers, type Draft } from "@/app/quiz/draft";
import { mainConcept } from "@/app/quiz/skills";
import { coveredYears } from "@/lib/scoring/evidence";

/** Fragments an older reader saved in the owner's draft (2026-12-10): regression cases. */
export const FRAGMENTS = ["a weekend", "cities", "by referral", "high-end night clubs", "Breakfast & brunch to party menus in", "Catering team serving 2", "Menus and team training in other", "Small private events to a 600-guest"];

/** Every promise of the Skills step, checked on a tidied draft. */
export function checkSkills(d: Draft) {
  const exps = toAnswers(d).experiences.filter((e) => e.kind !== "curs");
  const career = coveredYears(exps, 2026);
  const names = d.skills.map((s) => s.name);
  for (const f of FRAGMENTS) expect(names).not.toContain(f);
  for (const s of d.skills) expect([s.name, Number(s.years) <= career]).toEqual([s.name, true]);
  const mains = d.skills.map((s) => mainConcept(s.name)).filter((k): k is string => k !== null);
  expect(mains.length, mains.join(", ")).toBe(new Set(mains).size);
}

