import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyse, draftOf, FIXTURES } from "./pipeline";
import { buildQueries } from "@/lib/jobs/queries";
import { PACKS } from "@/data/packs";

/** Vladimir's real CV (IT: analyst, PM, web): private, so it runs only where the file is (test/fixtures/cv/private). */
const FILE = join(FIXTURES, "private/it-vladut.pdf");

describe.runIf(existsSync(FILE))("CV IT (Kilowat · Nion · DOF)", () => {
  it("reads all three jobs, with their descriptions", async () => {
    const d = await draftOf([FILE], ["software"]);
    const jobs = d.experiences.filter((e) => e.kind === "job");
    expect(jobs.map((e) => e.organization)).toEqual(["Kilowat", "Nion", "DOF – Design of Frames"]);
    for (const e of jobs) expect(e.description.length).toBeGreaterThan(200);
  });
  it("gets IT directions, a title that fits and something to search", async () => {
    const r = analyse(await draftOf([FILE], ["software"]));
    expect(r.profile.directions.length).toBeGreaterThanOrEqual(3);
    expect(r.profile.directions.map((x) => x.role).join(" ")).toMatch(/proiect/i);
    expect(r.results.archetype).not.toMatch(/^Constructor/);
    expect(r.results.cvFixes.filter((f) => /lipsește din CV/.test(f.text))).toEqual([]);
    expect(r.results.honestPicture.lead).not.toMatch(/^Doi ani/);
    const roles = r.results.roles.map((x) => ({ role: x.role, fit: x.fit, following: false, unexpected: x.unexpected }));
    expect(buildQueries(roles, PACKS).length).toBeGreaterThan(0);
  });
  it("finds directions even when nothing is picked on the Dial", async () => {
    const r = analyse(await draftOf([FILE], []));
    expect(r.profile.directions.length).toBeGreaterThanOrEqual(3);
  });
});
