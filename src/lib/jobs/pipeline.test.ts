import { describe, expect, it } from "vitest";
import { COLUMNS, moveEntry, since } from "./pipeline";

describe("J6: pipeline moves", () => {
  const saved = { status: "saved" as const, history: [{ status: "saved" as const, at: "2026-12-01T10:00:00.000Z" }] };
  it("moving a card writes a dated line to the history", () => {
    const applied = moveEntry(saved, "applied", new Date("2026-12-03T09:00:00Z"));
    expect(applied.status).toBe("applied");
    expect(applied.history).toEqual([...saved.history, { status: "applied", at: "2026-12-03T09:00:00.000Z" }]);
    expect(since(applied)).toBe("2026-12-03T09:00:00.000Z");
  });
  it("the same column twice adds nothing; going back is a new line", () => {
    expect(moveEntry(saved, "saved", new Date())).toBe(saved);
    const back = moveEntry(moveEntry(saved, "applied", new Date("2026-12-03")), "saved", new Date("2026-12-04"));
    expect(back.history.map((h) => h.status)).toEqual(["saved", "applied", "saved"]);
    expect(since(back)).toBe("2026-12-04T00:00:00.000Z");
  });
  it("columns in order: Saved → Tailored → Applied → Replied → Interview → Offer / Closed", () => {
    expect(COLUMNS.map((c) => c.id)).toEqual(["saved", "tailored", "applied", "replied", "interview", "offer", "closed"]);
  });
});
