import { GROUP_SEP, GROUP_TITLE, groupedRoles } from "@/lib/cv/rules/group";
import type { DomainId } from "@/lib/quiz/domains";
import { PAID_KINDS, type Experience } from "@/lib/quiz/schema";
import { experienceYears } from "@/lib/scoring/evidence";

/**
 * Where someone's career actually is, read from their job titles: the job
 * family that holds most of their (recent, senior) years, and the highest
 * step they have held on it. Recommended roles start from here.
 */

export interface Family {
  id: string;
  /** Shown in the summary. */
  label: string;
  /** The dial domain the family belongs to. */
  domain: DomainId;
  /** A title in this family. */
  title: RegExp;
  /**
   * Steps of the job ladder, highest first; the first match gives the step.
   * Families without one use generic seniority words.
   */
  ladder?: [step: number, title: RegExp][];
}

export const FAMILIES: Family[] = [
  {
    id: "culinary",
    label: "bucătărie profesională",
    domain: "hospitality",
    title: /\bchef\b|\bcook\b|buc[aă]t[aă]r|commis|sous[- ]?chef|patiser|pastry|pizzaiolo|\bbaker\b|brutar|culinar|kitchen|f&b|food (?:and|&) beverage/i,
    ladder: [
      // Head, executive and private chefs run a kitchen: one seniority.
      [6, /culinary (?:director|manager)|f&b manager|food (?:and|&) beverage manager|director culinar/i],
      [5, /executive chef|corporate chef|chef executiv|head chef|chef de cuisine|private chef|personal chef|kitchen manager|buc[aă]t[aă]r[- ]?[sș]ef|chef buc[aă]t[aă]r|^chef$/i],
      [4, /sous[- ]?chef|second chef|junior sous|[sș]ef adjunct|adjunct/i],
      [3, /chef de partie|demi[- ]chef|station chef|pastry chef|chef de rang/i],
      [2, /\bcook\b|buc[aă]t[aă]r|pizzaiolo|patiser|\bbaker\b|brutar|grill/i],
      [1, /commis|kitchen (?:assistant|porter)|ajutor|stewarding|dishwasher|sp[aă]l[aă]tor/i],
    ],
  },
  { id: "service", label: "servire și ospitalitate", domain: "hospitality", title: /osp[aă]tar|waiter|waitress|barista|bartender|barman|sommelier|recep[tț]i|host(?:ess)?\b|maitre|ma[iî]tre/i },
  { id: "sales", label: "vânzări", domain: "sales", title: /v[aâ]nz|sales|account (?:manager|executive)|business development|reprezentant|agent comercial/i },
  { id: "support", label: "suport clienți", domain: "support", title: /support|suport|customer (?:service|success|care)|call center|helpdesk/i },
  { id: "software", label: "software", domain: "software", title: /developer|programator|engineer.*software|software|frontend|backend|full[- ]?stack|devops|\bqa\b|tester/i },
  { id: "data", label: "date și analiză", domain: "data", title: /data|analyst|analist|\bbi\b/i },
  { id: "design", label: "design", domain: "design", title: /design|grafic|ux|ui\b/i },
  { id: "finance", label: "finanțe", domain: "finance", title: /contabil|accountant|financ|controller|audit/i },
  { id: "education", label: "educație", domain: "education", title: /profesor|teacher|instructor|trainer|educator|[iî]nv[aă][tț][aă]tor/i },
];

const GENERIC_LADDER: [number, RegExp][] = [
  [5, /director|chief|\bvp\b|founder|fondator|owner|patron/i],
  [4, /\blead\b|\bhead\b|[sș]ef\b|manager|supervisor|coordonator|coordinator/i],
  [3, /senior/i],
  [1, /junior|asistent|assistant/i],
  [0, /intern|stagiar|trainee|practic/i],
];

export const familyOf = (title: string) => FAMILIES.find((f) => f.title.test(title)) ?? null;

export function stepOf(title: string, family: Family | null): number {
  for (const [step, re] of family?.ladder ?? GENERIC_LADDER) if (re.test(title)) return step;
  return 2;
}

/**
 * The titles held in one experience. A grouped entry ("Chef de Partie · Cook ·
 * Line Cook", or "Earlier career" over a list of roles) holds several.
 */
export function titlesOf(e: Experience): string[] {
  if (GROUP_TITLE.test(e.role.trim())) {
    const roles = groupedRoles(e.description) ?? groupedRoles(e.result);
    if (roles) return roles.map((r) => r.role);
  }
  return e.role.split(GROUP_SEP).map((t) => t.trim()).filter(Boolean);
}

export const isGrouped = (e: Experience) => titlesOf(e).length > 1;

export interface Career {
  /** The family holding most of the weighted years; null without paid work in a known family. */
  family: Family | null;
  /** Highest step held in that family (its ladder, or generic seniority). */
  highestStep: number;
  highestTitle: string;
  /** Share of the weighted years in the main family, 0–1. */
  share: number;
  /** Paid experiences that are one job each. */
  jobs: number;
  /** Roles held inside grouped entries, counted apart from `jobs`. */
  groupedRoles: number;
}

/** Recent years count in full, then less and less (never under 0.3). */
const recency = (endYear: number, now: number) => Math.max(0.3, 1 - Math.max(0, now - endYear - 2) * 0.15);

export function readCareer(experiences: Experience[], now: number): Career {
  const paid = experiences.filter((e) => PAID_KINDS.includes(e.kind));
  const weight = new Map<string, number>();
  const held: { family: Family | null; step: number; title: string }[] = [];
  for (const e of paid) {
    const titles = titlesOf(e);
    // A grouped entry's years are shared by its roles, never counted once per role.
    const years = experienceYears(e, now) / titles.length;
    for (const title of titles) {
      const family = familyOf(title);
      const step = stepOf(title, family);
      held.push({ family, step, title });
      if (!family) continue;
      // Senior steps weigh more: a Head Chef year says more than a commis year.
      const w = years * recency(e.endYear ?? now, now) * (1 + step / 4);
      weight.set(family.id, (weight.get(family.id) ?? 0) + w);
    }
  }
  const total = [...weight.values()].reduce((a, b) => a + b, 0);
  const [topId, topWeight] = [...weight.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const family = FAMILIES.find((f) => f.id === topId) ?? null;
  const inFamily = held.filter((h) => family && h.family === family);
  const highestStep = Math.max(0, ...inFamily.map((h) => h.step));
  // Titles on the top step, the most held first: "Head Chef, Private Chef".
  const count = new Map<string, number>();
  for (const h of inFamily) if (h.step === highestStep) count.set(h.title, (count.get(h.title) ?? 0) + 1);
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  return {
    family,
    highestStep,
    highestTitle: top.slice(0, 3).join(", "),
    share: total ? topWeight / total : 0,
    jobs: paid.filter((e) => !isGrouped(e)).length,
    groupedRoles: paid.filter(isGrouped).reduce((n, e) => n + titlesOf(e).length, 0),
  };
}
