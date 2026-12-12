import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyse, draftOf, FIXTURES } from "./pipeline";
import { STEPS, stepError, toAnswers, type Draft } from "@/app/quiz/draft";
import { QuizAnswersSchema } from "@/lib/quiz/schema";
import { repeatedError } from "@/lib/quiz/repeated";
import { PACKS } from "@/data/packs";
import { packsWithEsco } from "@/lib/esco/pack";
import { searchPlanOf, targetsOf } from "@/lib/jobs/searchPlan";
import { shownScore } from "@/lib/jobs/titleFit";
import type { DomainId } from "@/lib/quiz/domains";

/**
 * CV → quiz → /profil → /jobs, for every CV we have, without the AI.
 * The promise: whatever the CV, nothing blocks and nothing comes out empty.
 * A step may ask the person to confirm; it may never stop them.
 */
const PUBLIC = readdirSync(FIXTURES).filter((f) => /\.(pdf|docx|txt)$/.test(f));
const PRIVATE = join(FIXTURES, "private/it-vladut.pdf");
const ALL = [...PUBLIC, ...(existsSync(PRIVATE) ? [PRIVATE] : [])];

/** What a person does on the Dial: the field they worked longest in (the card the CV proposes). */
function mainField(d: Draft): DomainId[] {
  const years = new Map<string, number>();
  for (const e of d.experiences) {
    if (!e.occupation || e.kind === "curs") continue;
    const y = (e.ongoing ? 2026 : Number(e.endYear) || 2026) - (Number(e.startYear) || 2026) + 1;
    years.set(e.occupation.field, (years.get(e.occupation.field) ?? 0) + y);
  }
  const top = [...years].sort((a, b) => b[1] - a[1])[0]?.[0];
  return top ? [top as DomainId] : [];
}

/** The answers a person gives on "Despre tine": one place. The CV can't know it. */
const withPlace = (d: Draft): Draft => ({ ...d, about: { ...d.about, locations: [{ name: "București", countryCode: "RO", lat: 44.43, lng: 26.1, type: "city" }] } });

async function flow(file: string, pick: "main" | "none" = "main") {
  const parsed = await draftOf([file]);
  const d = withPlace({ ...parsed, domains: pick === "main" ? mainField(parsed) : [] });
  const r = analyse(d);
  const roles = r.results.roles.map((x) => ({ role: x.role, fit: x.fit, following: false, unexpected: x.unexpected }));
  const packs = packsWithEsco(PACKS, r.quiz.domains, r.quiz.experiences.flatMap((e) => (e.occupation ? [e.occupation.id] : [])));
  const plan = searchPlanOf(r.quiz, roles, packs);
  return { d, r, plan };
}

const HORECA = /bucăt|bucatar|\bchef\b|horeca|restaurant|food cost|gătit/i;
const KITCHEN_CVS = /chef|two-careers|pilot|mecanic|ro-|europass|linkedin|en-data/;

