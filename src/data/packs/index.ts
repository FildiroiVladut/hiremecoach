import { PackSchema, type Pack } from "@/lib/jobs/pack";
import generic from "./generic.json";
import hospitality from "./hospitality.json";
import it from "./it.json";
import salesPm from "./sales-pm.json";

/** Every profession pack, validated once on load: a broken pack fails loudly, not quietly. */
export const PACKS: readonly Pack[] = [it, hospitality, salesPm, generic].map((p) => PackSchema.parse(p));
