import { fold } from "@/lib/cv/rules/text";

/** The job's language from its small words, and the fixed labels of a CV and letter in each. */

export type Lang = "ro" | "en";

const RO = /\b(?:si|cu|pentru|de|la|in|din|pe|care|un|o|sau|este|sunt|vei|esti|nostru|noastra|echipa|experienta|cerinte|oferim)\b/g;
const EN = /\b(?:the|and|with|for|of|in|at|you|we|our|your|is|are|will|team|experience|requirements|to)\b/g;

export function jobLang(text: string): Lang {
  const f = fold(text);
  return (f.match(RO)?.length ?? 0) >= (f.match(EN)?.length ?? 0) ? "ro" : "en";
}

export const LABELS: Record<Lang, Record<"experience" | "earlier" | "skills" | "languages" | "certificates" | "recognitions" | "education" | "present" | "summary", string>> = {
  ro: { experience: "Experiență", earlier: "Anterior", skills: "Competențe", languages: "Limbi", certificates: "Certificări", recognitions: "Bucătării recunoscute", education: "Educație", present: "prezent", summary: "Profil" },
  en: { experience: "Experience", earlier: "Earlier", skills: "Skills", languages: "Languages", certificates: "Certificates", recognitions: "Recognised kitchens", education: "Education", present: "present", summary: "Profile" },
};

const LANG_NAMES: Record<Lang, Record<string, string>> = {
  ro: { ro: "Română", en: "Engleză", it: "Italiană", fr: "Franceză", de: "Germană", es: "Spaniolă", hu: "Maghiară" },
  en: { ro: "Romanian", en: "English", it: "Italian", fr: "French", de: "German", es: "Spanish", hu: "Hungarian" },
};
export const languageLine = (code: string, level: string, lang: Lang) =>
  `${LANG_NAMES[lang][code] ?? code.toUpperCase()} (${level === "nativ" ? (lang === "ro" ? "nativ" : "native") : level})`;

/** A line's language from its small words; null when it has none to tell by. */
export function textLang(text: string): Lang | null {
  const f = fold(text);
  const ro = f.match(RO)?.length ?? 0;
  const en = f.match(EN)?.length ?? 0;
  return ro === en ? null : ro > en ? "ro" : "en";
}

/** The language most of these lines are in (ties and silence: null). */
export function mostLang(lines: readonly string[]): Lang | null {
  let ro = 0;
  let en = 0;
  for (const l of lines) {
    const x = textLang(l);
    if (x === "ro") ro++;
    else if (x === "en") en++;
  }
  return ro === en ? null : ro > en ? "ro" : "en";
}

/** Whether a source line may be quoted inside a sentence in `lang`: only when it is in that language. */
export const quotable = (text: string, lang: Lang) => textLang(text) === lang;
