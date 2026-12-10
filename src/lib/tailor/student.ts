/**
 * Ads only students can take: "Working Student", internships, or an ad
 * that asks to be enrolled. The tailor page asks the person's status first.
 */

const TITLE = /(?<![\p{L}])(?:working\s+student|werkstudent(?:in)?|student(?:in)?|intern(?:ship)?|stagiar(?:ă)?|stagiu|trainee|praktikant(?:in)?|praktikum)(?![\p{L}])/iu;
const ENROLLED = /(?<![\p{L}])(?:enrolled|enrollment|enrolment|immatrikuliert|eingeschrieben|înmatriculat[ăa]?|inmatriculat[ăa]?|currently studying|current(?:ly)? (?:a )?student|student (?:la|în anul)|student in (?:a|your))(?![\p{L}])/iu;

export function studentJob(title: string, text: string): { student: boolean; why: string | null } {
  const t = title.match(TITLE);
  if (t) return { student: true, why: t[0] };
  const e = text.match(ENROLLED);
  return e ? { student: true, why: e[0] } : { student: false, why: null };
}
