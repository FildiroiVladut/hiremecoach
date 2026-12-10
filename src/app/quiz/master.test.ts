import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readFreeText } from "@/lib/cv/freetext";
import { parseCvText, toCvImport } from "@/lib/cv/rules";
import { emptyDraft, toAnswers, type Draft } from "./draft";
import { emptyExperience, type DraftExperience } from "./draft";
import { addCv, addSource, adoptSaved, overlapsFor, handoverFrom, duplicates, answerAsk, confirmBlock, gapsOf, moveToLane, packRows, removeSource, resolveConflict, sourceId, statsOf, undoMerge } from "./master";

const NOW = new Date(2026, 11, 10);
const cvText = readFileSync(join(process.cwd(), "test/fixtures/cv/two-careers-anon.txt"), "utf8");
const cvData = toCvImport(parseCvText(cvText, {}, NOW), NOW);
const withCv = (d: Draft = { ...emptyDraft(), experiences: [] }) => addCv(d, cvData, { label: "CV · Chef", now: NOW });
const say = (d: Draft, text: string) => {
  const id = sourceId(d, "txt");
  return addSource(d, { id, kind: "text", label: "Text", addedAt: 0, entries: readFreeText(text, { source: id, lang: "en", now: NOW }) }, NOW);
};
const lanes = (d: Draft) => {
  const out: Record<string, number> = {};
  for (const e of d.experiences) out[e.lane!] = (out[e.lane!] ?? 0) + 1;
  return out;
};
const find = (d: Draft, org: string) => d.experiences.find((e) => e.organization.startsWith(org))!;

