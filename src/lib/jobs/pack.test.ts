import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { packForIsco, pickPacks, PackSchema } from "./pack";

describe("J1: profession packs", () => {
  it("every pack passes Zod, and the four packs ship", () => {
    expect(PACKS.map((p) => p.id)).toEqual(["it", "hospitality", "sales-pm", "generic"]);
    for (const p of PACKS) expect(PackSchema.safeParse(p).success).toBe(true);
    expect(Object.keys(PACKS[0].skillAliases).length).toBeGreaterThanOrEqual(150);
  });
  it("pickPacks: it for a software Dial pick, generic for none", () => {
    expect(pickPacks({ domains: ["software"] }, PACKS).map((p) => p.id)).toEqual(["it"]);
    expect(pickPacks({ domains: [] }, PACKS).map((p) => p.id)).toEqual(["generic"]);
    expect(pickPacks({ domains: ["hospitality", "sales"] }, PACKS).map((p) => p.id)).toEqual(["hospitality", "sales-pm"]);
    expect(pickPacks({ domains: ["engineering"] }, PACKS).map((p) => p.id)).toEqual(["generic"]);
  });
  it("packForIsco: the longest prefix wins", () => {
    expect(packForIsco("2512", PACKS).id).toBe("it");
    expect(packForIsco("3434", PACKS).id).toBe("hospitality");
    expect(packForIsco("8332", PACKS).id).toBe("generic");
  });
  it("every pack links eJobs, BestJobs, OLX, LinkedIn and Hipo for Romania, EURES abroad", () => {
    for (const p of PACKS) {
      expect(p.searchLinks.filter((l) => l.scope === "ro").map((l) => l.label)).toEqual(["eJobs", "BestJobs", "OLX Locuri de muncă", "LinkedIn Jobs", "Hipo"]);
      expect(p.searchLinks.some((l) => l.scope === "abroad" && l.label === "EURES")).toBe(true);
    }
  });
});

describe("J1: ESCO occupations and skills", () => {
  const occupations = JSON.parse(readFileSync("src/data/esco/occupations.json", "utf8")) as { id: string; isco4: string; labels: string[]; essential: string[]; optional: string[] }[];
  const skills = JSON.parse(readFileSync("src/data/esco/skills.json", "utf8")) as { id: string; labels: string[]; transversal: boolean }[];
  it("at least 2,500 occupations, each with an essential skill, within the caps", () => {
    expect(occupations.length).toBeGreaterThanOrEqual(2500);
    for (const o of occupations) {
      expect(o.essential.length).toBeGreaterThanOrEqual(1);
      expect(o.essential.length).toBeLessThanOrEqual(25);
      expect(o.optional.length).toBeLessThanOrEqual(15);
    }
  });
  it("every pack's title alias points at an ESCO occupation label", () => {
    const labels = new Set(occupations.flatMap((o) => o.labels));
    for (const p of PACKS) for (const [k, v] of Object.entries(p.titleAliases)) expect([p.id, k, labels.has(v)]).toEqual([p.id, k, true]);
  });
  it("labels are folded and RO + EN merged; every skill an occupation names exists", () => {
    const chef = occupations.find((o) => o.labels.includes("head chef"))!;
    expect(chef.labels).toContain("maestru bucatar sef");
    expect(chef.isco4).toBe("3434");
    const ids = new Set(skills.map((s) => s.id));
    for (const o of occupations) for (const s of [...o.essential, ...o.optional]) expect(ids.has(s)).toBe(true);
    for (const s of skills) for (const l of s.labels) expect(l).toBe(l.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""));
    expect(skills.some((s) => s.transversal)).toBe(true);
  });
});
