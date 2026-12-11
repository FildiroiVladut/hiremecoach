import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCvText, toCvImport } from "@/lib/cv/rules";
import { emptyDraft, emptyExperience, type Draft, type DraftExperience } from "./draft";
import { addCv, answerAsk } from "./master";
import { needsYes, openQuestions, sureLine, sureOf } from "./questions";

const NOW = new Date(2026, 11, 10);
const cvData = toCvImport(parseCvText(readFileSync(join(process.cwd(), "test/fixtures/cv/two-careers-anon.txt"), "utf8"), {}, NOW), NOW);
const withCv = () => addCv({ ...emptyDraft(), experiences: [] }, cvData, { label: "CV · Chef", now: NOW }).draft;
const find = (d: Draft, org: string) => d.experiences.find((e) => e.organization.startsWith(org))!;
const queue = (d: Draft) => d.experiences.filter(needsYes);

describe("B6: one question queue", () => {
  it("an open period question makes the period unsure, whatever its confidence", () => {
    const marea = find(withCv(), "Casa Marea");
    const period = marea.asks!.find((a) => a.type === "period")!;
    expect(openQuestions(marea).map((q) => q.id)).toContain(period.id);
    expect(sureOf(marea).sure).toBeLessThan(3);
    expect(sureLine(marea)).toMatch(/din 3 sigure · \d (întrebare|întrebări)$/);
  });

  it("answering on step 3 empties step 4's queue for that block", () => {
    let d = withCv();
    const before = queue(d).length;
    const marea = find(d, "Casa Marea");
    expect(queue(d)).toContainEqual(expect.objectContaining({ id: marea.id }));
    for (const a of [...marea.asks!]) d = answerAsk(d, marea.id, a.id, true);
    const after = find(d, "Casa Marea");
    expect(openQuestions(after)).toEqual([]);
    expect(needsYes(after)).toBe(false);
    expect(sureLine(after)).toBe("3 din 3 sigure");
    expect(queue(d).length).toBe(before - 1);
  });

  it("answering every block's questions → 'De confirmat · 0'", () => {
    let d = withCv();
    for (const e of queue(d)) for (const a of [...(e.asks ?? [])]) d = answerAsk(d, e.id, a.id, true);
    expect(queue(d).filter((e) => !openQuestions(e).some((q) => q.from !== "ask"))).toEqual([]);
  });

  it("a typed sentence with its period answered leaves the queue too", () => {
    const e: DraftExperience = {
      ...emptyExperience("e1"), role: "Bucătar", organization: "Casa Blu", startYear: "2025", state: "new",
      asks: [{ id: "period:2025-06-2025-09", type: "period", question: "Perioada a fost iun 2025 – sep 2025?", yes: { startYear: "2025", endYear: "2025" } }],
    };
    const d0: Draft = { ...emptyDraft(), experiences: [e] };
    expect([needsYes(e), sureLine(e)]).toEqual([true, "2 din 3 sigure · 1 întrebare"]);
    const d1 = answerAsk(d0, "e1", "period:2025-06-2025-09", true);
    expect([needsYes(d1.experiences[0]), d1.experiences[0].state, d1.experiences.filter(needsYes).length]).toEqual([false, "confirmed", 0]);
    // A typed block nobody has looked at still waits for its yes.
    expect(needsYes({ ...e, asks: [] })).toBe(true);
  });
});
