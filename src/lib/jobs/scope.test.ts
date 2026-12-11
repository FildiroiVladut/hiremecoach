import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import type { RoleLite } from "./feed";
import { askedSources } from "./feed";
import { buildQueries } from "./queries";
import { feedHash, filtersLine } from "./scopeKey";
import { joobleAbroad } from "./sources/jooble";
import { queryKey, SOURCES, type Ctx, type JobScope, type Query } from "./sources/index";

const r = (role: string, fit: number): RoleLite => ({ role, fit, following: false, unexpected: false });
const CHEF = [r("Private Chef", 90), r("Head Chef", 85)];
const RO: JobScope = { ro: true, remote: false, abroad: false, countries: [] };
const IT: JobScope = { ro: true, remote: false, abroad: true, countries: ["it"] };

/** A fetch that records what Jooble was asked and answers with no jobs. */
function recorder() {
  const calls: { url: string; body: { keywords: string; location: string } }[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

describe("G3: country and source filters change the search", () => {
  it("Italia: English titles, location Italy on Italy's Jooble, and a different cache key from România", async () => {
    const en = buildQueries(CHEF, PACKS, undefined, "en").map((q) => q.keywords);
    const ro = buildQueries(CHEF, PACKS).map((q) => q.keywords);
    expect(en).toEqual(expect.arrayContaining(["private chef", "head chef"]));
    expect(en.some((k) => /chef privat|bucătar/.test(k))).toBe(false);
    expect(ro).toEqual(expect.arrayContaining(["chef privat", "bucătar șef", "private chef"]));

    const { calls, fetch } = recorder();
    const ctx: Ctx = { env: { JOOBLE_KEY_IT: "k" }, fetch };
    const q: Query = { keywords: en[0], scope: IT, atsBoards: [] };
    await joobleAbroad.run(q, ctx);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/^https:\/\/it\.jooble\.org\/api\//);
    expect(calls[0].body).toMatchObject({ keywords: "private chef", location: "Italy" });

    expect(queryKey(q)).not.toBe(queryKey({ ...q, scope: RO }));
    expect(feedHash(en, "București", IT)).not.toBe(feedHash(en, "București", RO));
  });

  it("a source turned off is not asked, gets its own cache key, and the credit line says so", () => {
    const env = { JOOBLE_KEY_RO: "k", CAREERJET_KEY: "k", ADZUNA_APP_ID: "a", ADZUNA_APP_KEY: "b" };
    const on = askedSources(SOURCES, RO, env, true).map((s) => s.id);
    const off = askedSources(SOURCES, { ...RO, off: ["jooble"] }, env, true).map((s) => s.id);
    expect(on).toContain("jooble");
    expect(off).not.toContain("jooble");
    expect(feedHash(["x"], null, { ...RO, off: ["jooble"] })).not.toBe(feedHash(["x"], null, RO));
    const possible = [{ id: "jooble", name: "Jooble" }, { id: "careerjet", name: "Careerjet" }, { id: "ats", name: "Site-uri de firme" }];
    expect(filtersLine(RO, possible)).toBe("România");
    expect(filtersLine({ ...IT, countries: ["it", "de"], remote: true, off: ["careerjet", "ats"] }, possible)).toBe("România + Italia, Germania · remote · fără Careerjet, site-uri de firme");
  });
});
