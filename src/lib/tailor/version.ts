import type { CvDraft } from "./cv";
import type { Letter } from "./letter";
import type { CvStyle } from "./style";

/**
 * A saved version (r4 F3 "Salvează versiunea"): the CV, the letter, how the
 * paper looked and the photo, copied whole. Later edits on the page never
 * reach a saved version; "Aplică" always sends the newest one.
 */
export interface VersionDoc {
  cv: CvDraft;
  letter: Letter;
  style: CvStyle;
  /** The photo as it was when saved (data URL), or null. */
  photo: string | null;
}

/** A deep copy: nothing the page holds is shared with the saved version. */
export const snapshotOf = (doc: VersionDoc): VersionDoc => structuredClone(doc);

/** Whether the page still shows exactly what was last saved (the button then reads "✓ Versiune salvată"). */
export const sameVersion = (a: VersionDoc | null, b: VersionDoc | null): boolean => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
