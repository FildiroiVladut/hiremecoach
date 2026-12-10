import { describe, expect, it } from "vitest";
import { spread } from "./spread";

const at = (m: Map<number, number>, items: { id: number; x: number }[]) => items.map((it) => Math.round(it.x + (m.get(it.id) ?? 0)));

describe("markers that would cover each other move apart", () => {
  it("leaves free markers alone", () => {
    const items = [{ id: 1, x: 100, row: 5 }, { id: 2, x: 300, row: 5 }, { id: 3, x: 105, row: 4 }];
    expect(at(spread(items, 40, 900), items)).toEqual([100, 300, 105]);
  });
  it("a crowd of three on one row: 40 px apart, around its centre, order kept", () => {
    const items = [{ id: 1, x: 500, row: 4 }, { id: 2, x: 510, row: 4 }, { id: 3, x: 520, row: 4 }];
    expect(at(spread(items, 40, 900), items)).toEqual([470, 510, 550]);
  });
  it("runs that touch after spacing merge; nothing leaves the plot", () => {
    const items = [{ id: 1, x: 10, row: 4 }, { id: 2, x: 15, row: 4 }, { id: 3, x: 60, row: 4 }];
    const xs = at(spread(items, 40, 900), items);
    expect(xs[0]).toBeGreaterThanOrEqual(20);
    expect(xs[1] - xs[0]).toBeGreaterThanOrEqual(40);
    expect(xs[2] - xs[1]).toBeGreaterThanOrEqual(40);
  });
});
