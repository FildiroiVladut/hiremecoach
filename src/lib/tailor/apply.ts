/**
 * "Aplică" (r4 F5): what the preview sheet needs, pure and client-safe.
 * Nothing here sends anything: the sheet opens the person's email app or
 * the ad's page, and "Am aplicat" is their word that it went out.
 */

/** Letters, digits and "_" only: "Vlăduț Fildiroi" → "Vladut_Fildiroi". */
export const fileSafe = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\w]+/g, "_")
    .replace(/^_|_$/g, "");

/** `CV_<Nume>_<Rol>`: the PDF's name (the print dialog saves it under the page title). */
export const pdfName = (kind: "CV" | "Scrisoare", name: string, role: string) => `${kind}_${fileSafe(name) || "Nume"}_${fileSafe(role) || "Rol"}`;

export const subjectOf = (lang: "ro" | "en", role: string, name: string) =>
  lang === "ro" ? `Aplicare: ${role}${name.trim() ? ` · ${name.trim()}` : ""}` : `Application: ${role}${name.trim() ? ` · ${name.trim()}` : ""}`;

/** The body says the CV is attached: a mailto link can't attach it, the person does. */
export const bodyOf = (lang: "ro" | "en", letter: string) => `${letter.trim()}\n\n${lang === "ro" ? "Am atașat CV-ul în PDF." : "My CV is attached as a PDF."}`;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const validEmail = (s: string) => EMAIL.test(s.trim());

export function mailtoOf(to: string, subject: string, body: string): string {
  return `mailto:${validEmail(to) ? encodeURIComponent(to.trim()).replace("%40", "@") : ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** The ad's page, when it is one a person can open (a pasted ad has none). */
export const adPage = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? url : null);

export type ApplyChannel = "email-manual" | "site" | "other";
/** How it went out, from what the sheet holds: an address → email; no address but the ad's page → site. */
export function channelOf(to: string, url: string | null): ApplyChannel {
  if (validEmail(to)) return "email-manual";
  return adPage(url) ? "site" : "other";
}
