import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { loadEsco } from "@/lib/jobs/esco";
import { matchJob, resolveProfile, type JobProfile } from "@/lib/jobs/jobMatch";
import { parseJob } from "@/lib/jobs/parse";
import JOBS from "@/lib/jobs/__fixtures__/jobs.json";
import MASTER from "@/lib/jobs/__fixtures__/master-chef-pm.json";
import PROFILE from "@/lib/jobs/__fixtures__/profile-chef-pm.json";
import { tailorCv, withIsco, type MasterProfile } from "./cv";
import { hookOf, letterText, MAX_WORDS, MIN_WORDS, writeLetter } from "./letter";

const esco = loadEsco();
const now = new Date("2026-12-10");
const base = { master: withIsco(MASTER as unknown as MasterProfile, PACKS, esco), resolved: resolveProfile(PROFILE as unknown as JobProfile, PACKS, esco) };
function letter(j: { id: string; title: string; company: string; location?: string; text: string }, who = base, opts = {}) {
  const parsed = parseJob(j, PACKS, esco);
  const match = matchJob(who.resolved, { id: j.id, parsed, text: j.text }, PACKS);
  const job = { title: j.title, company: j.company, location: j.location, text: j.text, parsed };
  const cv = tailorCv(who.master, who.resolved, job, match, { packs: PACKS, esco, now });
  return { l: writeLetter(who.master, cv, job, match, opts, now), cv, match };
}

describe("T2: cover letter", () => {
  it.each(JOBS.map((j) => [j.id, j] as const))("%s: 120–220 words, no empty slot", (_, j) => {
    const { l } = letter(j);
    expect(l.words).toBeGreaterThanOrEqual(MIN_WORDS);
    expect(l.words).toBeLessThanOrEqual(MAX_WORDS);
    const text = letterText(l);
    expect(text).not.toMatch(/\{\w+\}|undefined|null|[ \t]{2,}| ,| \.|: \./);
    expect(text).not.toMatch(/la pe cont|at as a/);
  });
  it("RO letters use the formal form; the role comes from the ad, the years from the person's own field", () => {
    const chef = letterText(letter(JOBS[3]).l);
    expect(chef).toMatch(/Vă |Dumneavoastră/);
    expect(chef).not.toMatch(/\btu\b|\bte\b/);
    const sales = letter(JOBS[4]);
    expect(letterText(sales.l)).toContain("Key Account Manager HoReCa");
    // Kitchen years are never called sales years.
    expect(letterText(sales.l)).not.toMatch(/ani de experiență în vânzări/);
    expect(sales.cv.domain).toBe("bucătării profesionale");
  });
  it("the gap line appears only when an adjacent skill exists", () => {
    expect(letter(JOBS[3]).l.paragraphs.some((p) => p.id === "gap")).toBe(false);
    const dev = {
      master: withIsco({ ...base.master, experiences: [{ id: "d1", kind: "job", role: "Frontend Developer", organization: "Studio", startYear: 2021, endYear: null, description: "Built dashboards in Vue.js and TypeScript for 40 clients. Led the move to a design system.", result: "" }] }, PACKS, esco),
      resolved: resolveProfile({ ...(PROFILE as unknown as JobProfile), skills: [{ name: "Vue.js", level: 7 }, { name: "TypeScript", level: 7 }] }, PACKS, esco),
    };
    const ad = { id: "fe", title: "Frontend Developer", company: "Acme", location: "București", text: "Requirements\n- React (required)\n- TypeScript\n- 2+ years of experience" };
    const { l, match } = letter(ad, dev);
    expect(match.missing.find((m) => m.label === "React")?.maybe).toBe("Vue.js");
    const gap = l.paragraphs.find((p) => p.id === "gap");
    expect(gap?.text).toMatch(/React/);
    expect(gap?.text).toMatch(/Vue\.js/);
    expect(gap?.text).toMatch(/\d+ years|one year/);
  });
  it("never the same opener twice in a row", () => {
    const first = letter(JOBS[3]).l.paragraphs[0];
    const next = letter(JOBS[3], base, { lastOpener: first.variant }).l.paragraphs[0];
    expect(next.variant).not.toBe(first.variant);
    expect(next.alternatives).toHaveLength(2);
  });
  it("hook: a detail about them, cut before the hiring line; none when there's nothing specific", () => {
    expect(hookOf("Restaurant italian din centrul Bucureștiului, 80 de locuri, angajează bucătar-șef.")).toBe("Restaurant italian din centrul Bucureștiului, 80 de locuri");
    expect(hookOf("About us\nNorthwind Labs builds payment software for European banks.")).toBe("Northwind Labs builds payment software for European banks");
    expect(hookOf("Angajăm șofer.\nCerințe: permis.")).toBe("");
  });
});
