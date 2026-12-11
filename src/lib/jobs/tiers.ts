import type { Pack } from "./pack";
import type { RoleLite } from "./feed";
import { fold, resolveRole } from "./queries";

/**
 * G1: the roles a person searches for, in two tiers. Plan A (`principal`) is
 * what they want; Plan B (`deschis și la`) is what they would also take. Kept
 * in the profile goals as `targetRoles`; when none were picked, the top
 * direction is Plan A and the next ones Plan B. Pure, no AI.
 */

export type Tier = "A" | "B";
export interface TargetRole {
  /** A pack role id ("private-chef") when the role is in a pack, else the role as written. */
  roleId: string;
  tier: Tier;
}

export const MAX_TIER: Record<Tier, number> = { A: 2, B: 4 };
export const TIER_LABEL: Record<Tier, string> = { A: "Principal", B: "Deschis și la" };

/** The same role however it is written: its pack id, else its folded words. */
export function roleKey(text: string, packs: readonly Pack[]): string {
  if (packs.some((p) => p.roles?.[text])) return text;
  return resolveRole(text, packs)?.id ?? fold(text);
}

/** What a direction or a typed role is stored as. */
export const roleIdOf = (text: string, packs: readonly Pack[]) => resolveRole(text, packs)?.id ?? text.trim();

/** A stored role's name for the screen: the pack's English title ("Private Chef"), else as written. */
export function roleLabel(roleId: string, packs: readonly Pack[]): string {
  const role = packs.find((p) => p.roles?.[roleId])?.roles?.[roleId];
  const t = role?.titles.en[0];
  return t ? t.replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase()) : roleId;
}

/** No tiers picked: the top direction by fit is Plan A, the next four Plan B. Wild cards count only when followed. */
export function defaultTiers(roles: readonly RoleLite[], packs: readonly Pack[]): TargetRole[] {
  const out: TargetRole[] = [];
  const keys = new Set<string>();
  for (const r of [...roles].filter((x) => !x.unexpected || x.following).sort((a, b) => b.fit - a.fit)) {
    const key = roleKey(r.role, packs);
    if (keys.has(key)) continue;
    const tier: Tier = out.length === 0 ? "A" : "B";
    if (out.filter((t) => t.tier === tier).length >= MAX_TIER[tier]) break;
    keys.add(key);
    out.push({ roleId: roleIdOf(r.role, packs), tier });
  }
  return out;
}

/** The tiers in force: the person's own when they picked any, else the default from the directions. */
export const tiersFor = (stored: readonly TargetRole[] | undefined, roles: readonly RoleLite[], packs: readonly Pack[]): TargetRole[] =>
  stored?.length ? [...stored] : defaultTiers(roles, packs);

/** A direction's tier in a list, or null when it is in neither plan. */
export function tierOf(role: string, tiers: readonly TargetRole[], packs: readonly Pack[]): Tier | null {
  const key = roleKey(role, packs);
  return tiers.find((t) => roleKey(t.roleId, packs) === key)?.tier ?? null;
}

/**
 * A role moved to a tier (null takes it out). A full tier refuses: the list
 * comes back unchanged, so the screen can say "max 2" instead of moving
 * another role behind the person's back.
 */
export function setTier(tiers: readonly TargetRole[], roleId: string, tier: Tier | null, packs: readonly Pack[]): TargetRole[] {
  const key = roleKey(roleId, packs);
  const rest = tiers.filter((t) => roleKey(t.roleId, packs) !== key);
  if (!tier) return rest;
  if (rest.filter((t) => t.tier === tier).length >= MAX_TIER[tier]) return [...tiers];
  const at = tiers.findIndex((t) => roleKey(t.roleId, packs) === key);
  const next = { roleId: at >= 0 ? tiers[at].roleId : roleIdOf(roleId, packs), tier };
  return at >= 0 ? tiers.map((t, i) => (i === at ? next : t)) : [...rest, next];
}

/** The next tier on a tap: none → A → B → none, skipping a full tier. */
export function nextTier(current: Tier | null, tiers: readonly TargetRole[]): Tier | null {
  const order: (Tier | null)[] = [null, "A", "B"];
  for (let i = 1; i <= 3; i++) {
    const t = order[(order.indexOf(current) + i) % 3];
    if (!t || t === current || tiers.filter((x) => x.tier === t).length < MAX_TIER[t]) return t;
  }
  return null;
}

/** Stored lists are trusted only within the limits. */
export const withinLimits = (tiers: readonly TargetRole[]) => (["A", "B"] as const).every((t) => tiers.filter((x) => x.tier === t).length <= MAX_TIER[t]);
