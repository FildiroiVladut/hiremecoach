import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCvText, toCvImport } from "@/lib/cv/rules";
import { proofFor } from "@/lib/analysis/proof";
import { coveredYears } from "@/lib/scoring/evidence";
import { emptyDraft, toAnswers, type DraftSkill } from "./draft";
import { addCv } from "./master";
import { PACKS } from "@/data/packs";
import { applyProposals, farFromEvidence, mergeSkills, skillEvidence, suggestSkills, tidySkills } from "./skills";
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

describe("B3: the shelf", () => {
  const draft = () => {
    let d = addCv(emptyDraft(), fx("two-careers-old-anon.txt"), { label: "a", now: NOW }).draft;
    d = addCv(d, fx("two-careers-anon.txt"), { label: "b", now: NOW }).draft;
    const names = ["Team leadership & training", "Fresh pasta", "Menu development", "Project management", "Web development", "Stock control"];
    return tidySkills({ ...d, skills: names.map((n) => skill(n)) }, 2026);
  };
  it("each proven skill shows where it comes from and a 1–5 proposal from the evidence", () => {
    const d = draft();
    const proven = d.skills.map((s) => ({ s, ev: skillEvidence(s, d, 2026) })).filter((x) => x.ev.proposed !== null);
    expect(proven.length).toBeGreaterThan(3);
    for (const { ev } of proven) {
      expect(ev.line).toMatch(/\S · \S/);
      expect(ev.proposed).toBeGreaterThanOrEqual(1);
      expect(ev.proposed).toBeLessThanOrEqual(5);
    }
    expect(skillEvidence(skill("Underwater welding"), d, 2026)).toEqual({ line: "", proposed: null });
  });
  it("'aplică propunerile' fills only the unrated ones, marked proposed, and sends them as not rated", () => {
    const d = draft();
    const mine = { ...d, skills: d.skills.map((s, i) => (i === 0 ? { ...s, selfRating: 2 } : s)) };
    const filled = applyProposals(mine, 2026);
    expect(filled.skills[0]).toMatchObject({ selfRating: 2 });
    expect(filled.skills[0].proposed).toBeFalsy();
    const auto = filled.skills.filter((s) => s.proposed);
    expect(auto.length).toBeGreaterThan(0);
    // The data model is unchanged: { name, years, selfRating }; a proposal is the evidence's, not the person's.
    const sent = toAnswers(filled).skills;
    expect(Object.keys(sent[0]).sort()).toEqual(["name", "selfRating", "years"]);
    expect(sent.filter((s) => auto.some((a) => a.name.trim() === s.name)).every((s) => s.selfRating === null)).toBe(true);
  });
  it("two steps apart is far", () => {
    expect([farFromEvidence(5, 3), farFromEvidence(4, 3), farFromEvidence(null, 3), farFromEvidence(1, null)]).toEqual([true, false, false, false]);
  });
});

describe("E5: 'Poate și' suggestions", () => {
  const chefAndIt = () => {
    let d = addCv(emptyDraft(), fx("two-careers-old-anon.txt"), { label: "a", now: NOW }).draft;
    d = addCv(d, fx("two-careers-anon.txt"), { label: "b", now: NOW }).draft;
    return tidySkills({ ...d, domains: ["hospitality", "software"] }, 2026);
  };
  const horeca = new Set(Object.values(PACKS.find((p) => p.id === "hospitality")!.skillAliases));
  it("a chef who also did IT: five, at least three from the kitchen, at most two from IT", () => {
    const got = suggestSkills(chefAndIt(), PACKS, 2026);
    expect(got).toHaveLength(5);
    expect(got.filter((n) => horeca.has(n)).length).toBeGreaterThanOrEqual(3);
  });
  it("never one already on the list", () => {
    const d = chefAndIt();
    const got = suggestSkills(d, PACKS, 2026);
    const withThem = { ...d, skills: [...d.skills, ...got.map((n) => skill(n))] };
    const next = suggestSkills(withThem, PACKS, 2026);
    expect(next.filter((n) => got.includes(n))).toEqual([]);
  });
  it("no Dial field with a pack: nothing to suggest", () => {
    expect(suggestSkills({ ...chefAndIt(), domains: [] }, PACKS, 2026)).toEqual([]);
  });
});
