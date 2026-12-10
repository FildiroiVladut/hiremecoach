import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCvText, toCvImport } from "@/lib/cv/rules";
import { proofFor } from "@/lib/analysis/proof";
import { coveredYears } from "@/lib/scoring/evidence";
import { emptyDraft, toAnswers, type DraftSkill } from "./draft";
import { addCv } from "./master";
import { mergeSkills, tidySkills } from "./skills";
import { checkSkills, FRAGMENTS } from "../../../test/skills-check";

const NOW = new Date(2026, 11, 10);
const fx = (f: string) => toCvImport(parseCvText(readFileSync(`test/fixtures/cv/${f}`, "utf8"), {}, NOW), NOW);
const skill = (name: string, years = "", selfRating: number | null = null): DraftSkill => ({ name, years, selfRating });

describe("the Skills step's list", () => {
  it("one skill per concept, in the richer wording, keeping what the person said", () => {
    const merged = mergeSkills([skill("Kitchen leadership", "", 4), skill("Team leadership & training"), skill("Menu development"), skill("Menu development & seasonal cooking"), skill("SQL")]);
    expect(merged.map((s) => s.name)).toEqual(["Team leadership & training", "Menu development & seasonal cooking", "SQL"]);
    expect(merged[0].selfRating).toBe(4);
  });

  it("two anonymised CVs plus an old list: no fragments, no years over the career, every proven skill has years, nothing rated for you", () => {
    let d = addCv(emptyDraft(), fx("two-careers-old-anon.txt"), { label: "a", now: NOW }).draft;
    d = addCv(d, fx("two-careers-anon.txt"), { label: "b", now: NOW }).draft;
    expect(d.skills.every((s) => s.selfRating === null)).toBe(true);
    d = { ...d, skills: [...d.skills, ...FRAGMENTS.map((f) => skill(f, "3", 3)), skill("Kitchen leadership", "16.5", 4)] };
    const t = tidySkills(d, 2026);
    checkSkills(t);
    const exps = toAnswers(t).experiences;
    for (const s of t.skills) {
      const proven = exps.some((e) => proofFor(s.name).patterns.some((re) => re.test(`${e.role} ${e.organization} ${e.description} ${e.result}`)));
      if (proven) expect([s.name, s.years]).not.toEqual([s.name, ""]);
    }
  });

  it("a typed number stays, but never above the career", () => {
    let d = addCv(emptyDraft(), fx("two-careers-anon.txt"), { label: "b", now: NOW }).draft;
    d = { ...d, skills: [{ name: "Kitchen leadership", years: "40", selfRating: null, yearsEdited: true }, { name: "SQL", years: "1", selfRating: null, yearsEdited: true }] };
    const t = tidySkills(d, 2026);
    const career = coveredYears(toAnswers(t).experiences.filter((e) => e.kind !== "curs"), 2026);
    expect(Number(t.skills[0].years)).toBe(Math.round(career * 2) / 2);
    expect(t.skills[1].years).toBe("1");
  });
});
