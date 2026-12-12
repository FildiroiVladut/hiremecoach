import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OccupationProposal } from "./OccupationProposal";
import { confirmOccupation, markProposals, occupationState, pickOccupation, proposalIds, recognisedLine } from "./occupation";
import { openQuestions } from "./questions";
import { emptyExperience, emptyDraft, type DraftExperience } from "./draft";
import type { OccupationGuess } from "@/lib/esco/title";

const guess = (over: Partial<OccupationGuess> = {}): OccupationGuess => ({
  id: "lawyer",
  label: "Avocat",
  field: "legal",
  confidence: 0.6,
  alternatives: [
    { id: "corp", label: "Avocat societăți comerciale", field: "legal" },
    { id: "med", label: "Mediator", field: "legal" },
  ],
  why: ["„Dumitrescu, Vlad & Asociații SCA”", "„avocați stagiari”"],
  trainee: false,
  cleaned: "associate",
  source: "auto",
  confirmed: false,
  ...over,
});

describe("E3: Am înțeles așa. Corect?", () => {
  it("a proposal renders the role, the occupation, the why, DA and ALTUL", () => {
    const html = renderToStaticMarkup(<OccupationProposal role="Senior Associate" occupation={guess()} onChange={() => {}} />);
    expect(html).toContain("Am înțeles „Senior Associate” ca:");
    expect(html).toContain("Avocat");
    expect(html).toContain("din „Dumitrescu, Vlad &amp; Asociații SCA” · „avocați stagiari”");
    expect(html).toMatch(/Da ↵/);
    expect(html).toMatch(/Altul ▾/);
  });

  it("a recognised one is one mono line, with STAGIAR for a trainee", () => {
    const html = renderToStaticMarkup(<OccupationProposal role="Avocat stagiar" occupation={guess({ confidence: 0.95, trainee: true })} onChange={() => {}} />);
    expect(html).toContain("ESCO · AVOCAT · JURIDIC · STAGIAR");
    expect(html).not.toContain("Am înțeles");
    expect(recognisedLine(guess())).toBe("ESCO · AVOCAT · JURIDIC");
  });

  it("DA confirms; ALTUL → the second alternative is stored as the person's answer", () => {
    const yes = confirmOccupation(guess());
    expect([yes.id, yes.source, yes.confirmed, occupationState(yes)]).toEqual(["lawyer", "user", true, "recognised"]);
    const alt = pickOccupation(guess(), guess().alternatives[1]);
    expect([alt.id, alt.label, alt.source, alt.confirmed]).toEqual(["med", "Mediator", "user", true]);
    expect(alt.alternatives.map((a) => a.id)).toEqual(["lawyer", "corp"]);
  });

  it("at most 5 proposals ask, longest roles first; a confirmed one stops asking", () => {
    const exp = (id: string, start: number, end: number): DraftExperience => ({ ...emptyExperience(id), role: "Associate", startYear: String(start), endYear: String(end), occupation: guess() });
    const d = { ...emptyDraft(), experiences: [exp("a", 2020, 2021), exp("b", 2010, 2020), exp("c", 2015, 2016), exp("d", 2001, 2003), exp("e", 2018, 2024), exp("f", 2012, 2014), exp("g", 2022, 2022)] };
    expect([...proposalIds(d, new Date(2026, 0, 1))].sort()).toEqual(["b", "d", "e", "f", "a"].sort());
    const marked = markProposals(d, new Date(2026, 0, 1));
    const b = marked.experiences.find((e) => e.id === "b")!;
    expect(openQuestions(b).some((q) => q.id === "occupation")).toBe(true);
    expect(openQuestions({ ...b, occupation: confirmOccupation(b.occupation!) }).some((q) => q.id === "occupation")).toBe(false);
  });
});
