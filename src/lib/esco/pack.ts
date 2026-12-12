import type { Pack } from "@/lib/jobs/pack";
import { fold } from "@/lib/cv/rules/text";
import { escoIndex, neighbours, skillLabel, type Occupation } from "./index";

/**
 * A profession without a hand pack (round 5, E7): an "ESCO pack" built in
 * memory from the person's occupations. Titles RO + EN are the preferred labels
 * and up to 3 alternatives each; the neighbours' preferred labels serve Plan B;
 * skills are the essential skills' Romanian labels. No salary data, the
 * generic pack's sources, links and templates. Server only.
 */

/** The same key as queries.ts gives a canonical title. */
const kebab = (s: string) => fold(s).replace(/ /g, "-");

/** ESCO lists the English labels first, then the Romanian ones from the Romanian preferred label on. */
function split(o: Occupation): { en: string[]; ro: string[] } {
  const at = o.labels.indexOf(fold(o.ro));
  const en = at > 0 ? o.labels.slice(0, at) : o.labels.slice(0, 1);
  const ro = at > 0 ? o.labels.slice(at + 1) : [];
  return { en, ro: [o.ro.toLowerCase(), ...ro] };
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function escoPack(occupationIds: readonly string[], generic: Pack): Pack | null {
  const ix = escoIndex();
  const own = [...new Set(occupationIds)].map((id) => ix.byId.get(id)).filter((o): o is Occupation => !!o);
  if (!own.length) return null;
  const near = own.flatMap((o) => neighbours(o.id, 4).filter((n) => n.jaccard >= 0.12).map((n) => n.occ));
  const all = [...new Map([...own, ...near].map((o) => [o.id, o])).values()];
  const roles: NonNullable<Pack["roles"]> = {};
  const titleAliases: Record<string, string> = {};
  for (const o of all) {
    const { en, ro } = split(o);
    const id = kebab(o.en);
    if (!id || roles[id]) continue;
    roles[id] = {
      titles: { ro: ro.slice(0, 4).map(titleCase), en: en.slice(0, 4).map(titleCase) },
      neighbours: neighbours(o.id, 4)
        .map((n) => kebab(n.occ.en))
        .filter((n) => n !== id),
    };
    for (const l of [...en.slice(0, 4), ...ro.slice(0, 4)]) titleAliases[l] ??= o.en;
  }
  for (const r of Object.values(roles)) r.neighbours = r.neighbours.filter((n) => roles[n]);
  const skillAliases: Record<string, string> = {};
  for (const o of own) for (const s of o.essential.slice(0, 20)) skillAliases[skillLabel(s).toLowerCase()] = skillLabel(s);
  return { ...generic, id: "esco", name: "Meseria ta (ESCO)", domains: [], isco: [], titleAliases, skillAliases, roles, weightBoost: undefined, skillRo: undefined, adjacent: undefined, near: undefined };
}

/**
 * The packs a profile searches with: the hand packs, plus an ESCO pack of the person's occupations
 * that no picked hand pack serves. A lawyer who left "Software" on the Dial from an earlier quiz
 * still searches "consilier juridic", not the raw word "Avocat".
 */
export function packsWithEsco(packs: readonly Pack[], domains: readonly string[], occupationIds: readonly string[]): Pack[] {
  const hand = packs.filter((p) => p.id !== "generic");
  const servedFields = new Set<string>(hand.flatMap((p) => p.domains).filter((d) => domains.includes(d)));
  if (servedFields.size && !occupationIds.length) return [...packs];
  const ix = escoIndex();
  const unserved = occupationIds.filter((id) => !servedFields.has(ix.byId.get(id)?.field ?? ""));
  if (servedFields.size && !unserved.length) return [...packs];
  const generic = packs.find((p) => p.id === "generic");
  const esco = generic ? escoPack(servedFields.size ? unserved : occupationIds, generic) : null;
  return esco ? [esco, ...packs] : [...packs];
}
