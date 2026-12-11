import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { salaryWindow } from "./salaryWindow";

describe("salary ads query (production /jobs and /profil crash, 11.12.2026)", () => {
  it("sends the date as a string: postgres-js under drizzle cannot serialise a Date in raw sql", () => {
    const since = new Date("2026-09-12T00:00:00Z");
    const q = new PgDialect().sqlToQuery(salaryWindow(since));
    expect(q.params.some((p) => p instanceof Date)).toBe(false);
    expect(q.params).toContain("2026-09-12T00:00:00.000Z");
    expect(q.sql).toContain("::timestamptz");
  });
});
