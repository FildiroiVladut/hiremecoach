import { describe, expect, it } from "vitest";
import { splitHeadingGrid } from "./reader";
import { sectionOf } from "./sections";

const item = (str: string, x: number, y: number, size = 10) => ({ str, x, y, w: str.length * size * 0.5, size, bold: false });

describe("tags under a job title (CV IT, dec 2026)", () => {
  it("a row of small capitals with a sentence right under it stays in the job's block", () => {
    const items = [
      item("Dec 2024 – Present Analyst & System Administrator · Kilowat", 40, 700, 11.3),
      item("STAKEHOLDER LIAISON", 120, 685, 7.1),
      item("SOFTWARE IMPLEMENTATIONS", 230, 685, 7.1),
      item("Main contact between IT, field teams, management and accounting: gather needs, set", 120, 670),
      item("priorities and turn them into practical solutions.", 120, 657),
      item("Supported software implementations from requirements and configuration to onboarding", 120, 644),
      item("and post-go-live support, helping colleagues adopt new tools.", 120, 631),
      item("2021 – 2024 IT Project Manager · Nion", 40, 610, 11.3),
    ];
    const groups = splitHeadingGrid(items);
    expect(groups).toHaveLength(1);
    expect(items.some((i) => (i as { head?: boolean }).head)).toBe(false);
  });
  it("side-by-side sections with lists under them are still a grid", () => {
    const items = [
      item("LANGUAGES", 40, 300, 9),
      item("EDUCATION", 300, 300, 9),
      item("Romanian", 40, 285),
      item("BSc, ASE", 300, 285),
      item("English", 40, 272),
      item("2018", 300, 272),
    ];
    expect(splitHeadingGrid(items).length).toBeGreaterThan(1);
  });
  it("'Experience (continued)' on page 2 is still the experience section", () => {
    expect(sectionOf("Experience (continued)")).toBe("experience");
    expect(sectionOf("Experiență (continuare)")).toBe(sectionOf("Experiență"));
  });
});
