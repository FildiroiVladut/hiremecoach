import { CORE_FIELDS, fieldById, isFieldId, type FieldId } from "@/data/esco/fields";
import type { DialField } from "@/components/DomainDial";
import type { Draft } from "./draft";

/**
 * The Dial with the person's own slices (round 5, W1–W4): the 12 core fields
 * plus at most 4 added ones, kept in `wheelExtra` whether picked or not.
 */

export const MAX_EXTRA = 4;

export function wheelFields(d: Pick<Draft, "wheelExtra">): DialField[] {
  const extra = (d.wheelExtra ?? []).filter(isFieldId).map((id) => fieldById(id)!).filter((f) => !f.core);
  return [...CORE_FIELDS, ...extra];
}

/** Adds a field's slice (selected) and, for an occupation, seeds that role as Plan B ("deschis și la"). */
export function addToWheel(d: Draft, field: FieldId, occupation: { id: string; label: string } | null = null): Draft {
  const core = fieldById(field)?.core;
  const extra = d.wheelExtra ?? [];
  if (!core && !extra.includes(field) && extra.length >= MAX_EXTRA) return d;
  const wheelExtra = core || extra.includes(field) ? extra : [...extra, field];
  const domains = d.domains.includes(field) ? d.domains : [...d.domains, field];
  let goals = d.goals;
  const roles = d.goals.targetRoles ?? [];
  if (occupation && !roles.some((r) => r.roleId === occupation.label) && roles.filter((r) => r.tier === "B").length < 4)
    goals = { ...d.goals, targetRoles: [...roles, { roleId: occupation.label, tier: "B" as const }] };
  const wheelSeeds = occupation ? { ...(d.wheelSeeds ?? {}), [field]: occupation.label } : d.wheelSeeds;
  return { ...d, wheelExtra, domains, goals, ...(wheelSeeds ? { wheelSeeds } : {}) };
}

/** ✕ SCOATE: the slice leaves the wheel and the selection. */
export function removeFromWheel(d: Draft, field: string): Draft {
  const seeds = { ...(d.wheelSeeds ?? {}) };
  delete seeds[field];
  return { ...d, wheelExtra: (d.wheelExtra ?? []).filter((x) => x !== field), domains: d.domains.filter((x) => x !== field), wheelSeeds: seeds };
}

/** The hub's line for a seeded slice: "JURIDIC · AVOCAT". */
export const seedLine = (d: Pick<Draft, "wheelSeeds">, field: string) => {
  const seed = d.wheelSeeds?.[field];
  return seed ? `${fieldById(field)?.short ?? field} · ${seed}`.toUpperCase() : null;
};

export interface FieldProposal {
  field: FieldId;
  name: string;
  /** The longest occupation in that field and the years of work there. */
  occupation: string;
  years: number;
}

/**
 * W4: "Din CV: lucrezi în JURIDIC (Avocat, 8 ani). Îl punem pe roată?" — a
 * field with a year or more of work that is not on the wheel, at most 2, never
 * again after NU.
 */
export function fieldProposals(d: Draft, now = new Date()): FieldProposal[] {
  // A field already picked is no question; a core slice that is on the wheel but not picked still is (a new CV in another field).
  const on = new Set<string>(d.domains);
  const byField = new Map<string, { years: number; occ: Map<string, number> }>();
  const year = now.getFullYear() + now.getMonth() / 12;
  for (const e of d.experiences) {
    if (e.kind === "curs" || e.kind === "voluntariat" || !e.occupation || !Number(e.startYear)) continue;
    const start = Number(e.startYear) + ((e.startMonth ?? 1) - 1) / 12;
    const end = e.ongoing || !Number(e.endYear) ? year : Number(e.endYear) + (e.endMonth ?? 12) / 12;
    const y = Math.max(0, end - start);
    const row = byField.get(e.occupation.field) ?? { years: 0, occ: new Map() };
    row.years += y;
    row.occ.set(e.occupation.label, (row.occ.get(e.occupation.label) ?? 0) + y);
    byField.set(e.occupation.field, row);
  }
  return [...byField]
    .filter(([f, r]) => r.years >= 1 && !on.has(f) && !d.wheelDismissed?.includes(f) && isFieldId(f))
    .sort((a, b) => b[1].years - a[1].years)
    .slice(0, 2)
    .map(([f, r]) => ({
      field: f as FieldId,
      name: fieldById(f)!.short,
      occupation: [...r.occ].sort((a, b) => b[1] - a[1])[0][0],
      years: Math.round(r.years),
    }));
}

export const dismissProposal = (d: Draft, field: string): Draft => ({ ...d, wheelDismissed: [...(d.wheelDismissed ?? []), field] });

/**
 * Fields picked on the Dial that the CV shows no work in, when the CV shows work elsewhere:
 * "Software" left from an earlier quiz under a lawyer's CV. The card proposes replacing them.
 */
export function staleDomains(d: Draft): FieldId[] {
  const worked = new Set(d.experiences.filter((e) => e.kind !== "curs" && e.occupation).map((e) => e.occupation!.field));
  if (!worked.size) return [];
  return d.domains.filter((f) => isFieldId(f) && !worked.has(f)) as FieldId[];
}

/** "Înlocuiește": the CV's field instead of the stale ones. */
export const replaceOnWheel = (d: Draft, field: FieldId): Draft => {
  const stale = staleDomains(d);
  return addToWheel({ ...d, domains: d.domains.filter((x) => !stale.includes(x as FieldId)) }, field);
};
