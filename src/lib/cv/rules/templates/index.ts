import type { TaggedLine } from "../sections";
import type { CvDocument, ParsedCv, ParsedEntry } from "../types";

export interface TemplateResult {
  source: Exclude<ParsedCv["source"], "generic">;
  entries: ParsedEntry[];
  /** Skills the template lists outside a skills section (LinkedIn's "Top Skills"). */
  skills?: string[];
}

/** Known CV templates are tried before the generic rules. */
export function detectTemplate(_doc: CvDocument, _tagged: TaggedLine[], _now: Date): TemplateResult | null {
  return null;
}
