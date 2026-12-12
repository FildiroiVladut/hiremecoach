import { z } from "zod";
import { DEMAND_LEVELS, SENIORITIES } from "@/lib/scoring/fit";

/**
 * What the AI returns. It only judges; the code computes the final levels and
 * fit scores from these facts (see lib/scoring). Numeric ranges are stated in
 * the descriptions and clamped in code, because structured outputs accept only
 * a subset of JSON Schema.
 */

export const SKILL_CATEGORIES = [
  "Tehnic",
  "Vânzări",
  "Creativ",
  "Leadership",
  "Operațiuni",
  "Limbi",
] as const;

export const AnalysisSkillSchema = z.object({
  name: z.string().describe("Nume scurt, consecvent; folosit exact la fel în requiredSkills"),
  category: z.enum(SKILL_CATEGORIES),
  evidenceExperienceIds: z
    .array(z.string())
    .describe("Id-urile experiențelor (e1, e2…) care dovedesc skillul; gol dacă e doar declarat"),
  proposedLevel: z.number().int().describe("Nivel pe dovezi 1–10 după grilă"),
  ledOrTaught: z.boolean().describe("A condus oameni pe acest skill, l-a predat sau are rezultate remarcabile"),
  inferred: z.boolean().describe("Adevărat dacă omul NU l-a trecut la skilluri, dar reiese din experiențe"),
  marketDemand: z.enum(DEMAND_LEVELS),
  evidenceNote: z.string().describe("O frază: dovada concretă, cu cifre dacă există"),
});

export const AnalysisDirectionSchema = z.object({
  role: z.string().describe("Titlu de rol cum apare pe job boarduri"),
  domain: z.string(),
  seniority: z.enum(SENIORITIES),
  why: z.string().describe("O frază: de ce se potrivește"),
  missing: z.string().describe("Ce lipsește, concret; „nimic esențial” dacă nu lipsește nimic"),
  keywords: z.array(z.string()).describe("4–8 cuvinte-cheie pentru căutarea de joburi"),
  requiredSkills: z
    .array(
      z.object({
        name: z.string().describe("Același nume ca în lista de skilluri, dacă omul îl are"),
        mandatory: z.boolean(),
        minLevel: z.number().int().describe("Nivelul 1–10 cerut de rol"),
      }),
    )
    .describe("4–8 skilluri cerute de rol"),
  marketDemand: z.enum(DEMAND_LEVELS),
  estimatedInterest: z
    .number()
    .int()
    .describe("1–5: cât de mult pare să-l atragă rolul, din interesele și energia declarate"),
  outsideExperienceDomains: z
    .boolean()
    .describe("Adevărat dacă rolul e în alt domeniu decât toate experiențele lui"),
  violatesLimits: z
    .boolean()
    .describe("Adevărat dacă rolul încalcă o limită (locație, mod de lucru, salariu, ce nu acceptă)"),
  learningPath: z.string().describe("Drumul de învățare: ce skilluri lipsesc și cum se obțin"),
  monthsToLearn: z.number().int().describe("Luni estimate până la nivel de junior; 0 dacă e deja acolo"),
});

export const AnalysisSchema = z.object({
  summary: z.string().describe("Rezumat onest, 3–5 propoziții, fără laude goale"),
  skills: z.array(AnalysisSkillSchema),
  strengths: z.array(z.string()).describe("3–5 combinații rare de skilluri, nu skilluri izolate"),
  gaps: z
    .array(z.object({ gap: z.string(), howToClose: z.string() }))
    .describe("Ce lipsește pentru direcții și cum se acoperă concret"),
  cvVsReality: z
    .array(z.string())
    .describe("Ce supra- sau subevaluează CV-ul față de quiz; gol dacă nu există CV"),
  directions: z.array(AnalysisDirectionSchema).describe("6–10 direcții candidate"),
});

export type Analysis = z.infer<typeof AnalysisSchema>;
export type AnalysisSkill = z.infer<typeof AnalysisSkillSchema>;
export type AnalysisDirection = z.infer<typeof AnalysisDirectionSchema>;

/**
 * What the local analysis adds (round 5, P0–P2), outside the AI's schema: an
 * ESCO skill's quote, a direction's wild-card flag and fields, and the line
 * shown when fewer than two wild cards have a bridge in the CV.
 */
export type LocalSkill = AnalysisSkill & { quote?: string };
export type LocalDirection = AnalysisDirection & { wild?: boolean; areas?: string[]; heldYears?: number };
export type LocalAnalysis = Analysis & { wildNote?: string | null };
