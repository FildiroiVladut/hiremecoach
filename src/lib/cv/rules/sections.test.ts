import { describe, expect, it } from "vitest";
import { headingOf, sectionOf, tagSections } from "./sections";
import { readText } from "./reader";
import type { CvDocument, Line } from "./types";

const layoutDoc = (lines: Partial<Line>[]): CvDocument => ({
  lines: lines.map((l) => ({
    text: "",
    fontSize: 10,
    bold: false,
    allCaps: false,
    indent: 0,
    gapAbove: 12,
    column: 0,
    page: 1,
    bullet: false,
    ...l,
  })),
  layout: true,
  bodySize: 10,
  lineHeight: 12,
  scanned: false,
});

describe("sections", () => {
  it.each([
    ["Experiență profesională", "experience"],
    ["EXPERIENTA PROFESIONALA", "experience"],
    ["Experienţă profesională:", "experience"],
    ["Work Experience", "experience"],
    ["Educație și formare", "education"],
    ["EDUCATIE SI FORMARE", "education"],
    ["Education & Training", "education"],
    ["Competențe", "skills"],
    ["Limbi străine", "languages"],
    ["Proiecte personale", "projects"],
    ["Voluntariat", "volunteering"],
    ["Cursuri", "certifications"],
    ["Despre mine", "summary"],
    ["Interese", "other"],
  ])("%s → %s", (text, section) => {
    expect(sectionOf(text)).toBe(section);
  });

  it("a bold sentence with a date is not a heading", () => {
    const doc = layoutDoc([{ text: "Experience 2019 – 2021.", bold: true, fontSize: 12, gapAbove: 30 }]);
    expect(headingOf(doc.lines[0], doc)).toBeNull();
  });

  it("an unknown heading needs size or capitals and a high score; a bold company name is not one", () => {
    const doc = layoutDoc([
      { text: "KITCHENS RECOGNISED BY", bold: true, allCaps: true, fontSize: 12, gapAbove: 30 },
      { text: "Bistro Nord", bold: true, gapAbove: 30 },
    ]);
    expect(headingOf(doc.lines[0], doc)).toBe("other");
    expect(headingOf(doc.lines[1], doc)).toBeNull();
  });

  it("tags lines, and reads a CV without headings as experience", () => {
    const tagged = tagSections(readText("Ion Popescu\nExperiență\nAgent 2020 - 2022\nEducație\nLiceu 2015 - 2019"));
    expect(tagged.map((t) => t.section)).toEqual(["header", "experience", "experience", "education", "education"]);
    expect(tagSections(readText("Agent, 2020 - 2022")).every((t) => t.section === "experience")).toBe(true);
  });
});
