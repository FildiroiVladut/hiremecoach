import { hasCompanyWord, hasRoleWord, hasSuffix, isDegree, isInstitution, isKnownEmployer, isOnlyPlace, SELF } from "./signals";
import { fold, trimPunct } from "./text";

/**
 * The one line above or below a period that names the job, in the forms CVs use:
 *   Role — Firm, City            Senior Associate — Dumitrescu, Vlad & Asociații SCA, București
 *   Role, Specialty — Firm (City office)   Associate, Disputes & Investigations — Halloran Pike LLP (Bucharest office)
 *   Role, Firm — City, Country   Legal team, Northbridge Energy Ltd — London, UK
 *   Role, Firm, City             Sef de santier / Site Manager, Construct Nord SA, Cluj-Napoca
 *   Role la Firm                 Mecanic ajutor la Kart Club Brașov
 *   Degree — School / School — specialization (education)
 * Returns null when the line is none of these, so the scoring in entries.ts decides.
 */

export interface TitleLine {
  title: string;
  organization: string;
  location: string;
  /** "Disputes & Investigations" in "Associate, Disputes & Investigations". */
  specialty: string;
  /** "freelance" before the firm, "(part-time)" after the role. */
  selfEmployed: boolean;
  titleSure: number;
  orgSure: number;
}

/** Text with every bracket's content replaced by the same number of "_", so splits never fall inside brackets. */
function masked(s: string): string {
  let depth = 0;
  let out = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    out += depth > 0 ? "_" : ch;
    if (ch === ")" && depth > 0) depth--;
  }
  return out;
}

/** Splits on a separator found in the masked text, at the same places in the original. */
function splitOutside(s: string, sep: RegExp): string[] {
  const m = masked(s);
  const out: string[] = [];
  let last = 0;
  const re = new RegExp(sep.source, sep.flags.includes("g") ? sep.flags : sep.flags + "g");
  for (const hit of m.matchAll(re)) {
    out.push(s.slice(last, hit.index));
    last = hit.index! + hit[0].length;
  }
  out.push(s.slice(last));
  return out.map((x) => x.trim()).filter(Boolean);
}

const BRACKET = /\s*\(([^()]*)\)\s*$/;
const ACRONYM = /^[\p{Lu}&.\d-]{2,8}$/u;
const OFFICE = /^(.+?)\s+(?:office|birou|sediu)$/i;
const COUNTRY_CODES = new Set("RO MD UK GB DE AT CH FR IT ES PT NL BE LU IE PL CZ SK HU BG GR HR SI RS DK SE NO FI EE LV LT US CA".split(" "));
const CANON: Record<string, string> = { bucharest: "București", bucuresti: "București", "cluj napoca": "Cluj-Napoca" };
const canonPlace = (s: string) => s.split(/\s*,\s*/).map((p) => CANON[fold(p).replace(/-/g, " ")] ?? p).join(", ");

/** A place, a "Bucharest office", a country code, a city with its country code: "Stuttgart (DE)", "Pitești, Argeș". */
function placeOf(s: string): string | null {
  const t = trimPunct(s);
  if (!t) return null;
  if (COUNTRY_CODES.has(t)) return t;
  const office = t.match(OFFICE);
  if (office && isOnlyPlace(office[1])) return canonPlace(office[1]);
  const noBracket = t.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  if (noBracket && isOnlyPlace(noBracket)) return canonPlace(noBracket);
  return null;
}

