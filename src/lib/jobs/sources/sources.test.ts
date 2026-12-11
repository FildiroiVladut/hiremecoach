import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { mapAdzuna, mapArbeitnow } from "./abroad";
import { ATS_MAPPERS } from "./ats";
import { careerjet, mapCareerjet } from "./careerjet";
import { toText } from "./html";
import { drawJobs, JOOBLE_DAILY_MAX, memoryCache, SOURCES, usageDay, type Query } from "./index";
import { joobleHost, mapJooble } from "./jooble";
import { fetchPage, fromText, isPrivateAddress, readPage } from "./paste";
import { mapHimalayas, mapJobicy, mapRemotive } from "./remote";
import { DEFAULT_SCOPE, inRomania, type Ctx, type Source, type SourcedJob } from "./types";

const fx = (name: string) => readFileSync(path.join(__dirname, "__fixtures__", name), "utf8");
const json = (name: string) => JSON.parse(fx(`${name}.json`));
const shape = (j: SourcedJob) => {
  expect(j.title).toBeTruthy();
  expect(j.url).toMatch(/^https:\/\//);
  expect(j.externalId).toBeTruthy();
  expect(typeof j.text).toBe("string");
  expect(j.text).not.toMatch(/<\/?[a-z][^>]*>|&lt;|&amp;/i);
};

describe("J4: each adapter maps a recorded response to RawJob", () => {
  it.each([
    ["jooble", () => mapJooble(json("jooble"))],
    ["careerjet", () => mapCareerjet(json("careerjet"))],
    ["himalayas", () => mapHimalayas(json("himalayas"))],
    ["jobicy", () => mapJobicy(json("jobicy"))],
    ["adzuna", () => mapAdzuna(json("adzuna"))],
    ["arbeitnow", () => mapArbeitnow(json("arbeitnow"))],
    ["greenhouse", () => ATS_MAPPERS.greenhouse.map(json("greenhouse"), "elastic")],
    ["lever", () => ATS_MAPPERS.lever.map(json("lever"), "palantir")],
    ["ashby", () => ATS_MAPPERS.ashby.map(json("ashby"), "n8n")],
    ["smartrecruiters", () => ATS_MAPPERS.smartrecruiters.map(json("smartrecruiters"), "Endava")],
    ["recruitee", () => ATS_MAPPERS.recruitee.map(json("recruitee"), "example")],
  ])("%s", (_, map) => {
    const jobs = map();
    expect(jobs.length).toBeGreaterThan(0);
    jobs.forEach(shape);
  });
  it("details: Jooble salary, SmartRecruiters city, Greenhouse escaped HTML, Remotive keeps only jobs open to Romania", () => {
    expect(mapJooble(json("jooble"))[0]).toMatchObject({ title: "Bucătar-șef", company: "Trattoria (anonim)", location: "București", salaryText: "9000 - 11000 RON" });
    expect(ATS_MAPPERS.smartrecruiters.map(json("smartrecruiters"), "Endava")[0]).toMatchObject({ company: "Endava", location: "Cluj-Napoca, RO" });
    expect(ATS_MAPPERS.greenhouse.map(json("greenhouse"), "elastic")[0].text.length).toBeGreaterThan(100);
    const all = json("remotive").jobs.length;
    const kept = mapRemotive(json("remotive"));
    expect(kept.length).toBeLessThanOrEqual(all);
    kept.forEach((j) => expect(j.location).toMatch(/worldwide|anywhere|europe|emea|romania|\beu\b/i));
  });
  it("company boards keep Romania only", () => {
    expect(ATS_MAPPERS.recruitee.map(json("recruitee"), "x").filter((j) => inRomania(j.location ?? "")).map((j) => j.title)).toEqual(["Java Developer"]);
    expect(inRomania("Bucharest, Romania")).toBe(true);
    expect(inRomania("Berlin, DE")).toBe(false);
  });
  it("HTML to text: escaped markup, lists, entities", () => {
    expect(toText("&lt;p&gt;Hi &amp;amp; bye&lt;/p&gt;&lt;ul&gt;&lt;li&gt;one&lt;/li&gt;&lt;/ul&gt;")).toBe("Hi & bye\n- one");
    expect(toText("<p>Zone &#038; Co&nbsp;rocks</p>")).toBe("Zone & Co rocks");
  });
});

const ctxWith = (pages: Record<string, { status?: number; body?: string; type?: string; location?: string }>): Ctx => ({
  env: {},
  fetch: (async (input: string | URL) => {
    const p = pages[String(input)];
    if (!p) throw new Error(`unexpected fetch ${input}`);
    return new Response(p.body ?? "", { status: p.status ?? 200, headers: { "content-type": p.type ?? "text/html", ...(p.location ? { location: p.location } : {}) } });
  }) as typeof fetch,
});
const publicDns = async () => ["93.184.216.34"];

describe("J4: paste", () => {
  it("a page with JobPosting JSON-LD gives title, company, place, salary and text", () => {
    const job = readPage(fx("posting.html"), "https://www.ejobs.ro/user/locuri-de-munca/bucatar-sef/1")!;
    expect(job).toMatchObject({ title: "Bucătar-șef", company: "Trattoria (anonim)", location: "București, RO", salaryText: "9000 - 11000 RON month", source: "paste" });
    expect(job.text).toContain("Certificat HACCP");
  });
  it("fetchPage: ok for a public page; a blocked or empty page asks for the text", async () => {
    const url = "https://jobs.example.com/1";
    expect(await fetchPage(url, ctxWith({ [url]: { body: fx("posting.html") } }), publicDns)).toMatchObject({ state: "ok", job: { title: "Bucătar-șef" } });
    expect(await fetchPage(url, ctxWith({ [url]: { status: 403, body: "Forbidden" } }), publicDns)).toEqual({ state: "blocked", reason: expect.stringMatching(/Paste the text/) });
    expect(await fetchPage(url, ctxWith({ [url]: { body: "<html><body>Please enable JavaScript</body></html>" } }), publicDns)).toMatchObject({ state: "blocked" });
    expect(await fetchPage("not a url", ctxWith({}), publicDns)).toMatchObject({ state: "blocked" });
  });
  it("never fetches a private address, also after a redirect", async () => {
    const fetch = vi.fn();
    expect(await fetchPage("http://127.0.0.1:3000/admin", { env: {}, fetch }, async (h) => [h])).toMatchObject({ state: "blocked" });
    expect(await fetchPage("http://internal.example/", { env: {}, fetch }, async () => ["10.0.0.5"])).toMatchObject({ state: "blocked" });
    expect(fetch).not.toHaveBeenCalled();
    const url = "https://short.example/x";
    const redirected = ctxWith({ [url]: { status: 302, location: "http://169.254.169.254/latest/meta-data" } });
    expect(await fetchPage(url, redirected, async (h) => (h === "short.example" ? ["93.184.216.34"] : [h]))).toMatchObject({ state: "blocked" });
    expect(["127.0.0.1", "10.1.2.3", "192.168.0.1", "172.20.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"].every(isPrivateAddress)).toBe(true);
    expect(isPrivateAddress("93.184.216.34")).toBe(false);
  });
  it("pasted text: the first line is the title; the same text is the same job", () => {
    const a = fromText("Ospătar\nRestaurant în Brașov, program 8h.");
    expect(a).toMatchObject({ title: "Ospătar", text: "Restaurant în Brașov, program 8h.", source: "paste" });
    expect(fromText("Ospătar\nRestaurant în Brașov, program 8h.").externalId).toBe(a.externalId);
  });
  it("pasted text with no title line: the role it names, and the whole text stays the ad", () => {
    const ro = fromText("Restaurant din Cluj. Căutăm un bucătar cu experiență pentru tura de seară, program 8h, salariu 5000 RON.");
    expect(ro.title).toBe("Bucătar");
    expect(ro.text).toMatch(/^Restaurant din Cluj/);
    expect(fromText("We're a small SaaS team. We are looking for a Data Analyst to own our reporting and dashboards.").title).toBe("Data Analyst");
    expect(fromText("Despre noi: o firmă mică.\nPost: Ospătar\nProgram în ture.").title).toBe("Ospătar");
  });
  it("pasted text with no role cue: a short title from its first words, never the whole paragraph", () => {
    const t = fromText("Oferim un loc de muncă stabil într-o echipă tânără, cu program flexibil și bonusuri lunare în funcție de rezultate.").title;
    expect(t.length).toBeLessThanOrEqual(61);
    expect(t.endsWith("…")).toBe(true);
  });
});

const fake = (id: string, scope: Source["scope"], extra: Partial<Source> = {}) => {
  const run = vi.fn(async (): Promise<SourcedJob[]> => [{ source: id, externalId: `${id}-1`, url: "https://x.example", title: "T", company: "C", text: "" }]);
  return { id, name: id, scope, minIntervalMin: 360, attribution: id, run, ...extra } as Source & { run: typeof run };
};
const q: Query = { keywords: "chef", scope: DEFAULT_SCOPE, atsBoards: [] };

describe("J4: drawing jobs", () => {
  it("a second fetch within minIntervalMin makes no network call", async () => {
    const s = fake("jobicy", "ro", { minIntervalMin: 60 });
    const cache = memoryCache();
    const t0 = new Date("2026-12-10T10:00:00Z");
    await drawJobs(q, { cache, ctx: { env: {}, fetch }, sources: [s], now: t0 });
    const again = await drawJobs(q, { cache, ctx: { env: {}, fetch }, sources: [s], now: new Date(t0.getTime() + 59 * 60_000) });
    expect(s.run).toHaveBeenCalledTimes(1);
    expect(again).toMatchObject({ cached: ["jobicy"], jobs: [{ externalId: "jobicy-1" }] });
    await drawJobs(q, { cache, ctx: { env: {}, fetch }, sources: [s], now: new Date(t0.getTime() + 61 * 60_000) });
    expect(s.run).toHaveBeenCalledTimes(2);
  });
  it("Careerjet: key as basic auth, the user's IP and browser, the site as referer; a refusal keeps its reason", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const ok = vi.fn(async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string> });
      return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
    });
    await careerjet.run({ ...q, keywords: "bucătar", userIp: "86.1.2.3", userAgent: "Phone" }, { env: { CAREERJET_KEY: "k", VERCEL_PROJECT_PRODUCTION_URL: "hmc.example" }, fetch: ok as unknown as typeof fetch });
    const u = new URL(seen[0].url);
    expect([u.searchParams.get("user_ip"), u.searchParams.get("user_agent"), u.searchParams.get("locale_code")]).toEqual(["86.1.2.3", "Phone", "ro_RO"]);
    expect(seen[0].headers.authorization).toBe(`Basic ${Buffer.from("k:").toString("base64")}`);
    expect(seen[0].headers.referer).toBe("https://hmc.example/");
    const refused = vi.fn(async () => new Response("Invalid API key", { status: 403 }));
    await expect(careerjet.run({ ...q, keywords: "x" }, { env: { CAREERJET_KEY: "k" }, fetch: refused as unknown as typeof fetch })).rejects.toThrow("answered 403: Invalid API key");
  });
  it("a missing key skips Jooble, Careerjet and Adzuna without errors", async () => {
    const spy = vi.fn();
    const r = await drawJobs({ ...q, scope: { ro: true, remote: false, abroad: true, countries: ["gb"] } }, { cache: memoryCache(), ctx: { env: {}, fetch: spy as unknown as typeof fetch }, sources: SOURCES.filter((s) => ["jooble", "careerjet", "adzuna"].includes(s.id)) });
    expect(r.errors).toEqual([]);
    expect(r.skipped.map((s) => s.source).sort()).toEqual(["adzuna", "careerjet", "jooble"]);
    expect(r.skipped.every((s) => s.reason === "no key")).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });
  it("with only Romania on, no remote or abroad adapter is called", async () => {
    const [ro, remote, abroad] = [fake("ro-src", "ro"), fake("remote-src", "remote"), fake("abroad-src", "abroad")];
    await drawJobs(q, { cache: memoryCache(), ctx: { env: {}, fetch }, sources: [ro, remote, abroad] });
    expect(ro.run).toHaveBeenCalledOnce();
    expect(remote.run).not.toHaveBeenCalled();
    expect(abroad.run).not.toHaveBeenCalled();
    // The real registry: every remote and abroad source sits out.
    const r = await drawJobs({ ...q, atsBoards: [] }, { cache: memoryCache(), ctx: { env: {}, fetch: vi.fn() as unknown as typeof fetch } });
    expect(r.skipped.filter((s) => s.reason === "scope").map((s) => s.source).sort()).toEqual(["abroad", "remote"].flatMap((sc) => SOURCES.filter((s) => s.scope === sc).map((s) => s.id)).sort());
  });
  it(`the Jooble daily counter stops at ${JOOBLE_DAILY_MAX}`, async () => {
    const s = fake("jooble", "ro");
    const cache = memoryCache();
    const day = new Date("2026-12-10T08:00:00Z");
    for (let i = 0; i < JOOBLE_DAILY_MAX - 1; i++) await cache.logCall("jooble", usageDay(day), null, day);
    const now = new Date("2026-12-10T12:00:00Z");
    expect((await drawJobs(q, { cache, ctx: { env: {}, fetch }, sources: [s], now })).skipped).toEqual([]);
    expect(s.run).toHaveBeenCalledTimes(1);
    const r = await drawJobs({ ...q, keywords: "sous chef" }, { cache, ctx: { env: {}, fetch }, sources: [s], now });
    expect(r.skipped).toEqual([{ source: "jooble", reason: "daily limit" }]);
    expect(s.run).toHaveBeenCalledTimes(1);
    // A new day starts the count again.
    await drawJobs({ ...q, keywords: "cook" }, { cache, ctx: { env: {}, fetch }, sources: [s], now: new Date("2026-12-11T09:00:00Z") });
    expect(s.run).toHaveBeenCalledTimes(2);
  });
  it("a failing source is an error, the others still answer", async () => {
    const bad = fake("bad", "ro", { run: vi.fn(async () => Promise.reject(new Error("boom"))) });
    const good = fake("good", "ro");
    const r = await drawJobs(q, { cache: memoryCache(), ctx: { env: {}, fetch }, sources: [bad, good] });
    expect(r.errors).toEqual([{ source: "bad", message: "boom" }]);
    expect(r.jobs.map((j) => j.source)).toEqual(["good"]);
  });
  it("a Jooble key is called on its country's host", async () => {
    expect([joobleHost("ro"), joobleHost("DE"), joobleHost("gb")]).toEqual(["ro.jooble.org", "de.jooble.org", "uk.jooble.org"]);
    const spy = vi.fn(async () => new Response(JSON.stringify({ jobs: [] })));
    const jooble = SOURCES.find((s) => s.id === "jooble")!;
    await jooble.run(q, { env: { JOOBLE_KEY_RO: "k" }, fetch: spy as unknown as typeof fetch });
    expect(String((spy.mock.calls[0] as unknown[])[0])).toBe("https://ro.jooble.org/api/k");
  });
  it("failed calls count toward the daily cap and keep their error", async () => {
    const cache = memoryCache();
    const now = new Date("2026-12-10T23:30:00Z");
    const bad = fake("jooble", "ro", { run: vi.fn(async () => Promise.reject(new Error("jooble.org answered 403"))) });
    await drawJobs(q, { cache, ctx: { env: {}, fetch }, sources: [bad], now });
    expect(await cache.usage("jooble", "2026-12-10")).toEqual({ count: 1, lastError: "jooble.org answered 403" });
    const good = fake("jooble", "ro");
    await drawJobs({ ...q, keywords: "cook" }, { cache, ctx: { env: {}, fetch }, sources: [good], now });
    expect(await cache.usage("jooble", "2026-12-10")).toEqual({ count: 2, lastError: null });
  });
});
