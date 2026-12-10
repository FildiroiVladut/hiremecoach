import { describe, expect, it } from "vitest";
import { activityHits, suggestActivities, summaryFrom } from "./activities";

describe("'What you did' suggestions", () => {
  it("Analyst + CRM + solar: one phrase of each first", () => {
    const e = { role: "Analyst", organization: "Soare Energy", sector: "fotovoltaice", description: "operator CRM" };
    expect(suggestActivities(e).slice(0, 3)).toEqual(["CRM data entry & cleanup", "Sales reports & KPIs", "Solar offers & quotes"]);
    expect(suggestActivities(e)).toHaveLength(5);
    expect(activityHits(e)).toEqual(["crm", "analyst", "energy"]);
  });
  it("skips what is picked, speaks Romanian when asked", () => {
    expect(suggestActivities({ role: "Analist", organization: "" }, "ro", ["Rapoarte de vânzări și KPI"])[0]).toBe("Dashboard-uri în Excel");
  });
  it("a kitchen gets kitchen phrases; nothing matches, nothing suggested", () => {
    expect(suggestActivities({ role: "Head Chef", organization: "Barko" })).toContain("Menu development");
    expect(suggestActivities({ role: "Astronaut", organization: "" })).toEqual([]);
  });
  it("the summary from the picked chips", () => {
    expect(summaryFrom(["CRM data entry & cleanup", "Sales reports & KPIs", "Solar offers & quotes"])).toBe("CRM data entry & cleanup, sales reports & KPIs and solar offers & quotes.");
    expect(summaryFrom(["Dezvoltare meniuri", "Instruirea echipei"], "ro")).toBe("Dezvoltare meniuri și instruirea echipei.");
  });
});
