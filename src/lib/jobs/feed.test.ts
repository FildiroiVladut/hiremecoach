import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { loadEsco } from "./esco";
import { askedSources, atsAllowed, firstRole, fieldGate, isTooFar, mergeCards, placeLine, searchedSources, searchRoles, splitDeck, statusLine, type RoleLite } from "./feed";
import { matchJob, resolveProfile, type JobProfile } from "./jobMatch";
import { pickPacks } from "./pack";
import { parseJob } from "./parse";
import JOBS from "./__fixtures__/jobs.json";
import PROFILE from "./__fixtures__/profile-chef-pm.json";

const esco = loadEsco();
const profile = resolveProfile(PROFILE as unknown as JobProfile, PACKS, esco);
const ROLES: RoleLite[] = [
  { role: "Head Chef", fit: 93, following: false, unexpected: false },
  { role: "Private Chef", fit: 88, following: false, unexpected: false },
  { role: "Executive Chef", fit: 86, following: false, unexpected: false },
  { role: "Sous Chef", fit: 80, following: false, unexpected: false },
  { role: "Kitchen Manager", fit: 70, following: true, unexpected: false },
];
const cards = (domains: string[]) => {
  const searched = searchRoles(ROLES);
  const gate = fieldGate(domains, ROLES, searched, PACKS, esco);
  return JOBS.map((j) => {
    const parsed = parseJob(j, PACKS, esco);
    const card = { id: j.id, source: "jooble", packId: parsed.packId, group: parsed.occupation?.isco4.slice(0, 2) ?? null, stated: parsed.reqs.filter((r) => r.kind !== "inferred").length, match: matchJob(profile, { id: j.id, parsed, text: j.text }, PACKS) };
    return { ...card, tooFar: isTooFar(card, gate) };
  });
};
const ids = (cs: { id: string }[]) => cs.map((c) => c.id).sort();

describe("A3: the feed searches your roles and keeps what's near", () => {
  it("searches the top 3 by fit plus the followed ones, each once", () => {
    expect(searchRoles(ROLES)).toEqual(["Head Chef", "Private Chef", "Executive Chef", "Kitchen Manager"]);
    expect(searchRoles([...ROLES, { role: "head chef", fit: 99, following: true, unexpected: false }])).toEqual(["head chef", "Private Chef", "Executive Chef", "Kitchen Manager"]);
  });
  it("company boards only run with an office field on the Dial", () => {
    expect(atsAllowed(pickPacks({ domains: ["hospitality"] }, PACKS))).toBe(false);
    expect(atsAllowed(pickPacks({ domains: ["hospitality", "software"] }, PACKS))).toBe(true);
  });
  it("chef on the Dial: the chef job is in the deck, the IT jobs wait in Prea departe", () => {
    const all = cards(["hospitality"]);
    const { main, far, low } = splitDeck(all, 15);
    expect(ids(main)).toEqual(["chef-ro-1"]);
    const away = ids([...far, ...low]);
    expect(far.findIndex((c) => c.tooFar)).not.toBeLessThan(far.filter((c) => !c.tooFar).length);
    expect(away).toEqual(expect.arrayContaining(["it-en-1", "it-en-2"]));
    expect(all.find((c) => c.id === "it-en-1")!.tooFar).toBe(true);
    expect(all.find((c) => c.id === "it-en-2")!.tooFar).toBe(true);
    expect(all.find((c) => c.id === "driver-ro-1")!.tooFar).toBe(true);
  });
  it("with Software on the Dial the IT jobs are near (their score still decides the deck)", () => {
    const all = cards(["hospitality", "software"]);
    expect(all.find((c) => c.id === "it-en-1")!.tooFar).toBe(false);
    expect(all.find((c) => c.id === "it-en-2")!.tooFar).toBe(false);
    expect(ids(splitDeck(all, 15).main)).toContain("chef-ro-1");
  });
  it("B8: a short kitchen ad (skills only inferred) reaches the deck on the person's kitchen roles", () => {
    const text = "Restaurant in Bucuresti cauta Executive Sous Chef cu experienta, program flexibil.";
    const parsed = parseJob({ title: "Executive Sous Chef", text }, PACKS, esco);
    const gate = fieldGate(["hospitality"], ROLES, searchRoles(ROLES), PACKS, esco);
    const c = { source: "jooble", packId: parsed.packId, group: parsed.occupation?.isco4.slice(0, 2) ?? null, stated: parsed.reqs.filter((r) => r.kind !== "inferred").length, match: matchJob(profile, { id: "s", parsed, text }, PACKS) };
    const card = { ...c, tooFar: isTooFar(c, gate) };
    expect(card.tooFar).toBe(false);
    expect(card.stated).toBe(0);
    expect(card.match.score).toBeGreaterThanOrEqual(50);
    const { main, far, low } = splitDeck([card], 15);
    expect([main.length, far.length, low.length]).toEqual([1, 0, 0]);
  });
  it("a pasted job is always in the deck", () => {
    const pasted = { ...cards(["hospitality"]).find((c) => c.id === "driver-ro-1")!, source: "paste" };
    expect(isTooFar(pasted, fieldGate(["hospitality"], ROLES, [], PACKS, esco))).toBe(false);
    expect(splitDeck([pasted], 15).main).toHaveLength(1);
  });
  it("an empty deck is possible and says what was searched", () => {
    expect(splitDeck(cards(["hospitality"]).filter((c) => c.id !== "chef-ro-1"), 15).main).toEqual([]);
    expect(searchedSources(["jooble", "ats", "jooble"], new Map([["jooble", "Jooble"]]), 5)).toBe("Jooble, 5 site-uri de firme");
  });
});

