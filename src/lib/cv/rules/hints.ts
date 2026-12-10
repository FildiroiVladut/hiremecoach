import { foldPlace } from "@/lib/geo/types";
import type { ParsedEntry, PeriodGuess } from "./types";

/**
 * Clues in a CV's own words that make a period more precise than its years:
 * "stayed until mid-2018, when I moved to Koketerie", "for 6 months before the
 * pandemic", "a busy summer season". Each becomes a guess the person confirms
 * with one click; nothing is changed without that.
 */

const PART: Record<string, number> = { early: 3, inceputul: 3, mid: 6, mijlocul: 6, late: 10, sfarsitul: 10, end: 12 };
const UNTIL = /(?:until|till|pana (?:la|in))\s+(early|mid|late|end of|inceputul|mijlocul|sfarsitul)[\s-]*(?:of\s+|lui\s+)?((?:19|20)\d{2})/;
const MOVED = /(?:when|then) i (?:moved|switched|went) to\s+([^,.;]+?)(?:\s+full[- ]time)?(?=[,.;]|$)|(?:cand|apoi) (?:m-am mutat|am trecut) la\s+([^,.;]+)/;
const MONTHS_BEFORE_PANDEMIC = /(?:for\s+)?(\d{1,2})\s*(?:months?|luni)\b[^.]{0,40}?(?:before|inainte de)\s+(?:the\s+)?(?:pandemic|covid|pandemie)/;
const BEFORE_PANDEMIC = /(?:before|inainte de)\s+(?:the\s+)?(?:pandemic|covid|pandemie)/;
const SUMMER = /summer season|summer of|sezonul de vara|vara lui|stagione estiva/;
const WINTER = /winter season|ski season|sezonul de iarna/;

const pad = (n: number) => String(n).padStart(2, "0");
const ym = (y: number, m: number) => `${y}-${pad(m)}`;
const addMonths = (y: number, m: number, d: number) => {
  const t = y * 12 + (m - 1) + d;
  return { y: Math.floor(t / 12), m: (t % 12) + 1 };
};
const quote = (text: string, hit: string) => {
  const i = foldPlace(text).indexOf(hit);
  return i < 0 ? hit : text.slice(i, i + hit.length);
};

/** Adds a guess to entries whose own text, or the CV's text about them, says more than the years. */
export function guessPeriods(entries: ParsedEntry[], cvText: string): ParsedEntry[] {
  const out = entries.map((e) => ({ ...e }));
  const all = foldPlace(cvText);
  const set = (e: ParsedEntry, g: PeriodGuess) => {
    if (!e.guess) e.guess = g;
  };
  out.forEach((e) => {
    if (!e.start || e.kind.value === "curs") return;
    const own = foldPlace(`${e.descriptionText} ${e.summary.value}`);
    const name = foldPlace(e.organization.value.split(/[,–-]/)[0] ?? "").trim();
    // What the profile says about this employer counts as well: "… at Nion, running web projects …".
    const about = name.length >= 3 ? all.split(/(?<=[.!?])\s+/).filter((s) => s.includes(name)).join(" ") : "";
    const text = `${own} ${about}`;
    const y0 = Number(e.start.slice(0, 4));
    const y1 = e.end ? Number(e.end.slice(0, 4)) : null;

    // "Until mid-2018" speaks of the job whose own text says it, not of every job its sentence names.
    const until = own.match(UNTIL);
    if (until && e.yearOnly) {
      const m = PART[until[1].replace(/ of$/, "").replace(/^end$/, "end")] ?? 6;
      const end = ym(Number(until[2]), m);
      set(e, { start: String(y0), end, why: `„${quote(`${e.descriptionText} ${cvText}`, until[0])}”` });
      const moved = own.match(MOVED);
      const to = (moved?.[1] ?? moved?.[2] ?? "").trim();
      if (to) {
        const next = out.find((x) => x !== e && foldPlace(x.organization.value).includes(to));
        if (next?.yearOnly && next.start && Number(next.start.slice(0, 4)) === Number(until[2])) {
          const s = addMonths(Number(until[2]), m, 1);
          set(next, { start: ym(s.y, s.m), end: next.end ? next.end.slice(0, 4) : null, why: `„${quote(`${e.descriptionText} ${cvText}`, moved![0])}” (la ${e.organization.value})` });
        }
      }
    }

    const pandemic = text.match(MONTHS_BEFORE_PANDEMIC);
    if (pandemic && e.yearOnly && y0 <= 2020 && (y1 ?? 2020) >= 2019) {
      const n = Number(pandemic[1]);
      const s = addMonths(2020, 3, -n);
      set(e, { start: ym(s.y, s.m), end: "2020-03", why: `„${quote(`${e.descriptionText} ${cvText}`, pandemic[0])}”` });
    } else if (BEFORE_PANDEMIC.test(text) && e.yearOnly && y1 === 2020) {
      set(e, { start: String(y0), end: "2020-03", why: "„before the pandemic”" });
    }

    if (e.yearOnly && (y1 === null || y1 === y0) && e.end !== null) {
      if (SUMMER.test(own)) set(e, { start: ym(y0, 6), end: ym(y0, 9), why: `„${quote(e.descriptionText, own.match(SUMMER)![0])}”` });
      else if (WINTER.test(own)) set(e, { start: ym(y0 - 1, 12), end: ym(y0, 3), why: `„${quote(e.descriptionText, own.match(WINTER)![0])}”` });
    }
  });
  return out;
}

const JUNIOR_KITCHEN = /\b(?:chef de partie|demi[- ]chef|commis|stagiar|trainee)\b/i;
const SENIOR_KITCHEN = /\b(?:head chef|sous[- ]?chef|executive chef|chef de cuisine)\b/i;

/**
 * A stage the CV doesn't call one: a single year as Chef de Partie in an
 * awarded kitchen, after having run kitchens. Marked "probably", to confirm.
 */
export function guessStages(entries: ParsedEntry[]): ParsedEntry[] {
  return entries.map((e) => {
    if (e.kind.value !== "job" || !e.start || !e.end || e.start.slice(0, 4) !== e.end.slice(0, 4)) return e;
    if (!JUNIOR_KITCHEN.test(e.title.value) || !e.recognitions.length) return e;
    const ranBefore = entries.some((x) => x !== e && x.start && x.start < e.start! && SENIOR_KITCHEN.test(x.title.value));
    const siblingStage = entries.some((x) => x !== e && x.kind.value === "stagiu" && x.start?.slice(0, 4) === e.start!.slice(0, 4));
    if (!ranBefore && !siblingStage) return e;
    return { ...e, kind: { value: "stagiu" as const, confidence: 0.6, candidates: ["job"] } };
  });
}

