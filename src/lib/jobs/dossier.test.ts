import { describe, expect, it } from "vitest";
import { countsOf, daysInStage, nextStepOf, rowsOf, stageLabel, timelineOf, type DossierCard } from "./dossier";
import { moveEntry } from "./pipeline";

const now = new Date("2026-12-11T12:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const card = (id: number, over: Partial<DossierCard> = {}): DossierCard => ({
  id,
  title: `Job ${id}`,
  company: `Firma ${id}`,
  status: "saved",
  history: [{ status: "saved", at: ago(5) }],
  appliedAt: null,
  followUps: 0,
  outcome: null,
  interviewAt: null,
  ghostSnoozeUntil: null,
  lastActivityAt: ago(5),
  channel: null,
  sentVersion: null,
  latestVersion: null,
  letterTone: null,
  source: "Jooble",
  ...over,
});

describe("F7: list + dossier", () => {
  const applied8 = card(2, { status: "applied", history: [{ status: "saved", at: ago(12) }, { status: "applied", at: ago(8) }], appliedAt: ago(8), lastActivityAt: ago(8), channel: "email-manual", sentVersion: 2, latestVersion: 2, letterTone: "direct" });
  const fresh = card(3, { lastActivityAt: ago(1), history: [{ status: "saved", at: ago(1) }] });
  const tailored = card(4, { status: "tailored", history: [{ status: "saved", at: ago(3) }, { status: "tailored", at: ago(2) }], lastActivityAt: ago(2), latestVersion: 1 });
  const cards = [card(1), applied8, fresh, tailored];

  it("what needs something today comes first, then the newest activity", () => {
    // 8 days after applying a follow-up is due; a tailored, unsent CV is due too.
    expect(rowsOf(cards, now, "toate").map((c) => c.id)).toEqual([4, 2, 3, 1]);
    expect(rowsOf(cards, now, "azi").map((c) => c.id)).toEqual([4, 2]);
    expect(rowsOf(cards, now, "asteapta").map((c) => c.id)).toEqual([2]);
    expect(rowsOf(cards, now, "toate", "firma 3").map((c) => c.id)).toEqual([3]);
    expect(countsOf(cards, now)).toEqual({ toate: 4, azi: 2, asteapta: 1 });
  });

  it("moving a stage from the track writes history and updates the list tag", () => {
    const moved = moveEntry(applied8, "replied", now);
    expect(moved.history.at(-1)).toEqual({ status: "replied", at: now.toISOString() });
    expect(stageLabel(moved.status)).toBe("Răspuns");
    expect(daysInStage(moved, now)).toBe(0);
    const list = rowsOf([card(1), moved], now, "asteapta");
    expect(list).toEqual([]);
    expect(timelineOf(moved)[0]).toMatchObject({ what: "Au răspuns", latest: true });
  });

  it("the history says it in words, newest first, with the version and channel", () => {
    const t = timelineOf({ ...applied8, followUps: 1, lastActivityAt: ago(1) });
    expect(t.map((e) => e.what)).toEqual(["Follow-up trimis", "Aplicare trimisă", "Salvat din Jooble"]);
    expect(t[1].detail).toBe("CV v2 · pe email");
  });

  it("the next step follows the stage", () => {
    expect(nextStepOf(card(1), now).actions).toEqual(["tailor"]);
    expect(nextStepOf(applied8, now)).toMatchObject({ title: "Follow-up 1 de trimis", actions: ["followup"] });
    expect(nextStepOf(card(5, { status: "interview", interviewAt: ago(-2) }), now).actions).toEqual(["ics", "offer"]);
    expect(nextStepOf(card(6, { status: "interview" }), now).actions).toEqual(["interview"]);
  });

  it("days in stage", () => {
    expect(daysInStage(applied8, now)).toBe(8);
  });
});
