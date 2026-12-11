import type { Letter } from "./letter";

/**
 * r4 F6, client-safe (letter.ts pulls the matcher): Direct = what they ask → the
 * line that proves it; Cald = the story letter; Cu cifre = the person's numbers, one per line.
 */
export const LETTER_TONES = ["direct", "cald", "cifre"] as const;
export type LetterTone = (typeof LETTER_TONES)[number];

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;

/** Another tone: the one shown keeps its edits, the chosen one comes back as it was left. */
export function withTone(l: Letter, tone: LetterTone): Letter {
  const now = l.tone ?? "cald";
  const next = l.tones?.[tone];
  if (tone === now || !next) return l;
  const out = { ...l, tone, tones: { ...l.tones, [now]: l.paragraphs }, paragraphs: next };
  return { ...out, words: words([out.salutation, ...out.paragraphs.map((p) => p.text), out.signoff, out.name].join(" ")) };
}
