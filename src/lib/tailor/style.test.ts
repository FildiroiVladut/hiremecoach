import { describe, expect, it } from "vitest";
import { colorsOf, columnsOf, DEFAULT_STYLE, mixWhite, moveSection, paperVars, parseStyle, PROFILES, toggleSection } from "./style";
import { snapshotOf, sameVersion, type VersionDoc } from "./version";
import { liveScore } from "./coverage";
import { moveBulletTo, toggleEmphasis } from "./edit";
import type { CvDraft } from "./cv";

describe("F3 colour profiles", () => {
  it("Terracotta is the default, like Vladimir's CV", () => {
    expect(colorsOf(DEFAULT_STYLE)).toEqual({ acc: "#b4381e", side: "#f6efe9", line: "#e4d7cd" });
  });
  it("switching profile changes only the paper's variables", () => {
    const navy = paperVars({ ...DEFAULT_STYLE, profile: "navy" });
    expect(navy["--cv-acc"]).toBe("#1f3a5f");
    expect(navy["--cv-side"]).toBe("#edf1f6");
    expect(Object.keys(navy).every((k) => k.startsWith("--cv-"))).toBe(true);
  });
  it("'+ culoarea ta' derives bar and lines by mixing with white 92 % / 82 %", () => {
    expect(mixWhite("#000000", 0.92)).toBe("#ebebeb");
    const c = colorsOf({ profile: "navy", custom: "#336699" });
    expect(c).toEqual({ acc: "#336699", side: mixWhite("#336699", 0.92), line: mixWhite("#336699", 0.82) });
  });
  it("has the six named profiles", () => {
    expect(PROFILES.map((p) => p.name)).toEqual(["Terracotta", "Navy", "Pădure", "Grafit", "Bordeaux", "Ocean"]);
  });
});

describe("F3 sections", () => {
  it("bar layout splits contact and short lists into the bar", () => {
    const { side, main } = columnsOf(DEFAULT_STYLE);
    expect(main).toEqual(["summary", "experience"]);
    expect(side[0]).toBe("contact");
  });
  it("one column keeps everything in main, in order; hidden sections disappear", () => {
    const s = toggleSection({ ...DEFAULT_STYLE, layout: "coloana" }, "languages");
    expect(columnsOf(s).side).toEqual([]);
    expect(columnsOf(s).main).not.toContain("languages");
  });
  it("a section dragged onto another takes its place", () => {
    const s = moveSection(DEFAULT_STYLE, "education", "skills");
    expect(columnsOf(s).side.indexOf("education")).toBeLessThan(columnsOf(s).side.indexOf("skills"));
  });
  it("a broken or partial stored style is made whole", () => {
    expect(parseStyle(null)).toEqual(DEFAULT_STYLE);
    const p = parseStyle({ profile: "ocean", sections: [{ id: "skills", on: false }] });
    expect(p.profile).toBe("ocean");
    expect(p.sections).toHaveLength(DEFAULT_STYLE.sections.length);
    expect(p.sections[0]).toEqual({ id: "skills", on: false });
  });
});

const cv = (): CvDraft =>
  ({
    lang: "ro",
    headline: "Head Chef",
    experiences: [
      { expId: "a", title: "Head Chef", org: "Barko", mode: "full", collapsed: false, bullets: [{ text: "Am condus brigada", reqIds: ["r1"], hasFact: false, alternatives: [], state: "proposed" }] },
      { expId: "b", title: "Chef de partie", org: "La Ripa", mode: "line", collapsed: true, bullets: [] },
    ],
  }) as unknown as CvDraft;

describe("F3 versions", () => {
  it("v1 stays as saved after the page is edited", () => {
    const live: VersionDoc = { cv: cv(), letter: { paragraphs: [] } as never, style: DEFAULT_STYLE, photo: null };
    const v1 = snapshotOf(live);
    live.cv.experiences[0].bullets[0].text = "Altceva";
    live.style.sections[0].on = false;
    expect(v1.cv.experiences[0].bullets[0].text).toBe("Am condus brigada");
    expect(v1.style.sections[0].on).toBe(true);
    expect(sameVersion(v1, live)).toBe(false);
    expect(sameVersion(v1, snapshotOf(v1))).toBe(true);
  });
});

describe("F3 live match", () => {
  it("unchanged coverage keeps the score; covering the open ones closes the gap", () => {
    expect(liveScore(72, { total: 6, covered: 4 }, { covered: 4 })).toBe(72);
    expect(liveScore(72, { total: 6, covered: 4 }, { covered: 5 })).toBe(86);
    expect(liveScore(72, { total: 6, covered: 4 }, { covered: 6 })).toBe(100);
    expect(liveScore(72, { total: 6, covered: 4 }, { covered: 2 })).toBe(36);
  });
});

describe("F3 paper toolbar", () => {
  it("⇄ moves a line to another experience, confirmed, shown in full", () => {
    const out = moveBulletTo(cv(), "a", 0, "b");
    expect(out.experiences[0].bullets).toHaveLength(0);
    expect(out.experiences[1].bullets[0]).toMatchObject({ text: "Am condus brigada", reqIds: ["r1"], state: "confirmed" });
    expect(out.experiences[1].mode).toBe("full");
  });
  it("B / I toggle on the whole line", () => {
    const b = toggleEmphasis(cv(), "a", 0, "bold");
    expect(b.experiences[0].bullets[0].bold).toBe(true);
    expect(toggleEmphasis(b, "a", 0, "bold").experiences[0].bullets[0].bold).toBe(false);
  });
});

describe("F5: saved state survives a reload", () => {
  it("the same version with its keys in another order (jsonb) still counts as saved", async () => {
    const { sameVersion } = await import("./version");
    const a = { cv: { lang: "ro", headline: "x", experiences: [] }, letter: { name: "A", salutation: "B" }, style: { font: "clasic", profile: "navy" }, photo: null };
    const b = { photo: null, style: { profile: "navy", font: "clasic" }, letter: { salutation: "B", name: "A" }, cv: { experiences: [], headline: "x", lang: "ro" } };
    expect(sameVersion(a as never, b as never)).toBe(true);
    expect(sameVersion(a as never, { ...b, photo: "data:x" } as never)).toBe(false);
  });
});
