import { describe, expect, it } from "vitest";
import { combine, decide, jaroWinkler, normOrg, orgScore, overlap, titleScore } from "./merge";
import type { SourceEntry } from "./entry";

const NOW = new Date(2026, 11, 10);
const at = (role: string, organization: string, start: string | null, end: string | null, ongoing = false) => ({ role, organization, start, end, ongoing });

describe("similarity", () => {
  it("names, titles and time", () => {
    expect(jaroWinkler("martha", "marhta")).toBeCloseTo(0.961, 3);
    expect(normOrg("Grano Restaurant S.R.L., Bucharest")).toBe("grano");
    expect(orgScore("Grano", "GRANO SRL")).toBe(1);
    expect(orgScore("Shanti", "Shanti – South East Asian Kitchen")).toBe(1);
    expect(orgScore("Grano", "")).toBe(0);
    expect(titleScore("Executive & Head Chef", "Head Chef")).toBe(1);
    expect(titleScore("IT Project Manager", "Web Project Manager")).toBe(1);
    // A year-only period is January to December.
    expect(overlap(at("", "", "2025-01", "2026-12"), at("", "", "2025-03", "2025-09"))).toBe(1);
    expect(overlap(at("", "", "2019-01", "2019-12"), at("", "", "2019-07", "2020-06"))).toBe(0.5);
    expect(overlap(at("", "", "2017-01", "2017-12"), at("", "", "2019-01", "2019-12"))).toBe(0);
  });
});

describe("the decision table", () => {
  it("merges when the company matches and the time overlaps by half", () => {
    expect(decide(at("Sous Chef", "Grano", "2025-01", "2026-12"), at("Sous Chef", "Grano SRL", "2025-02", "2026-06"), NOW)).toBe("merge");
  });
  it("merges a same-title job with a short overlap", () => {
    expect(decide(at("Head Chef", "Barko", "2024-01", "2025-12"), at("Head Chef", "Barko", "2025-11", "2026-04"), NOW)).toBe("merge");
  });
  it("keeps apart same company, other role, little overlap", () => {
    expect(decide(at("Line Cook", "Hard Rock Cafe", "2015-01", "2016-12"), at("Waiter", "Hard Rock Cafe", "2016-11", "2018-12"), NOW)).toBe("new");
  });
  it("asks when one side has no company but title and time agree", () => {
    expect(decide(at("Head Chef", "Barko", "2024-01", "2025-12"), at("Head Chef", "", "2024-01", "2025-12"), NOW)).toBe("ask");
  });
  it("flags one job told with two periods that don't meet", () => {
    expect(decide(at("IT Project Manager", "Nion", "2019-01", "2020-12"), at("IT Project Manager", "Nion SRL", "2022-01", "2024-12"), NOW)).toBe("conflict");
    expect(normOrg("Barko · Râmnicu")).toBe(normOrg("Barko, Râmnicu Vâlcea"));
  });
  it("keeps apart anything else", () => {
    expect(decide(at("Sous Chef", "Grano", "2025-01", "2026-12"), at("Head Chef", "Barko", "2024-01", "2025-12"), NOW)).toBe("new");
  });
});

const entry = (over: Partial<SourceEntry>): SourceEntry => ({
  id: "x:0", source: "x", kind: "job", kindSure: 0.8, role: "", roleSure: 0, roleOptions: [], organization: "", orgSure: 0, orgOptions: [],
  location: "", sector: "", start: null, end: null, ongoing: false, yearOnly: true, periodSure: 0, description: "", result: "", recognitions: [],
  ...over,
});

describe("combine", () => {
  it("takes each field from the surest source, a month-precise period over a year-only one, and unites the sentences", () => {
    const cv = entry({ id: "cv-1:0", source: "cv-1", role: "Sous Chef", roleSure: 0.88, organization: "Grano", orgSure: 0.6, start: "2025-01", end: "2026-12", periodSure: 0.7, description: "Fresh pasta daily. Trained 4 cooks." });
    const li = entry({ id: "li-2:0", source: "li-2", role: "Sous-chef", roleSure: 0.88, organization: "Grano Restaurant", orgSure: 0.9, start: "2025-03", end: "2026-05", yearOnly: false, periodSure: 0.7, description: "Fresh pasta daily! Ran the pass on weekends.", recognitions: ["Gambero Rosso"] });
    const c = combine([cv, li]);
    expect(c).toMatchObject({ role: "Sous Chef", organization: "Grano Restaurant", start: "2025-03", yearOnly: false, recognitions: ["Gambero Rosso"] });
    expect(c.from).toMatchObject({ role: "cv-1", organization: "li-2", period: "li-2" });
    // The richest description, whole: the one with a number in it.
    expect(c.description).toBe("Fresh pasta daily. Trained 4 cooks.");
    expect(c.from.description).toBe("cv-1");
  });
});

describe("measured facts survive the merge", () => {
  const all = (c: ReturnType<typeof combine>) => `${c.description} ${c.result}`;
  it("keeps the richest description whole and adds what another source measures under 'Rezultate:'", () => {
    const a = entry({ id: "a", source: "cv1", description: "Since then, cook private events in Bucharest and regular meals for a family of two.", result: "Live-in private chef for a household of 8–12 people" });
    const b = entry({ id: "b", source: "cv2", description: "Handle the full process: menu planning, sourcing, prep and service.", result: "Private chef for public figures, cooking for up to 15 guests a day" });
    const c = combine([a, b]);
    expect(c.description.startsWith(a.description)).toBe(true);
    expect(c.description).toMatch(/\n\nRezultate: .+\.$/);
    expect(all(c)).toContain("8–12 people");
    expect(all(c)).toContain("up to 15 guests a day");
  });
  it("adds nothing when every number is already kept, and a duration alone is no fact", () => {
    const a = entry({ id: "a", source: "cv1", description: "Took over an established kitchen. Launched it in 2 months.", result: "" });
    const b = entry({ id: "b", source: "cv2", description: "Added weekly events for up to 70 guests; led a 15-person brigade at 100+ covers a day.", result: "" });
    expect(combine([a, b]).description).toBe(b.description);
    const shanti = entry({ id: "c", source: "cv1", description: "Founded a dark kitchen and built the operation from zero, raising the standard of plating and service every week." });
    const old = entry({ id: "d", source: "cv2", description: "Hired and trained 15 staff and held 4.8+ ratings on delivery apps and Google." });
    expect(all(combine([shanti, old]))).toMatch(/15 staff and held 4\.8\+ ratings/);
  });
});
