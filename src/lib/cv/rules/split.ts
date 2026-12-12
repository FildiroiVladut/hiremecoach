import { foldPlace } from "@/lib/geo/types";
import { GROUP_SEP, GROUP_TITLE, groupedRoles } from "./group";
import { recognitionsIn, recognitionsMentioned } from "./recognitions";
import { field, type ParsedEntry } from "./types";
import PLACES from "./dictionaries/places.json";
import { BULLET, sentences as splitSentences, trimPunct } from "./text";
import { findPeriod, findSinglePoint, type PeriodHit } from "./dates";
import { kindFor, STAGE_START } from "./entries";
import { hasRoleWord, isOnlyPlace } from "./signals";
import { splitTitleLine } from "./titleLine";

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

// ---------- segments with their own periods (round 5, U5) ----------

/** Splits on a separator outside brackets. */
function outside(s: string, sep: RegExp): string[] {
  const out: string[] = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const m = s.slice(i).match(sep);
      if (m && m.index === 0) {
        out.push(s.slice(last, i));
        last = i + m[0].length;
        i = last - 1;
      }
    }
  }
  out.push(s.slice(last));
  return out.map((x) => x.trim()).filter(Boolean);
}

interface Segment {
  text: string;
  hit: PeriodHit | null;
  /** The words of the period, to cut out of the text. */
  periodText: string;
}

/** The period a segment carries: in brackets first ("(2012–14)", "(July 2015)", "(2 săptămâni, 2009)"), else in its words ("vara 2005 la …"). */
function periodOf(text: string): Segment {
  for (const m of text.matchAll(/\(([^()]*)\)/g)) {
    const inner = m[1];
    const hit = findPeriod(inner) ?? findSinglePoint(inner.replace(/^.*,\s*/, "")) ?? findSinglePoint(inner);
    if (hit) return { text, hit, periodText: m[0] };
  }
  const hit = findPeriod(text);
  return { text, hit, periodText: hit ? hit.text : "" };
}

