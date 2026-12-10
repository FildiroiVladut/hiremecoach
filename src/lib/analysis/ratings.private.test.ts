import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDocument, toCvImport } from "@/lib/cv/rules";
import { readPdf } from "@/lib/cv/rules/reader";
import { emptyDraft, emptyExperience, toAnswers, type Draft } from "@/app/quiz/draft";
import { addCv, adoptSaved, markParallel, overlapsFor } from "@/app/quiz/master";
import { demoAnalysis } from "./demo";
import { buildProfile, NO_PROOF } from "./build";
import { repeatedJobs } from "@/lib/quiz/repeated";
import { tidySkills } from "@/app/quiz/skills";
import { suggestActivities } from "@/lib/cv/activities";
import { cardScore, gapMonths, profileStrength } from "@/app/quiz/strength";
import { gains, quoteOf } from "@/app/quiz/editor";
import { addSource, confirmBlock } from "@/app/quiz/master";
import { opensLane } from "@/app/quiz/LockIn";
import { laneName } from "@/lib/cv/lanes";
import { readFreeText } from "@/lib/cv/freetext";
import { checkSkills, FRAGMENTS } from "../../../test/skills-check";
import { buildResults, gapsOf } from "@/lib/results";

/**
 * Skill levels on the owner's two real CVs (private: never in the repo). Runs
 * only with CV_NEW=<path to the newer CV> and the older one in
 * test/fixtures/cv/private/. Uses the no-AI analysis, the same scoring code.
 */
const NOW = new Date(2026, 11, 10);
const OLD = join(process.cwd(), "test/fixtures/cv/private/two-column.pdf");
const NEW = process.env.CV_NEW ?? "";
const read = async (f: string) => toCvImport(parseDocument(await readPdf(new Uint8Array(readFileSync(f))), {}, NOW), NOW);

async function drafts() {
  const [oldCv, newCv] = [await read(OLD), await read(NEW)];
  let merged = addCv(emptyDraft(), oldCv, { label: "CV vechi", now: NOW }).draft;
  merged = addCv(merged, newCv, { label: "CV nou", now: NOW }).draft;
  merged = { ...merged, domains: ["hospitality", "software"] };
  const unmerged: Draft = { ...merged, experiences: [...oldCv.experiences, ...newCv.experiences].map((e, i) => ({ ...emptyExperience(`r${i}`), ...e })) };
  return { merged, unmerged };
}

export function levels(d: Draft) {
  const quiz = toAnswers(d);
  const profile = buildProfile(quiz, demoAnalysis(quiz, 2026), 2026);
  return Object.fromEntries(profile.skills.map((s) => [s.name, s.level]));
}

