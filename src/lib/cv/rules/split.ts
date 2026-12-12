import { foldPlace } from "@/lib/geo/types";
import { GROUP_SEP, GROUP_TITLE, groupedRoles } from "./group";
import { recognitionsIn, recognitionsMentioned } from "./recognitions";
import { field, type ParsedEntry } from "./types";
import PLACES from "./dictionaries/places.json";
import { sentences as splitSentences } from "./text";

/**
 * One CV entry that holds several jobs becomes several blocks:
 * - "Earlier career 2017 – 2020: Chef de Partie, Kaiamo · Cook, Koketerie · Line Cook, Hard Rock Cafe";
 * - "Chef de Partie · Fine-dining placements, Italy 2026" over "La Ripa, Puglia … · ’Nni Lausta, Sicily …".
 * The shared period is kept, marked for checking, with a suggested split the person confirms.
 */

const placeSet = new Set([...PLACES.cities, ...PLACES.countries].map((p) => foldPlace(p)));
const isPlace = (s: string) => placeSet.has(foldPlace(s.trim()));

const year = (ym: string) => Number(ym.slice(0, 4));

/** Sentences of a description that name a venue go to it; the others to every block. */
function sentencesFor(text: string, name: string, others: string[]): string {
  const sentences = splitSentences(text);
  const own = sentences.filter((s) => foldPlace(s).includes(foldPlace(name)));
  const shared = sentences.filter((s) => !others.some((o) => foldPlace(s).includes(foldPlace(o))) && !foldPlace(s).includes(foldPlace(name)));
  const joined = [...own, ...shared].join(" ").slice(0, 420);
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

/**
 * Splits a period of whole years among n roles listed newest first, as CVs list
 * them: "2017 – 2020" over three roles → 2019–2020, 2018–2019, 2017–2018.
 */
function evenSplit(e: ParsedEntry, n: number): { start: number; end: number }[] {
  const from = e.start ? year(e.start) : null;
  const to = e.end ? year(e.end) : e.ongoing ? new Date().getFullYear() : null;
  if (from === null || to === null || to <= from) return [];
  const step = (to - from) / n;
  return Array.from({ length: n }, (_, k) => {
    const i = n - 1 - k;
    return { start: Math.round(from + i * step), end: Math.round(from + (i + 1) * step) };
  });
}

function grouped(e: ParsedEntry): ParsedEntry[] | null {
  const titled = GROUP_TITLE.test(e.title.value.trim());
  const joined = e.title.value.includes(GROUP_SEP);
  // "Earlier career" over one line is that one role; a joined title needs its list.
  const min = titled ? 1 : 2;
  const roles = titled || joined ? (groupedRoles(e.descriptionText, min) ?? groupedRoles(e.summary.value, min) ?? groupedRoles(e.result, min)) : null;
  if (!roles || roles.length < min) return titled ? [{ ...e, container: true }] : null;
  const parts = evenSplit(e, roles.length);
  const label = `${e.title.value.includes(GROUP_SEP) ? "rolurile anterioare" : `„${e.title.value}”`} ${e.period.value}`;
  return roles.map((r, k) => {
    // Notes in brackets go with their role: "(200+ covers a night)", "(50 Best Discovery · JRE)".
    const item = e.descriptionText.split(/\s+·\s+(?![^(]*\))/).find((x) => foldPlace(x).includes(foldPlace(r.organization || r.role))) ?? "";
    const note = item.match(/\(([^)]*)\)/)?.[1] ?? "";
    const badges = note ? (recognitionsIn(note) ?? []) : [];
    return {
      ...e,
      title: field(r.role, 0.9),
      organization: field(r.organization, r.organization ? 0.85 : 0),
      location: field("", 0),
      // Shared by every role: true but loose, so each block asks for its own years.
      period: field(e.period.value, Math.min(e.period.confidence, 0.5)),
      // The list itself is the description: only a note of its own says more.
      summary: field(note && !badges.length ? note : "", note ? 0.6 : 0),
      result: note && /\d/.test(note) && !badges.length ? note : "",
      recognitions: badges,
      guess: parts[k] ? { start: String(parts[k].start), end: String(parts[k].end), why: `Am împărțit ${label} în ordinea din CV.` } : undefined,
    };
  });
}

