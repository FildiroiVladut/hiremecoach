import { describe, expect, it } from "vitest";
import { PACKS } from "@/data/packs";
import { benchmarkForKey, type SalaryAd } from "./benchmark";
import { mergeCards, splitDeck } from "./feed";
import { normSalary } from "./salary";
import { estimateOf, floorFit, floorNote } from "./salaryFit";

const NOW = new Date("2026-12-11T10:00:00Z");
const lei = (n: number) => n * 0.2; // EUR
const FLOOR = lei(7000);
const norm = (min: number, max: number) => normSalary({ min, max, currency: "RON", period: "month", net: true }, true)!;
const ad = (l: number, city = "București"): SalaryAd => ({ title: "Bucătar șef", city, ro: true, at: NOW, norm: norm(l, l) });

describe("D4: the ad's own salary against the minimum", () => {
  it("stated below the floor → below (the drawer)", () => {
    expect(floorFit(norm(4000, 5500), FLOOR)).toBe("below");
  });
  it("stated within 10% under → near (stays, with a chip); at or above → ok", () => {
    expect(floorFit(norm(6000, 6500), FLOOR)).toBe("near");
    expect(floorFit(norm(6000, 9000), FLOOR)).toBe("ok");
  });
  it("no salary, or no minimum → nothing to say", () => {
    expect(floorFit(undefined, FLOOR)).toBeNull();
    expect(floorFit(norm(4000, 5000), 0)).toBeNull();
  });
  it("below goes to the drawer as far, even with a high score; near stays", () => {
    const card = (floor: string | null) => ({ source: "jooble", tooFar: false, stale: false, floor, stated: 3, match: { score: 90, parts: { skills: 90 } } });
    const { main, far } = splitDeck([card("below"), card("near"), card(null)], 30);
    expect(main.map((c) => c.floor)).toEqual(["near", null]);
    expect(far.map((c) => c.floor)).toEqual(["below"]);
  });
});

describe("D4: no salary → an estimate, never a filter", () => {
  it("≥ 5 similar ads: their 25–75% in the person's currency, with how many", () => {
    const b = benchmarkForKey([5000, 6000, 7000, 8000, 9000].map((l) => ad(l)), "hospitality/head-chef", "București", PACKS, NOW);
    expect(estimateOf(b, "RON", FLOOR)).toEqual({ text: "~6.000–8.000 lei net · estimat", title: "Din 5 anunțuri similare. Anunțul nu spune salariul.", sink: false });
  });
  it("too few: the starting range, said so", () => {
    expect(estimateOf(benchmarkForKey([], "hospitality/head-chef", "București", PACKS, NOW), "RON", FLOOR)?.title).toBe("Din estimarea inițială pentru rol. Anunțul nu spune salariul.");
  });
  it("an estimate under the minimum only sorts the card lower, it never drops or hides it", () => {
    const low = estimateOf(benchmarkForKey([], "hospitality/cook", null, PACKS, NOW), "RON", FLOOR)!;
    expect(low.sink).toBe(true);
    const card = (jobId: number, score: number, sink: boolean) => ({ jobId, title: `Job ${jobId}`, company: `F${jobId}`, location: "Cluj", salaryEst: { sink }, match: { score } });
    expect(mergeCards([], [card(1, 95, true), card(2, 60, false)]).map((c) => c.jobId)).toEqual([2, 1]);
    // Not hidden: the estimate is not a floor fit, so the deck keeps it.
    const { main } = splitDeck([{ source: "jooble", tooFar: false, stale: false, floor: null, stated: 3, match: { score: 95, parts: { skills: 90 } } }], 30);
    expect(main).toHaveLength(1);
  });
});

describe("D4: a minimum above the market", () => {
  it("over the 75th percentile → one honest line; HoReCa names hotels", () => {
    const b = benchmarkForKey([5000, 6000, 7000, 8000, 9000].map((l) => ad(l)), "hospitality/head-chef", "București", PACKS, NOW);
    expect(floorNote(b, lei(8500), "RON", true)).toBe("Peste 8.500 lei net apar puține anunțuri publice. Hotelurile și contactul direct (mai jos) au șanse mai bune.");
    expect(floorNote(b, lei(8500), "RON", false)).toContain("Contactul direct (mai jos) are șanse mai bune.");
    expect(floorNote(b, lei(7500), "RON", true)).toBeNull();
    expect(floorNote(b, 0, "RON", true)).toBeNull();
  });
});
