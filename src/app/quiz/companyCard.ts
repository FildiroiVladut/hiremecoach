/**
 * The company card of the Deck. It asks "Barko?" (Da / Schimb) only for a
 * name that was already there when the card opened, from the CV. A name
 * being typed is never turned into that question: typing "S" used to flip
 * the card to "S?" after the first letter (r4 E1).
 */
export type CompanyCard = { organization: string; typing: boolean };

export const openCompany = (organization: string): CompanyCard => ({ organization, typing: false });
/** A key in the field: from now on the card stays a field until the step changes. */
export const typeCompany = (_: CompanyCard, organization: string): CompanyCard => ({ organization, typing: true });
export const asksCompany = (c: CompanyCard): boolean => !!c.organization.trim() && !c.typing;