const capitalWords = (s: string) => (s.replace(/\([^)]*\)/g, " ").match(/(?<![\p{L}])[\p{Lu}„"“][\p{L}’'.-]*/gu) ?? []).length;

/** How much a piece looks like an organization (0 = not at all). */
function orgScore(s: string): number {
  if (hasSuffix(s) || isKnownEmployer(s)) return 3;
  if (isInstitution(s) || /^(?:cabinet|spitalul|universitatea|ministerul|birou|societatea)\b/i.test(fold(s))) return 2.5;
  if (hasCompanyWord(s) && /^[\p{Lu}„"“]/u.test(s)) return 2;
  if (capitalWords(s) >= 2 && /^[\p{Lu}„"“]/u.test(s)) return 1;
  if (ACRONYM.test(s.trim())) return 1;
  return 0;
}

const SURE_ORG = (s: string) => (orgScore(s) >= 2 ? 0.9 : 0.75);

/** An organization as shown: without a descriptive bracket or tail ("(service autorizat VW Group)", "& track days", ", dealer auto"). */
function cleanOrg(raw: string): { org: string; place: string } {
  let org = trimPunct(raw);
  let place = "";
  for (let i = 0; i < 2; i++) {
    const b = org.match(BRACKET);
    if (!b) break;
    const inner = b[1].trim();
    const asPlace = placeOf(inner);
    if (asPlace) place ||= asPlace;
    else if (ACRONYM.test(inner)) break; // "Royal Infirmary (NHS)", "INPPA" stay
    org = org.slice(0, b.index).trim();
  }
  org = org.replace(/\s+&\s+\p{Ll}.*$/u, "");
  // "Service Auto Moldovan din Pitești": the town after a firm's name is its place; a school's "din Cluj-Napoca" is its name.
  const din = org.match(/\s+din\s+([\p{Lu}][\p{L}-]+)$/u);
  if (din && !isInstitution(org) && isOnlyPlace(din[1])) {
    place ||= canonPlace(din[1]);
    org = org.slice(0, din.index).trim();
  }
  return { org: trimPunct(org), place };
}

/** Role side: drops "(part-time)" and keeps the specialty after a comma. */
function cleanRole(raw: string): { title: string; specialty: string; selfEmployed: boolean } {
  let title = trimPunct(raw);
  let selfEmployed = false;
  const b = title.match(BRACKET);
  if (b && /part[- ]time|full[- ]time|remote|freelance|contract|temporar|interim|sezonier|seasonal/i.test(b[1])) {
    selfEmployed = /freelance/i.test(b[1]);
    title = title.slice(0, b.index).trim();
  }
  title = title.replace(/^profil\s+/i, "").replace(/\s+(?:pentru|for)\s+.*$/iu, "");
  const comma = splitOutside(title, /,\s+/);
  const specialty = comma.length > 1 ? comma.slice(1).join(", ") : "";
  return { title: title.charAt(0).toUpperCase() + title.slice(1), specialty, selfEmployed };
}

/** "Org, Department, City" → the organization (joined up to a legal form when one closes it), and the place at the end. */
function orgSide(raw: string): { org: string; location: string; selfEmployed: boolean } {
  let parts = splitOutside(raw, /,\s+/);
  let selfEmployed = false;
  if (parts.length > 1 && SELF.test(parts[0])) {
    selfEmployed = true;
    parts = parts.slice(1);
  }
  const places: string[] = [];
  while (parts.length > 1) {
    const p = placeOf(parts[parts.length - 1]);
    if (!p) break;
    places.unshift(p);
    parts.pop();
  }
  // "Dumitrescu, Vlad & Asociații SCA": a legal form closes the name, commas before it belong to it.
  const closing = parts.findIndex((p, i) => i > 0 && hasSuffix(p) && /^[\p{Lu}]/u.test(p));
  const name = closing > 0 && !hasSuffix(parts[0]) ? parts.slice(0, closing + 1).join(", ") : parts[0];
  const { org, place } = cleanOrg(name);
  return { org, location: places.join(", ") || place, selfEmployed };
}

const SEPARATORS = /\s+[—–]\s+|\s+-\s+|\s+\|\s+|\s+@\s+|\s+(?:at|la)\s+(?=[\p{Lu}„"“])/u;
const STAGE_HEAD = /^(stagiu(?:\s+\p{Ll}+)?|stagiul|practic[aă](?:\s+de\s+var[aă])?|internship|traineeship)\s*:\s*/iu;

export function splitTitleLine(line: string, school = false): TitleLine | null {
  const text = trimPunct(line.replace(/\s+/g, " "));
  if (!text || text.length > 160) return null;
  // "Head Chef · Mornings, Lakeside Country Club", "Chef · Lotus – South East Asian Kitchen": the scoring knows these.
  if (/\s·\s/.test(masked(text))) return null;

  // "Stagiu clinic: Spitalul de Pediatrie Iași, secția Nou-născuți"
  const stage = text.match(STAGE_HEAD);
  if (stage) {
    const side = orgSide(text.slice(stage[0].length));
    if (!side.org) return null;
    return { title: stage[1].charAt(0).toUpperCase() + stage[1].slice(1), organization: side.org, location: side.location, specialty: "", selfEmployed: false, titleSure: 0.85, orgSure: SURE_ORG(side.org) };
  }

  const halves = splitOutside(text, SEPARATORS);
  if (halves.length >= 2) {
    const [left, ...restParts] = halves;
    const right = restParts.join(", ");
    // "Legal team, Northbridge Energy Ltd — London, UK": the right side is the place.
    const rightPlace = placeOf(right) ?? (splitOutside(right, /,\s+/).every((p) => placeOf(p)) ? splitOutside(right, /,\s+/).map((p) => placeOf(p)).join(", ") : null);
    if (rightPlace) {
      const inner = commaForm(left, school);
      if (inner) return { ...inner, location: inner.location || rightPlace };
      return null;
    }
    // Education: "Școala Postliceală X, Iași — asistent medical generalist", "Liceul X — profil Mate-Info".
    // Anywhere: "Crucea Roșie Română — Voluntar" is "Organization — Role".
    const swapped = !school && orgScore(left) >= 2 && !hasRoleWord(left) && hasRoleWord(right) && orgScore(right) < 2;
    if (swapped || (school && orgScore(left) >= 2.5 && !isDegree(left) && orgScore(right) < 2.5)) {
      const side = orgSide(left);
      const role = cleanRole(right);
      return { title: role.title, organization: side.org, location: side.location, specialty: role.specialty, selfEmployed: false, titleSure: 0.8, orgSure: SURE_ORG(side.org) };
    }
    const side = orgSide(right);
    const looksOrg = orgScore(right) > 0 || side.selfEmployed || /^[\p{Lu}„"“]/u.test(side.org);
    if (!looksOrg || !side.org) return null;
    const role = cleanRole(left);
    const roleSure = hasRoleWord(left) || (school && isDegree(left)) ? 0.9 : 0.75;
    return {
      title: role.title,
      organization: side.org,
      location: side.location,
      specialty: role.specialty,
      selfEmployed: side.selfEmployed || role.selfEmployed,
      titleSure: roleSure,
      orgSure: SURE_ORG(side.org),
    };
  }
  return commaForm(text, school);
}

/** "Role, Firm[, Department][, City]": the firm is the first part after the role that looks like one. */
function commaForm(text: string, school: boolean): TitleLine | null {
  const parts = splitOutside(text, /,\s+/);
  if (parts.length < 2) return null;
  const places: string[] = [];
  while (parts.length > 1) {
    const p = placeOf(parts[parts.length - 1]);
    if (!p) break;
    places.unshift(p);
    parts.pop();
  }
  if (parts.length < 2) return null;
  const k = parts.findIndex((p, i) => i > 0 && orgScore(p) >= (i === 1 ? 1 : 2));
  if (k < 1) return null;
  // Before the firm: the role, unless it is itself a firm (then this is "Firm, Department").
  const roleText = parts.slice(0, k).join(", ");
  if (orgScore(parts[0]) >= 2.5 && !hasRoleWord(parts[0]) && !(school && isDegree(parts[0]))) return null;
  const closing = parts.findIndex((p, i) => i > k && hasSuffix(p) && /^[\p{Lu}]/u.test(p));
  const name = closing > k && !hasSuffix(parts[k]) ? parts.slice(k, closing + 1).join(", ") : parts[k];
  const { org, place } = cleanOrg(name);
  const role = cleanRole(roleText);
  if (!org || !role.title) return null;
  return {
    title: role.title,
    organization: org,
    location: places.join(", ") || place,
    specialty: role.specialty,
    selfEmployed: role.selfEmployed,
    titleSure: hasRoleWord(roleText) ? 0.9 : 0.7,
    orgSure: SURE_ORG(org),
  };
}