describe("Profil complet: a two-career CV on the timeline", () => {
  const { draft } = withCv();

  it("13 jobs in 2 domains, plus the degree on its own lane", () => {
    expect(statsOf(draft.experiences, NOW)).toMatchObject({ experiences: 13, domains: 2, merged: 0 });
    expect(lanes(draft)).toEqual({ hospitality: 11, software: 2, studii: 1 });
  });

  it("reads the stages and the clues, as questions to confirm", () => {
    const marea = find(draft, "Casa Marea");
    expect(marea).toMatchObject({ kind: "stagiu", location: "Vieste, Puglia", recognitions: ["Gambero Rosso", "JRE", "Jeunes Restaurateurs"] });
    expect(marea.asks?.map((a) => a.question)).toContain("Perioada a fost iun 2026 – sep 2026?");
    const weblane = find(draft, "Weblane");
    expect(weblane.state).toBe("check");
    const ask = weblane.asks!.find((a) => a.type === "period")!;
    expect(ask.question).toBe("Perioada a fost sep 2019 – mar 2020?");
    const after = answerAsk(draft, weblane.id, ask.id, true);
    expect(find(after, "Weblane")).toMatchObject({ startYear: "2019", startMonth: 9, endYear: "2020", endMonth: 3, edited: ["period"] });
    const pixel = find(draft, "Pixel Works");
    expect(pixel.asks?.[0]?.question).toBe("Perioada a fost 2016 – iun 2018?");
    expect(find(draft, "Tavola").asks?.[0]?.question).toBe("Perioada a fost iul 2018 – 2019?");
  });

  it("a sentence drops a block on a new lane, asking for the company", () => {
    const { draft: d, fresh } = say(draft, "analist și operator CRM la o firmă de fotovoltaice, 2023");
    const crm = d.experiences.find((e) => e.id === fresh[0])!;
    expect(crm).toMatchObject({ role: "CRM Analyst & Operator", organization: "", sector: "fotovoltaice", lane: "sales", state: "new", startYear: "2023" });
    expect(crm.check?.organization?.confidence).toBe(0);
    expect(statsOf(d.experiences, NOW)).toMatchObject({ experiences: 14, domains: 3 });
  });

  it("the same CV again adds nothing: every block is told twice, and removing it goes back", () => {
    const twice = addCv(draft, cvData, { label: "CV again", now: NOW });
    expect(twice.fresh).toEqual([]);
    expect(twice.draft.experiences).toHaveLength(draft.experiences.length);
    expect(statsOf(twice.draft.experiences, NOW).merged).toBe(14);
    expect(twice.draft.experiences.every((e) => e.sources?.length === 2)).toBe(true);
    const back = removeSource(twice.draft, twice.draft.sources[1].id);
    expect(back.experiences.map((e) => [e.id, e.role, e.organization, e.startYear])).toEqual(draft.experiences.map((e) => [e.id, e.role, e.organization, e.startYear]));
    expect(removeSource(back, back.sources[0].id).experiences).toEqual([]);
  });

  it("a LinkedIn line merges into its block; one with no match is new; undo splits it out", () => {
    const li = { id: "li-9", kind: "linkedin" as const, label: "LinkedIn", addedAt: 0, entries: [] as ReturnType<typeof readFreeText> };
    li.entries = readFreeText("Sous Chef at Forno Verde, 2025 - 2026; Waiter at Hotel Lido, 2015 - 2016", { source: "li-9", lang: "en", now: NOW });
    const { draft: d, merged, fresh } = addSource(draft, li, NOW);
    expect(merged).toHaveLength(1);
    expect(find(d, "Forno Verde")).toMatchObject({ sources: ["cv-1", "li-9"] });
    expect(fresh).toHaveLength(1);
    const undone = undoMerge(d, merged[0].id, merged[0].entry);
    expect(undone.experiences.filter((e) => e.organization.startsWith("Forno Verde"))).toHaveLength(2);
  });

  it("asks 'same as …?' when a company is missing, and merges on yes", () => {
    const { draft: d, fresh } = say(draft, "head chef, 2024 - 2025");
    const block = d.experiences.find((e) => e.id === fresh[0])!;
    const ask = block.asks!.find((a) => a.type === "same")!;
    expect(ask.question).toBe("E același job ca Head Chef · Pescaria?");
    const yes = answerAsk(d, block.id, ask.id, true);
    expect(yes.experiences).toHaveLength(draft.experiences.length);
    expect(find(yes, "Pescaria").sources).toEqual(["cv-1", "txt-2"]);
    const no = answerAsk(d, block.id, ask.id, false);
    expect(no.experiences).toHaveLength(draft.experiences.length + 1);
  });

  it("what the person set survives a rebuild", () => {
    const grano = find(draft, "Forno Verde");
    const edited = { ...draft, experiences: draft.experiences.map((e) => (e.id === grano.id ? { ...e, role: "Sous Chef (pasta)", edited: ["role" as const] } : e)) };
    const moved = confirmBlock(moveToLane(edited, grano.id, "operations"), grano.id);
    const twice = addCv(moved, cvData, { label: "again", now: NOW }).draft;
    expect(find(twice, "Forno Verde")).toMatchObject({ role: "Sous Chef (pasta)", lane: "operations", state: "confirmed" });
  });

  it("overlaps get sub-rows, gaps over 6 months show, answers carry months", () => {
    const kitchen = draft.experiences.filter((e) => e.lane === "hospitality");
    const rows = packRows(kitchen, NOW);
    // The two summer stages share 2026 with Forno Verde and the private work.
    expect(Math.max(...rows.values())).toBeGreaterThanOrEqual(2);
    expect(gapsOf(draft.experiences, [], NOW)).toEqual([]);
    const sparse = { ...draft, experiences: draft.experiences.filter((e) => Number(e.startYear) < 2019 || Number(e.startYear) > 2022) };
    expect(gapsOf(sparse.experiences, [], NOW).length).toBe(1);
    const answers = toAnswers(answerAsk(draft, find(draft, "Weblane").id, find(draft, "Weblane").asks![0].id, true));
    expect(answers.experiences.find((e) => e.organization === "Weblane")).toMatchObject({ startMonth: 9, endMonth: 3 });
    const casa = answers.experiences.find((e) => e.organization.startsWith("Casa Marea"))!;
    expect(casa.recognitions).toContain("Gambero Rosso");
    expect(casa.description).not.toContain("Recunoașteri");
  });
});

