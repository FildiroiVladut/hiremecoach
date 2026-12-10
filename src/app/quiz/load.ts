import { AboutShape, migrateAbout } from "@/lib/quiz/about";
import { emptyDraft, STORAGE_KEY, type Draft } from "./draft";
import { adoptSaved } from "./master";
import { tidySkills } from "./skills";

function aboutFrom(d: Partial<Draft>): Draft["about"] {
  const parsed = AboutShape.safeParse(migrateAbout(d.about, d.goals as { minSalary?: unknown } | undefined));
  return parsed.success ? parsed.data : emptyDraft().about;
}

/** Reads the autosaved draft (the PDF is never saved: too big). Browser only. */
export function loadDraft(): Draft | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const d = JSON.parse(saved) as Partial<Draft>;
    const empty = emptyDraft();
    // Drafts saved by an older version may lack newer fields: fill them from an empty draft.
    return tidySkills(adoptSaved({
      ...empty,
      ...d,
      // A draft from before "Despre tine" was structured: converted, or started over.
      about: aboutFrom(d),
      goals: { ...empty.goals, ...d.goals },
      cv: { ...empty.cv, ...d.cv, pdfBase64: null, pdfName: null },
    }));
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return null;
  }
}
