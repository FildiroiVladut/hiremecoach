import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { fold } from "@/lib/cv/rules/text";
import { loadEsco } from "@/lib/jobs/esco";
import { haveFor, matchJob, resolveProfile, type JobProfile } from "@/lib/jobs/jobMatch";
import { parseJob } from "@/lib/jobs/parse";
import JOBS from "@/lib/jobs/__fixtures__/jobs.json";
import MASTER from "@/lib/jobs/__fixtures__/master-chef-pm.json";
import PROFILE from "@/lib/jobs/__fixtures__/profile-chef-pm.json";
import { tailorCv, withIsco, type MasterProfile } from "./cv";
import { jobLang } from "./lang";
import { shorten, withVerb } from "./select";

const esco = loadEsco();
const resolved = resolveProfile(PROFILE as unknown as JobProfile, PACKS, esco);
const master = withIsco(MASTER as unknown as MasterProfile, PACKS, esco);
const now = new Date("2026-12-10");
const draft = (id: string) => {
  const j = JOBS.find((x) => x.id === id)!;
  const parsed = parseJob(j, PACKS, esco);
  const match = matchJob(resolved, { id, parsed, text: j.text }, PACKS);
  return { cv: tailorCv(master, resolved, { title: j.title, company: j.company, text: j.text, parsed }, match, { packs: PACKS, esco, now }), parsed };
};
const CHEF = /chef|cook|bucătar/i;

describe("T1: tailored CV", () => {
  it("chef job: chef experiences first, a fact in ≥ 2 bullets, HACCP in the skills", () => {
    const { cv } = draft("chef-ro-1");
    expect(cv.experiences.slice(0, 4).every((e) => CHEF.test(e.title))).toBe(true);
    expect(cv.experiences.flatMap((e) => e.bullets).filter((b) => b.hasFact).length).toBeGreaterThanOrEqual(2);
    expect(cv.skills.some((s) => /HACCP/.test(s))).toBe(true);
    expect(cv.certificates).toContain("HACCP");
    expect(cv.headline).toMatch(/^Bucătar-șef · /);
    expect(cv.summary).toMatch(/^Bucătar-șef cu \d+ ani în bucătării profesionale/);
  });
  it("IT job: no IT skill the profile lacks, no borrowed seniority", () => {
    const { cv, parsed } = draft("it-en-1");
    const lacking = parsed.reqs.filter((r) => !haveFor(r, resolved)).map((r) => fold(r.label));
    expect(cv.skills.filter((s) => lacking.includes(fold(s)))).toEqual([]);
    const own = new Set(master.skills.map((s) => fold(s.name)));
    const had = parsed.reqs.filter((r) => haveFor(r, resolved)).flatMap((r) => [fold(r.label), fold(r.term ?? "")]);
    cv.skills.forEach((s) => expect(own.has(fold(s)) || had.includes(fold(s))).toBe(true));
    expect(cv.headline).not.toMatch(/senior/i);
  });
  it("every bullet is the person's own words (the first word may be turned into a past-tense verb)", () => {
    const sources = master.experiences.map((e) => fold(`${e.description} ${e.result}`).replace(/\s+/g, " "));
    for (const id of ["chef-ro-1", "it-en-1", "sales-ro-1"]) {
      for (const b of draft(id).cv.experiences.flatMap((e) => e.bullets)) {
        const rest = fold(b.text.split(" ").slice(1).join(" "));
        expect(sources.some((s) => s.includes(rest))).toBe(true);
        expect(b.text.length).toBeLessThanOrEqual(160);
      }
    }
  });
  it("RO ad → ro, EN ad → en", () => {
    expect(draft("chef-ro-1").cv.lang).toBe("ro");
    expect(draft("it-en-1").cv.lang).toBe("en");
    expect(jobLang("Căutăm un bucătar pentru echipa noastră, cu experiență în bucătăria italiană")).toBe("ro");
  });
  it("a missing must-req shows coveredBy: null; a had one points at a bullet or the skills", () => {
    const it = draft("it-en-1").cv.coverage;
    expect(it.find((c) => c.label === "Kubernetes")?.coveredBy).toBeNull();
    expect(it.find((c) => c.label === "REST APIs")?.coveredBy).toBeNull();
    const chef = draft("chef-ro-1").cv.coverage;
    expect(chef.every((c) => c.coveredBy !== null)).toBe(true);
    expect(chef.filter((c) => /^e\d+:\d+$/.test(c.coveredBy!)).length).toBeGreaterThanOrEqual(4);
  });
  it("deterministic: same input, same draft", () => {
    expect(JSON.stringify(draft("chef-ro-1").cv)).toBe(JSON.stringify(draft("chef-ro-1").cv));
  });
  it("experience ordering, bullet counts and collapsing", () => {
    const { cv } = draft("chef-ro-1");
    expect(cv.experiences.every((e) => e.bullets.length <= 4)).toBe(true);
    expect(cv.experiences.filter((e) => e.bullets.length > 2).length).toBeLessThanOrEqual(3);
    expect(cv.education.map((e) => e.title)).toEqual(["Bachelor’s Degree"]);
    const old = tailorCv(
      { ...master, experiences: [...master.experiences, { id: "old", kind: "job", role: "Waiter", organization: "Café", startYear: 2008, endYear: 2010, description: "Served tables in a busy café every weekend.", result: "" }] },
      resolved,
      { title: "Bucătar-șef", company: "", text: JOBS[3].text, parsed: parseJob(JOBS[3], PACKS, esco) },
      matchJob(resolved, { id: "x", parsed: parseJob(JOBS[3], PACKS, esco) }, PACKS),
      { packs: PACKS, esco, now },
    );
    expect(old.experiences.at(-1)).toMatchObject({ title: "Waiter", collapsed: true, bullets: [] });
  });
  it("bullet rewording: an action verb in the past, cut at a clause, never before the fact", () => {
    expect(withVerb("leading a team of 8 cooks")).toEqual({ text: "Led a team of 8 cooks", verb: true });
    expect(withVerb("Managed suppliers")).toEqual({ text: "Managed suppliers", verb: true });
    expect(withVerb("coordonarea unei echipe de 8 bucătari").text).toBe("Am coordonat unei echipe de 8 bucătari");
    const long = "Ran a busy kitchen with a team of cooks, kept the menu fresh every season, trained new staff, cut waste by 20% through cross-utilisation of ingredients and tighter ordering";
    expect(shorten(long, long.indexOf("20"))).toContain("20%");
    expect(shorten(long, long.indexOf("20")).length).toBeLessThanOrEqual(160);
  });
  it("T3: alternatives carry what they prove; proposals only for musts no bullet covers", () => {
    for (const j of ["chef-ro-1", "sales-ro-1", "it-en-1"]) {
      const { cv } = draft(j);
      for (const b of cv.experiences.flatMap((e) => e.bullets)) expect(b.altReqIds?.length).toBe(b.alternatives.length);
      const byBullet = new Set(cv.coverage.filter((c) => c.coveredBy?.includes(":")).map((c) => c.reqId));
      for (const p of cv.proposals) {
        expect(byBullet.has(p.reqId)).toBe(false);
        expect(p.reqIds).toContain(p.reqId);
        expect(cv.experiences.some((e) => e.expId === p.expId)).toBe(true);
      }
    }
  });
});
