/**
 * P3: with exactly one unexpected direction, say so plainly instead of
 * padding the list with weak ones (the analysis only keeps wild cards with
 * a bridge in the CV). None or several: nothing to add.
 */
export const ONE_WILD = "Am găsit o singură direcție neașteptată care chiar se sprijină pe CV-ul tău.";

export function wildNoteOf(roles: readonly { unexpected: boolean }[]): string | null {
  return roles.filter((r) => r.unexpected).length === 1 ? ONE_WILD : null;
}