const VENUE = /^(.+?),\s*([\p{Lu}][\p{L}' -]+?)(?:\s+(.*))?$/u;

const PLACEMENTS = /placements|stag(?:e|ii)\b|internships/i;

function placements(e: ParsedEntry): ParsedEntry[] | null {
  if (!/placement|stag(?:e|ii|iu)|internship/i.test(`${e.organization.value} ${e.title.value}`)) return null;
  // Several stages without their kitchens' names: one stage block that stands for them.
  const many = PLACEMENTS.test(`${e.organization.value} ${e.title.value}`);
  const unsplit: ParsedEntry = { ...e, kind: field("stagiu", 0.85), container: many };
  const segments = e.descriptionText.split(/\s+·\s+|\n/);
  const venues: { name: string; place: string; badges: string[] }[] = [];
  for (const seg of segments) {
    const m = seg.match(VENUE);
    const place = m?.[2]?.trim().split(/\s+(?=[A-Z]{3,})/)[0] ?? "";
    if (m && isPlace(place)) {
      const tail = seg.slice(seg.indexOf(place) + place.length).trim();
      venues.push({ name: m[1].trim(), place, badges: recognitionsMentioned(tail.split(/[.;]/)[0]) });
    } else if (venues.length && recognitionsIn(seg)) venues[venues.length - 1].badges.push(...recognitionsIn(seg)!);
    else if (venues.length) break;
  }
  if (venues.length < 2) return [unsplit];
  const names = venues.map((v) => v.name);
  return venues.map((v) => ({
    ...e,
    kind: field("stagiu", 0.85),
    organization: field(v.name, 0.85),
    location: field(v.place, 0.8),
    period: field(e.period.value, Math.min(e.period.confidence, 0.5)),
    summary: field(sentencesFor(e.descriptionText.replace(/^[^.]*?(?=[A-Z][a-z]+ the |Ran |Rotated )/, ""), v.name, names.filter((x) => x !== v.name)), 0.6),
    recognitions: [...new Set(v.badges.map((b) => b.replace(/^MICHELIN$/, "MICHELIN Guide")))],
  }));
}

const SCHOOL = /(?:University|Universitatea|Academy|Academia|College|Colegiul|Institute|Institutul|Polytechnic|Politehnica|School|Școala|Scoala)\b/u;

/**
 * "Bachelor's Degree, Faculty of … Informatics Bucharest University of Economic Studies"
 * with no school read apart: the school is the tail from the place before
 * "University" (or "University" itself) to the end.
 */
function school(e: ParsedEntry): ParsedEntry {
  if (e.kind.value !== "curs" || e.organization.value.trim()) return e;
  const t = e.title.value;
  const m = t.match(SCHOOL);
  if (!m || m.index === undefined || m.index === 0) return e;
  let at = m.index;
  // "Universitatea Babeș-Bolyai": the school's own name comes after; "Bucharest University": the place before it.
  const before = t.slice(0, at).trim().split(/\s+/);
  const last = before[before.length - 1]?.replace(/[,.]$/, "") ?? "";
  if (last && isPlace(last)) at = t.lastIndexOf(last, at);
  const title = t.slice(0, at).replace(/[\s,;–-]+$/, "").trim();
  const org = t.slice(at).trim();
  if (!title || org.split(/\s+/).length < 2) return e;
  return { ...e, title: field(title, e.title.confidence), organization: field(org, 0.85) };
}

/** One entry, or the several jobs it holds. */
export function splitEntry(e: ParsedEntry): ParsedEntry[] {
  return (grouped(e) ?? placements(e) ?? [e]).map(school);
}
