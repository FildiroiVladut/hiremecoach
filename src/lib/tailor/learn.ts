import type { CvDraft, CvEdits, ExpMode } from "./cv";
import type { Lang } from "./lang";

/**
 * What the draft learns from the person: if they showed less of the same
 * field (hid it, or cut it to one line), or removed the same skill, on 2
 * locked CVs for similar jobs (same ISCO-2 group), the next draft does it
 * too, and says so.
 */

export const LEARN_AFTER = 2;
const RANK: Record<ExpMode, number> = { full: 2, line: 1, hidden: 0 };

/** The person's changes, compared to the suggestion: computed on Lock it in. */
export function editsOf(suggested: CvDraft, final: CvDraft): CvEdits {
  const demoted = new Map<string, ExpMode>();
  const promoted = new Set<string>();
  for (const e of final.experiences) {
    const was = suggested.experiences.find((x) => x.expId === e.expId);
    if (was && e.group && RANK[e.mode] > RANK[was.mode]) promoted.add(e.group);
    if (!was || !e.group || RANK[e.mode] >= RANK[was.mode]) continue;
    // One verdict per field: the strongest (hidden beats one line).
    const had = demoted.get(e.group);
    if (!had || RANK[e.mode] < RANK[had]) demoted.set(e.group, e.mode);
  }
  const removedSkills = suggested.skills.filter((k) => !final.skills.includes(k));
  const addedSkills = final.skills.filter((k) => !suggested.skills.includes(k));
  return { jobGroup: final.jobGroup, demoted: [...demoted.entries()].map(([group, mode]) => ({ group, mode })), promoted: [...promoted].filter((g) => !demoted.has(g)), removedSkills, addedSkills };
}

const FIELD: Record<string, Record<Lang, string>> = {
  hospitality: { ro: "bucătăriile", en: "the kitchen roles" },
  it: { ro: "joburile IT", en: "the IT roles" },
  "sales-pm": { ro: "vânzările", en: "the sales roles" },
  generic: { ro: "celelalte joburi", en: "the other roles" },
};

/** Apply what 2 or more past edits for similar jobs agree on. Pure: the draft in, a draft out. `past` is newest first. */
export function applyLearned(cv: CvDraft, past: CvEdits[]): CvDraft {
  const similar = past.filter((p) => p.jobGroup === cv.jobGroup);
  // The newest choice wins: a field shown again, or a skill added back, undoes what was learned.
  const undone = new Set(similar[0]?.promoted ?? []);
  const readded = new Set(similar[0]?.addedSkills ?? []);
  if (similar.length < LEARN_AFTER) return cv;
  const lang = cv.lang;
  const notes: string[] = [];
  const modes = new Map<string, ExpMode>();
  const fields = new Set(similar.flatMap((p) => p.demoted.map((d) => d.group)));
  for (const g of fields) {
    if (undone.has(g)) continue;
    const votes = similar.map((p) => p.demoted.find((d) => d.group === g)?.mode).filter((m): m is ExpMode => !!m);
    if (votes.length < LEARN_AFTER) continue;
    // The milder of the repeated choices: two "hidden" hide it; a "hidden" and a "one line" make it one line.
    const mode = votes.some((m) => m === "line") ? "line" : "hidden";
    modes.set(g, mode);
    const what = FIELD[g]?.[lang] ?? FIELD.generic[lang];
    notes.push(
      lang === "ro"
        ? mode === "hidden" ? `Am ascuns ${what}, ca data trecută.` : `Am restrâns ${what} la un rând, ca data trecută.`
        : mode === "hidden" ? `Hid ${what}, like last time.` : `Cut ${what} to one line, like last time.`,
    );
  }
  const counts = new Map<string, number>();
  for (const p of similar) for (const k of new Set(p.removedSkills)) counts.set(k, (counts.get(k) ?? 0) + 1);
  const drop = new Set([...counts.entries()].filter(([k, n]) => n >= LEARN_AFTER && !readded.has(k)).map(([k]) => k).filter((k) => cv.skills.includes(k)));
  if (drop.size) notes.push(lang === "ro" ? `Am scos ${[...drop].map((k) => `„${k}”`).join(", ")}, ca data trecută.` : `Removed ${[...drop].map((k) => `"${k}"`).join(", ")}, like last time.`);
  if (!notes.length) return cv;
  return {
    ...cv,
    experiences: cv.experiences.map((e) => {
      const m = e.group ? modes.get(e.group) : undefined;
      return m && RANK[m] < RANK[e.mode] ? { ...e, mode: m, collapsed: true } : e;
    }),
    skills: cv.skills.filter((k) => !drop.has(k)),
    skillPool: [...cv.skillPool, ...drop],
    notes: [...cv.notes, ...notes],
  };
}
