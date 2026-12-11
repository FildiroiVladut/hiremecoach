import { yearsOfPeriods, yearsText } from "@/lib/cv/years";
import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { fold } from "@/lib/cv/rules/text";
import { loadEsco } from "@/lib/jobs/esco";
import { haveFor, matchJob, resolveProfile, type JobProfile } from "@/lib/jobs/jobMatch";
import { parseJob } from "@/lib/jobs/parse";
import JOBS from "@/lib/jobs/__fixtures__/jobs.json";
import MASTER from "@/lib/jobs/__fixtures__/master-chef-pm.json";
import PROFILE from "@/lib/jobs/__fixtures__/profile-chef-pm.json";
import { roleOf, tailorCv, withIsco, type MasterProfile } from "./cv";
import { jobLang } from "./lang";
import { shorten, withVerb } from "./select";
import { CvS } from "./input";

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
    expect(cv.summary).toMatch(/^Bucătar-șef cu \d+(?:,5)? ani în bucătării profesionale/);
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
    expect(it.find((c) => c.label === "API-uri REST")?.coveredBy).toBeNull();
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
    // A waiter is in a chef job's field (same pack): shown in full, and last, being the oldest (A6).
    expect(old.experiences.find((e) => e.title === "Waiter")).toMatchObject({ mode: "full", onField: true });
    expect(old.experiences.filter((e) => e.onField).at(-1)?.title).toBe("Waiter");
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
  describe("off-field jobs (rules 1–4)", () => {
    it("1. relevance order: the relevant experiences come first and are never folded", () => {
      const { cv } = draft("it-ro-1");
      const firstLine = cv.experiences.findIndex((e) => e.mode !== "full");
      expect(cv.experiences.slice(0, 2).map((e) => e.title).sort()).toEqual(["IT Project Manager", "Web Developer & Event Organiser"]);
      expect(cv.experiences.slice(firstLine).every((e) => e.mode === "line")).toBe(true);
      for (const e of cv.experiences.filter((x) => x.onField)) expect(e.mode).toBe("full");
    });
    it("2. off-field experiences: one line per field, at most one bullet each; on-field keep up to 4", () => {
      const { cv } = draft("it-ro-1");
      const off = cv.experiences.filter((e) => !e.onField);
      expect(off.length).toBeGreaterThan(5);
      expect(off.every((e) => e.mode === "line")).toBe(true);
      expect(cv.lineGroups.map((g) => g.label)).toEqual(["Bucătării profesionale · 9,5 ani"]);
      expect(off.filter((e) => e.lineBullet).length).toBeLessThanOrEqual(cv.lineGroups.length);
      expect(cv.experiences.filter((e) => e.onField).every((e) => e.bullets.length <= 4)).toBe(true);
    });
    it("3. headline: the job's occupation + top 2 matched skills, never an off-field latest title", () => {
      const it = draft("it-ro-1").cv;
      expect(it.headline).toBe("Programator · HTML · WordPress");
      const sales = draft("sales-ro-1").cv;
      expect(sales.headline.startsWith("Key Account Manager · ")).toBe(true);
      expect(sales.headline.split(" · ")).toHaveLength(3);
      for (const c of [it, sales]) expect(c.headline).not.toMatch(/Private Chef|Chef de Partie/);
      expect(it.headlines.length).toBeGreaterThanOrEqual(2);
      // The summary never calls kitchen years by the job's field.
      expect(sales.summary).not.toMatch(/ani în vânzări/);
    });
    it("4. skills: matched first, off-field last, at most 10, capitalised", () => {
      const { cv } = draft("it-ro-1");
      expect(cv.skills.slice(0, 2)).toEqual(["HTML", "WordPress"]);
      expect(cv.skills.length).toBeLessThanOrEqual(10);
      expect(cv.skills.every((k) => !/^\p{Ll}/u.test(k))).toBe(true);
      expect(cv.skillPool.length).toBeGreaterThan(0);
      expect(cv.skillPool.some((k) => cv.skills.includes(k))).toBe(false);
    });
    it("Working Student tags never become the role", () => {
      expect(roleOf("Working Student - Data Integration Analyst")).toBe("Data Integration Analyst");
      expect(roleOf("Intern: Marketing Assistant (m/w/d)")).toBe("Marketing Assistant");
    });
  });
});

