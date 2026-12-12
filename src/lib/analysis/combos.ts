import COMBO_DATA from "@/data/packs/combos.json";
import { DOMAIN_IDS } from "@/lib/quiz/domains";
import type { FieldId } from "@/data/esco/fields";
import type { QuizAnswers } from "@/lib/quiz/schema";
import { laneFor } from "@/lib/cv/lanes";
import { DEMAND_LEVELS, findSkill, SENIORITIES } from "@/lib/scoring/fit";
import { estimatePull } from "@/lib/scoring/pull";
import { z } from "zod";
import type { AnalysisDirection } from "./schema";
import { CONCEPTS, conceptsFor } from "./synonyms";

/**
 * "Surprinde-mă" ideas that need two fields at once (B10): HoReCa + IT gives
 * "Implementare software HoReCa", Sales + IT gives customer success, and so
 * on. They come from a small table, never from the AI, and are scored by the
 * same matcher as every other direction.
 */

const ComboSchema = z.object({
  domains: z.tuple([z.enum(DOMAIN_IDS), z.enum(DOMAIN_IDS)]),
  role: z.string().min(1),
  domain: z.string().min(1),
  seniority: z.enum(SENIORITIES),
  demand: z.enum(DEMAND_LEVELS),
  required: z.array(z.tuple([z.string().min(1), z.boolean(), z.number().int().min(1).max(10)])).min(1),
  keywords: z.array(z.string()).min(1),
  why: z.string().min(1),
});
export type Combo = z.infer<typeof ComboSchema>;

/** The table, validated once on load: a broken entry fails loudly. */
export const COMBOS: readonly Combo[] = z.object({ combos: z.array(ComboSchema) }).parse(COMBO_DATA).combos;

/** At most this many combination ideas in one profile. */
export const MAX_COMBOS = 2;

export { isComboRole } from "./comboRoles";

/** Dial fields the person picked and has paid work in. */
export function fieldsWithEvidence(quiz: Pick<QuizAnswers, "domains" | "experiences">): FieldId[] {
  const worked = new Set(quiz.experiences.filter((e) => e.kind !== "curs").map((e) => laneFor(e)));
  return quiz.domains.filter((d) => worked.has(d));
}

/**
 * Every combination the person qualifies for: "Surprinde-mă" on and paid
 * work in both of its fields, picked on the Dial. Skills are named as the
 * person's own skill list names them, so the matcher finds them.
 */
export function comboDirections(
  quiz: Pick<QuizAnswers, "domains" | "experiences" | "goals">,
  skillNames: readonly string[],
  now = new Date().getFullYear(),
): AnalysisDirection[] {
  if (!quiz.goals.surpriseMe) return [];
  const fields = new Set(fieldsWithEvidence(quiz));
  if (fields.size < 2) return [];
  const nameFor = (req: string) => {
    if (!req.startsWith("c:")) return req;
    const id = req.slice(2);
    return skillNames.find((n) => conceptsFor(n).some((k) => k.id === id)) ?? CONCEPTS.find((k) => k.id === id)?.name ?? id;
  };
  const mine = skillNames.map((name) => ({ name, level: 0, enjoyment: null }));
  return COMBOS.filter((c) => c.domains.every((d) => fields.has(d))).map((c) => {
    const requiredSkills = c.required.map(([name, mandatory, minLevel]) => ({ name: nameFor(name), mandatory, minLevel }));
    const lacking = requiredSkills.filter((r) => !findSkill(r.name, mine)).map((r) => r.name);
    return {
      role: c.role,
      domain: c.domain,
      seniority: c.seniority,
      why: c.why,
      missing: lacking.length ? lacking.join(", ") : "nimic esențial",
      keywords: c.keywords,
      requiredSkills,
      marketDemand: c.demand,
      estimatedInterest: Math.round(estimatePull({ role: c.role, areas: [...c.domains], adjacent: true }, quiz, now).pull),
      // Neither field alone is the role: always a wild card.
      outsideExperienceDomains: true,
      violatesLimits: false,
      learningPath: lacking.length ? `Învață ${lacking.join(", ")} printr-un curs scurt și un proiect public.` : "Ești pregătit; lipsește doar un portofoliu care să arate asta.",
      monthsToLearn: lacking.length * 2,
    };
  });
}
