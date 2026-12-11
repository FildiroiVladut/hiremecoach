import COMBO_DATA from "@/data/packs/combos.json";

/** Roles of the combination table (B10), for the "Wild card · combinație" label. Light enough for client code. */
const ROLES = new Set<string>(COMBO_DATA.combos.map((c) => c.role));

export const isComboRole = (role: string) => ROLES.has(role);
