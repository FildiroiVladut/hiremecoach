/**
 * SPEC D5: would this person move for work? A guess from the CV, which the
 * jobs page puts as one question ("Ai lucrat și în Italia. Te-ar interesa și
 * joburi de acolo?"), never a silent choice. Pure, no AI.
 *
 * Three signals: work abroad already done; a trade where people often move
 * (kitchens, building sites, transport, care, farms); a foreign language at B1
 * or more. A Bucharest office worker with none of the first two is not asked.
 */

/** Dial fields where moving for work, seasons included, is common. */
export const MOBILE_FIELDS = new Set(["hospitality", "construction", "transport", "health", "agriculture", "trades", "facility"]);
const SPOKEN = ["B1", "B2", "C1", "C2", "nativ"];

export interface MobilityInput {
  /** Country codes (ISO, upper case) of the places named in the CV's experiences. */
  workedIn: string[];
  /** The main lane's field (results.lanes[0].domain). */
  mainField: string | null;
  languages: { code: string; level: string }[];
  /** Whether the person already searches abroad: then nothing is asked. */
  abroad: boolean;
}

export interface MobilityAsk {
  text: string;
  /** Lower case, for the scope: the countries worked in that a source covers, else none (the person picks). */
  countries: string[];
}

const NAME_RO: Record<string, string> = { IT: "Italia", DE: "Germania", AT: "Austria", NL: "Olanda", GB: "Marea Britanie", FR: "Franța", ES: "Spania", BE: "Belgia", CH: "Elveția", PL: "Polonia", GR: "Grecia", MD: "Moldova", IE: "Irlanda", DK: "Danemarca", SE: "Suedia", NO: "Norvegia" };
/** The abroad sources' countries (lib/jobs/sources/types COUNTRY). */
const SEARCHABLE = new Set(["de", "at", "nl", "gb", "it", "fr", "es", "be", "ch", "pl"]);

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} și ${names.at(-1)}` : names[0]);

export function mobilityAsk(m: MobilityInput, home = "RO"): MobilityAsk | null {
  if (m.abroad) return null;
  const abroad = [...new Set(m.workedIn.map((c) => c.toUpperCase()).filter((c) => c && c !== home && c !== "EU"))];
  const foreign = m.languages.filter((l) => l.code !== "ro" && SPOKEN.includes(l.level));
  const countries = abroad.map((c) => c.toLowerCase()).filter((c) => SEARCHABLE.has(c));
  if (abroad.length) {
    const names = abroad.map((c) => NAME_RO[c] ?? c);
    return { text: `Ai lucrat și în ${list(names)}. Te-ar interesa și joburi de acolo?`, countries };
  }
  if (m.mainField && MOBILE_FIELDS.has(m.mainField) && foreign.length) {
    return { text: "În meseria ta se pleacă des la muncă afară, iar tu vorbești limbi străine. Te-ar interesa și joburi în străinătate?", countries: [] };
  }
  return null;
}