describe.skipIf(!NEW || !existsSync(NEW) || !existsSync(OLD))("skill levels on both real CVs", () => {
  it("task 2: the same history with every job listed twice gives the same levels", async () => {
    const { merged } = await drafts();
    const twice: Draft = { ...merged, experiences: [...merged.experiences, ...merged.experiences.map((e) => ({ ...e, id: `${e.id}-again` }))] };
    expect(levels(twice)).toEqual(levels(merged));
  });
  it("task 3: 9–10 only where the leading is about that skill", async () => {
    const l = levels((await drafts()).merged);
    const all = Object.values(l);
    const top = all.filter((n) => n >= 9).length;
    expect(top / all.length, JSON.stringify(l)).toBeLessThanOrEqual(0.3);
    // Real, measured, but not led: the 7–8 band at most (3 paid web years; 2 years of sales work), never 10 from a Head Chef title.
    expect(l["Website building, setup & maintenance"]).toBeLessThanOrEqual(7);
    expect(l["Sales & marketing coordination"]).toBeLessThanOrEqual(7);
    expect(l["Kitchen leadership"]).toBeGreaterThanOrEqual(9);
  });
  it("task 4: what the AI links without proof doesn't count", async () => {
    const { merged } = await drafts();
    const quiz = toAnswers({ ...merged, skills: [{ name: "Excel", years: "3", selfRating: 5 }] });
    const ai = demoAnalysis(quiz, 2026);
    const all = quiz.experiences.map((e) => e.id);
    const claim = (name: string) => ({ name, category: "Tehnic" as const, evidenceExperienceIds: all, proposedLevel: 10, ledOrTaught: true, inferred: false, marketDemand: "mare" as const, evidenceNote: "AI" });
    const profile = buildProfile(quiz, { ...ai, skills: [...ai.skills.filter((s) => !/excel|negoc/i.test(s.name)), claim("Excel"), claim("Negociere")] }, 2026);
    const excel = profile.skills.find((s) => /excel/i.test(s.name))!;
    expect([excel.level <= 2, excel.evidenceNote, excel.experienceKeys]).toEqual([true, NO_PROOF, []]);
    expect(profile.skills.find((s) => s.name === "Negociere")).toBeUndefined();
    for (const s of profile.skills) if (!s.experienceKeys.length) expect([s.name, s.level <= 2]).toEqual([s.name, true]);
  });
  it("task 5: recognitions are proof for the craft, never skills", async () => {
    const { merged } = await drafts();
    const quiz = toAnswers(merged);
    expect(quiz.experiences.some((e) => (e.recognitions ?? []).includes("MICHELIN Guide"))).toBe(true);
    expect(quiz.experiences.every((e) => !/Recunoașteri/.test(e.description))).toBe(true);
    // Even when the AI offers one as a skill.
    const ai = demoAnalysis(quiz, 2026);
    const kaiamo = quiz.experiences.find((e) => (e.recognitions ?? []).includes("Gault&Millau"))!;
    const fake = { name: "MICHELIN Guide", category: "Creativ" as const, evidenceExperienceIds: [kaiamo.id], proposedLevel: 9, ledOrTaught: false, inferred: true, marketDemand: "medie" as const, evidenceNote: "" };
    const names = buildProfile(quiz, { ...ai, skills: [...ai.skills, fake] }, 2026).skills.map((s) => s.name);
    for (const n of names) expect(n).not.toMatch(/michelin|gambero|gault|\bjre\b|50 best|toques?|jeunes/i);
    // Skills outside the cooking craft don't move with recognitions.
    const without = levels({ ...merged, experiences: merged.experiences.map((e) => ({ ...e, recognitions: [] })) });
    const withThem = levels(merged);
    for (const n of ["Kitchen leadership", "Client relations & communication", "Sales & marketing coordination", "Website building, setup & maintenance", "Project management", "Event organisation"])
      expect([n, withThem[n]]).toEqual([n, without[n]]);
  });
  it("task 6: only real skills, from the CVs and from an old saved draft", async () => {
    const [oldCv, newCv] = [await read(OLD), await read(NEW)];
    expect(oldCv.skills.map((s) => s.name)).toEqual([
      "Fresh pasta & Italian", "Mediterranean fish & seafood", "Fine dining & tasting menus", "Banqueting & large events",
      "Creative & Asian-fusion cuisine", "Private dining", "Menu development", "Kitchen leadership", "Hiring & training",
      "Supplier & stock control", "Waste control & cross-utilisation", "Allergens, special diets & wellness",
    ]);
    expect(newCv.skills.map((s) => s.name)).toEqual([
      "Team leadership & training", "Client relations & communication", "Sales & marketing coordination", "Project management",
      "Event organisation", "Website building, setup & maintenance", "Menu development & seasonal cooking", "Special diets, private dining & events",
    ]);
    const { merged } = await drafts();
    const junk = ["Wedding", "Bucharest", "000+ guests", "RANGE OF EXPERIENCE", "MICHELIN Guide"].map((name) => ({ name, years: "", selfRating: 3 }));
    const loaded = adoptSaved({ ...merged, skills: [...merged.skills, ...junk] });
    expect(loaded.skills.map((s) => s.name)).toEqual(merged.skills.map((s) => s.name));
    expect(loaded.skills).toHaveLength(20);
    // And the analysis never shows one, even if the AI offers it.
    const quiz = toAnswers({ ...merged, skills: [...merged.skills, ...junk] });
    const ai = demoAnalysis(quiz, 2026);
    const fake = junk.map((j) => ({ name: j.name, category: "Operațiuni" as const, evidenceExperienceIds: quiz.experiences.map((e) => e.id), proposedLevel: 8, ledOrTaught: false, inferred: true, marketDemand: "medie" as const, evidenceNote: "" }));
    const names = buildProfile(quiz, { ...ai, skills: [...ai.skills, ...fake] }, 2026).skills.map((s) => s.name);
    for (const j of junk) expect(names).not.toContain(j.name);
  });
  it("task 7: a profile from the unmerged list is flagged; the re-run has 14 jobs, each once", async () => {
    const { merged, unmerged } = await drafts();
    const stale = toAnswers(unmerged);
    expect(stale.experiences.length).toBeGreaterThanOrEqual(20);
    expect(repeatedJobs(stale.experiences, NOW).length).toBeGreaterThan(0);
    // "Refă analiza" sends this browser's draft, merged on load.
    const fresh = toAnswers(adoptSaved(merged));
    expect(fresh.experiences).toHaveLength(14);
    expect(repeatedJobs(fresh.experiences, NOW)).toEqual([]);
    const profile = buildProfile(fresh, demoAnalysis(fresh, 2026), 2026);
    const byId = new Map(fresh.experiences.map((e) => [e.id, e]));
    for (const s of profile.skills) {
      const jobs = s.experienceKeys.map((k) => `${byId.get(k)!.role} @ ${byId.get(k)!.organization}`);
      expect([s.name, jobs.length]).toEqual([s.name, new Set(jobs).size]);
    }
  });
  it("skills step: no fragments, no years over the career, one skill per concept", async () => {
    const { merged } = await drafts();
    const withOld = { ...merged, skills: [...merged.skills, ...FRAGMENTS.map((name) => ({ name, years: "2", selfRating: 3 })), { name: "Kitchen leadership", years: "16.5", selfRating: 4 }] };
    const t = tidySkills(withOld, 2026);
    checkSkills(t);
    console.log("SKILLS", t.skills.map((s) => `${s.name}=${s.years}`).join(" · "));
  });
  it("task 9: profile strength follows the formula on both CVs", async () => {
    const { merged } = await drafts();
    const exps = merged.experiences;
    const expected = Math.round(
      100 * (0.55 * (exps.reduce((a, e) => a + cardScore(e).done / 6, 0) / exps.length) + 0.15 * (exps.reduce((a, e) => a + (/\d/.test(e.result) ? (e.metricProposed ? 0.5 : 1) : 0), 0) / exps.length) + 0.15 * (Math.min(merged.sources.length, 3) / 3) + 0.15 * (1 - gapMonths(exps, NOW) / 120)),
    );
    const s = profileStrength(merged, NOW);
    expect(s.percent).toBe(expected);
    expect(exps.every((e) => e.enjoyment === null)).toBe(true);
    console.log("STRENGTH", JSON.stringify(s));
  });
  it("task 10: every chef block gets kitchen suggestions", async () => {
    const { merged } = await drafts();
    const KITCHEN = /menu|prep|mise en place|line|pasta|haccp|training|supplier|food cost|diets|event|rotas|bespoke|sourcing|dinners|service|hygiene|sauces/i;
    const chefs = merged.experiences.filter((e) => /chef|cook/i.test(e.role));
    expect(chefs.length).toBeGreaterThanOrEqual(8);
    for (const e of chefs) {
      const s = suggestActivities(e);
      expect([e.role, s.length >= 3 && s.every((x) => KITCHEN.test(x))]).toEqual([e.role, true]);
    }
  });
  it("task 11: overlapping jobs are asked once; 'in parallel' holds after a reload", async () => {
    let { merged: d } = await drafts();
    const pairs = new Set<string>();
    for (const e of d.experiences) for (const o of overlapsFor(d, e.id, NOW)) pairs.add([e.id, o.id].sort().join("+"));
    expect(pairs.size).toBeGreaterThan(0);
    let asked = 0;
    for (const e of d.experiences) {
      for (let o = overlapsFor(d, e.id, NOW)[0]; o; o = overlapsFor(d, e.id, NOW)[0]) {
        asked++;
        d = markParallel(d, e.id, o.id);
      }
    }
    expect(asked).toBe(pairs.size);
    const reloaded = adoptSaved(JSON.parse(JSON.stringify(d)));
    for (const e of reloaded.experiences) expect([e.role, overlapsFor(reloaded, e.id, NOW)]).toEqual([e.role, []]);
    console.log("OVERLAPS", pairs.size);
  });
  it("task 12: every block has its n/6, and the promised '+N%' is what a number adds", async () => {
    const { merged: d } = await drafts();
    expect(d.experiences).toHaveLength(14);
    for (const e of d.experiences) {
      const sc = cardScore(e);
      expect(sc.done).toBeGreaterThanOrEqual(3);
      const g = gains(d, e, NOW);
      if (sc.metric) continue;
      const after = { ...d, experiences: d.experiences.map((x) => (x.id === e.id ? { ...x, result: "~400 de oferte pe lună" } : x)) };
      expect([e.role, profileStrength(after, NOW).percent - profileStrength(d, NOW).percent]).toEqual([e.role, g.metric]);
    }
  });
  it("task 13: the Soare Energy sentence opens the Deck with Type skipped and the company quoted", async () => {
    const { merged: d } = await drafts();
    const text = "Am lucrat ca analist la o firmă ce se numește Soare energy din 2023 până în 2024";
    const items = readFreeText(text, { source: "txt1", lang: "ro", now: NOW });
    expect(items).toHaveLength(1);
    const source = { id: "txt1", kind: "text" as const, label: "Am lucrat…", addedAt: 0, entries: items };
    const added = addSource(d, source, NOW);
    expect(added.fresh).toHaveLength(1);
    const e = added.draft.experiences.find((x) => x.id === added.fresh[0])!;
    expect(items[0].kindSure).toBeGreaterThanOrEqual(0.8); // the Deck skips Type
    expect(e).toMatchObject({ kind: "job", organization: "Soare Energy" });
    const q = quoteOf(added.draft, e)!;
    expect(q.text.slice(q.at, q.at + q.len)).toBe("Soare energy");
  });
  it("task 14: a CRM block with Liked = 4 lands in a new Sales · CRM lane and the strength goes up", async () => {
    const { merged: d } = await drafts();
    expect(d.experiences.some((e) => e.lane === "sales")).toBe(false);
    const items = readFreeText("CRM Analyst la Soare Energy, 2023 - 2024", { source: "txt1", lang: "ro", now: NOW });
    const added = addSource(d, { id: "txt1", kind: "text", label: "CRM", addedAt: 0, entries: items }, NOW);
    const id = added.fresh[0];
    const liked = { ...added.draft, experiences: added.draft.experiences.map((e) => (e.id === id ? { ...e, enjoyment: 4 } : e)) };
    const locked = confirmBlock(liked, id);
    const lane = opensLane(added.draft, locked, id);
    expect(lane && laneName(lane)).toBe("Vânzări · CRM");
    // The lock-in counts from the draft before the sentence.
    expect(profileStrength(locked, NOW).percent).toBeGreaterThan(profileStrength(d, NOW).percent);
  });
  it("round 3: at most 15% at 9-10, a skill unused since 2020 at 5 or below, no junk or awards as skills", async () => {
    const { merged } = await drafts();
    const quiz = toAnswers(tidySkills(merged));
    const p = buildProfile(quiz, demoAnalysis(quiz, 2026), 2026);
    expect(p.skills.filter((s) => s.level >= 9).length).toBeLessThanOrEqual(Math.floor(p.skills.length * 0.15));
    const web = p.skills.find((s) => /website/i.test(s.name));
    expect(web && web.level).toBeLessThanOrEqual(5);
    const names = p.skills.map((s) => s.name.toLowerCase());
    for (const junk of ["wedding", "a weekend", "000+ guests", "cities", "by referral", "michelin", "gambero", "jre", "gault", "50 best"]) {
      expect(names.filter((n) => n.includes(junk))).toEqual([]);
    }
    for (const s of p.skills.filter((x) => x.evidenceNote !== NO_PROOF)) expect(s.evidenceNote).toMatch(/^[^,]+ · [^,]+(, [^,]+ · [^,]+)?( \+\d+)?$/);
  });
  it("round 3 fixes: facts kept, no 'Fără cifre', pull spread, sales coordination at 5 or below", async () => {
    const { merged } = await drafts();
    const quiz = toAnswers(tidySkills(merged));
    const text = quiz.experiences.map((e) => `${e.description} ${e.result}`).join("\n");
    for (const fact of ["15-person", "100+ covers", "4.8+ ratings", "up to 15 guests a day"]) expect(text).toContain(fact);
    const analysis = demoAnalysis(quiz, 2026);
    const p = buildProfile(quiz, analysis, 2026);
    expect(p.skills.find((s) => s.name === "Sales & marketing coordination")!.level).toBeLessThanOrEqual(5);
    // The map shows the estimate in halves (scoring/pull.ts): at least 3 values over the top 8.
    const roles = buildResults({ profile: { version: 1, createdAt: NOW, analyzedBy: "demo", quizAnswers: { ...quiz, cv: { text: "" } } }, skills: p.skills, directions: p.directions.map((d, i) => ({ ...d, id: i + 1, interest: null, confirmed: false })) }, NOW).roles;
    const pulls = roles.slice(0, 8).map((r) => r.pull);
    expect(new Set(pulls).size, JSON.stringify(pulls)).toBeGreaterThanOrEqual(3);
    expect(roles.filter((r) => /chef/i.test(r.role)).every((r) => r.pull >= 4)).toBe(true);
    const gaps = gapsOf({ profile: { version: 1, createdAt: NOW, analyzedBy: "demo", quizAnswers: quiz }, skills: p.skills, directions: [] });
    expect(gaps.map((g) => g.title).filter((t) => /Fără cifre/.test(t))).toEqual([]);
  });
});
