import { z } from "zod";
import { DOMAIN_IDS } from "@/lib/quiz/domains";

/**
 * Profession packs: data, not code. A pack adds synonyms, seniority words,
 * certificates and where a field's jobs are posted on top of ESCO; no pack
 * means plain ESCO ("generic"). Adding a profession = adding one JSON file.
 */

const FEEDS = ["jooble", "careerjet", "himalayas", "remotive", "jobicy", "adzuna", "arbeitnow", "ats"] as const;
const ATS = ["greenhouse", "lever", "ashby", "smartrecruiters", "recruitee", "workable"] as const;
const aliases = z.record(z.string().min(1), z.string().min(1));

export const PackSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/),
    name: z.string().min(1),
    /** Dial domains this pack serves. */
    domains: z.array(z.enum(DOMAIN_IDS)),
    /** ISCO prefixes: a job or occupation in them uses this pack. */
    isco: z.array(z.string().regex(/^\d{1,4}$/)),
    skillAliases: aliases,
    titleAliases: aliases,
    seniority: z.object({ junior: z.array(z.string()), mid: z.array(z.string()), senior: z.array(z.string()), lead: z.array(z.string()) }),
    mustHaveCues: z.array(z.string()).optional(),
    certificates: z.array(z.string()).optional(),
    /** Skills that matter more in this field, ×1.5 at most. */
    weightBoost: z.record(z.string(), z.number().min(1).max(1.5)).optional(),
    /** The pack's skill names in Romanian, for the UI (B4): canonical English name → Romanian. */
    skillRo: z.record(z.string(), z.string()).optional(),
    /** "You may have this": suggestions only, never added on their own. */
    adjacent: z.record(z.string(), z.array(z.string())).optional(),
    /**
     * Words that come close to a skill without proving it (r4 F4): "food cost" ← suppliers,
     * stock, waste, menu pricing. They only pick which of the person's sentences to offer
     * under "Ce cer ei"; they never count as coverage. Canonical skill name → words (any language).
     */
    near: z.record(z.string(), z.array(z.string())).optional(),
    sources: z.object({
      feeds: z.array(z.object({ id: z.enum(FEEDS), scope: z.enum(["ro", "remote", "abroad"]) })),
      atsBoards: z.array(z.object({ kind: z.enum(ATS), slug: z.string().min(1) })).optional(),
    }),
    /** Plain links, opened in a new tab: {q} = the top role title, {city} = the profile's city. */
    searchLinks: z.array(z.object({ label: z.string(), url: z.string().url(), scope: z.enum(["ro", "abroad"]) })),
    /**
     * What a role is searched with (D1). Key = the canonical title of `titleAliases` in kebab case
     * ("head chef" → "head-chef"). `titles`: first of each language is asked first; `neighbours`: ids
     * in this pack; `venue`: the hotel / resort search, one extra query when there is room.
     */
    roles: z
      .record(
        z.string().regex(/^[a-z][a-z0-9-]*$/),
        z.object({
          titles: z.object({ ro: z.array(z.string().min(1)).min(1), en: z.array(z.string().min(1)).min(1) }),
          neighbours: z.array(z.string()),
          venue: z.array(z.string().min(1)).optional(),
        }),
      )
      .optional(),
    /**
     * D3: a starting salary range per role, lei net per month, before the jobs table has 5 ads
     * with a salary. `mare` = the big cities (CITY_TIER in benchmark.ts), `mic` = the rest.
     * Set by hand; always shown as "sursă: estimare inițială".
     */
    salarySeed: z.record(z.string(), z.object({ mare: z.tuple([z.number().positive(), z.number().positive()]), mic: z.tuple([z.number().positive(), z.number().positive()]) })).optional(),
  })
  .strict()
  .refine((p) => Object.keys(p.salarySeed ?? {}).every((id) => id in (p.roles ?? {})), { message: "salary seeds must be for roles of the same pack" })
  .refine((p) => Object.values(p.roles ?? {}).every((r) => r.neighbours.every((n) => n in (p.roles ?? {}))), { message: "role neighbours must be roles of the same pack" })
  // Alias keys are matched on folded text: lower case, no diacritics.
  .refine((p) => [...Object.keys(p.skillAliases), ...Object.keys(p.titleAliases)].every((k) => k === k.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")), {
    message: "alias keys must be lower case without diacritics",
  });

export type Pack = z.infer<typeof PackSchema>;

/**
 * The packs for a profile: those serving a domain picked on the Dial, in pack
 * order; `generic` when none does. Pass `packs` to test with other data.
 */
export function pickPacks(profile: { domains: readonly string[] }, packs: readonly Pack[]): Pack[] {
  const picked = packs.filter((p) => p.id !== "generic" && p.domains.some((d) => profile.domains.includes(d)));
  return picked.length ? picked : packs.filter((p) => p.id === "generic");
}

/** The pack of a job's occupation, by the longest matching ISCO prefix; `generic` when none matches. */
export function packForIsco(isco4: string, packs: readonly Pack[]): Pack {
  let best: Pack | undefined;
  let len = 0;
  for (const p of packs) {
    for (const prefix of p.isco) {
      if (isco4.startsWith(prefix) && prefix.length > len) [best, len] = [p, prefix.length];
    }
  }
  return best ?? packs.find((p) => p.id === "generic")!;
}
