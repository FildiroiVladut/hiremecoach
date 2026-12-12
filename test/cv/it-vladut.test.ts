import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyse, draftOf, FIXTURES } from "./pipeline";
import { buildQueries } from "@/lib/jobs/queries";
import { PACKS } from "@/data/packs";
import { searchPlanOf, ownTitles } from "@/lib/jobs/searchPlan";
import { shownScore } from "@/lib/jobs/titleFit";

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
  it("reads the analyst half and names roles as people write them (G4)", async () => {
    const r = analyse(await draftOf([FILE], ["software"]));
    const roles = r.profile.directions.map((x) => x.role);
    expect(roles).toContain("Analist de afaceri IT");
    expect(roles).toContain("Manager de proiect IT");
    expect(roles.join(" ")).not.toMatch(/domeniul TIC/);
  });
  it("ranks the ads of his roles above engineering ads that share tech words", async () => {
    const r = analyse(await draftOf([FILE], ["software"]));
    const roles = r.results.roles.map((x) => ({ role: x.role, fit: x.fit, following: false, unexpected: x.unexpected }));
    const plan = searchPlanOf(r.quiz, roles, PACKS);
    const targets = [...plan.plans.A, ...plan.plans.B, ...[...plan.queries.A.ro, ...plan.queries.A.en, ...plan.queries.B.ro, ...plan.queries.B.en].map((q) => q.keywords), ...ownTitles(r.quiz.experiences).map((x) => x.role)];
    // The real board of 12.12: match scores as they were, titles as they came.
    const relevant = [["IT Project Manager", 33], ["Project Manager (Automotive)", 33], ["Senior Business Analyst", 14], ["Project Manager Officer", 13]] as const;
    const unrelated = [["Lead Embedded Software Engineer", 54], ["Senior Frontend Software Engineer (Angular) with German", 50], ["Full Stack Developer Senior- Backend Focus", 50], ["Senior Data Engineer (Snowflake & AWS)", 41]] as const;
    const s = ([t, m]: readonly [string, number]) => shownScore(m, t, targets).score;
    expect(Math.min(...relevant.map(s))).toBeGreaterThan(Math.max(...unrelated.map(s)));
    for (const x of relevant) expect(s(x), x[0]).toBeGreaterThanOrEqual(50);
  });
});
