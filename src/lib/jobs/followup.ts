import type { PipelineStatus } from "@/lib/db/schema";
import type { HistoryLine } from "./pipeline";

/**
 * Pipeline rules, pure and local: follow-ups at day 7 and 14 after applying,
 * "mark as ghosted?" proposed at day 21 (never set on its own), the header
 * stats, the Today strip and the interview's .ics file.
 */

export const DAY = 86_400_000;
export const FIRST_FOLLOW_UP = 7;
export const SECOND_FOLLOW_UP = 14;
export const GHOST_AFTER = 21;
export const TZ = "Europe/Bucharest";

/** The order a card goes through: "reached Replied" means any of Replied and later. */
export const STAGES = ["saved", "tailored", "applied", "replied", "interview", "offer"] as const;
type Stage = (typeof STAGES)[number];

export interface Tracked {
  id: number;
  status: PipelineStatus;
  history: HistoryLine[];
  appliedAt: string | null;
  followUps: number;
  outcome: string | null;
  interviewAt: string | null;
  ghostSnoozeUntil: string | null;
}

const rank = (s: PipelineStatus) => STAGES.indexOf(s as Stage);
/** The furthest stage the card reached, from its history (a closed card keeps what it reached before). */
export function reached(c: Pick<Tracked, "status" | "history">): number {
  return Math.max(rank(c.status), ...c.history.map((h) => rank(h.status)));
}
const firstAt = (c: Pick<Tracked, "history">, s: Stage) => c.history.find((h) => h.status === s)?.at ?? null;
export const appliedAtOf = (c: Pick<Tracked, "history" | "appliedAt">) => c.appliedAt ?? firstAt(c, "applied");

export interface FollowUp {
  /** Which follow-up is due now: 0 = none, 1 = the day-7 one, 2 = the day-14 one. */
  due: 0 | 1 | 2;
  /** Day 21 with no reply: propose "Mark as ghosted?". Only proposed. */
  askGhost: boolean;
  days: number;
  nextAt: string | null;
}

export function followUpOf(c: Tracked, now: Date): FollowUp {
  const applied = appliedAtOf(c);
  if (c.status !== "applied" || !applied) return { due: 0, askGhost: false, days: 0, nextAt: null };
  const t = new Date(applied).getTime();
  const days = Math.floor((now.getTime() - t) / DAY);
  const due: 0 | 1 | 2 = days >= SECOND_FOLLOW_UP && c.followUps < 2 ? 2 : days >= FIRST_FOLLOW_UP && c.followUps < 1 ? 1 : 0;
  const snoozed = !!c.ghostSnoozeUntil && new Date(c.ghostSnoozeUntil) > now;
  const nextDay = c.followUps < 1 ? FIRST_FOLLOW_UP : c.followUps < 2 ? SECOND_FOLLOW_UP : null;
  return { due, askGhost: days >= GHOST_AFTER && !snoozed && c.outcome !== "ghosted", days, nextAt: nextDay === null ? null : new Date(t + nextDay * DAY).toISOString() };
}

/** Monday 00:00 of this week, in Bucharest. */
export function weekStart(now: Date): Date {
  const local = new Date(now.toLocaleString("en-US", { timeZone: TZ }));
  const offset = local.getTime() - now.getTime();
  const day = (local.getDay() + 6) % 7;
  const mon = new Date(local.getFullYear(), local.getMonth(), local.getDate() - day);
  return new Date(mon.getTime() - offset);
}

export interface Stats {
  appliedThisWeek: number;
  /** Replied or further, of those applied; null before anything was applied. */
  replyRate: number | null;
  interviews: number;
  medianDaysToReply: number | null;
  funnel: { stage: Stage; count: number }[];
}

export function statsOf(cards: Tracked[], now: Date): Stats {
  const ws = weekStart(now).getTime();
  const applied = cards.filter((c) => reached(c) >= rank("applied"));
  const replied = applied.filter((c) => reached(c) >= rank("replied"));
  const waits = replied
    .map((c) => {
      const a = appliedAtOf(c);
      const r = firstAt(c, "replied") ?? firstAt(c, "interview") ?? firstAt(c, "offer");
      return a && r ? (new Date(r).getTime() - new Date(a).getTime()) / DAY : null;
    })
    .filter((d): d is number => d !== null && d >= 0)
    .sort((a, b) => a - b);
  const mid = waits.length ? (waits.length % 2 ? waits[(waits.length - 1) / 2] : (waits[waits.length / 2 - 1] + waits[waits.length / 2]) / 2) : null;
  return {
    appliedThisWeek: applied.filter((c) => {
      const a = appliedAtOf(c);
      return a && new Date(a).getTime() >= ws;
    }).length,
    replyRate: applied.length ? Math.round((100 * replied.length) / applied.length) : null,
    interviews: cards.filter((c) => reached(c) >= rank("interview")).length,
    medianDaysToReply: mid === null ? null : Math.round(mid * 10) / 10,
    funnel: STAGES.map((stage) => ({ stage, count: cards.filter((c) => reached(c) >= rank(stage)).length })),
  };
}

