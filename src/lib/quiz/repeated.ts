import { normOrg, orgScore, overlap, titleScore } from "@/lib/cv/merge";
import type { Experience } from "./schema";

/**
 * The same job listed more than once in a set of answers: same company, same
 * title, the same months. Profiles analysed before every source was merged
 * have them (each CV's copy of a job, plus the saved profile's), and the
 * analysis then counted the evidence two or three times. Two different roles
 * at one company (Sous Chef, then Head Chef) are not repeats.
 */

const pad = (n: number) => String(n).padStart(2, "0");
const spanOf = (e: Experience) => ({
  start: `${e.startYear}-${pad(e.startMonth ?? 1)}`,
  end: e.endYear === null ? null : `${e.endYear}-${pad(e.endMonth ?? 12)}`,
  ongoing: e.endYear === null,
});

/** "Head Chef (Barko)" for every job that appears more than once, each named once. */
export function repeatedJobs(exps: Experience[], now = new Date()): string[] {
  const out = new Set<string>();
  exps.forEach((a, i) => {
    if (!normOrg(a.organization)) return;
    for (const b of exps.slice(i + 1)) {
      if (orgScore(a.organization, b.organization) >= 0.88 && titleScore(a.role, b.role) >= 0.85 && overlap(spanOf(a), spanOf(b), now) >= 0.5)
        out.add(`${a.role} (${a.organization.split(/\s*,\s*|\s+·\s+/)[0].trim()})`);
    }
  });
  return [...out];
}

/** Why answers can't be analysed as they are, or null. */
export function repeatedError(exps: Experience[], now = new Date()): string | null {
  const rep = repeatedJobs(exps, now);
  if (!rep.length) return null;
  return `Unele joburi apar de două ori (${rep.slice(0, 3).join("; ")}${rep.length > 3 ? "…" : ""}). Unește-le în Profil complet, apoi trimite din nou.`;
}
