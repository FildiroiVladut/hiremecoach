import { search, searchFields } from "@/lib/esco/index";
import { fieldById } from "@/data/esco/fields";

/**
 * Fields and occupations by what someone types (round 5, E3 / W3): the Dial's
 * "+ Adaugă un domeniu" and the role tile's "ALTUL". An empty query lists the
 * fields that are not on the wheel by default; no match still answers with the
 * nearest occupations, so the list is never empty.
 */
export function GET(request: Request) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 80).trim();
  if (q.length < 2) {
    const fields = searchFields("").filter((f) => !fieldById(f.id)?.core);
    return Response.json({ fields, occupations: [], nearest: false });
  }
  const fields = searchFields(q).slice(0, 5);
  let occupations = search(q, 7);
  let nearest = false;
  if (!occupations.length && !fields.length) {
    // Trigrams of the query against every label, loosely: the three closest.
    occupations = search(q.slice(0, Math.max(3, Math.ceil(q.length * 0.6))), 3);
    nearest = true;
  }
  return Response.json({ fields, occupations: occupations.map(({ id, label, field }) => ({ id, label, field })), nearest });
}
