import PLACES from "./places.json";
import { EU_PLACE, REMOTE_PLACE, foldPlace, type Place } from "./types";

/**
 * Place search over the bundled GeoNames list (CC BY 4.0, see
 * scripts/build-geo.ts). Runs on the server so the 2 MB list never reaches
 * the browser. Diacritics are ignored: "Bucuresti" finds "București".
 */

type Row = [type: "city" | "country" | "region", name: string, cc: string, lat: number, lng: number, pop: number, terms: string];

interface Indexed {
  place: Place;
  pop: number;
  /** Folded name first, then the other names it's known by. */
  keys: string[];
}

let index: Indexed[] | null = null;
function load(): Indexed[] {
  index ??= (PLACES as Row[]).map(([type, name, countryCode, lat, lng, pop, terms]) => ({
    place: { type, name, countryCode, lat, lng },
    pop,
    keys: [foldPlace(name), ...(terms ? terms.split("|") : [])],
  }));
  return index;
}

const TYPE_ORDER = { country: 0, city: 1, region: 2 } as const;

/** How well a key matches: 0 exact, 1 prefix, 2 a later word starts with it, null no match. */
function rank(key: string, q: string): number | null {
  if (key === q) return 0;
  if (key.startsWith(q)) return 1;
  const at = key.indexOf(q);
  if (at > 0 && /[\s\-'(]/.test(key[at - 1])) return 2;
  return null;
}

const SPECIALS: { place: Place; keys: string[] }[] = [
  { place: REMOTE_PLACE, keys: ["remote", "de acasa", "la distanta", "oriunde remote"] },
  { place: EU_PLACE, keys: ["oriunde in ue", "ue", "uniunea europeana", "europa", "anywhere in eu", "eu", "european union"] },
];

export function searchPlaces(query: string, limit = 8): Place[] {
  const q = foldPlace(query).replace(/,.*$/, "").trim();
  const specials = SPECIALS.filter((s) => !q || s.keys.some((k) => rank(k, q) !== null)).map((s) => s.place);
  if (q.length < 2) return specials;
  const hits: { place: Place; score: number; pop: number }[] = [];
  for (const row of load()) {
    let best: number | null = null;
    row.keys.forEach((k, i) => {
      const r = rank(k, q);
      // Other names count a little less than the place's own name.
      if (r !== null) best = Math.min(best ?? 9, r + (i ? 0.5 : 0));
    });
    if (best !== null) hits.push({ place: row.place, score: best, pop: row.pop });
  }
  hits.sort(
    (a, b) =>
      a.score - b.score ||
      // Countries and big cities before villages of the same name.
      Math.log10(b.pop + 1) - Math.log10(a.pop + 1) ||
      TYPE_ORDER[a.place.type as keyof typeof TYPE_ORDER] - TYPE_ORDER[b.place.type as keyof typeof TYPE_ORDER],
  );
  return [...specials, ...hits.slice(0, limit).map((h) => h.place)];
}

/** Places whose name (or another name they're known by) is exactly this text, biggest first. */
export function exactPlaces(text: string): Place[] {
  const q = foldPlace(text);
  if (q.length < 2) return [];
  return load()
    .filter((row) => row.keys.includes(q))
    .sort((a, b) => b.pop - a.pop)
    .map((row) => row.place);
}

/**
 * The places a posting's location names ("Berlin, Germany", "Iași · România"):
 * the first exact hit of each part, cities before regions before countries.
 */
export function resolveLocation(text: string): Place[] {
  const parts = text.split(/[,·|/()•;]+|\s[-–]\s/).map((s) => s.trim()).filter(Boolean);
  const found: Place[] = [];
  for (const part of parts) {
    const hits = exactPlaces(part);
    const pick = hits.find((p) => p.type === "city") ?? hits.find((p) => p.type === "region") ?? hits[0];
    if (pick) found.push(pick);
  }
  return found;
}

/** Distance in km between two places with coordinates. */
export function distanceKm(a: Place, b: Place): number | null {
  if (a.lat === null || a.lng === null || b.lat === null || b.lng === null) return null;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
