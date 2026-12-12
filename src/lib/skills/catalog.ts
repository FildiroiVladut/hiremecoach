import type { SKILL_CATEGORIES } from "@/lib/analysis/schema";
import type { Demand } from "@/lib/scoring/fit";

/**
 * Skills the app recognises in free text without AI: in quiz answers (demo
 * analysis) and in job postings (demo extraction). Patterns cover Romanian,
 * with and without diacritics, and English, since many postings are in English.
 */
export interface SkillDef {
  name: string;
  category: (typeof SKILL_CATEGORIES)[number];
  pattern: RegExp;
  demand: Demand;
}

export const SKILLS: SkillDef[] = [
  { name: "Vânzări B2B", category: "Vânzări", pattern: /(?<![\p{L}])(?:v[aâ]nz|v[aâ]nd|sales(?![\p{L}])|business development)/iu, demand: "mare" },
  { name: "Negociere", category: "Vânzări", pattern: /(?<![\p{L}])(?:negoci|negotiat)/iu, demand: "medie" },
  { name: "Relații cu clienții", category: "Vânzări", pattern: /(?<![\p{L}])(?:clien[tț]|customer|account management)/iu, demand: "mare" },
  { name: "Prezentări tehnice", category: "Vânzări", pattern: /(?<![\p{L}])(?:demo|prezent|present)/iu, demand: "medie" },
  { name: "Automatizare procese", category: "Tehnic", pattern: /(?<![\p{L}])(?:automatiz|automat(?:ion|e)|bot(?![\p{L}])|zapier|make\.com|n8n)/iu, demand: "mare" },
  { name: "Excel / Google Sheets", category: "Operațiuni", pattern: /(?<![\p{L}])(?:excel|sheets|spreadsheet)/iu, demand: "medie" },
  { name: "CRM", category: "Tehnic", pattern: /(?<![\p{L}])(?:crm(?![\p{L}])|hubspot|salesforce|pipedrive)/iu, demand: "medie" },
  { name: "JavaScript", category: "Tehnic", pattern: /(?<![\p{L}])(?:javascript|typescript|js(?![\p{L}])|node\.?js)/iu, demand: "mare" },
  { name: "React", category: "Tehnic", pattern: /(?<![\p{L}])(?:react(?![\p{L}])|next\.?js)/iu, demand: "mare" },
  { name: "HTML / CSS", category: "Tehnic", pattern: /(?<![\p{L}])(?:html|css)/iu, demand: "medie" },
  { name: "SQL", category: "Tehnic", pattern: /(?<![\p{L}])(?:sql|postgres|mysql)/iu, demand: "mare" },
  { name: "Python", category: "Tehnic", pattern: /(?<![\p{L}])python/iu, demand: "mare" },
  { name: "Analiză date", category: "Operațiuni", pattern: /(?<![\p{L}])(?:analiz|analys|analytics|raport|reporting|dashboard|statistic)/iu, demand: "mare" },
  { name: "Leadership echipă", category: "Leadership", pattern: /(?<![\p{L}])(?:echip|coordon|condus|[sș]ef(?![\p{L}])|team lead|lead(?:ing)? a team|people manag)/iu, demand: "medie" },
  { name: "Organizare", category: "Operațiuni", pattern: /(?<![\p{L}])(?:organiz|planific|program[aă]r|planning|scheduling)/iu, demand: "medie" },
  { name: "Gătit profesional", category: "Creativ", pattern: /(?<![\p{L}])(?:bucătar|bucatar|chef|meniu|gătit|gatit|patiser|kitchen|cook(?:ing)?)(?![\p{L}])/iu, demand: "medie" },
  { name: "Design UI", category: "Creativ", pattern: /(?<![\p{L}])(?:design|figma|ui(?![\p{L}])|ux(?![\p{L}]))/iu, demand: "medie" },
];

/** Catalog skills mentioned in a text. */
export const skillsIn = (text: string) => SKILLS.filter((s) => s.pattern.test(text));
