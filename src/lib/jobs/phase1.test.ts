import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { loadEsco } from "./esco";
import { fieldGate, isTooFar, LOW_MIN_STATED, splitDeck } from "./feed";
import { levelIn, resolveProfile, type JobProfile } from "./jobMatch";
import { parseJob } from "./parse";

/** SPEC Phase 1, measured on the etalon (test/etalon): what stopped good jobs from reaching the deck. */

const esco = loadEsco();

describe("Phase 1: the field gate", () => {
  it("every field picked on the Dial counts, not only the ones with a hand pack", () => {
    const gate = fieldGate(["engineering"], [], [], PACKS, esco);
    const job = parseJob({ title: "Electrician Auto", text: "" }, PACKS, esco);
    // 7412: not the mechanic's own group (72), but in the Dial's Engineering field.
    expect(job.occupation?.isco4).toBe("7412");
    expect(isTooFar({ source: "jooble", packId: job.packId, group: "74", isco4: job.occupation!.isco4, title: "Electrician Auto" }, gate)).toBe(false);
  });

  it("a title the reader can't place is judged by its words: near when it shares one with the person's roles", () => {
    const gate = fieldGate(["people"], [{ role: "Manager resurse umane", fit: 80, following: true, unexpected: false }], ["Manager resurse umane"], PACKS, esco);
    expect(isTooFar({ source: "jooble", packId: "generic", group: null, isco4: null, title: "People & Culture Lead (HR)" }, gate)).toBe(false);
    expect(isTooFar({ source: "jooble", packId: "generic", group: null, isco4: null, title: "Head of Data Platform" }, gate)).toBe(true);
  });
});

describe("Phase 1: reading the ad", () => {
  it("'Mecanic auto' is a vehicle mechanic (7231), not a vehicle electronics installer", () => {
    expect(parseJob({ title: "Mecanic Auto", text: "" }, PACKS, esco).occupation?.isco4).toBe("7231");
  });

  it("HR Business Partner and Legal Counsel are known occupations", () => {
    expect(parseJob({ title: "HR Business Partner", text: "" }, PACKS, esco).occupation?.isco4).toBe("2423");
    expect(parseJob({ title: "In-House Legal Counsel", text: "" }, PACKS, esco).occupation?.isco4).toBe("2619");
  });

  it("a language the title asks for is a must at C1", () => {
    expect(parseJob({ title: "HR Business Partner (German speaker)", text: "" }, PACKS, esco).languages).toEqual([{ lang: "de", level: "C1", must: true }]);
    expect(parseJob({ title: "Scrum Master with French", text: "" }, PACKS, esco).languages).toEqual([{ lang: "fr", level: "C1", must: true }]);
    expect(parseJob({ title: "Bucătar cu experiență în bucătăria italiană", text: "" }, PACKS, esco).languages).toEqual([]);
  });

  it("'Chef de produit' is a product manager, not a cook", () => {
    expect(parseJob({ title: "Assistant Chef de Produit Maroquinerie", text: "" }, PACKS, esco).packId).not.toBe("hospitality");
  });
});

describe("Phase 1: the person's level in the job's own trade", () => {
  const chef: JobProfile = {
    seniority: "lead",
    languages: [],
    place: {},
    dealBreakers: [],
    skills: [],
    experiences: [
      { title: "Head Chef", org: "Barko", months: 36, isco4: "3434", yearsSince: 1 },
      { title: "IT Project Manager", org: "Nion", months: 18, isco4: "1330", yearsSince: 6 },
      { title: "Web Developer", org: "DOF", months: 24, isco4: "2513", yearsSince: 8 },
    ],
  };
  const p = resolveProfile(chef, PACKS, esco);

  it("a head chef is a lead in a kitchen and a junior on an old, short web career", () => {
    expect(levelIn(parseJob({ title: "Executive Sous Chef", text: "" }, PACKS, esco), p, PACKS)).toBe("lead");
    // 24 + 18 months, both over five years ago: half each, 21 months.
    expect(levelIn(parseJob({ title: "Senior Front-end Engineer", text: "" }, PACKS, esco), p, PACKS)).toBe("junior");
  });

  it("a project manager leads no team: the title alone doesn't make anyone a lead", () => {
    const pm = resolveProfile({ ...chef, experiences: [{ title: "IT Project Manager", org: "Nion", months: 48, isco4: "1330", yearsSince: 0 }] }, PACKS, esco);
    expect(levelIn(parseJob({ title: "IT Project Manager", text: "" }, PACKS, esco), pm, PACKS)).toBe("mid");
  });
});

describe("Phase 1: the deck", () => {
  const card = (stated: number, skills: number, score: number) => ({ source: "jooble", tooFar: false, stale: false, floor: null, stated, match: { score, parts: { skills } } });

  it(`"low" (counted as a mismatch) only when the ad names at least ${LOW_MIN_STATED} requirements`, () => {
    const { main, far, low } = splitDeck([card(2, 0, 40), card(3, 0, 40)], 15);
    expect(main).toHaveLength(0);
    expect(far.map((c) => c.stated)).toEqual([2]);
    expect(low.map((c) => c.stated)).toEqual([3]);
  });
});
