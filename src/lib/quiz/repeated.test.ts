import { describe, expect, it } from "vitest";
import type { Experience } from "./schema";
import { repeatedError, repeatedJobs } from "./repeated";

const NOW = new Date(2026, 11, 10);
const exp = (id: string, role: string, organization: string, startYear: number, endYear: number | null): Experience => ({
  id, kind: "job", role, organization, startYear, endYear, description: "", result: "", enjoyment: 3,
});

describe("the same job listed twice", () => {
  it("same company, same title, same months: a repeat, named once", () => {
    const list = [exp("a", "Head Chef", "Barko, Râmnicu Vâlcea", 2024, 2025), exp("b", "Head Chef", "Barko · Râmnicu", 2024, 2025), exp("c", "Head chef", "Barko", 2024, 2025)];
    expect(repeatedJobs(list, NOW)).toEqual(["Head Chef (Barko)"]);
    expect(repeatedError(list, NOW)).toMatch(/Profil complet/);
  });
  it("two roles at one company, or one company years apart: not repeats", () => {
    expect(repeatedJobs([exp("a", "Sous Chef", "Barko", 2022, 2023), exp("b", "Head Chef", "Barko", 2024, 2025)], NOW)).toEqual([]);
    expect(repeatedJobs([exp("a", "Web Developer", "Weblane", 2019, 2020), exp("b", "Web Developer", "Weblane", 2022, 2024)], NOW)).toEqual([]);
    expect(repeatedError([exp("a", "Cook", "", 2019, 2020), exp("b", "Cook", "", 2019, 2020)], NOW)).toBeNull();
  });
});
