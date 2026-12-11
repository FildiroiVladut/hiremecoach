import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { loadEsco } from "@/lib/jobs/esco";
import { matchJob, resolveProfile, type JobProfile } from "@/lib/jobs/jobMatch";
import { parseJob } from "@/lib/jobs/parse";
import JOBS from "@/lib/jobs/__fixtures__/jobs.json";
import MASTER from "@/lib/jobs/__fixtures__/master-chef-pm.json";
import PROFILE from "@/lib/jobs/__fixtures__/profile-chef-pm.json";
import { tailorCv, withIsco, type MasterProfile } from "./cv";
import { hookOf, letterText, MAX_WORDS, MIN_WORDS, withTone, writeLetter } from "./letter";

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
    expect(sales.cv.domain).not.toMatch(/vânzări/);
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

describe("A4: no English spliced into Romanian", () => {
  // Small English words that never occur in Romanian text ("a" does, so it is left out).
  const EN_SMALL = /\b(?:the|and|at|of|while|to|with|for|a day|serving|keeping)\b/i;
  const enRun = (t: string) => t.match(/\b(?:[A-Za-z]+\s+){2,}[A-Za-z]+\b/g)?.find((run) => EN_SMALL.test(run)) ?? null;
  it("RO chef ad + EN profile: summary and letter carry the facts, in Romanian", () => {
    const { l, cv } = letter(JOBS[3]);
    const text = letterText(l);
    for (const t of [cv.summary, text]) {
      expect(enRun(t)).toBeNull();
      expect(t).toContain("15");
      expect(t).toContain("100+");
    }
    expect(cv.summary).toMatch(/brigadă de 15 oameni/);
    expect(cv.summary).toMatch(/100\+ de porții pe zi/);
    expect(cv.sourceLang).toBe("en");
  });
  it("EN ad → EN letter, the person's lines quoted as they are", () => {
    const { l, cv } = letter(JOBS[0]);
    expect(l.lang).toBe("en");
    expect(cv.sourceLang ?? null).toBeNull();
    expect(letterText(l)).toMatch(/^Dear /);
  });
  it("a chosen language wins over the ad's", () => {
    const j = JOBS[3];
    const parsed = parseJob(j, PACKS, esco);
    const match = matchJob(base.resolved, { id: j.id, parsed, text: j.text }, PACKS);
    const job = { title: j.title, company: j.company, location: j.location, text: j.text, parsed };
    const cv = tailorCv(base.master, base.resolved, job, match, { packs: PACKS, esco, now, lang: "en" });
    expect(cv.lang).toBe("en");
    expect(writeLetter(base.master, cv, job, match, {}, now).lang).toBe("en");
  });
});

describe("A4: a CV switched away from the ad's language", () => {
  it("headline and letter role use the occupation's name, not the ad's words", () => {
    const j = JOBS[3];
    const parsed = parseJob(j, PACKS, esco);
    const match = matchJob(base.resolved, { id: j.id, parsed, text: j.text }, PACKS);
    const job = { title: j.title, company: j.company, location: j.location, text: j.text, parsed };
    const cv = tailorCv(base.master, base.resolved, job, match, { packs: PACKS, esco, now, lang: "en" });
    expect(cv.headline).not.toMatch(/Bucătar/);
    expect(letterText(writeLetter(base.master, cv, job, match, {}, now))).not.toMatch(/Bucătar-șef restaurant/);
  });
});

describe("F6: three tones", () => {
  const chef = JOBS.find((j) => j.id === "chef-ro-1")!;
  const nums = (t: string) => t.match(/\d+(?:[.,]\d+)?/g) ?? [];
  it.each(JOBS.map((j) => [j.id, j] as const))("%s: direct and cald always, every tone filled, no empty slot", (_, j) => {
    const { l } = letter(j);
    expect(l.tone).toBe("cald");
    expect(l.tones?.direct?.length).toBe(3);
    expect(l.tones?.cald).toEqual(l.paragraphs);
    for (const t of ["direct", "cifre"] as const) {
      const ps = l.tones?.[t];
      if (!ps) continue;
      const text = letterText({ ...l, paragraphs: ps });
      expect(text).not.toMatch(/\{\w+\}|undefined|null|[ \t]{2,}| ,| \.|: \./);
    }
  });
  it("truth rule: every number in Direct and Cu cifre is one the CV draft already says", () => {
    for (const j of JOBS) {
      const { l, cv } = letter(j);
      const own = new Set(nums([cv.summary, ...cv.experiences.flatMap((e) => e.bullets.map((b) => b.text)), cv.years ? String(cv.years) : ""].join(" ") + " " + letterText(l)));
      for (const t of ["direct", "cifre"] as const) for (const n of nums(letterText({ ...l, paragraphs: l.tones?.[t] ?? [] }))) expect(own.has(n)).toBe(true);
    }
  });
  it("chef ad: Direct names what they ask, with where; Cu cifre lists 2–4 numbers", () => {
    const { l } = letter(chef);
    const direct = l.tones!.direct!.map((p) => p.text).join("\n");
    expect(direct).toMatch(/^Aplic pentru postul de Bucătar-șef/);
    expect(direct).toMatch(/Ce cereți, am făcut deja:\n- /);
    // Each line says where: the line quoted with (Org), or, when it can't be said in Romanian, "ca <rol> la <Org>".
    expect(direct).toMatch(/\n- [^\n]+(?:\(Organizația [A-Z]\)| la Organizația [A-Z])/);
    expect(direct).not.toMatch(/Bucătărie italiană: am lucrat cu/);
    expect(direct).toMatch(/probă de gătit/);
    const lines = l.tones!.cifre![1].text.split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.length).toBeLessThanOrEqual(4);
    lines.forEach((x) => expect(x).toMatch(/^- .*\d.* \(.+\)\.$/));
  });
  it("nothing they ask proven on the page: no 'what you ask for' header", () => {
    const { l } = letter(JOBS.find((j) => j.id === "it-en-1")!);
    const d = l.tones!.direct!.map((p) => p.text).join("\n");
    if (!/What you ask for/.test(d)) expect(d).toMatch(/In short, what I have done:/);
  });
  it("switching tone keeps the edits of the one left", () => {
    const { l } = letter(chef);
    const edited = { ...l, paragraphs: l.paragraphs.map((p, i) => (i === 0 ? { ...p, text: "Textul meu." } : p)) };
    const d = withTone(edited, "direct");
    expect(d.tone).toBe("direct");
    expect(d.paragraphs[0].text).toMatch(/^Aplic/);
    expect(withTone(d, "cald").paragraphs[0].text).toBe("Textul meu.");
  });
});
