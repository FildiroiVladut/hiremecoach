import { maskDates } from "./rules/dates";
import { fold } from "./rules/text";
import { fmtNumber } from "@/lib/dates";

/**
 * Measured facts in what a source says about a job: team size, covers,
 * guests, money, percentages, ratings, counts and time saved. Pure; dates,
 * periods and durations are masked first, so "2019–2021" is never a fact.
 */

export type FactKind = "people" | "volume" | "money" | "percent" | "rating" | "count" | "time";

export interface Fact {
  /** The sentence that states it, as written. */
  text: string;
  value: number;
  /** The word that says what was counted, as written ("persoane", "covers"); "%" or the currency for money. */
  unit: string;
  kind: FactKind;
  /** The source id. */
  from: string;
}

/** Strongest first: what a proposed metric picks. */
export const FACT_PRIORITY: FactKind[] = ["people", "volume", "money", "rating", "percent", "count", "time"];

// Cues on folded text (lower case, no diacritics).
const PEOPLE = /^(?:persoane|persoana|oameni|angajati|membri|bucatari|ospatari|people|persons?|staff|employees|reports|cooks|chefs|members|person|strong)\b/;
const PEOPLE_BEFORE = /(?:echipa|echipe|brigada|brigade|team|staff|oameni)\s+(?:de\s+|of\s+)?(?:peste\s+|over\s+|~\s*)?$/;
const VOLUME = /^(?:covers?|guests?|invitati|portii|pax|mese|clienti|customers?|clients?|orders?|comenzi|tickets?|users?|utilizatori|vizitatori|visitors|participanti|participants|locuri|seats?|porti[ei])\b/;
const MONEY_AFTER = /^(?:€|eur\b|euro\b|lei\b|ron\b|\$|usd\b|k\b|mil\b|milioane\b|million\b|mii\b)/;
const MONEY_BEFORE = /(?:€|\$|eur|ron|lei|buget(?:ul)?|budget|revenue|venituri|cifra de afaceri|vanzari de|sales of)\s*(?:de\s+|of\s+)?$/;
const PERCENT = /^(?:%|la suta\b|procent|percent)/;
const RATING_AFTER = /^(?:\/\s*(?:5|10)\b|★|stele\b|stars?\b|ratings?\b|on (?:google|tripadvisor))/;
const RATING_BEFORE = /(?:rating|ratinguri|scor|score|nota|tripadvisor|google)\s*(?:de\s+|of\s+)?$/;
const COUNT = /^(?:evenimente|events?|proiecte|projects?|locatii|locations?|restaurante|restaurants?|deschideri|openings?|meniuri|menus?|branduri|brands?|feluri|dishes|retete|recipes|cursuri|courses|nunti|weddings?|conferinte|conferences?|unitati|units?|magazine|stores?|hoteluri|hotels?)\b/;
const TIME = /^(?:min|minute|minutes|ore|hours?|h\b|zile|days?)/;
const TIME_BEFORE = /(?:redus|reduced|cut|scazut|scurtat|shortened)\b[^.]{0,40}$/;

const NUMBER = /(?:peste|over|aprox\.?|about|~)?\s*(\d{1,3}(?:[.,  ]\d{3})+(?!\d)|\d+(?:[.,]\d+)?)(\+)?/giu;

/** "1.200" and "1,200" are thousands; "4.8" and "4,8" are decimals. */
function valueOf(raw: string): number {
  if (/^\d{1,3}(?:[.,  ]\d{3})+$/.test(raw)) return Number(raw.replace(/[.,  ]/g, ""));
  return Number(raw.replace(",", "."));
}

const sentencesOf = (text: string) =>
  text
    .split(/(?<=[.!?;])\s+|\n+|\s+[•·]\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** The word after the number, as written: "persoane", "covers". */
const wordAt = (s: string, at: number) => s.slice(at).match(/^[\p{L}%€$★/]+/u)?.[0] ?? "";

export function extractFacts(text: string, from: string): Fact[] {
  const out: Fact[] = [];
  for (const sentence of sentencesOf(text)) {
    const masked = maskDates(sentence);
    const folded = fold(masked);
    for (const m of masked.matchAll(NUMBER)) {
      const raw = m[1];
      const value = valueOf(raw);
      if (!Number.isFinite(value)) continue;
      const start = m.index! + m[0].indexOf(raw);
      const end = start + raw.length + (m[2]?.length ?? 0);
      // "15-person", "100+ covers", "4.8/5": a hyphen or space may sit between.
      const gap = folded.slice(end).match(/^[\s-]*(?:de\s+)?/)![0].length;
      const after = folded.slice(end + gap);
      const before = folded.slice(Math.max(0, start - 40), start).replace(/\s+$/, " ");
      const unitAfter = wordAt(masked, end + gap);
      let kind: FactKind | null = null;
      let unit = unitAfter;
      if (PERCENT.test(after) || masked[end] === "%") [kind, unit] = ["percent", "%"];
      else if (RATING_AFTER.test(after) || (RATING_BEFORE.test(before) && value <= 10)) [kind, unit] = ["rating", "rating"];
      else if (MONEY_AFTER.test(after)) kind = "money";
      else if (MONEY_BEFORE.test(before)) [kind, unit] = ["money", before.match(/€|\$|eur|ron|lei/)?.[0] ?? "buget"];
      else if (TIME_BEFORE.test(before) && TIME.test(after)) kind = "time";
      else if (PEOPLE.test(after)) kind = "people";
      else if (VOLUME.test(after)) kind = "volume";
      else if (COUNT.test(after)) kind = "count";
      else if (PEOPLE_BEFORE.test(before)) [kind, unit] = ["people", "people"];
      if (!kind) continue;
      out.push({ text: sentence.replace(/[\s.;,]+$/, ""), value, unit, kind, from });
    }
  }
  return out;
}

/** Union of facts, one per (kind, value): the longer sentence wins. */
export function unionFacts(lists: Fact[][]): Fact[] {
  const by = new Map<string, Fact>();
  for (const f of lists.flat()) {
    const key = `${f.kind}:${f.value}`;
    const had = by.get(key);
    if (!had || f.text.length > had.text.length) by.set(key, f);
  }
  return [...by.values()];
}

/** The strongest fact: people > volume > money > rating > percent > count > time, then the higher value. */
export function strongestFact(facts: Fact[]): Fact | null {
  return [...facts].sort((a, b) => FACT_PRIORITY.indexOf(a.kind) - FACT_PRIORITY.indexOf(b.kind) || b.value - a.value)[0] ?? null;
}

/** As a metric: "15 persoane", "100+ covers", "4.8 rating", "18%". */
export function metricOf(f: Fact): string {
  const n = f.text.match(new RegExp(`(?:peste |over |~)?${String(f.value).replace(".", "[.,]")}\\+?`))?.[0] ?? String(f.value);
  const num = /\d{4,}/.test(String(f.value)) ? fmtNumber(f.value) : n;
  if (f.kind === "percent") return `${num}%`;
  if (f.kind === "rating") return `${num} rating`;
  return `${num} ${f.unit}`.trim();
}
