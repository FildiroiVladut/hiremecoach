import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DomainDial } from "@/components/DomainDial";
import { emptyDraft, emptyExperience, toAnswers, withLandingDomain } from "./draft";
import { addToWheel, dismissProposal, fieldProposals, removeFromWheel, seedLine, wheelFields } from "./wheel";
import { QuizAnswersSchema } from "@/lib/quiz/schema";
import { laneName, laneOrder } from "@/lib/cv/lanes";

const slices = (html: string) => (html.match(/role="checkbox"/g) ?? []).length;

describe("W: own domains on the Dial", () => {
  it("W2/W3: add Juridic → 13 slices, selected, kept in wheelExtra; remove → 12", () => {
    const d = addToWheel(emptyDraft(), "legal");
    expect(d.wheelExtra).toEqual(["legal"]);
    expect(d.domains).toEqual(["legal"]);
    const html = renderToStaticMarkup(<DomainDial selected={d.domains} fields={wheelFields(d)} onToggle={() => {}} onRemove={() => {}} />);
    expect(slices(html)).toBe(13);
    expect(html).toContain("JURIDIC");
    expect(html).toContain('stroke-dasharray="2 5"');
    const back = removeFromWheel(d, "legal");
    expect([back.wheelExtra, back.domains]).toEqual([[], []]);
    expect(slices(renderToStaticMarkup(<DomainDial selected={[]} fields={wheelFields(back)} onToggle={() => {}} />))).toBe(12);
  });

  it("W2: 16 slices at most; a 5th added field is refused; labels shrink to 22px", () => {
    let d = emptyDraft();
    for (const f of ["legal", "health", "construction", "transport", "media"] as const) d = addToWheel(d, f);
    expect(d.wheelExtra).toEqual(["legal", "health", "construction", "transport"]);
    const html = renderToStaticMarkup(<DomainDial selected={d.domains} fields={wheelFields(d)} onToggle={() => {}} />);
    expect(slices(html)).toBe(16);
    expect(html).toContain("font-size:22px");
  });

  it("W3: an occupation adds its field and seeds the role (Plan B, hub line)", () => {
    const d = addToWheel(emptyDraft(), "legal", { id: "x", label: "Avocat" });
    expect(d.goals.targetRoles).toEqual([{ roleId: "Avocat", tier: "B" }]);
    expect(seedLine(d, "legal")).toBe("JURIDIC · AVOCAT");
    // A core field just gets selected.
    expect(addToWheel(emptyDraft(), "people").wheelExtra).toEqual([]);
  });

  it("W1: a quiz with domains ['legal'] validates; lanes and order know the new field", () => {
    const d = addToWheel(emptyDraft(), "legal");
    const q = QuizAnswersSchema.safeParse({ ...toAnswers({ ...d, experiences: [{ ...emptyExperience("e1"), role: "Avocat", organization: "X", startYear: "2020", endYear: "2024" }] }) });
    // The only issues may be about other steps (no place picked here): nothing about the fields.
    expect((q.error?.issues ?? []).filter((i) => i.path[0] === "domains" || i.path[0] === "wheelExtra")).toEqual([]);
    expect(laneName("legal")).toBe("Juridic");
    expect(laneOrder(["legal"], ["legal", "altele"])).toEqual(["legal", "altele"]);
  });

  it("W1/W3: the landing link adds a non-core field to the wheel", () => {
    const { draft } = withLandingDomain(emptyDraft(), "health");
    expect([draft.domains, draft.wheelExtra]).toEqual([["health"], ["health"]]);
  });

  it("W4: the CV proposes a field with a year of work, once; DA adds it, NU never asks again", () => {
    const occupation = { id: "o", label: "Avocat", field: "legal" as const, confidence: 0.95, alternatives: [], why: [], trainee: false, cleaned: "avocat", source: "auto" as const, confirmed: false };
    const d = { ...emptyDraft(), experiences: [{ ...emptyExperience("e1"), role: "Avocat", startYear: "2016", endYear: "2024", occupation }] };
    const cards = fieldProposals(d, new Date(2026, 0, 1));
    expect(cards).toEqual([{ field: "legal", name: "Juridic", occupation: "Avocat", years: 9 }]);
    expect(fieldProposals(addToWheel(d, "legal"))).toEqual([]);
    expect(fieldProposals(dismissProposal(d, "legal"))).toEqual([]);
  });
});