describe("B8: feed helpers", () => {
  it("a remote job's long country list reads 'Remote · n țări'; an address stays", () => {
    const list = "Austria, Belgium, Bulgaria, Croatia, Cyprus, Czechia";
    expect(placeLine(list, true)).toEqual({ text: "Remote · 6 țări", full: list });
    expect(placeLine("Str. Lipscani, nr. 5, Sector 3, București", false)).toEqual({ text: "Str. Lipscani, nr. 5, Sector 3, București" });
    expect(placeLine("Romania, Germany", true)).toEqual({ text: "Romania, Germany" });
  });
  it("cards from each source join once, best first", () => {
    const c = (jobId: number, score: number) => ({ jobId, title: `Job ${jobId}`, company: "Firma", location: "Cluj", match: { score } });
    expect(mergeCards([c(1, 40), c(2, 70)], [c(3, 90), c(1, 55)]).map((x) => [x.jobId, x.match.score])).toEqual([[3, 90], [2, 70], [1, 55]]);
  });
  it("the status line and the sources asked", () => {
    expect(statusLine([{ name: "Jooble", state: "ok" }, { name: "Site-uri de firme", state: "wait" }, { name: "Remotive", state: "error" }])).toBe("Jooble ✓ · Site-uri de firme … · Remotive nu răspunde");
    const src = [
      { id: "jooble", scope: "ro" as const, needsKey: ["JOOBLE_KEY_RO"] },
      { id: "careerjet", scope: "ro" as const, needsKey: ["CAREERJET_KEY"] },
      { id: "ats", scope: "ro" as const },
      { id: "remotive", scope: "remote" as const },
    ];
    expect(askedSources(src, { remote: false, abroad: false }, { JOOBLE_KEY_RO: "k" }, false).map((s) => s.id)).toEqual(["jooble"]);
    expect(askedSources(src, { remote: true, abroad: false }, { JOOBLE_KEY_RO: "k" }, true).map((s) => s.id)).toEqual(["jooble", "ats", "remotive"]);
  });
});

describe("B1: a followed role leads the /jobs header", () => {
  it("following adds the role to the search; ?roles puts it first", () => {
    const roles = [...ROLES.map((r) => ({ ...r, following: false })), { role: "Food Stylist", fit: 40, following: true, unexpected: false }];
    const searched = searchRoles(roles);
    expect(searched).toContain("Food Stylist");
    expect(firstRole(searched, "food stylist")[0]).toBe("Food Stylist");
    expect(firstRole(searched)).toEqual(searched);
  });
});
