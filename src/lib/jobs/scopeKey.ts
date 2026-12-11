import { createHash } from "node:crypto";
import { COUNTRY, type JobScope } from "./sources/types";

/** G3: what a search is limited to, and the key its cached feed is kept under. Pure. */

/** What makes a feed: the queries asked, the city, the scope. A new profile or scope is a new feed. */
export const feedHash = (queries: readonly string[], city: string | null, scope: JobScope) =>
  createHash("sha1").update(JSON.stringify([queries.map((r) => r.toLowerCase()), city?.toLowerCase() ?? "", scope.remote, scope.abroad, [...scope.countries].sort(), [...(scope.off ?? [])].sort()])).digest("hex").slice(0, 16);

/** "România + Italia, Germania · remote · fără Careerjet": what the search is limited to (G3). */
export function filtersLine(scope: JobScope, possible: readonly { id: string; name: string }[]): string {
  const places = ["România", ...(scope.abroad ? scope.countries.map((c) => COUNTRY[c]?.ro ?? c.toUpperCase()) : [])];
  const parts = [places.length > 1 ? `${places[0]} + ${places.slice(1).join(", ")}` : places[0]];
  if (scope.remote) parts.push("remote");
  const off = possible.filter((s) => scope.off?.includes(s.id)).map((s) => (s.id === "ats" ? "site-uri de firme" : s.name));
  if (off.length) parts.push(`fără ${off.join(", ")}`);
  return parts.join(" · ");
}
