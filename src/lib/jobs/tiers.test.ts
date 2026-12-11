import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import type { RoleLite } from "./feed";
import { defaultTiers, nextTier, roleLabel, setTier, tierOf, tiersFor, withinLimits, type TargetRole } from "./tiers";
import { QuizAnswersSchema } from "@/lib/quiz/schema";
import { AboutShape } from "@/lib/quiz/about";

const r = (role: string, fit: number, extra: Partial<RoleLite> = {}): RoleLite => ({ role, fit, following: false, unexpected: false, ...extra });
const DIRS = [r("Head Chef", 80), r("Private Chef", 92), r("Data Analyst", 60), r("WordPress developer", 55), r("Sous Chef", 70), r("Kitchen Manager", 65), r("Barista", 40), r("Sommelier", 50, { unexpected: true })];

describe("G1: role tiers", () => {
  it("default: the top direction is Plan A, the next four Plan B, wild cards only when followed", () => {
    const t = defaultTiers(DIRS, PACKS);
    expect(t).toEqual([
      { roleId: "private-chef", tier: "A" },
      { roleId: "head-chef", tier: "B" },
      { roleId: "sous-chef", tier: "B" },
      { roleId: "kitchen-manager", tier: "B" },
      { roleId: "data-analyst", tier: "B" },
    ]);
    expect(defaultTiers([r("Sommelier", 99, { unexpected: true, following: true })], PACKS)).toEqual([{ roleId: "sommelier", tier: "A" }]);
    expect(defaultTiers([], PACKS)).toEqual([]);
  });

  it("the person's own tiers win over the default; a direction finds its tier however it is written", () => {
    const own: TargetRole[] = [
      { roleId: "private-chef", tier: "A" },
      { roleId: "head-chef", tier: "A" },
      { roleId: "data-analyst", tier: "B" },
      { roleId: "web-developer", tier: "B" },
    ];
    const t = tiersFor(own, DIRS, PACKS);
    expect(tierOf("Bucătar șef", t, PACKS)).toBe("A");
    expect(tierOf("WordPress developer", t, PACKS)).toBe("B");
    expect(tierOf("Sous-chef", t, PACKS)).toBeNull();
    expect(tiersFor([], DIRS, PACKS)[0]).toEqual({ roleId: "private-chef", tier: "A" });
    // A role outside every pack is kept as written.
    expect(tierOf("Chef R&D / dezvoltare meniuri", [{ roleId: "Chef R&D / dezvoltare meniuri", tier: "B" }], PACKS)).toBe("B");
  });

  it("max 2 in Plan A and 4 in Plan B: a full tier refuses, a tap skips it", () => {
    let t: TargetRole[] = [];
    t = setTier(t, "Private Chef", "A", PACKS);
    t = setTier(t, "head-chef", "A", PACKS);
    expect(setTier(t, "sous-chef", "A", PACKS)).toEqual(t);
    expect(nextTier(null, t)).toBe("B");
    // Moving one already in A to B, then back: its place in the list stays.
    t = setTier(t, "private-chef", "B", PACKS);
    expect(t).toEqual([{ roleId: "private-chef", tier: "B" }, { roleId: "head-chef", tier: "A" }]);
    expect(setTier(t, "Private Chef", null, PACKS)).toEqual([{ roleId: "head-chef", tier: "A" }]);
    const fullB = ["a", "b", "c", "d"].map((x): TargetRole => ({ roleId: x, tier: "B" }));
    expect(nextTier("A", fullB)).toBeNull();
    expect(withinLimits([...fullB, { roleId: "e", tier: "B" }])).toBe(false);
    expect(roleLabel("private-chef", PACKS)).toBe("Private Chef");
    expect(roleLabel("Chef R&D", PACKS)).toBe("Chef R&D");
  });

  it("the quiz stores them in goals and refuses more than the limits", () => {
    const base = {
      about: { ...AboutShape.parse({}), locations: [{ name: "Remote", countryCode: "", lat: null, lng: null, type: "remote" }] },
      experiences: [{ id: "e1", kind: "job", role: "Bucătar", startYear: 2020, endYear: null, enjoyment: 3 }],
      skills: [],
      cv: {},
    };
    const goals = (targetRoles: TargetRole[]) => ({ surpriseMe: false, targetRoles });
    const ok = QuizAnswersSchema.safeParse({ ...base, goals: goals([{ roleId: "private-chef", tier: "A" }]) });
    expect(ok.success && ok.data.goals.targetRoles).toEqual([{ roleId: "private-chef", tier: "A" }]);
    const three = ["a", "b", "c"].map((x): TargetRole => ({ roleId: x, tier: "A" }));
    expect(QuizAnswersSchema.safeParse({ ...base, goals: goals(three) }).success).toBe(false);
  });
});
