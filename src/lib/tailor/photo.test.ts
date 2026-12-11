import { describe, expect, it } from "vitest";
import { outputSide, sourceRect } from "./photo";

describe("F3 photo crop", () => {
  it("zoom 1, centred: the largest centred square", () => {
    expect(sourceRect(1200, 800, { zoom: 1, x: 0, y: 0 })).toEqual({ sx: 200, sy: 0, side: 800 });
  });
  it("zoom 2 halves the square; x = -1 / 1 reach the edges", () => {
    expect(sourceRect(1000, 1000, { zoom: 2, x: -1, y: 1 })).toEqual({ sx: 0, sy: 500, side: 500 });
  });
  it("zoom and pan are clamped", () => {
    expect(sourceRect(600, 900, { zoom: 9, x: 5, y: -5 })).toEqual({ sx: 400, sy: 0, side: 200 });
  });
  it("never upscales past 400 px, nor past the picture", () => {
    expect(outputSide(800)).toBe(400);
    expect(outputSide(250)).toBe(250);
  });
});
