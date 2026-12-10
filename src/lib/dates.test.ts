import { describe, expect, it } from "vitest";
import { bucharestOffset, bucharestParts, fmtDate, fmtNumber } from "./dates";

describe("dates in Bucharest time", () => {
  const late = new Date("2026-12-10T22:27Z"); // 00:27 on the 11th in Bucharest
  it("formats in Bucharest, whatever the machine's zone", () => {
    expect(fmtDate(late, "long")).toBe("11 decembrie 2026");
    expect(fmtDate(late, "numeric")).toBe("11.12.2026");
    expect(fmtDate(late, "short")).toBe("11 dec.");
    expect(fmtDate(late, "dayMonth")).toBe("11 decembrie");
    expect(fmtDate("2026-12-10T22:27:00.000Z", "dayMonthTime")).toBe("11 decembrie la 00:27");
  });
  it("wall time and offset, winter and summer", () => {
    expect(bucharestParts(late)).toMatchObject({ year: 2026, month: 12, day: 11, hour: 0, minute: 27, weekday: 4 });
    expect(bucharestOffset(late)).toBe(2 * 3600_000);
    expect(bucharestOffset(new Date("2026-07-01T12:00Z"))).toBe(3 * 3600_000);
  });
  it("numbers", () => {
    expect(fmtNumber(9000)).toBe("9.000");
    expect(fmtNumber(7.5)).toBe("7,5");
  });
});