describe("A6: order, collapse and the one-line field", () => {
  const DATA = {
    id: "data-en-1",
    title: "Data Analyst",
    company: "Northwind Analytics",
    location: "Bucharest, Romania",
    text: "We are looking for a Data Analyst to join our team.\n\nRequirements:\n- SQL and Excel for reporting\n- Python for data cleaning\n- Power BI or Tableau dashboards\n- Good communication with stakeholders\n- Project management experience is a plus\n\nWe offer a hybrid schedule and a friendly team.",
  };
  const year = (e: { period: string }) => Number(e.period.match(/(\d{4})(?!.*\d{4})/)?.[1] ?? 9999);
  it("in-field roles first, newest first (ongoing on top); never collapsed", () => {
    const { cv } = draft("chef-ro-1");
    const on = cv.experiences.filter((e) => e.onField);
    const off = cv.experiences.filter((e) => !e.onField);
    expect(cv.experiences.slice(0, on.length)).toEqual(on);
    expect(on.every((e) => e.mode === "full")).toBe(true);
    expect(on.map((e) => e.title)).toContain("Line Cook");
    const ends = on.map((e) => (/prezent|present/.test(e.period) ? 9999 : year(e)));
    expect(ends).toEqual([...ends].sort((a, b) => b - a));
    expect(off.every((e) => e.mode === "line")).toBe(true);
  });
  it("Data Analyst EN for a chef: kitchen roles fold into one line with the union of their years", () => {
    const parsed = parseJob(DATA, PACKS, esco);
    const match = matchJob(resolved, { id: DATA.id, parsed, text: DATA.text }, PACKS);
    const cv = tailorCv(master, resolved, { title: DATA.title, company: DATA.company, location: DATA.location, text: DATA.text, parsed }, match, { packs: PACKS, esco, now });
    expect(cv.lang).toBe("en");
    const kitchen = cv.experiences.filter((e) => e.group === "hospitality");
    expect(kitchen.length).toBeGreaterThan(3);
    expect(kitchen.every((e) => e.mode === "line")).toBe(true);
    const line = cv.lineGroups.find((g) => g.group === "hospitality")!;
    const union = yearsText(yearsOfPeriods(master.experiences.filter((e) => kitchen.some((k) => k.expId === e.id)), now), "en");
    expect(line.label).toBe(`Professional kitchens · ${union}`);
    expect(cv.headline.split(" · ")[0]).toMatch(/data analyst/i);
    // Skills: what the ad asks and the profile has come first.
    expect(cv.skills.slice(0, 2)).toEqual(["Communication", "Project management"]);
  });
});

describe("B1: roles grouped under a lead on /profil", () => {
  it("each grouped role follows its lead, with no bullets", () => {
    const j = JOBS.find((x) => x.id === "chef-ro-1")!;
    const parsed = parseJob(j, PACKS, esco);
    const match = matchJob(resolved, { id: "chef-ro-1", parsed, text: j.text }, PACKS);
    const base = tailorCv(master, resolved, { title: j.title, company: j.company, text: j.text, parsed }, match, { packs: PACKS, esco, now });
    const onField = base.experiences.filter((e) => e.onField);
    const [lead, a, , b] = [onField.at(-1)!, onField[0], onField[1], onField[2]];
    const grouped = tailorCv({ ...master, under: { [a.expId]: lead.expId, [b.expId]: lead.expId } }, resolved, { title: j.title, company: j.company, text: j.text, parsed }, match, { packs: PACKS, esco, now });
    const ids = grouped.experiences.map((e) => e.expId);
    expect(ids.slice(ids.indexOf(lead.expId), ids.indexOf(lead.expId) + 3)).toEqual([lead.expId, a.expId, b.expId]);
    for (const id of [a.expId, b.expId]) expect(grouped.experiences.find((e) => e.expId === id)!.bullets).toEqual([]);
    expect(grouped.experiences.length).toBe(base.experiences.length);
  });
});

describe("B9: a restaurant's awards stay the restaurant's", () => {
  it("listed by place, never as the person's own, never under 'Freelance'", () => {
    const { cv } = draft("chef-ro-1");
    expect(cv.recognitions).toEqual([]);
    const awarded = master.experiences.filter((e) => e.recognitions?.length && !/^freelance/i.test(e.organization));
    expect(awarded.length).toBeGreaterThan(0);
    expect(cv.kitchens!.length).toBeGreaterThan(0);
    expect(cv.kitchens!.every((k) => k.org && !/freelance/i.test(k.org) && k.awards.length)).toBe(true);
    for (const k of cv.kitchens!) expect(awarded.some((e) => e.organization.startsWith(k.org) && k.awards.every((a) => e.recognitions!.includes(a)))).toBe(true);
  });
});

describe("E6: what the page sends back is what the server accepts", () => {
  it("every drafted CV passes the save check, half years included", () => {
    const years = JOBS.map((j) => {
      const { cv } = draft(j.id);
      expect(() => CvS.parse(cv)).not.toThrow();
      return cv.years;
    });
    expect(years.some((y) => !Number.isInteger(y))).toBe(true);
  });
});