describe("CV → jobs: nothing blocks, nothing is empty", () => {
  for (const f of ALL) {
    const name = f.replace(/.*\//, "");
    it(`${name}`, async () => {
      const { d, r, plan } = await flow(f);
      // The CV is read: at least one experience with a role and a start year.
      expect(d.experiences.length, "experiences").toBeGreaterThan(0);
      // Every quiz step lets the person through with what the CV gave (the Dial pick and a place are theirs).
      for (const s of STEPS) expect(stepError(s.key, d), `step ${s.key}`).toBeNull();
      expect(repeatedError(toAnswers(d).experiences), "repeated jobs").toBeNull();
      // The server takes the answers as they are.
      const ok = QuizAnswersSchema.safeParse(toAnswers(d));
      expect(ok.success ? "" : JSON.stringify(ok.error.issues.slice(0, 3)), "server schema").toBe("");
      // /profil has something to show.
      expect(r.results.lanes.length, "lanes").toBeGreaterThan(0);
      expect(r.profile.directions.length, `directions ${r.profile.directions.map((x) => x.role)}`).toBeGreaterThanOrEqual(3);
      expect(r.profile.skills.length, "skills").toBeGreaterThan(0);
      // /jobs asks for something, in both languages.
      expect(plan.queries.A.ro.length, "queries ro").toBeGreaterThan(0);
      expect(plan.queries.A.en.length, "queries en").toBeGreaterThan(0);
      expect(plan.plans.A.length, "plan A").toBeGreaterThan(0);
      // Roles as people write them, not ESCO's "… în domeniul TIC".
      expect(r.profile.directions.map((x) => x.role).join(" ")).not.toMatch(/domeniul TIC/);
      // No kitchen in a CV without one.
      if (!KITCHEN_CVS.test(name)) expect(JSON.stringify(r.profile.directions)).not.toMatch(HORECA);
    });
  }

  for (const f of ALL) {
    const name = f.replace(/.*\//, "");
    it(`${name}: still directions and a search with nothing picked on the Dial`, async () => {
      const { r, plan } = await flow(f, "none");
      expect(r.profile.directions.length).toBeGreaterThan(0);
      expect(plan.queries.A.ro.length).toBeGreaterThan(0);
    });
  }
});

describe("CV → jobs: summary (for a human)", () => {
  it.skipIf(!process.env.FLOW_DUMP)("dump", async () => {
    for (const f of ALL) {
      const { d, r, plan } = await flow(f);
      console.log(
        `\n## ${f.replace(/.*\//, "")} [${d.domains}]\n roles: ${d.experiences.map((e) => `${e.kind}:${e.role}@${e.organization}`).join(" | ")}\n dirs: ${r.profile.directions.map((x) => `${x.role}(${x.fit})`).join(", ")}\n plan A: ${plan.plans.A} \n q: ${plan.queries.A.ro.map((q) => q.keywords).join(" / ")}`,
      );
    }
  });
});

describe("CV → jobs: odd CVs still reach a search", () => {
  const odd = async (text: string) => {
    const { parseDocument, toCvImport } = await import("@/lib/cv/rules");
    const { readText } = await import("@/lib/cv/rules/reader");
    const { addCv } = await import("@/app/quiz/master");
    const { emptyDraft } = await import("@/app/quiz/draft");
    const { understood, NOW } = await import("./pipeline");
    const cv = toCvImport(parseDocument(await readText(text), {}, NOW), NOW);
    const d = withPlace({ ...understood(addCv(emptyDraft(), cv, { label: "odd", now: NOW }).draft), domains: ["operations"] as DomainId[] });
    const r = analyse(d);
    const roles = r.results.roles.map((x) => ({ role: x.role, fit: x.fit, following: false, unexpected: x.unexpected }));
    return { d, r, plan: searchPlanOf(r.quiz, roles, PACKS) };
  };

  it("a title no catalogue knows", async () => {
    const { d, r, plan } = await odd("Ana Pop\nEXPERIENȚĂ\nWizard of Light Moods\nGlimmer SRL, Cluj\n2019 – 2024\nAm făcut lucruri frumoase pentru clienți.\n");
    for (const s of STEPS) expect(stepError(s.key, d), s.key).toBeNull();
    expect(r.results.lanes.length).toBeGreaterThan(0);
    expect(plan.queries.A.ro.length).toBeGreaterThan(0);
  });

  it("no directions at all: /jobs searches the person's own titles", () => {
    const quiz = { domains: [] as DomainId[], goals: { targetRoles: [] } as never, experiences: [{ kind: "job", role: "Wizard of Light", startYear: 2019, endYear: null }] as never, cv: {} };
    expect(searchPlanOf(quiz, [], PACKS).queries.A.ro.length).toBeGreaterThan(0);
    const bare = { ...quiz, experiences: [] as never, domains: ["operations"] as DomainId[] };
    expect(searchPlanOf(bare, [], PACKS).plans.A.length).toBeGreaterThan(0);
  });
});

/**
 * Preview retest of 12.12 with the lawyer's CV, "Software" still on the Dial from an earlier quiz:
 * the exact titles and match scores the board showed.
 */
describe("CV → jobs: the lawyer's board", () => {
  const board = async () => {
    const parsed = await draftOf(["avocat-ilinca.pdf"]);
    const r = analyse(withPlace({ ...parsed, domains: ["software", "legal"] as DomainId[] }));
    const roles = r.results.roles.map((x) => ({ role: x.role, fit: x.fit, following: false, unexpected: x.unexpected }));
    const packs = packsWithEsco(PACKS, r.quiz.domains, r.quiz.experiences.flatMap((e) => (e.occupation ? [e.occupation.id] : [])));
    const plan = searchPlanOf(r.quiz, roles, packs);
    return { r, plan, targets: targetsOf(plan, r.quiz.experiences) };
  };

  it("searches as a lawyer: avocat, consilier juridic, lawyer; never a judge", async () => {
    const { r, plan } = await board();
    const all = (["A", "B"] as const).flatMap((t) => [...plan.queries[t].ro, ...plan.queries[t].en]).map((q) => q.keywords.toLowerCase());
    expect(all).toContain("avocat");
    expect(all).toContain("consilier juridic");
    expect(all).toContain("lawyer");
    expect(all.join(" | ")).not.toMatch(/judec|judge|procuror|prosecutor/);
    expect(r.profile.directions.map((d) => d.role).join(" | ")).not.toMatch(/Judecător|Procuror/);
  });

  it("ranks Consilier juridic first, students and unrelated roles in the drawer", async () => {
    const { targets } = await board();
    const s = (t: string, m: number) => shownScore(m, t, targets, { experienced: true }).score;
    expect(s("Consilier Juridic Litigii (2 ani)", 37)).toBeGreaterThanOrEqual(65);
    for (const [t, m] of [["Working Student - Paralegal", 92], ["Key Account Manager (Bucharest) - Tires", 63], ["Sales Manager, Enterprise CEE", 60], ["People Associate", 57], ["Senior Data Engineer (Snowflake & AWS)", 17]] as const) {
      expect(s(t, m), t).toBeLessThan(50);
      expect(s(t, m), t).toBeLessThan(s("Consilier Juridic Litigii (2 ani)", 37));
    }
  });
});

describe("CV → Dial: a new CV in another field proposes replacing the old slices", () => {
  it("lawyer's CV under a Dial still on Software", async () => {
    const { fieldProposals, replaceOnWheel, staleDomains } = await import("@/app/quiz/wheel");
    const d = { ...(await draftOf(["avocat-ilinca.pdf"])), domains: ["software"] as DomainId[] };
    expect(fieldProposals(d, NOW_).map((p) => p.field)).toContain("legal");
    expect(staleDomains(d)).toEqual(["software"]);
    expect(replaceOnWheel(d, "legal").domains).toEqual(["legal"]);
  });
  it("the IT CV under Software: nothing stale, nothing to propose for software", async () => {
    const { fieldProposals, staleDomains } = await import("@/app/quiz/wheel");
    const d = { ...(await draftOf(["cv-test-mecanic-sorin-tanase.pdf"])), domains: ["engineering"] as DomainId[] };
    expect(staleDomains(d)).toEqual([]);
    expect(fieldProposals(d, NOW_).map((p) => p.field)).not.toContain("engineering");
  });
});
const NOW_ = new Date(2026, 11, 10);
