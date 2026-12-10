import { describe, expect, it } from "vitest";
import { parseCvText } from ".";

const NOW = new Date(2026, 11, 1);
const read = (text: string) => parseCvText(text, {}, NOW).entries;

describe("period clues", () => {
  it("'until mid-2018, when I moved to …' ends one job and starts the next", () => {
    const [cook, web] = read(
      "Experience\nCook · Koketerie 2018 – 2019\nSmall open kitchen.\nWeb Developer · Frames Studio 2016 – 2018\nBuilt sites while studying and stayed until mid-2018, when I moved to Koketerie full time.",
    );
    expect(web.guess).toMatchObject({ start: "2016", end: "2018-06" });
    expect(cook.guess).toMatchObject({ start: "2018-07", end: "2019" });
  });

  it("'6 months before the pandemic' and 'summer season' narrow a year", () => {
    const [stage, pm] = read(
      "Experience\nChef de Partie · Mare Nostrum 2026\nA busy summer season on the fish station.\nProject Manager · Webly 2019 – 2020\nRan web projects for 6 months before the pandemic.",
    );
    expect(stage.guess).toMatchObject({ start: "2026-06", end: "2026-09" });
    expect(pm.guess).toMatchObject({ start: "2019-09", end: "2020-03" });
  });

  it("a year in an awarded kitchen after running kitchens is probably a stage", () => {
    const [stage] = read(
      "Experience\nChef de Partie · Mare Nostrum 2026\nMICHELIN Guide\nFish station.\nHead Chef · Bistro Uno 2022 – 2025\nRan the kitchen.",
    );
    expect(stage.kind).toMatchObject({ value: "stagiu", candidates: ["job"] });
  });

  it("guesses nothing when months are written", () => {
    const [e] = read("Experience\nCook · Koketerie 03/2018 – 05/2019\nStayed until mid-2019.");
    expect(e.guess).toBeUndefined();
  });
});
