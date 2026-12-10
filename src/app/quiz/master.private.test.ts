import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDocument, toCvImport } from "@/lib/cv/rules";
import { readPdf } from "@/lib/cv/rules/reader";
import { emptyDraft, emptyExperience, type Draft } from "./draft";
import { readFreeText } from "@/lib/cv/freetext";
import { addCv, addSource, duplicates, handoverFrom, overlapsFor, packRows, periodLabel, spansOf, statsOf } from "./master";
import { handoversOf } from "@/lib/dates/handover";

/**
 * The owner's two real CVs (private: never in the repo). Runs only with
 * CV_NEW=<path to the newer CV> and the older one in test/fixtures/cv/private/.
 */
const NOW = new Date(2026, 11, 10);
const OLD = join(process.cwd(), "test/fixtures/cv/private/two-column.pdf");
const NEW = process.env.CV_NEW ?? "";
const read = async (f: string) => toCvImport(parseDocument(await readPdf(new Uint8Array(readFileSync(f))), {}, NOW), NOW);

describe.skipIf(!NEW || !existsSync(NEW) || !existsSync(OLD))("both real CVs over a profile saved by the old quiz", () => {
  it("14 unique entries, 0 duplicates", async () => {
    const [oldCv, newCv] = [await read(OLD), await read(NEW)];
    // What the old quiz saved: the older CV's import, cards without sources, and its grouped "Earlier career".
    const saved: Draft = {
      ...emptyDraft(),
      experiences: [
        ...oldCv.experiences.map((e, i) => ({ ...emptyExperience(`e${i + 1}`), ...e, fromCv: true })),
        { ...emptyExperience("e99"), role: "Chef de Partie · Cook · Line Cook", organization: "Kaiamo · Koketerie · Hard Rock Cafe", startYear: "2017", endYear: "2020", fromCv: true },
      ],
    };
    let d = addCv(saved, oldCv, { label: "CV vechi", now: NOW }).draft;
    d = addCv(d, newCv, { label: "CV nou", now: NOW }).draft;
    const names = d.experiences.map((e) => `${e.kind} ${e.role} @ ${e.organization} ${e.startYear}-${e.endYear}`);
    expect(names, names.join("\n")).toHaveLength(14);
    expect(duplicates(d.experiences)).toEqual([]);
    expect(d.experiences.filter((e) => e.kind === "stagiu")).toHaveLength(2);
  });

  it("task 1: a company named in free text lands as one more block, with no question", async () => {
    let d = addCv(emptyDraft(), await read(OLD), { label: "CV vechi", now: NOW }).draft;
    d = addCv(d, await read(NEW), { label: "CV nou", now: NOW }).draft;
    expect(d.experiences).toHaveLength(14);
    const entries = readFreeText("Analist - la o firma ce se numeste Soare energy, 2022-2024", { source: "txt-1", lang: "en", now: NOW });
    const added = addSource(d, { id: "txt-1", kind: "text", label: "Analist", addedAt: 0, entries }, NOW);
    expect(added.draft.experiences).toHaveLength(15);
    const b = added.draft.experiences.find((e) => e.id === added.fresh[0])!;
    expect([b.role, b.organization, b.startYear, b.endYear]).toEqual(["Analyst", "Soare Energy", "2022", "2024"]);
    expect(b.check?.organization?.confidence ?? 1).toBeGreaterThanOrEqual(0.8);
    expect(b.asks ?? []).toEqual([]);
  });
});

describe.skipIf(!NEW || !existsSync(NEW) || !existsSync(OLD))("8. year-only dates on the real CVs", () => {
  const both = async () => {
    let d = addCv(emptyDraft(), await read(OLD), { label: "CV vechi", now: NOW }).draft;
    d = addCv(d, await read(NEW), { label: "CV nou", now: NOW }).draft;
    const by = (role: string, org: string) => d.experiences.find((e) => e.role === role && e.organization.startsWith(org))!;
    return { d, by };
  };

  it("dates stay as written: no month made up, periods shown as in the CV", async () => {
    const { d, by } = await both();
    expect(d.experiences.every((e) => !e.startMonth && !e.endMonth)).toBe(true);
    expect(periodLabel(by("Head Chef", "Barko"))).toBe("2024 – 2025");
    expect(periodLabel(by("Sous Chef", "Grano"))).toBe("2025 – 2026");
    expect(periodLabel(by("Private Chef", "Freelance"))).toBe("2026 – prezent");
  });

  it("the kitchen chain is a handover each year: one row, no overlap questions", async () => {
    const { d, by } = await both();
    const chain = [["Line Cook", "Hard Rock"], ["Cook", "Koketerie"], ["Chef de Partie", "Kaiamo"], ["Head Chef", "Chouette"], ["Executive & Head Chef", "Shanti"], ["Head Chef", "Sunday"], ["Head Chef", "Barko"], ["Sous Chef", "Grano"], ["Private Chef", "Freelance"]].map(([r, o]) => by(r, o));
    const kitchens = d.experiences.filter((e) => e.lane === chain[0].lane);
    const rows = packRows(kitchens, NOW, spansOf(d.experiences, NOW));
    expect(chain.map((e) => rows.get(e.id))).toEqual(chain.map(() => 0));
    const spans = spansOf(d.experiences, NOW);
    for (let i = 1; i < chain.length; i++) expect(spans.get(chain[i].id)![0], `${chain[i - 1].organization} → ${chain[i].organization}`).toBe(spans.get(chain[i - 1].id)![1] + 1);
    for (let i = 1; i < chain.length; i++) expect(overlapsFor(d, chain[i].id, NOW).map((x) => x.id)).not.toContain(chain[i - 1].id);
    // The 2026 placements share only 2026 with Private Chef: not asked either.
    expect(overlapsFor(d, by("Private Chef", "Freelance").id, NOW)).toEqual([]);
  });

  it("only real overlaps are asked: two shared years", async () => {
    const { d, by } = await both();
    expect(overlapsFor(d, by("IT Project Manager", "Nion").id, NOW).map((e) => e.organization)).toEqual(["Kaiamo"]);
    expect(overlapsFor(d, by("Web Developer & Event Organiser", "DOF").id, NOW).map((e) => e.organization)).toEqual(["Hard Rock Cafe"]);
  });

  it("each handover month counted once; the chip proposes June, the person's month wins", async () => {
    const { d, by } = await both();
    const naive = d.experiences.filter((e) => e.lane === by("Head Chef", "Barko").lane && e.kind !== "stagiu").reduce((a, e) => a + (e.ongoing ? 2026 : Number(e.endYear)) - Number(e.startYear) + 1, 0);
    expect(naive).toBeGreaterThan(statsOf(d.experiences, NOW).years);
    // Year-only edges count from mid-year (A5, yearsIn), down to the half year.
    expect(statsOf(d.experiences, NOW).years).toBe(10.5);
    const grano = by("Sous Chef", "Grano");
    expect(handoverFrom(d.experiences, grano.id)).toMatchObject({ year: 2026, month: 6, confirmed: false });
    const set = { ...d, experiences: d.experiences.map((e) => (e.id === grano.id ? { ...e, handoverMonth: 3 } : e)) };
    expect(handoverFrom(set.experiences, grano.id)).toMatchObject({ month: 3, confirmed: true });
    expect(spansOf(set.experiences, NOW).get(by("Private Chef", "Freelance").id)![0]).toBe(2026 * 12 + 3);
    expect(handoversOf([])).toEqual([]);
  });
});