const UNLABELLED = /^(?:(?:\d+\s+(?:luni|lun[aă]|months?|s[aă]pt[aă]m[aâ]ni|weeks?)|(?:vara|summer)(?:\s+(?:19|20)\d{2})?)\s+)?(?:la|at)\s+(?=[\p{Lu}„"“])/u;
const LEARNED = /am [iî]nv[aă][tț]at meseria|learned the trade|ca ucenic|as an? apprentice/iu;

/** One segment → a role, or null when it names no role and no firm (karting results, a hobby). */
function roleOf(seg: Segment, parent: ParsedEntry): ParsedEntry | null {
  let text = seg.periodText ? seg.text.replace(seg.periodText, " ") : seg.text;
  text = text.replace(BULLET, "").replace(/\s+/g, " ").replace(/\s+([.,;:])/g, "$1").replace(/[.;]\s*$/, "").trim();
  // "Role, Firm (period) — note" / "Role (period): note"
  const [headRaw, ...rest] = outside(text, /\s+[—–]\s+|:\s+/);
  // "HR Business Partner , promovată": the gap the period left, and a lowercase note after the role.
  const head = trimPunct((headRaw ?? "").replace(/\s+,/g, ",").replace(/,\s+\p{Ll}[^,]*$/u, ""));
  let note = trimPunct(rest.join(" — "));
  let title = "";
  let org = "";
  let place = "";
  let kind: ParsedEntry["kind"] | null = null;
  // "vara 2005 la BRV Bank, …", "3 luni la Telemetrix Data SRL, Brașov", "la Service Auto Moldovan din Pitești am învățat meseria"
  const unl = head.match(UNLABELLED);
  if (unl) {
    const after = head.slice(unl[0].length);
    const name = after.match(/^[\p{Lu}„"“][^,;]*?(?=\s+(?:am|unde|where|pentru|for)\s|,|$)/u)?.[0] ?? after;
    const din = name.match(/^(.*?)\s+din\s+([\p{Lu}][\p{L}-]+)$/u);
    org = trimPunct(din && isOnlyPlace(din[2]) ? din[1] : name);
    place = din && isOnlyPlace(din[2]) ? din[2] : (after.slice(name.length).match(/^,\s*([\p{Lu}][\p{L}-]+)/u)?.[1] ?? "");
    if (place && !isOnlyPlace(place)) place = "";
    note = trimPunct([after.slice(name.length).replace(/^,\s*[\p{Lu}][\p{L}-]+/u, ""), note].filter((x) => x.trim()).join(" — "));
    const apprentice = LEARNED.test(seg.text);
    title = apprentice ? "Ucenic" : "Stagiu";
    kind = field("stagiu", 0.75);
  } else {
    const line = splitTitleLine(head);
    if (line) {
      title = line.title;
      org = line.organization;
      place = line.location;
    } else if (hasRoleWord(head)) {
      title = trimPunct(head.replace(/\s+(?:pentru|for|cu|with)\s+.*$/iu, ""));
      title = title.charAt(0).toUpperCase() + title.slice(1);
    } else return null;
  }
  if (!title) return null;
  if (!org && parent.organization.value && !parent.container && !GROUP_TITLE.test(parent.title.value)) {
    org = parent.organization.value;
    place ||= parent.location.value;
  }
  kind ??= kindFor(parent.section === "experience" ? "experience" : parent.section, `${title} ${headRaw}`);
  const hit = seg.hit;
  return {
    ...parent,
    kind,
    title: field(title, 0.85),
    organization: field(org, org ? 0.8 : 0),
    location: field(place, place ? 0.8 : 0),
    period: hit ? field(hit.text.trim(), Math.min(0.85, hit.confidence)) : field(parent.period.value, Math.min(parent.period.confidence, 0.5)),
    start: hit ? hit.start : parent.start,
    end: hit ? (hit.ongoing ? null : hit.end) : parent.end,
    ongoing: hit ? hit.ongoing : parent.ongoing,
    yearOnly: hit ? hit.yearOnly : parent.yearOnly,
    summary: field(note ? note.charAt(0).toUpperCase() + note.slice(1) : "", note ? 0.7 : 0),
    result: note && /\d/.test(note.replace(/\b(19|20)\d{2}\b/g, "")) ? note : "",
    descriptionText: note,
    descriptionLength: note.length,
    container: undefined,
    recognitions: [],
    guess: undefined,
    secondedFrom: undefined,
  };
}

/**
 * An entry whose description lists roles that each carry their own period:
 * "Earlier career 2010 – 2015" over "Paralegal, Cabinet X (2012–14) — …;
 * Legal assistant, Ministerul Y (vara 2011); …", or a promotion
 * "HR Generalist → HR Business Partner" over "HR Generalist (03.2012 – 05.2014): …".
 * Splits on ";" and bullets, never inside brackets. Needs 2 dated roles (1 under a
 * container title); the container's own period is only the fallback.
 */
function segments(e: ParsedEntry): ParsedEntry[] | null {
  const text = e.descriptionText;
  if (!text) return null;
  const parts = outside(text.replace(/(^|\s)[-–]\s(?=\p{Lu})/gu, "$1• "), /\s*[;•]\s*/).map(periodOf);
  const dated = parts.filter((p) => p.hit);
  const container = GROUP_TITLE.test(e.title.value.trim()) || !!e.container || /\s(?:→|->)\s/.test(e.title.value);
  if (dated.length < (container ? 1 : 2)) return null;
  // Outside a container every dated part must open with a role: a list of dated achievements is not a list of jobs.
  if (!container && dated.some((p) => !hasRoleWord(p.text.split(/[(,:]/)[0]))) return null;
  const roles = dated.map((p) => roleOf(p, e)).filter((r): r is ParsedEntry => !!r);
  if (roles.length < (container ? 1 : 2)) return null;
  // Undated parts ("Ran the annual performance cycle…") stay with the most recent role.
  const loose = parts.filter((p) => !p.hit).map((p) => trimPunct(p.text.replace(BULLET, ""))).filter((x) => x.length > 20);
  if (loose.length) {
    const latest = [...roles].sort((a, b) => (b.start ?? "").localeCompare(a.start ?? ""))[0];
    latest.summary = field([latest.summary.value, ...loose].filter(Boolean).join(". ").slice(0, 420), 0.7);
  }
  return roles;
}

/** "Practică la Dacia Mioveni, atelierul de reparații (2 săptămâni, 2009)." inside a school or a job: a stage of its own. */
function hiddenStages(e: ParsedEntry): ParsedEntry[] {
  if (!e.descriptionText || e.container) return [e];
  const parts = outside(e.descriptionText, /\s*[•]\s*|(?<=[.;])\s+(?=\p{Lu})/u);
  const stages = parts.filter((p) => STAGE_START.test(p)).map(periodOf).filter((p) => p.hit);
  if (!stages.length) return [e];
  const roles = stages
    .map((p) => {
      const r = roleOf({ ...p, text: p.text.replace(/^([^,(]*?)\s+la\s+/u, "$1, ") }, { ...e, organization: field("", 0), location: field("", 0), container: true });
      return r ? ({ ...r, kind: field<ParsedEntry["kind"]["value"]>("stagiu", 0.8), section: "experience" } as ParsedEntry) : null;
    })
    .filter((r): r is ParsedEntry => r !== null);
  if (!roles.length) return [e];
  const kept = parts.filter((p) => !stages.some((s) => s.text === p)).join(" ");
  return [{ ...e, descriptionText: kept, descriptionLength: kept.length }, ...roles];
}

/** One entry, or the several jobs it holds. */
export function splitEntry(e: ParsedEntry): ParsedEntry[] {
  const own = segments(e);
  if (own) return own.map(school);
  return hiddenStages(e).flatMap((x) => (grouped(x) ?? placements(x) ?? [x]).map(school));
}
