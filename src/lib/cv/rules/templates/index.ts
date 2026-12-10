import { ENTRY_SECTIONS, readEntries } from "../entries";
import type { TaggedLine } from "../sections";
import type { CvDocument, ParsedCv, ParsedEntry } from "../types";
import { readEuropass } from "./europass";
import { readLinkedIn } from "./linkedin";

export interface TemplateResult {
  source: Exclude<ParsedCv["source"], "generic">;
  entries: ParsedEntry[];
  /** Skills the template lists outside a skills section (LinkedIn's "Top Skills"). */
  skills?: string[];
}

/** Known CV templates are tried before the generic rules. */
export function detectTemplate(doc: CvDocument, tagged: TaggedLine[], now: Date): TemplateResult | null {
  const europass = readEuropass(tagged, now);
  if (europass) return { source: "europass", entries: europass };
  const linkedin = readLinkedIn(doc, tagged, now);
  if (linkedin) {
    // LinkedIn's education has no fixed shape beyond "School / Degree · (years)": the generic rules read it.
    const others = readEntries(doc, tagged.map((t) => (t.section === "experience" ? { ...t, section: "other" as const } : t)), {}, now).filter(
      (e) => ENTRY_SECTIONS.has(e.section) && e.section !== "experience",
    );
    return { source: "linkedin", entries: [...linkedin.entries, ...others], skills: linkedin.skills };
  }
  return null;
}
