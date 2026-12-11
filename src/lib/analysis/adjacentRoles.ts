import HOSPITALITY from "@/data/packs/adjacent/hospitality.json";
import IT from "@/data/packs/adjacent/it.json";
import SALES_PM from "@/data/packs/adjacent/sales-pm.json";

/**
 * The adjacent roles of every pack (D5), as plain data: light enough for
 * client code ("Direcție neașteptată" label) and for the job queries (D1).
 */
export const ADJACENT_TABLES = [HOSPITALITY, IT, SALES_PM];

const TITLES = new Map<string, { ro: string[]; en: string[] }>(ADJACENT_TABLES.flatMap((t) => t.roles.map((r) => [r.role, r.titles] as const)));

/** One of the D5 roles: shown as "Direcție neașteptată". */
export const isAdjacentRole = (role: string) => TITLES.has(role);

/** Its search titles (D1), or undefined. */
export const adjacentTitles = (role: string) => TITLES.get(role);
