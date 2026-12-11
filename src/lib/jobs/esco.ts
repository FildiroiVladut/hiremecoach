import occupations from "@/data/esco/occupations.json";
import skills from "@/data/esco/skills.json";

/**
 * The ESCO index (occupations, skills, their labels). Server data, about 1.6 MB
 * gzipped: import this module only from route handlers, server actions or
 * other server code, never from a "use client" file. parse.ts stays pure and
 * receives the index as an argument.
 */

export interface EscoOccupation {
  id: string;
  isco4: string;
  labels: string[];
  /** The Romanian preferred label as written (B4). */
  ro?: string;
  essential: string[];
  optional: string[];
}
export interface EscoSkill {
  id: string;
  labels: string[];
  /** The Romanian preferred label as written (B4). */
  ro?: string;
  transversal: boolean;
}
export interface Esco {
  occupations: Map<string, EscoOccupation>;
  skills: Map<string, EscoSkill>;
  occupationByLabel: Map<string, EscoOccupation>;
  skillByLabel: Map<string, EscoSkill>;
}

let cached: Esco | null = null;

/**
 * ESCO lists "AI engineer", "AI technician" and "AI specialist" as other names
 * of the animal artificial insemination technician. In a job ad, "AI" means
 * artificial intelligence: those labels would turn "Senior AI Engineer" into
 * a farm job, so they are not read as titles.
 */
const misleading = (label: string, o: EscoOccupation) => /^ai\b/.test(label) && /insemination/.test(o.labels[0]);

export function loadEsco(): Esco {
  if (cached) return cached;
  const occ = occupations as EscoOccupation[];
  const sk = skills as EscoSkill[];
  const occupationByLabel = new Map<string, EscoOccupation>();
  // The first label is the preferred one: it wins over another occupation's alternative.
  for (const pass of [0, 1]) for (const o of occ) for (const [i, l] of o.labels.entries()) if ((i === 0) === (pass === 0) && !occupationByLabel.has(l) && !misleading(l, o)) occupationByLabel.set(l, o);
  const skillByLabel = new Map<string, EscoSkill>();
  for (const pass of [0, 1]) for (const s of sk) for (const [i, l] of s.labels.entries()) if ((i === 0) === (pass === 0) && !skillByLabel.has(l)) skillByLabel.set(l, s);
  cached = {
    occupations: new Map(occ.map((o) => [o.id, o])),
    skills: new Map(sk.map((s) => [s.id, s])),
    occupationByLabel,
    skillByLabel,
  };
  return cached;
}