/** A profile saved by the old quiz: an import with grouped jobs and the placements as one card, plus one typed job. */
function oldSavedDraft(): Draft {
  const old = (id: string, over: Partial<DraftExperience>): DraftExperience => ({ ...emptyExperience(id), fromCv: true, ...over });
  return {
    ...emptyDraft(),
    experiences: [
      old("e1", { role: "Chef de Partie", organization: "Fine-dining placements, Italy", startYear: "2026", endYear: "2026", description: "Ran the fish station on a tasting menu." }),
      old("e2", { role: "Sous Chef", organization: "Forno Verde, Bucharest", startYear: "2025", endYear: "2026", fromCv: false, description: "My own words about Forno Verde." }),
      old("e3", { role: "Head Chef", organization: "Pescaria, Constanța", startYear: "2024", endYear: "2025" }),
      old("e4", { role: "Chef de Partie · Cook · Line Cook", organization: "Origami · Tavola · Grill House", startYear: "2017", endYear: "2020" }),
      old("e5", { role: "Earlier career", organization: "", startYear: "2017", endYear: "2020", description: "Chef de Partie, Origami · Cook, Tavola · Line Cook, Grill House" }),
    ],
  };
}

describe("every source at once: an old saved profile and two CVs of one person", () => {
  const oldCv = toCvImport(parseCvText(readFileSync(join(process.cwd(), "test/fixtures/cv/two-careers-old-anon.txt"), "utf8"), {}, NOW), NOW);

  it("14 unique entries (13 jobs and the degree), no duplicates, no containers", () => {
    let d = addCv(oldSavedDraft(), oldCv, { label: "CV vechi", now: NOW }).draft;
    d = addCv(d, cvData, { label: "CV nou", now: NOW }).draft;
    const names = d.experiences.map((e) => `${e.role} @ ${e.organization}`);
    expect(names, names.join("\n")).toHaveLength(14);
    expect(duplicates(d.experiences)).toEqual([]);
    expect(names.some((n) => /placements|Earlier|·.*·/i.test(n))).toBe(false);
    expect(d.experiences.filter((e) => e.kind === "curs")).toHaveLength(1);
    expect(d.experiences.filter((e) => e.kind === "stagiu").map((e) => e.organization).sort()).toEqual(["Casa Marea", "Il Faro"]);
    // Told by the saved profile and both CVs, the typed words win; "Pescaria · Constanța" is "Pescaria, Constanța".
    expect(find(d, "Forno Verde")).toMatchObject({ description: "My own words about Forno Verde.", sources: ["saved-1", "cv-1", "cv-2"] });
    expect(find(d, "Pescaria").sources).toHaveLength(3);
    // The richer description is kept whole, not glued to the other.
    const lotus = find(d, "Lotus");
    expect(/Founded/.test(lotus.description) && /Opened/.test(lotus.description)).toBe(false);
    expect(lotus.result).toMatch(/15 staff/);
    // A suggested period that repeats the CV is no question.
    expect(find(d, "Origami").asks ?? []).toEqual([]);
  });

  it("the saved profile alone becomes a source, its grouped card its jobs", () => {
    const d = adoptSaved(oldSavedDraft());
    expect(d.sources.map((s) => s.kind)).toEqual(["saved"]);
    expect(d.experiences.map((e) => e.organization)).toEqual(expect.arrayContaining(["Origami", "Tavola", "Grill House"]));
    expect(find(d, "Forno Verde")).toMatchObject({ location: "Bucharest", edited: ["role", "organization", "period", "description"] });
  });

  it("one job with two periods asks once, and keeps one block", () => {
    const { draft: d } = say(draft0(), "IT project manager la Weblane, 2022 - 2024");
    const weblane = d.experiences.filter((e) => e.organization === "Weblane");
    expect(weblane).toHaveLength(1);
    const ask = weblane[0].asks!.find((a) => a.type === "conflict")!;
    expect(ask.periods).toEqual(["2019 – 2020", "2022 – 2024"]);
    expect(find(resolveConflict(d, weblane[0].id, ask.id, "b"), "Weblane")).toMatchObject({ startYear: "2022", endYear: "2024" });
    expect(find(resolveConflict(d, weblane[0].id, ask.id, "a"), "Weblane")).toMatchObject({ startYear: "2019", endYear: "2020" });
    expect(resolveConflict(d, weblane[0].id, ask.id, "both").experiences.filter((e) => e.organization === "Weblane")).toHaveLength(2);
  });

  it("a word alone drops a block that asks what's missing", () => {
    const { draft: d, fresh } = say(draft0(), "Analyst");
    const e = d.experiences.find((x) => x.id === fresh[0])!;
    expect(e).toMatchObject({ role: "Analyst", organization: "", startYear: "", state: "new" });
    expect(e.check?.organization?.confidence).toBe(0);
    expect(e.check?.period?.confidence).toBe(0);
  });
});

