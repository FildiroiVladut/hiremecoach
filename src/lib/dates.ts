/**
 * Every date the app shows, in Bucharest time. Timestamps are stored in UTC;
 * they are only ever formatted here. A fixed time zone makes the server's
 * and the browser's output identical, so dates never break hydration.
 */

export const TZ = "Europe/Bucharest";

type Style =
  /** "11 decembrie 2026" */
  | "long"
  /** "11.12.2026" */
  | "numeric"
  /** "11 dec." */
  | "short"
  /** "11 decembrie" */
  | "dayMonth"
  /** "11 decembrie la 09:30" */
  | "dayMonthTime"
  /** "vin., 11 dec., 09:30" */
  | "weekdayTime";

const OPTIONS: Record<Style, Intl.DateTimeFormatOptions> = {
  long: { day: "numeric", month: "long", year: "numeric" },
  numeric: { day: "2-digit", month: "2-digit", year: "numeric" },
  short: { day: "numeric", month: "short" },
  dayMonth: { day: "numeric", month: "long" },
  dayMonthTime: { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" },
  weekdayTime: { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
};
const formats = new Map<Style, Intl.DateTimeFormat>();

export function fmtDate(d: Date | string | number, style: Style = "long"): string {
  let f = formats.get(style);
  if (!f) formats.set(style, (f = new Intl.DateTimeFormat("ro-RO", { ...OPTIONS[style], timeZone: TZ })));
  return f.format(new Date(d));
}

/** Numbers as Romanian text: "9.000", "7,5". */
export function fmtNumber(n: number, maxFraction = 1): string {
  return new Intl.NumberFormat("ro-RO", { maximumFractionDigits: maxFraction }).format(n);
}

export interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** 0 = Monday … 6 = Sunday */
  weekday: number;
}

const partsFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The wall clock in Bucharest at that instant. */
export function bucharestParts(at: Date | number): WallTime {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, weekday: WEEKDAYS.indexOf(p.weekday) };
}

/** Bucharest's offset from UTC at that instant, in ms (+2 h in winter, +3 h in summer). */
export function bucharestOffset(at: Date | number): number {
  const t = new Date(at).getTime();
  const w = bucharestParts(t);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute) - Math.floor(t / 60000) * 60000;
}
