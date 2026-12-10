import type { Fact } from "@/lib/cv/facts";
import { fold } from "@/lib/cv/rules/text";
import { fmtNumber } from "@/lib/dates";
import type { Lang } from "./lang";

/**
 * A fact retold in the CV's language, from its number and what was counted:
 * never the source sentence. Facts whose noun has no translation are dropped.
 */

type Word = { ro: string; en: string };
/** What was counted (folded, singular or plural) → the noun in each language. */
const NOUNS: [RegExp, Word][] = [
  [/^(?:covers?|portii|porti[ei]|meals?|mese)$/, { ro: "porții", en: "covers" }],
  [/^(?:guests?|invitati|pax)$/, { ro: "invitați", en: "guests" }],
  [/^(?:customers?|clients?|clienti)$/, { ro: "clienți", en: "customers" }],
  [/^(?:orders?|comenzi)$/, { ro: "comenzi", en: "orders" }],
  [/^(?:users?|utilizatori)$/, { ro: "utilizatori", en: "users" }],
  [/^(?:visitors|vizitatori)$/, { ro: "vizitatori", en: "visitors" }],
  [/^(?:participants|participanti)$/, { ro: "participanți", en: "participants" }],
  [/^(?:seats?|locuri)$/, { ro: "locuri", en: "seats" }],
  [/^(?:tickets?)$/, { ro: "tichete", en: "tickets" }],
  [/^(?:events?|evenimente)$/, { ro: "evenimente", en: "events" }],
  [/^(?:projects?|proiecte)$/, { ro: "proiecte", en: "projects" }],
  [/^(?:locations?|locatii)$/, { ro: "locații", en: "locations" }],
  [/^(?:restaurants?|restaurante)$/, { ro: "restaurante", en: "restaurants" }],
  [/^(?:openings?|deschideri)$/, { ro: "deschideri", en: "openings" }],
  [/^(?:menus?|meniuri)$/, { ro: "meniuri", en: "menus" }],
  [/^(?:brands?|branduri)$/, { ro: "branduri", en: "brands" }],
  [/^(?:dishes|feluri)$/, { ro: "feluri", en: "dishes" }],
  [/^(?:recipes|retete)$/, { ro: "rețete", en: "recipes" }],
  [/^(?:courses|cursuri)$/, { ro: "cursuri", en: "courses" }],
  [/^(?:weddings?|nunti)$/, { ro: "nunți", en: "weddings" }],
  [/^(?:conferences?|conferinte)$/, { ro: "conferințe", en: "conferences" }],
  [/^(?:units?|unitati)$/, { ro: "unități", en: "units" }],
  [/^(?:stores?|magazine)$/, { ro: "magazine", en: "stores" }],
  [/^(?:hotels?|hoteluri)$/, { ro: "hoteluri", en: "hotels" }],
];
const DAILY = /\b(?:a day|per day|daily|each day|pe zi|zilnic|\/zi|\/day)\b/;
const BRIGADE = /\b(?:brigade|brigada|kitchen team|bucatari)\b/;
/** People are a team the person led only when the sentence says so; else they were served ("for 8–12 people"). */
const LED = /\b(?:led|lead|leading|managed|managing|ran|supervised|coordinated|coordinating|trained|hired|built|grew|condus|conduc|coordonat|coordonez|gestionat|format|angajat|recrutat|team of|echipa de|brigada de)\b/;

/** Whether a "people" fact is a team the person led. */
export const ledTeam = (f: Fact) => f.kind === "people" && LED.test(fold(f.text));

/** The number as the fact wrote it: "100+", "15", "1.200". */
const num = (f: Fact) => `${f.value >= 1000 ? fmtNumber(f.value) : String(f.value).replace(".", ",")}${new RegExp(`${String(f.value).replace(".", "[.,]")}\\+`).test(f.text) ? "+" : ""}`;

/** "o brigadă de 15 oameni", "100+ porții pe zi", "a team of 15", "100+ covers a day"; "" when it can't be said. */
export function factPhrase(f: Fact, lang: Lang): string {
  const t = fold(f.text);
  const n = num(f);
  switch (f.kind) {
    case "people": {
      if (!ledTeam(f)) return lang === "ro" ? `${n} ${f.value >= 20 ? "de " : ""}persoane` : `${n} people`;
      const brigade = BRIGADE.test(t);
      return lang === "ro" ? `${brigade ? "o brigadă" : "o echipă"} de ${n} ${f.value >= 20 ? "de " : ""}oameni` : `${brigade ? "a brigade" : "a team"} of ${n}`;
    }
    case "volume":
    case "count": {
      const noun = NOUNS.find(([re]) => re.test(fold(f.unit)))?.[1];
      if (!noun) return "";
      const daily = DAILY.test(t);
      return lang === "ro" ? `${n} ${f.value >= 20 ? "de " : ""}${noun.ro}${daily ? " pe zi" : ""}` : `${n} ${noun.en}${daily ? " a day" : ""}`;
    }
    case "rating":
      return lang === "ro" ? `rating ${n}` : `a ${n} rating`;
    case "percent":
    case "money":
    case "time":
      // A bare "18%" or "5000 €" says nothing without the sentence around it.
      return "";
  }
}

/** Up to `max` phrases, strongest kinds first, one per kind. */
export function factPhrases(facts: readonly Fact[], lang: Lang, max = 2): string[] {
  const out: string[] = [];
  const kinds = new Set<string>();
  for (const kind of ["people", "volume", "count", "rating"] as const) {
    // The strongest of a kind, whatever order the lines came in: a team led before people served, then the bigger number.
    // A daily rate says more than a total ("100+ a day" over "200+ covers"), so it comes first.
    const daily = (f: Fact) => Number(DAILY.test(fold(f.text)));
    const ofKind = facts.filter((x) => x.kind === kind).sort((x, y) => Number(ledTeam(y)) - Number(ledTeam(x)) || daily(y) - daily(x) || y.value - x.value);
    for (const f of ofKind) {
      if (out.length >= max || kinds.has(kind)) break;
      const p = factPhrase(f, lang);
      if (p && !out.includes(p)) {
        out.push(p);
        kinds.add(kind);
      }
    }
  }
  return out;
}
