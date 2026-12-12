import { describe, expect, it } from "vitest";
import { byTitle, escoIndex, neighbours, search, stem } from "./index";

describe("ESCO occupation index (E1)", () => {
  it("builds once, then answers fast", () => {
    let t = Date.now();
    escoIndex();
    console.log(`first build ${Date.now() - t} ms`);
    t = Date.now();
    for (let i = 0; i < 10; i++) search("avo");
    console.log(`search ×10 ${Date.now() - t} ms`);
  }, 60_000);

  it("stems cut at 6, so interpret and international differ", () => {
    expect(stem("interpret")).not.toBe(stem("international"));
    expect(stem("de")).toBeNull();
    expect(stem("Avocați")).toBe("avocat");
  });

  it("finds occupations by an exact label, preferred first", () => {
    expect(byTitle("lawyer")[0].en).toBe("lawyer");
    expect(byTitle("Avocat")[0].en).toBe("lawyer");
  });

  it("neighbours of lawyer are legal occupations", () => {
    const lawyer = byTitle("lawyer")[0];
    const near = neighbours(lawyer.id, 8).map((n) => n.occ.en);
    expect(near).toContain("corporate lawyer");
    expect(neighbours(lawyer.id, 8).filter((n) => n.occ.field === "legal").length).toBeGreaterThanOrEqual(6);
  });

  it("search: 'avo' lists Avocat in the legal field", () => {
    const hits = search("avo");
    expect(hits.some((h) => h.label === "Avocat" && h.field === "legal")).toBe(true);
    expect(search("pompier")[0].field).toBe("security");
    expect(search("farmacist")[0].field).toBe("health");
  });
});
