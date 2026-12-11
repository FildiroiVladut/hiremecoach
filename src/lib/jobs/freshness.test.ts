import { describe, expect, it } from "vitest";
import { headCheck } from "./adCheck";
import { splitDeck } from "./feed";
import { adAge, checkedRecently, classifyHead, isExpired, isStale } from "./freshness";
import { fetchPage, readPage } from "./sources/paste";

const NOW = new Date("2026-12-11T10:00:00Z"); // 12:00 in Bucharest

describe("D2: the ad's age, in Bucharest time", () => {
  it("azi, ieri, days, weeks", () => {
    expect(adAge("2026-12-11T06:00:00Z", NOW)).toBe("azi");
    expect(adAge("2026-12-10T08:00:00Z", NOW)).toBe("ieri");
    expect(adAge("2026-12-08T08:00:00Z", NOW)).toBe("acum 3 zile");
    expect(adAge("2026-11-06T08:00:00Z", NOW)).toBe("acum 5 săpt.");
  });
  it("counts Bucharest days, not UTC days", () => {
    // 22:30 UTC on the 10th is 00:30 on the 11th in Bucharest: today, not yesterday.
    expect(adAge("2026-12-10T22:30:00Z", NOW)).toBe("azi");
    // Summer time (UTC+3): 21:30 UTC on 1 July is already 2 July in Bucharest.
    expect(adAge("2026-07-01T21:30:00Z", new Date("2026-07-02T08:00:00Z"))).toBe("azi");
  });
  it("no date, or a broken one → dată necunoscută", () => {
    expect(adAge(null, NOW)).toBe("dată necunoscută");
    expect(adAge("not a date", NOW)).toBe("dată necunoscută");
  });
  it("older than 45 days is stale; no date is not", () => {
    expect(isStale("2026-10-27T10:00:00Z", NOW)).toBe(false); // 45 days
    expect(isStale("2026-10-26T10:00:00Z", NOW)).toBe(true); // 46 days
    expect(isStale(null, NOW)).toBe(false);
  });
  it("a stale ad waits in Prea departe, whatever its score; a pasted one never", () => {
    const card = (stale: boolean, source = "jooble") => ({ source, tooFar: false, stale, stated: 3, match: { score: 90, parts: { skills: 90 } } });
    const { main, far } = splitDeck([card(true), card(false), card(true, "paste")], 30);
    expect(main.map((c) => [c.source, c.stale])).toEqual([["jooble", false], ["paste", true]]);
    expect(far).toHaveLength(1);
  });
});

describe("D2: closed ads", () => {
  it("validThrough in the past → expired; future or missing → not", () => {
    expect(isExpired({ validThrough: "2026-12-01T00:00:00Z" }, NOW)).toBe(true);
    expect(isExpired({ validThrough: "2027-01-01T00:00:00Z" }, NOW)).toBe(false);
    expect(isExpired({}, NOW)).toBe(false);
  });
  it("the pasted page's JSON-LD carries validThrough", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Bucătar șef", description: "x".repeat(100), validThrough: "2026-12-01" })}</script>`;
    expect(readPage(html, "https://ex.ro/job/1")?.validThrough).toBe("2026-12-01T00:00:00.000Z");
  });
  it("HEAD classifier: 404, 410, redirect home or to the list, 200", () => {
    const url = "https://www.ejobs.ro/user/locuri-de-munca/bucatar-sef/123456";
    expect(classifyHead(404, null, url)).toBe("closed");
    expect(classifyHead(410, null, url)).toBe("closed");
    expect(classifyHead(301, "/", url)).toBe("closed");
    expect(classifyHead(302, "https://www.ejobs.ro/locuri-de-munca", url)).toBe("closed");
    expect(classifyHead(302, "https://www.ejobs.ro/user/locuri-de-munca", url)).toBe("closed");
    expect(classifyHead(200, null, url)).toBe("open");
    // Moved, not gone: another page with the ad, or only a trailing slash.
    expect(classifyHead(301, "https://www.ejobs.ro/ro/locuri-de-munca/bucatar-sef/123456", url)).toBe("open");
    expect(classifyHead(301, `${url}/`, url)).toBe("open");
    // Proves nothing.
    expect(classifyHead(403, null, url)).toBe("unknown");
    expect(classifyHead(405, null, url)).toBe("unknown");
    expect(classifyHead(503, null, url)).toBe("unknown");
  });
  it("headCheck: one HEAD, no redirect followed, private hosts refused, a timeout is unknown", async () => {
    const calls: RequestInit[] = [];
    const fetch404 = (async (_u: unknown, init: RequestInit) => (calls.push(init), new Response(null, { status: 404 }))) as typeof fetch;
    const pub = async () => ["93.184.216.34"];
    expect(await headCheck("https://ex.ro/job/1", { fetch: fetch404 }, pub)).toBe("closed");
    expect(calls[0]).toMatchObject({ method: "HEAD", redirect: "manual" });
    expect(await headCheck("http://intranet/job/1", { fetch: fetch404 }, async () => ["10.0.0.5"])).toBe("unknown");
    const hang = (async () => {
      throw new DOMException("timeout", "TimeoutError");
    }) as typeof fetch;
    expect(await headCheck("https://ex.ro/job/1", { fetch: hang }, pub)).toBe("unknown");
  });
  it("a pasted link whose page is gone says the ad is closed", async () => {
    const gone = (async () => new Response("", { status: 410 })) as unknown as typeof fetch;
    const r = await fetchPage("https://ex.ro/job/1", { env: {}, fetch: gone }, async () => ["93.184.216.34"]);
    expect(r).toMatchObject({ state: "blocked", reason: expect.stringContaining("Anunțul pare închis") });
  });
  it("asked again only after 24 h", () => {
    expect(checkedRecently(new Date("2026-12-10T12:00:00Z"), NOW)).toBe(true);
    expect(checkedRecently(new Date("2026-12-10T09:00:00Z"), NOW)).toBe(false);
    expect(checkedRecently(null, NOW)).toBe(false);
  });
});
