import { describe, expect, it } from "vitest";
import { DAY, followUpOf, fromBucharest, toBucharest, followUpText, icsFor, statsOf, todayOf, type Tracked } from "./followup";

const now = new Date("2026-12-10T10:00:00Z"); // a Thursday
const ago = (d: number) => new Date(now.getTime() - d * DAY).toISOString();
let id = 0;
function card(status: Tracked["status"], path: [Tracked["status"], number][], extra: Partial<Tracked> = {}): Tracked {
  return { id: ++id, status, history: path.map(([s, d]) => ({ status: s, at: ago(d) })), appliedAt: null, followUps: 0, outcome: null, interviewAt: null, ghostSnoozeUntil: null, ...extra };
}

describe("G1: follow-ups", () => {
  it("applied 8 days ago: first follow-up due; 15 days: the second", () => {
    const a = card("applied", [["saved", 9], ["applied", 8]]);
    expect(followUpOf(a, now)).toMatchObject({ due: 1, askGhost: false, days: 8 });
    expect(followUpOf({ ...a, followUps: 1 }, now).due).toBe(0);
    const b = card("applied", [["applied", 15]], { followUps: 1 });
    expect(followUpOf(b, now).due).toBe(2);
    expect(followUpOf({ ...b, followUps: 2 }, now).due).toBe(0);
    expect(followUpOf(card("applied", [["applied", 3]]), now).due).toBe(0);
    // A reply stops the follow-ups.
    expect(followUpOf(card("replied", [["applied", 10], ["replied", 2]]), now).due).toBe(0);
  });
  it("ghosted is only proposed at day 21, never set; 'Not yet' snoozes the question", () => {
    const g = card("applied", [["applied", 22]], { followUps: 2 });
    const f = followUpOf(g, now);
    expect(f.askGhost).toBe(true);
    expect(g.status).toBe("applied");
    expect(g.outcome).toBeNull();
    expect(followUpOf({ ...g, ghostSnoozeUntil: new Date(now.getTime() + 7 * DAY).toISOString() }, now).askGhost).toBe(false);
    expect(followUpOf(card("applied", [["applied", 20]]), now).askGhost).toBe(false);
  });
});

describe("G1: stats and today", () => {
  const cards = [
    card("saved", [["saved", 1]]),
    card("tailored", [["saved", 3], ["tailored", 2]]),
    card("applied", [["applied", 2]]), // this week (Mon 7 Dec)
    card("applied", [["applied", 8]]),
    card("replied", [["applied", 10], ["replied", 6]]), // 4 days to reply
    card("interview", [["applied", 20], ["replied", 12], ["interview", 5]], { interviewAt: new Date(now.getTime() + DAY).toISOString() }), // 8 days
    card("closed", [["applied", 30], ["replied", 28], ["interview", 25], ["offer", 20], ["closed", 15]]), // 2 days
  ];
  it("the stats match the fixture", () => {
    const s = statsOf(cards, now);
    expect(s.appliedThisWeek).toBe(1);
    expect(s.replyRate).toBe(60); // 3 of 5
    expect(s.interviews).toBe(2);
    expect(s.medianDaysToReply).toBe(4);
    expect(s.funnel.map((f) => f.count)).toEqual([7, 6, 5, 3, 2, 1]);
  });
  it("today: follow-ups due, interviews in 48 h, tailored unsent", () => {
    const t = todayOf(cards, now);
    expect(t.followUps).toEqual([cards[3].id]);
    expect(t.interviews).toEqual([cards[5].id]);
    expect(t.unsent).toEqual([cards[1].id]);
    expect(t.count).toBe(3);
  });
});

describe("G1: .ics and follow-up text", () => {
  it("DTSTART in Europe/Bucharest wall time, with the zone", () => {
    const ics = icsFor({ uid: "p1", title: "Bucătar-șef", company: "Trattoria", local: "2026-12-15T10:30" }, now);
    expect(ics).toContain("DTSTART;TZID=Europe/Bucharest:20261215T103000");
    expect(ics).toContain("DTEND;TZID=Europe/Bucharest:20261215T113000");
    expect(ics).toContain("TZID:Europe/Bucharest");
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(ics).toContain("SUMMARY:Interviu: Bucătar-șef · Trattoria");
  });
  it("60–90 words, formal RO, a fact from the person", () => {
    for (const lang of ["ro", "en"] as const) {
      const t = followUpText(lang, { role: "Bucătar-șef", company: "Trattoria", days: 8, fact: "Led a 15-person brigade at 100+ covers a day.", name: "Ana Pop" });
      const n = t.body.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
      expect(n).toBeGreaterThanOrEqual(60);
      expect(n).toBeLessThanOrEqual(90);
      expect(t.body).toContain("led a 15-person brigade at 100+ covers a day");
      expect(t.body).not.toMatch(/\{\w+\}/);
    }
  });
  it("Bucharest wall time ↔ instant, winter and summer", () => {
    expect(fromBucharest("2026-12-15T10:30").toISOString()).toBe("2026-12-15T08:30:00.000Z");
    expect(fromBucharest("2026-07-01T10:30").toISOString()).toBe("2026-07-01T07:30:00.000Z");
    expect(toBucharest(new Date("2026-12-15T08:30:00Z"))).toBe("2026-12-15T10:30");
  });
});
