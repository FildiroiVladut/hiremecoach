import { z } from "zod";

/** A place picked from the list: never typed free, so job filters can trust it. */
export const PLACE_TYPES = ["city", "region", "country", "eu", "remote"] as const;

export const PlaceSchema = z.object({
  name: z.string().min(1),
  /** ISO 3166-1 alpha-2; "EU" for "Oriunde în UE", "" for "Remote". */
  countryCode: z.string().max(2),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  type: z.enum(PLACE_TYPES),
});
export type Place = z.infer<typeof PlaceSchema>;

export const REMOTE_PLACE: Place = { name: "Remote", countryCode: "", lat: null, lng: null, type: "remote" };
export const EU_PLACE: Place = { name: "Oriunde în UE", countryCode: "EU", lat: null, lng: null, type: "eu" };

/** EU members, for "Oriunde în UE". */
export const EU_COUNTRIES = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV",
  "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
]);

export const foldPlace = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const TYPE_LABEL: Record<Place["type"], string> = { city: "", region: "regiune", country: "țară", eu: "", remote: "" };

/** "București, RO", "Iași · regiune, RO", "Italia · țară". */
export function placeLabel(p: Place): string {
  if (p.type === "remote" || p.type === "eu") return p.name;
  if (p.type === "country") return `${p.name} · țară`;
  return `${p.name}${TYPE_LABEL[p.type] ? ` · ${TYPE_LABEL[p.type]}` : ""}, ${p.countryCode}`;
}

export const placeKey = (p: Place) => `${p.type}:${p.countryCode}:${p.name}`;

/** "București, Remote", or an older answer's text, for sentences. */
export function placesText(about: { locations: Place[]; legacyLocation?: string }): string {
  if (about.locations.length) return about.locations.map((p) => p.name).join(", ");
  return about.legacyLocation || "locația ta";
}
