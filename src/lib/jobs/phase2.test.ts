import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { loadEsco } from "./esco";
import { splitDeck } from "./feed";
import { resolveProfile, type JobProfile } from "./jobMatch";
import { mobilityAsk } from "./mobility";
import { parseJob } from "./parse";
import { relationOf } from "./rung";

/** SPEC Phase 2 (D3, D5, D7), measured on the etalon (test/etalon). */

const esco = loadEsco();

const chef = resolveProfile(
  {
    seniority: "lead",
    languages: [],
    place: {},
    dealBreakers: [],
    skills: [],
    cvText: "Chef de Partie la La Ripa (JRE, Gambero Rosso), 'Nni Lausta (MICHELIN Guide)",
    experiences: [
      { title: "Head Chef", org: "Barko", months: 24, isco4: "3434", yearsSince: 1 },
      { title: "Head Chef", org: "Sunday Morning", months: 36, isco4: "3434", yearsSince: 2 },
      { title: "Line Cook", org: "Hard Rock Cafe", months: 24, isco4: "5120", yearsSince: 8 },
    ],
  } satisfies JobProfile,
  PACKS,
  esco,
);
const job = (title: string, company = "", text = "") => ({ ...parseJob({ title, text }, PACKS, esco), title, text, company });

describe("D7: where the job stands against the person's own path", () => {
  it("a head chef's post is at their level, and the card says where they were one", () => {
    const r = relationOf(job("Bucătar-Șef"), chef, PACKS);
    expect(r.rung).toBe("same");
    expect(r.sentence).toBe("La nivelul tău. Ai fost Head Chef 5 ani la Barko și Sunday Morning.");
    expect(r.almost).toBe(false);
  });

  it("a cook's post is a step down, still up front; a pizzaiolo's is far down, with the almost ones", () => {
    expect(relationOf(job("Bucătar"), chef, PACKS)).toMatchObject({ rung: "down", almost: false });
    expect(relationOf(job("Pizzaiolo"), chef, PACKS)).toMatchObject({ rung: "far-down", almost: true });
  });

  it("a title with two posts is read by the higher one", () => {
    expect(relationOf(job("Bucatar/ Ajutor Bucătar Mic Dejun", "Hotel The Marmorosch"), chef, PACKS).rung).toBe("down");
  });

  it("a delivery kitchen is another kind of place for a fine-dining CV, read from the title and the firm only", () => {
    const delivery = relationOf(job("Bucatar-Restaurant Delivery"), chef, PACKS);
    expect(delivery.offContext).toBe("restaurant de delivery");
    expect(delivery.almost).toBe(true);
    // "Restaurant, hotel sau cantină" in the requirements is no place.
    expect(relationOf(job("Bucatar-Sef", "9to5 Match", "Să ai experiență ca bucătar într-un restaurant, hotel sau cantină."), chef, PACKS).offContext).toBeNull();
  });

  it("the very job done for two years in the last five stays at the person's level", () => {
    const mechanic = resolveProfile(
      {
        seniority: "senior",
        languages: [],
        place: {},
        dealBreakers: [],
        skills: [],
        experiences: [
          { title: "Tehnician diagnoză", org: "Autodrom Nord", months: 60, isco4: "3115", yearsSince: 0 },
          { title: "Mecanic auto", org: "Service RapidCar", months: 37, isco4: "7231", yearsSince: 5 },
        ],
      },
      PACKS,
      esco,
    );
    const r = relationOf(job("Mecanic Auto"), mechanic, PACKS);
    expect(r.rung).toBe("same");
    expect(r.sentence).toBe("La nivelul tău. Ai fost Mecanic auto 3 ani la Service RapidCar.");
  });

  it("a trade the CV has never touched says so, and is not sent away for it", () => {
    expect(relationOf(job("Contabil"), chef, PACKS)).toMatchObject({ rung: null, almost: false, sentence: "Domeniu nou pentru tine: CV-ul nu are încă o experiență aici." });
  });

  it("D3: an almost one waits in the drawer, whatever its score", () => {
    const card = (almost: boolean) => ({ source: "jooble", tooFar: false, stale: false, floor: null, stated: 0, relation: { almost }, match: { score: 80, parts: { skills: 80 } } });
    const { main, far } = splitDeck([card(false), card(true)], 15);
    expect(main.map((c) => c.relation.almost)).toEqual([false]);
    expect(far.map((c) => c.relation.almost)).toEqual([true]);
  });
});

describe("D5: would this person move for work?", () => {
  it("work already done abroad is the question, with the countries a source covers", () => {
    expect(mobilityAsk({ workedIn: ["RO", "IT"], mainField: "hospitality", languages: [], abroad: false })).toEqual({
      text: "Ai lucrat și în Italia. Te-ar interesa și joburi de acolo?",
      countries: ["it"],
    });
  });

  it("a trade where people move, and a foreign language, ask without a country", () => {
    expect(mobilityAsk({ workedIn: ["RO"], mainField: "construction", languages: [{ code: "de", level: "B1" }], abroad: false })?.countries).toEqual([]);
  });

  it("a Bucharest office worker who never worked abroad is not asked, even with good English", () => {
    expect(mobilityAsk({ workedIn: ["RO"], mainField: "people", languages: [{ code: "en", level: "C1" }], abroad: false })).toBeNull();
  });

  it("nothing is asked once the person searches abroad", () => {
    expect(mobilityAsk({ workedIn: ["IT"], mainField: "hospitality", languages: [], abroad: true })).toBeNull();
  });
});
