import { clamp } from "./evidence";

/**
 * Fit = 0.40·Acoperire + 0.20·Interes + 0.15·Motivație + 0.15·Piață + 0.10·Senioritate
 * Every component is 0–100.
 */
export const FIT_WEIGHTS = {
  coverage: 0.4,
  interest: 0.2,
  motivation: 0.15,
  market: 0.15,
  seniority: 0.1,
} as const;

export const SENIORITIES = ["intern", "junior", "mid", "senior"] as const;
export type Seniority = (typeof SENIORITIES)[number];

export const DEMAND_LEVELS = ["mica", "medie", "mare"] as const;
export type Demand = (typeof DEMAND_LEVELS)[number];

export interface RequiredSkill {
  name: string;
  mandatory: boolean;
  /** Level 1–10 the role expects. */
  minLevel: number;
}

export interface UserSkill {
  name: string;
  level: number;
  /** Average enjoyment (1–5) of the experiences that prove this skill. */
  enjoyment: number | null;
}

export interface FitParts {
  coverage: number;
  /** Share of required skills the person has at all, 0–100. Used for "neașteptat" and "de explorat". */
  coveragePct: number;
  motivation: number;
  market: number;
  seniority: number;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();

/** Match a required skill to the user's skills: exact, else one name containing the other. */
export function findSkill(required: string, skills: UserSkill[]): UserSkill | undefined {
  const r = norm(required);
  return (
    skills.find((s) => norm(s.name) === r) ??
    skills.find((s) => {
      const n = norm(s.name);
      return n.length > 2 && r.length > 2 && (n.includes(r) || r.includes(n));
    })
  );
}

/** Interest 1–5 → 0–100. */
export const interestScore = (interest: number) => ((clamp(interest, 1, 5) - 1) / 4) * 100;

const DEMAND_SCORE: Record<Demand, number> = { mica: 33, medie: 66, mare: 100 };

export function seniorityOf(level: number): Seniority {
  if (level <= 3) return "intern";
  if (level <= 5) return "junior";
  if (level <= 7) return "mid";
  return "senior";
}

/**
 * Weighted skill coverage, 0–100 (not rounded): Σ wᵢ·min(haveᵢ/needᵢ, 1) / Σ wᵢ.
 * One formula for role fit (need = the role's level) and job match (need = 7),
 * so the map and the jobs list agree.
 */
export function skillCoverage(items: readonly { weight: number; have: number; need: number }[]): number {
  const total = items.reduce((a, i) => a + i.weight, 0);
  if (!total) return 0;
  return (items.reduce((a, i) => a + i.weight * Math.min(1, Math.max(0, i.have) / Math.max(1, i.need)), 0) / total) * 100;
}

export function computeFitParts(
  required: RequiredSkill[],
  skills: UserSkill[],
  demand: Demand,
  roleSeniority: Seniority,
): FitParts {
  if (required.length === 0) {
    return { coverage: 0, coveragePct: 0, motivation: 50, market: DEMAND_SCORE[demand], seniority: 50 };
  }

  let present = 0;
  let missingMandatory = false;
  const matched: UserSkill[] = [];
  const items = required.map((req) => {
    const have = findSkill(req.name, skills);
    if (have) {
      present++;
      matched.push(have);
    } else if (req.mandatory) missingMandatory = true;
    return { weight: req.mandatory ? 2 : 1, have: have?.level ?? 0, need: req.minLevel };
  });
  let coverage = skillCoverage(items);
  // A missing mandatory skill caps coverage at 50.
  if (missingMandatory) coverage = Math.min(coverage, 50);

  const enjoyments = matched.map((s) => s.enjoyment).filter((e): e is number => e !== null);
  const motivation = enjoyments.length
    ? ((enjoyments.reduce((a, b) => a + b, 0) / enjoyments.length - 1) / 4) * 100
    : 50;

  const avgLevel = matched.length
    ? matched.reduce((a, s) => a + s.level, 0) / matched.length
    : 1;
  const gap = Math.abs(
    SENIORITIES.indexOf(seniorityOf(avgLevel)) - SENIORITIES.indexOf(roleSeniority),
  );

  return {
    coverage: Math.round(coverage),
    coveragePct: Math.round((present / required.length) * 100),
    motivation: Math.round(motivation),
    market: DEMAND_SCORE[demand],
    seniority: Math.max(0, 100 - 35 * gap),
  };
}

export function fitScore(parts: FitParts, interest: number): number {
  const w = FIT_WEIGHTS;
  return Math.round(
    w.coverage * parts.coverage +
      w.interest * interestScore(interest) +
      w.motivation * parts.motivation +
      w.market * parts.market +
      w.seniority * parts.seniority,
  );
}

/** "Neașteptat": a role outside every past domain where you already cover 60%+ of the skills. */
export const isUnexpected = (outsideExperienceDomains: boolean, parts: FitParts) =>
  outsideExperienceDomains && parts.coveragePct >= 60;

/** "Rol de explorat": high interest (4–5) but coverage under 50. Never auto-applied. */
export const isExploreRole = (interest: number, parts: FitParts) =>
  interest >= 4 && parts.coverage < 50;
