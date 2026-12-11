import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { reqRo, similarity, skillRo } from "./labels";

describe("B4: Romanian labels", () => {
  it("pack skills and their aliases read in Romanian; compound names only when every part does", () => {
    expect(skillRo("staff training", PACKS)).toBe("Instruirea personalului");
    expect(skillRo("Team leadership & training", PACKS)).toBe("Conducerea brigăzii și instruirea personalului");
    expect(skillRo("Fresh pasta & Italian", PACKS)).toBe("Paste proaspete și bucătărie italiană");
    expect(skillRo("Supplier & stock control", PACKS)).toBe("Relația cu furnizorii și controlul stocurilor");
    // No Romanian name close enough: shown as written.
    expect(skillRo("Creative & Asian-fusion cuisine", PACKS)).toBe("Creative & Asian-fusion cuisine");
    expect(skillRo("Kubernetes", PACKS)).toBe("Kubernetes");
  });
  it("near spellings match at 0.85, far ones don't", () => {
    expect(similarity("menu developement", "menu development")).toBeGreaterThanOrEqual(0.85);
    expect(skillRo("Menu developement", PACKS)).toBe("Dezvoltarea meniului");
    expect(similarity("menu", "venue")).toBeLessThan(0.85);
  });
  it("a requirement: ESCO's Romanian label first, then the pack's", () => {
    const esco = (id: string) => (id === "abc12345" ? "gestionează stocuri" : undefined);
    expect(reqRo({ skillId: "abc12345", label: "manage supplies" }, PACKS, esco)).toBe("gestionează stocuri");
    expect(reqRo({ skillId: "alias:event catering", label: "event catering" }, PACKS, esco)).toBe("catering pentru evenimente");
    expect(reqRo({ skillId: "alias:kubernetes", label: "Kubernetes" }, PACKS, esco)).toBe("Kubernetes");
  });
  it("a compound whose parts share a Romanian name says it once", () => {
    const name = skillRo("Fine dining & tasting menus", PACKS);
    expect(name).toBe("Fine dining");
  });
});
