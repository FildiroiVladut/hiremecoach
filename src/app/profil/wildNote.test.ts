import { describe, expect, it } from "vitest";
import { ONE_WILD, wildNoteOf } from "./wildNote";

describe("P3: the one-wild-card note", () => {
  it("shows only with exactly one unexpected direction", () => {
    expect(wildNoteOf([{ unexpected: true }, { unexpected: false }])).toBe(ONE_WILD);
    expect(wildNoteOf([{ unexpected: false }])).toBeNull();
    expect(wildNoteOf([{ unexpected: true }, { unexpected: true }])).toBeNull();
  });
});
