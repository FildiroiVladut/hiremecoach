import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import type { Req } from "@/lib/jobs/parse";
import type { MasterExperience } from "./select";
import { numbersIn, suggestFor, tonesOf, TONES } from "./suggest";

const exp = (id: string, role: string, organization: string, startYear: number, endYear: number | null, description: string): MasterExperience => ({ id, kind: "job", role, organization, startYear, endYear, description, result: "" });
// The chef from the mockups: food cost is never named, but suppliers, stock and waste are.
const CHEF = [
  exp("barko", "Head Chef", "Barko", 2024, 2025, "Added a new 7-dish specials menu every week. Managed suppliers, stock and daily operations."),
  exp("shanti", "Executive Chef", "Shanti", 2021, 2022, "Hired and trained 15 staff. Invented a third brand almost entirely from the first two brands' ingredients, cutting waste."),
  exp("ripa", "Chef de Partie", "La Ripa", 2026, 2026, "Secondi station in a tasting-menu kitchen built on Apulian seafood."),
  exp("nion", "IT Project Manager", "Nion", 2019, 2020, "Main point of contact for clients, turning their needs into clear tasks."),
];
const FOOD_COST: Req = { skillId: "control of food costs", label: "control of food costs", weight: 1, kind: "must", term: "food cost" };

describe("F4 suggestions under 'Ce cer ei'", () => {
  const s = suggestFor(FOOD_COST, "Controlul costurilor alimentare", CHEF, ["food cost", "control of food costs"], PACKS, []);

  it("food cost on the chef → the lines come from Barko or Shanti", () => {
    expect(s.items.length).toBeGreaterThan(0);
    expect(s.items.length).toBeLessThanOrEqual(2);
    for (const i of s.items) expect(["barko", "shanti"]).toContain(i.expId);
    expect(s.items.map((i) => i.expId)).not.toContain("nion");
  });

  it("no tone adds a number the source sentence doesn't have", () => {
    for (const i of s.items)
      for (const t of TONES) for (const n of numbersIn(i.text[t])) expect(numbersIn(i.source)).toContain(n);
  });

  it("exact is the person's own words; the other tones keep them and name the requirement", () => {
    const i = s.items[0];
    expect(i.text.exact.replace(/\.$/, "")).toBe(i.source.replace(/\.$/, ""));
    expect(i.text.avantajos).toContain("food cost");
    expect(i.text.indraznet).toMatch(/^Owned food cost end to end: /);
  });

  it("a cost requirement with no number in the offered lines says so", () => {
    expect(s.noNumber).toBe(true);
  });

  it("a line already on the page is offered as a reframe of that line, not a repeat", () => {
    const t = suggestFor(FOOD_COST, "x", CHEF, [], PACKS, ["Managed suppliers, stock and daily operations"]);
    const barko = t.items.find((i) => i.expId === "barko")!;
    expect(barko.source).toBe("Managed suppliers, stock and daily operations");
    expect(barko.onPage).toBe(true);
    expect(t.items.find((i) => i.expId === "shanti")?.onPage).toBe(false);
  });

  it("a clause after ';' stands on its own", () => {
    const long = exp("b", "Head Chef", "Barko", 2024, 2025, "Added a new 7-dish specials menu every week and weekly events for up to 70 guests; managed suppliers, stock and daily operations.");
    expect(suggestFor(FOOD_COST, "x", [long], [], PACKS, []).items[0].source).toBe("managed suppliers, stock and daily operations");
  });

  it("an English line on a Romanian CV keeps English framing", () => {
    const i = s.items[0];
    expect(i.text.avantajos).not.toMatch(/cu efect/);
  });

  it("Romanian CV: Romanian framing, the ad's words for the requirement", () => {
    const t = tonesOf("am gestionat furnizorii și stocul", "food cost", "ro");
    expect(t.exact).toBe("Am gestionat furnizorii și stocul.");
    expect(t.avantajos).toBe("Am gestionat furnizorii și stocul, cu efect direct pe food cost.");
    expect(t.indraznet).toBe("Am preluat food cost cap-coadă: am gestionat furnizorii și stocul.");
  });

  it("a cuisine the ad names comes close through the pack's words (Italian ← pasta)", () => {
    const it_: Req = { skillId: "alias:italian cuisine", label: "Italian cuisine", weight: 1, kind: "must" };
    const nine = exp("c", "Sous Chef", "Organizația C", 2025, 2026, "Modern Italian kitchen focused on fresh pasta and strong ingredient quality.");
    expect(suggestFor(it_, "Bucătărie italiană", [...CHEF, nine], [], PACKS, []).items[0].expId).toBe("c");
  });

  it("nothing close → no suggestion rather than a made-up one", () => {
    const sushi: Req = { skillId: "Japanese cuisine", label: "Japanese cuisine", weight: 1, kind: "must" };
    expect(suggestFor(sushi, "Bucătărie japoneză", CHEF, ["japanese cuisine"], PACKS, []).items).toEqual([]);
  });
});
