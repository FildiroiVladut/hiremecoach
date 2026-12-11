import { z } from "zod";
import { PACKS } from "@/data/packs";
import { laneFor } from "@/lib/cv/lanes";
import type { Experience, QuizAnswers } from "@/lib/quiz/schema";
import { DEMAND_LEVELS, findSkill, SENIORITIES } from "@/lib/scoring/fit";
import { estimatePull } from "@/lib/scoring/pull";
import { ADJACENT_TABLES } from "./adjacentRoles";
import { fieldsWithEvidence } from "./combos";
import type { AnalysisDirection } from "./schema";
import { CONCEPTS, conceptsFor } from "./synonyms";

/**
 * D5: roles next to a field the person already works in, that they may not
 * think of: a chef → pre-opening chef for hotels, a kitchen operations manager
 * for chains, customer success in food-tech. One table per pack
 * (src/data/packs/adjacent/<pack>.json), scored by the same matcher as every
 * direction; no AI.
 */

const PACK_IDS = PACKS.map((p) => p.id) as [string, ...string[]];
const RoleSchema = z.object({
  role: z.string().min(1),
  domain: z.string().min(1),
  seniority: z.enum(SENIORITIES),
  demand: z.enum(DEMAND_LEVELS),
  /** [skill name or "c:<concept>", must-have, minimum level 1–10]: kept only with ≥ 60% of the must-haves; the rest only raise the fit. */
  requires: z.array(z.tuple([z.string().min(1), z.boolean(), z.number().int().min(1).max(10)])).min(1),
  /** Other packs whose Dial fields, with work in them, raise the fit (+BONUS_FIT each). */
  bonusFrom: z.array(z.enum(PACK_IDS)),
  /** What it is searched with on /jobs (D1). */
  titles: z.object({ ro: z.array(z.string().min(1)).min(1), en: z.array(z.string().min(1)).min(1) }),
  /** Why the role exists, in Romanian; the person's own line is added after it. */
  whyTemplate: z.string().min(1),
  /** Words in an experience that make it the proof ("dark kitchen", "brigad"…). */
  evidence: z.array(z.string().min(1)).min(1),
  /** Missing skill (display name) → a fix that takes about 5 minutes. */
  missingHints: z.record(z.string(), z.string()),
});
const TableSchema = z.object({ pack: z.enum(PACK_IDS), roles: z.array(RoleSchema).min(1) });
export type AdjacentRole = z.infer<typeof RoleSchema>;

/** Every table, validated once on load: a broken entry fails loudly. */
export const ADJACENT = ADJACENT_TABLES.map((t) => TableSchema.parse(t));

/** Shown at most, and only from this fit up. */
export const MAX_ADJACENT = 3;
export const MIN_ADJACENT_FIT = 60;
/** Share of the must-have skills the person has at all (the profile's own top roles often cover only half of every skill). */
export const MIN_COVERAGE_PCT = 60;
/** Per other Dial field (with work in it) the role names in bonusFrom. */
export const BONUS_FIT = 5;
/** At most this many missing skills are named. */
const MAX_MISSING = 3;

const domainsOf = (packId: string) => PACKS.find((p) => p.id === packId)?.domains ?? [];

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const firstSentence = (s: string) => s.split(/(?<=[.!?])\s+|\n+/)[0]?.trim() ?? "";
const clip = (s: string, n = 110) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * The person's line that proves the role, in their own words: the experience
 * in the field with the most evidence words, its measured fact first, else its
 * first sentence that names one. Never reworded: quoted as written.
 */
export function evidenceLine(exps: readonly Experience[], fieldDomains: readonly string[], words: readonly string[]): string | null {
  const inField = exps.filter((e) => e.kind !== "curs" && fieldDomains.includes(laneFor(e)));
  if (!inField.length) return null;
  const hits = (t: string) => words.filter((w) => fold(t).includes(fold(w))).length;
  const textOf = (e: Experience) => [e.result, e.description, ...(e.facts ?? []).map((f) => f.text)].join("\n");
  const best = [...inField].sort((a, b) => hits(textOf(b)) - hits(textOf(a)) || (b.endYear ?? 9999) - (a.endYear ?? 9999))[0];
  const at = best.organization ? `${best.role} la ${best.organization}` : best.role;
  const lines = [...(best.facts ?? []).map((f) => f.text), ...[best.result, best.description].flatMap((t) => t.split(/(?<=[.!?])\s+|\n+/))].map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => hits(l) > 0) ?? firstSentence(best.result || best.description);
  return line ? `Tu: ${at}: „${clip(line.replace(/[.]+$/, ""))}”.` : `Tu: ai lucrat ca ${at}.`;
}

export interface Adjacent {
  directions: AnalysisDirection[];
  /** Role → fit points from other Dial fields (bonusFrom). */
  bonus: Map<string, number>;
  /** Role → share of its must-have skills the person has, 0–100. */
  coverage: Map<string, number>;
}

/** The adjacent roles of every field the person has work in, before scoring. */
export function adjacentDirections(quiz: Pick<QuizAnswers, "domains" | "experiences" | "goals">, skillNames: readonly string[], now = new Date().getFullYear()): Adjacent {
  const fields = new Set<string>(fieldsWithEvidence(quiz));
  const mine = skillNames.map((name) => ({ name, level: 0, enjoyment: null }));
  const nameFor = (req: string) => {
    if (!req.startsWith("c:")) return req;
    const id = req.slice(2);
    return skillNames.find((n) => conceptsFor(n).some((k) => k.id === id)) ?? CONCEPTS.find((k) => k.id === id)?.name ?? id;
  };
  const bonus = new Map<string, number>();
  const coverage = new Map<string, number>();
  const directions = ADJACENT.flatMap((table) => {
    const own = domainsOf(table.pack);
    if (!own.some((d) => fields.has(d))) return [];
    return table.roles.map((r): AnalysisDirection => {
      const requiredSkills = r.requires.map(([name, mandatory, minLevel]) => ({ name: nameFor(name), mandatory, minLevel }));
      const lacking = requiredSkills.filter((s) => !findSkill(s.name, mine)).map((s) => s.name);
      const must = requiredSkills.filter((s) => s.mandatory);
      coverage.set(r.role, must.length ? Math.round((100 * must.filter((s) => !lacking.includes(s.name)).length) / must.length) : 100);
      const missing = lacking.slice(0, MAX_MISSING).map((s) => (r.missingHints[s] ? `${s} (în 5 minute: ${r.missingHints[s]})` : s));
      const proof = evidenceLine(quiz.experiences, own, r.evidence);
      bonus.set(r.role, r.bonusFrom.filter((p) => domainsOf(p).some((d) => fields.has(d))).length * BONUS_FIT);
      return {
        role: r.role,
        domain: r.domain,
        seniority: r.seniority,
        why: proof ? `${r.whyTemplate} ${proof}` : r.whyTemplate,
        missing: missing.length ? missing.join(" · ") : "nimic esențial",
        keywords: [...r.titles.ro, ...r.titles.en],
        requiredSkills,
        marketDemand: r.demand,
        estimatedInterest: Math.round(estimatePull({ role: r.role, areas: own.filter((d) => fields.has(d)), adjacent: true }, quiz, now).pull),
        outsideExperienceDomains: false,
        violatesLimits: false,
        learningPath: lacking.length ? `Începe cu ${lacking[0]}: ${r.missingHints[lacking[0]] ?? "un curs scurt și un exemplu în portofoliu."}` : "Ești pregătit; spune-o în CV cu exemplul de mai sus.",
        monthsToLearn: lacking.length,
      };
    });
  });
  return { directions, bonus, coverage };
}
