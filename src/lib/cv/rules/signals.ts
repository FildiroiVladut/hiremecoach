import COMPANIES from "./dictionaries/companies.json";
import PLACES from "./dictionaries/places.json";
import ROLES from "./dictionaries/roles.json";
import { fold, wordsMatcher } from "./text";

/** What a fragment of a CV header says about itself: a company, a role, a school, a place. Shared by entries.ts and titleLine.ts. */


/** Suffixes that are also ordinary words ("sa", "ii", "ab") only count in capitals: SA, II, AB. */
const AMBIGUOUS = new Set(["sa", "ii", "ag", "ab", "nv", "sc", "oy", "bv", "spa"]);
const bare = (s: string) => s.replace(/\./g, "").toLowerCase();
const shortSuffixes = COMPANIES.suffixes.filter((s) => AMBIGUOUS.has(bare(s)));
const longSuffixes = COMPANIES.suffixes.filter((s) => !AMBIGUOUS.has(bare(s)));
const SHORT_SUFFIX = new RegExp(
  `(?<![\\p{L}])(?:${shortSuffixes.map((s) => s.toUpperCase().replace(/\./g, "\\.?")).join("|")})\\.?(?![\\p{L}])`,
  "u",
);
export const hasSuffix = (s: string) => SHORT_SUFFIX.test(s) || wordsMatcher(longSuffixes.map((x) => x.replace(/\.$/, "")))(s.replace(/\./g, ""));
export const isKnownEmployer = wordsMatcher(COMPANIES.known);
export const hasCompanyWord = wordsMatcher(COMPANIES.keywords);
export const isInstitution = wordsMatcher(COMPANIES.institutions);
export const hasRoleWord = wordsMatcher(ROLES.keywords);
export const hasSeniority = wordsMatcher(ROLES.seniority);
export const isDegree = wordsMatcher(ROLES.degrees);
export const hasProjectWord = wordsMatcher(ROLES.projectWords);
const PLACE_WORDS = [...PLACES.cities, ...PLACES.countries, ...PLACES.remote];
export const placeSet = new Set(PLACE_WORDS.map(fold));
export const SELF = /^(freelance|freelancer|self[- ]employed|independent|pfa|contractor|colaborator|proiect personal|personal project)$/i;

/** Only places: "Bucharest", "Cluj-Napoca, Romania", "Remote". */
export const isOnlyPlace = (s: string) => {
  const parts = fold(s)
    .split(/\s*[,/]\s*|\s+-\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every((p) => placeSet.has(p));
};

