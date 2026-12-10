import { describe, expect, it } from "vitest";
import { studentJob } from "./student";

describe("student-only ads", () => {
  it("titles and enrolment cues", () => {
    expect(studentJob("Working Student - Data Integration Analyst", "")).toEqual({ student: true, why: "Working Student" });
    expect(studentJob("Werkstudentin Controlling", "").student).toBe(true);
    expect(studentJob("Marketing Intern", "").student).toBe(true);
    expect(studentJob("Data Analyst", "You are enrolled in a Master's programme.").student).toBe(true);
    expect(studentJob("Analist date", "Ești student la zi sau înmatriculat la master.").student).toBe(true);
  });
  it("not student jobs", () => {
    expect(studentJob("Internal Auditor", "International team.").student).toBe(false);
    expect(studentJob("Head Chef", "We train students in our kitchen.").student).toBe(false);
    expect(studentJob("Software Engineer", "Studentship not required.").student).toBe(false);
  });
});
