import { describe, expect, it } from "vitest";
import type { SourceEntry } from "@/lib/cv/entry";
import { emptyDraft, toAnswers } from "./draft";
import { addSource, removeSource } from "./master";
import { profileStrength } from "./strength";
import { gapsOf } from "@/lib/results";

const NOW = new Date(2026, 11, 10);
const job = (source: string, over: Partial<SourceEntry>): SourceEntry => ({
  id: `${source}:0`, source, kind: "job", kindSure: 0.9, role: "Head Chef", roleSure: 0.9, roleOptions: [], organization: "Barko", orgSure: 0.9, orgOptions: [],
  location: "", sector: "", start: "2024-01", end: "2025-06", ongoing: false, yearOnly: false, periodSure: 0.9, description: "", result: "", recognitions: [],
  ...over,
});
const src = (id: string, e: SourceEntry) => ({ id, kind: "cv" as const, label: id, addedAt: 0, entries: [e] });

// The four facts, spread over two sources of the same job; the second CV's summary was cut before two of them.
const A = job("cv1", { description: "Am condus o brigadă de 15 persoane, 2019–2021 în alt oraș. Serveam 100+ covers pe zi." });
const B = job("cv2", {
  description: "Took over an established kitchen and raised the standard of plating.",
  facts: [
    { text: "Weddings of 600 de invitați", value: 600, unit: "invitați", kind: "volume", from: "" },
    { text: "Held a 4.8 rating on Google", value: 4.8, unit: "rating", kind: "rating", from: "" },
  ],
});
const C = job("cv3", { description: "Managed suppliers and stock." });

const merged = () => {
  let d = addSource(emptyDraft(), src("cv1", A), NOW).draft;
  d = addSource(d, src("cv2", B), NOW).draft;
  return addSource(d, src("cv3", C), NOW).draft;
};

describe("P1: measured facts survive the merge", () => {
  it("the merged block has all four facts, none from the dates", () => {
    const d = merged();
    expect(d.experiences).toHaveLength(1);
    const facts = d.experiences[0].facts!.map((f) => [f.kind, f.value]);
    expect(facts.sort()).toEqual([["people", 15], ["rating", 4.8], ["volume", 100], ["volume", 600]].sort());
    expect(facts.some(([, v]) => v === 2019 || v === 2021)).toBe(false);
  });
  it("a source without facts doesn't wipe them; removing a source recomputes them", () => {
    const d = merged();
    expect(d.experiences[0].facts).toHaveLength(4);
    const without = removeSource(d, "cv2");
    expect(without.experiences[0].facts!.map((f) => f.value).sort()).toEqual([100, 15]);
  });
  it("proposes '15 persoane' as the metric, half weight until confirmed", () => {
    const d = merged();
    const e = d.experiences[0];
    // B4: the number phrase from the facts, in Romanian, never the sentence it came from.
    expect([e.result, e.metricProposed]).toEqual(["o brigadă de 15 oameni · 100+ de porții pe zi", true]);
    const confirmed = { ...d, experiences: [{ ...e, metricProposed: false }] };
    expect(profileStrength(confirmed, NOW).metrics).toBe(1);
    expect(profileStrength(d, NOW).metrics).toBe(0.5);
    // A rebuild keeps the confirmation.
    expect(addSource(confirmed, src("cv4", job("cv4", { description: "Ran the line." })), NOW).draft.experiences[0].metricProposed).toBe(false);
  });
  it("no 'Fără cifre' gap for that experience", () => {
    const quiz = toAnswers({ ...merged(), about: { ...emptyDraft().about, locations: [{ name: "București", countryCode: "RO", lat: 0, lng: 0, type: "city" }] } });
    expect(quiz.experiences[0].facts).toHaveLength(4);
    const gaps = gapsOf({ profile: { version: 1, createdAt: NOW, analyzedBy: "demo", quizAnswers: { ...quiz, cv: { text: "" } } }, skills: [], directions: [] });
    expect(gaps.filter((g) => /Fără cifre/.test(g.title))).toEqual([]);
  });
});

describe("B4: 'Un număr' never holds a whole CV bullet", () => {
  it("an English result sentence stays in the description; the field gets the facts", () => {
    const bullet = "Led a 15-person multicultural brigade serving 100+ covers per day.";
    const d = addSource(emptyDraft(), src("cvx", job("cvx", { description: "Ran the pass.", result: bullet })), NOW).draft;
    const e = d.experiences[0];
    expect(e.result).not.toMatch(/Led|brigade|covers/);
    expect(e.result).toMatch(/15/);
    expect(e.description).toContain(bullet);
  });
});
