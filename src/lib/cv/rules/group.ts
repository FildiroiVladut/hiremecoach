import ROLES from "./dictionaries/roles.json";
import { trimPunct, wordsMatcher } from "./text";
import { field, type ParsedEntry } from "./types";

/**
 * Grouped entries: "Earlier career 2017 – 2020" followed by
 * "Chef de Partie, Kaiamo · Cook, Koketerie · Line Cook, Hard Rock Cafe".
 * Several roles share one period, so they stay one entry (their years can't be
 * told apart), with the roles and places joined by " · ". The analysis reads
 * that separator as several roles, never as one job called "Earlier career".
 */

export const GROUP_SEP = " · ";

export const GROUP_TITLE =
  /^(?:earlier|previous|prior|other|additional|selected)\s+(?:career|experience|roles|positions|work|jobs)\b|^experien[tț](?:a|ă|e)\s+(?:anterioar|anterioare|timpuri)|^alte\s+(?:experien|joburi|roluri)|^roluri\s+anterioare|^(?:înainte|inainte)\b|^early\s+career\b|^stagii\s+(?:[șs]i|and)\s+(?:începuturi|inceputuri)|^(?:începuturi|inceputuri)\b|^primele\s+joburi/i;

const hasRoleWord = wordsMatcher(ROLES.keywords);

interface GroupedRole {
  role: string;
  organization: string;
}

/** "Title, Place (notes)" / "Title at Place" / "Title — Place" → its parts, if the first one is a role. */
function readItem(item: string): GroupedRole | null {
  const clean = trimPunct(item.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " "));
  const m = clean.match(/^(.+?)(?:,\s+|\s+(?:at|@|la)\s+|\s+[—–-]\s+)(.+)$/i);
  const role = trimPunct(m ? m[1] : clean);
  if (!role || role.split(" ").length > 5 || !hasRoleWord(role)) return null;
  return { role, organization: m ? trimPunct(m[2]) : "" };
}

/** The roles listed in a grouped entry's text, or null when it isn't a list of at least `min` roles. */
export function groupedRoles(text: string, min = 2): GroupedRole[] | null {
  // Notes in brackets may hold the same separator: "(50 Best · JRE)".
  const items = text
    .replace(/\([^)]*\)/g, " ")
    .split(/\s+·\s+|;\s*|\n+|\s+\|\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const roles = items.map(readItem);
  if (roles.length < min || roles.some((r) => !r)) return null;
  return roles as GroupedRole[];
}

/** Turns an "Earlier career" entry into one grouped entry whose title lists its roles. */
export function ungroup(e: ParsedEntry): ParsedEntry {
  const named = GROUP_TITLE.test(e.title.value.trim());
  if (!named && e.title.confidence >= 0.5 && e.title.value) return e;
  const roles = groupedRoles(e.summary.value) ?? groupedRoles(e.result);
  if (!roles) return e;
  const orgs = roles.map((r) => r.organization).filter(Boolean);
  return {
    ...e,
    title: field(roles.map((r) => r.role).join(GROUP_SEP), 0.9),
    organization: field(orgs.join(GROUP_SEP), orgs.length ? 0.85 : 0),
    location: field("", 0),
  };
}
