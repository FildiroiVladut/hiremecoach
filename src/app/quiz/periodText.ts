import { countedSpans } from "@/lib/cv/years";
import type { DraftExperience } from "./draft";

/**
 * What a period says, at the precision it was written with: a year-only
 * period never gets a January or a December it didn't have.
 */

const MONTH_NAMES = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];

type When = Pick<DraftExperience, "startYear" | "startMonth" | "endYear" | "endMonth" | "ongoing">;

const point = (year: string | number, month?: number | null) => (month ? `${MONTH_NAMES[month - 1]} ${year}` : `${year} (luna necunoscută)`);

/** The handles' accessible names: "Început: martie 2026", "Sfârșit: 2026 (luna necunoscută)", "Sfârșit: prezent". */
export function handleLabel(exp: When, which: "start" | "end"): string {
  if (!exp.startYear) return which === "start" ? "Început: nesetat" : "Sfârșit: nesetat";
  if (which === "start") return `Început: ${point(exp.startYear, exp.startMonth)}`;
  if (exp.ongoing) return "Sfârșit: prezent";
  // No end year written: the role was within its start year.
  return `Sfârșit: ${exp.endYear ? point(exp.endYear, exp.endMonth) : point(exp.startYear, exp.startMonth ? exp.endMonth : null)}`;
}

/** "3 ani 2 luni"; a role written as just one year is "câteva luni", never "1 an". */
export function durationText(exp: When, now = new Date()): string {
  if (!exp.startYear) return "";
  const startYear = Number(exp.startYear);
  const endYear = exp.ongoing ? null : Number(exp.endYear) || startYear;
  if (!exp.startMonth && !exp.endMonth && endYear === startYear) return "câteva luni";
  const [a, b] = countedSpans([{ startYear, startMonth: exp.startMonth, endYear, endMonth: exp.ongoing ? null : exp.endMonth }], now)[0];
  const n = Math.max(1, b - a + 1);
  const y = Math.floor(n / 12);
  const m = n % 12;
  return [y ? `${y} ${y === 1 ? "an" : "ani"}` : "", m ? `${m} ${m === 1 ? "lună" : "luni"}` : ""].filter(Boolean).join(" ");
}

/** A role the person's own words call seasonal: a season has an end, so it isn't "still there". */
const SEASONAL = /sezon|season|stagion|sommer|summer|vara\b|vară|iarn[aă]|winter|ski\b/i;

/**
 * Whether "Încă acolo" makes sense for a role (C3): not when it already ends
 * in a past month, nor for a seasonal one. A role marked ongoing keeps the
 * button, so it can be undone.
 */
export function offersStillThere(exp: When & Pick<DraftExperience, "role" | "description">, now = new Date()): boolean {
  if (exp.ongoing) return true;
  if (SEASONAL.test(`${exp.role} ${exp.description}`)) return false;
  // An end year before this one, or an end month before this one.
  if (exp.endYear && Number(exp.endYear) < now.getFullYear()) return false;
  if (exp.endYear && exp.endMonth) {
    const end = Number(exp.endYear) * 12 + (exp.endMonth - 1);
    if (end < now.getFullYear() * 12 + now.getMonth()) return false;
  }
  return true;
}