export interface Today {
  followUps: number[];
  ghosts: number[];
  interviews: number[];
  unsent: number[];
  count: number;
}

export function todayOf(cards: Tracked[], now: Date): Today {
  const followUps = cards.filter((c) => followUpOf(c, now).due > 0).map((c) => c.id);
  const ghosts = cards.filter((c) => followUpOf(c, now).askGhost).map((c) => c.id);
  const interviews = cards
    .filter((c) => c.status === "interview" && c.interviewAt && new Date(c.interviewAt).getTime() >= now.getTime() - 2 * 3_600_000 && new Date(c.interviewAt).getTime() <= now.getTime() + 2 * DAY)
    .map((c) => c.id);
  const unsent = cards.filter((c) => c.status === "tailored").map((c) => c.id);
  return { followUps, ghosts, interviews, unsent, count: new Set([...followUps, ...ghosts, ...interviews, ...unsent]).size };
}

// ---- .ics ----

const esc = (s: string) => s.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** An interview as a calendar file. `local` is the wall time in Bucharest, as a datetime-local input gives it ("2026-12-15T10:30"). */
export function icsFor(ev: { uid: string; title: string; company: string; local: string; minutes?: number; url?: string }, now = new Date()): string {
  const [d, t] = ev.local.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmt = (dt: Date) => `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}00`;
  // Wall-clock arithmetic in UTC fields: no machine time zone leaks in.
  const start = new Date(Date.UTC(y, mo - 1, da, h, mi));
  const end = new Date(start.getTime() + (ev.minutes ?? 60) * 60_000);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HireMeCoach//Pipeline//RO",
    "CALSCALE:GREGORIAN",
    "BEGIN:VTIMEZONE",
    `TZID:${TZ}`,
    "BEGIN:STANDARD",
    "DTSTART:19701025T040000",
    "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
    "TZOFFSETFROM:+0300",
    "TZOFFSETTO:+0200",
    "TZNAME:EET",
    "END:STANDARD",
    "BEGIN:DAYLIGHT",
    "DTSTART:19700329T030000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
    "TZOFFSETFROM:+0200",
    "TZOFFSETTO:+0300",
    "TZNAME:EEST",
    "END:DAYLIGHT",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    `UID:${ev.uid}@hiremecoach`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART;TZID=${TZ}:${fmt(start)}`,
    `DTEND;TZID=${TZ}:${fmt(end)}`,
    `SUMMARY:${esc(`Interviu: ${ev.title}${ev.company ? ` · ${ev.company}` : ""}`)}`,
    ...(ev.url ? [`URL:${ev.url}`] : []),
    "BEGIN:VALARM",
    "TRIGGER:-PT1H",
    "ACTION:DISPLAY",
    "DESCRIPTION:Interviu într-o oră",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

// ---- follow-up text ----

const FOLLOW: Record<"ro" | "en", { subject: string; body: string[] }> = {
  ro: {
    subject: "Revin: aplicarea pentru {role}",
    body: [
      "Bună ziua,",
      "Revin cu un mesaj scurt despre aplicarea mea pentru postul de {role}{at}, trimisă acum {days} zile. Îmi doresc în continuare să fac parte din echipa dumneavoastră și cred că pot ajuta din prima zi: {fact}.",
      "Dacă procesul de selecție este încă deschis, mi-ar face plăcere să discutăm oricând vă este comod. Dacă ați ales deja pe altcineva, vă mulțumesc pentru un scurt răspuns.",
      "Cu stimă,",
      "{name}",
    ],
  },
  en: {
    subject: "Following up: {role} application",
    body: [
      "Hello,",
      "I am following up on my application for the {role} position{at}, sent {days} days ago. I am still very interested in joining your team and believe I can help from day one: {fact}.",
      "If the process is still open, I would be glad to talk whenever suits you. If you have already chosen someone else, a short reply would be much appreciated.",
      "Kind regards,",
      "{name}",
    ],
  },
};

export function followUpText(lang: "ro" | "en", v: { role: string; company: string; days: number; fact: string; name: string }) {
  const at = v.company ? (lang === "ro" ? ` de la ${v.company}` : ` at ${v.company}`) : "";
  const fill = (s: string) =>
    s
      .replaceAll("{role}", v.role)
      .replaceAll("{at}", at)
      .replaceAll("{days}", String(v.days))
      .replaceAll("{fact}", v.fact.replace(/[.\s]+$/, "").replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase()))
      .replaceAll("{name}", v.name);
  const t = FOLLOW[lang];
  return { subject: fill(t.subject), body: t.body.map(fill).join("\n\n").trim() };
}

/** "2026-12-15T10:30" as a wall time in Bucharest → the instant. */
export function fromBucharest(local: string): Date {
  const [d, t] = local.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  const offset = (at: number) => new Date(new Date(at).toLocaleString("en-US", { timeZone: TZ })).getTime() - new Date(new Date(at).toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  return new Date(guess - offset(guess - offset(guess)));
}

/** The instant as "2026-12-15T10:30" in Bucharest, for a datetime-local input. */
export function toBucharest(at: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
