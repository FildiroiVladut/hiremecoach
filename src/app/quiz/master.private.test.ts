import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDocument, toCvImport } from "@/lib/cv/rules";
import { readPdf } from "@/lib/cv/rules/reader";
import { emptyDraft, emptyExperience, type Draft } from "./draft";
import { addCv, duplicates } from "./master";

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
});