function draft0() {
  return withCv().draft;
}

describe("same years as another block", () => {
  it("asks only when they share at least half of the shorter one; never about courses; 'in parallel' is final", async () => {
    const { emptyDraft, emptyExperience } = await import("./draft");
    const { markParallel, overlapsFor } = await import("./master");
    const e = (id: string, startYear: string, endYear: string, kind: "job" | "curs" = "job") => ({ ...emptyExperience(id), role: id, kind, startYear, endYear });
    let d: ReturnType<typeof emptyDraft> = { ...emptyDraft(), experiences: [e("a", "2020", "2023"), e("b", "2022", "2023"), e("c", "2024", "2026"), e("s", "2020", "2022", "curs")] };
    const NOW = new Date(2026, 11, 10);
    expect(overlapsFor(d, "a", NOW).map((x) => x.id)).toEqual(["b"]);
    expect(overlapsFor(d, "c", NOW)).toEqual([]);
    expect(overlapsFor(d, "s", NOW)).toEqual([]);
    d = markParallel(d, "b", "a");
    expect([overlapsFor(d, "a", NOW), overlapsFor(d, "b", NOW)]).toEqual([[], []]);
  });
});

describe("8. year-only handovers", () => {
  const NOW8 = new Date(2026, 11, 10);
  const block = (id: string, role: string, startYear: string, endYear: string, more: Partial<ReturnType<typeof emptyExperience>> = {}) => ({ ...emptyExperience(id), role, organization: role, startYear, endYear, ongoing: !endYear, ...more });
  it("a saved year-only block stays year-only (no January or December made up)", () => {
    const d = adoptSaved({ ...emptyDraft(), experiences: [block("a", "Analyst", "2023", "2025"), block("b", "Lead", "2025", "")] });
    expect(d.experiences.map((e) => [e.startMonth ?? null, e.endMonth ?? null])).toEqual([[null, null], [null, null]]);
  });
  it("2023 – 2025 · 2025 – prezent: one row, not asked, counted once", () => {
    const d = { ...emptyDraft(), experiences: [block("a", "Analyst", "2023", "2025"), block("b", "Lead", "2025", "")] };
    expect(overlapsFor(d, "b", NOW8)).toEqual([]);
    expect([...packRows(d.experiences, NOW8).values()]).toEqual([0, 0]);
    // A year-only start counts from July (A5): Jul 2023 – Dec 2026 is 42 months, 2025 once.
    expect(statsOf(d.experiences, NOW8).years).toBe(3.5);
    expect(handoverFrom(d.experiences, "a")).toMatchObject({ year: 2025, month: 6, confirmed: false });
  });
  it("month-precise dates that overlap are still asked; one shared month is a handover", () => {
    const d = { ...emptyDraft(), experiences: [block("a", "Analyst", "2023", "2025", { endMonth: 10 }), block("b", "Lead", "2025", "", { startMonth: 2 })] };
    expect(overlapsFor(d, "b", NOW8).map((e) => e.id)).toEqual(["a"]);
    const one = { ...emptyDraft(), experiences: [block("a", "Analyst", "2023", "2025", { endMonth: 2 }), block("b", "Lead", "2025", "", { startMonth: 2 })] };
    expect(overlapsFor(one, "b", NOW8)).toEqual([]);
    const e = { ...emptyDraft(), experiences: [block("a", "Analyst", "2023", "2025", { startMonth: 1, endMonth: 10 }), block("b", "Lead", "2024", "2025", { startMonth: 2, endMonth: 9 })] };
    expect(overlapsFor(e, "b", NOW8).map((x) => x.id)).toEqual(["a"]);
  });
});
