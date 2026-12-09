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
  { name: "Vânzări B2B", category: "Vânzări", pattern: /v[aâ]nz|v[aâ]nd|\bsales\b|business development/i, demand: "mare" },
  { name: "Negociere", category: "Vânzări", pattern: /negoci|negotiat/i, demand: "medie" },
  { name: "Relații cu clienții", category: "Vânzări", pattern: /clien[tț]|customer|account management/i, demand: "mare" },
  { name: "Prezentări tehnice", category: "Vânzări", pattern: /\bdemo|prezent|present/i, demand: "medie" },
  { name: "Automatizare procese", category: "Tehnic", pattern: /automatiz|automat(ion|e)|\bbot\b|zapier|make\.com|n8n/i, demand: "mare" },
  { name: "Excel / Google Sheets", category: "Operațiuni", pattern: /excel|sheets|spreadsheet/i, demand: "medie" },
  { name: "CRM", category: "Tehnic", pattern: /\bcrm\b|hubspot|salesforce|pipedrive/i, demand: "medie" },
  { name: "JavaScript", category: "Tehnic", pattern: /javascript|typescript|\bjs\b|node/i, demand: "mare" },
  { name: "React", category: "Tehnic", pattern: /react|next\.?js/i, demand: "mare" },
  { name: "HTML / CSS", category: "Tehnic", pattern: /\bhtml|\bcss/i, demand: "medie" },
  { name: "SQL", category: "Tehnic", pattern: /\bsql|postgres|mysql/i, demand: "mare" },
  { name: "Python", category: "Tehnic", pattern: /python/i, demand: "mare" },
  { name: "Analiză date", category: "Operațiuni", pattern: /analiz|analys|analytics|raport|reporting|dashboard|statistic/i, demand: "mare" },
  { name: "Leadership echipă", category: "Leadership", pattern: /echip|coordon|condus|(^|[^a-zăâîșț])[sș]ef\b|team lead|lead(ing)? a team|people manag/i, demand: "medie" },
  { name: "Organizare", category: "Operațiuni", pattern: /organiz|planific|program[aă]r|planning|scheduling/i, demand: "medie" },
  { name: "Gătit profesional", category: "Creativ", pattern: /buc[aă]t|\bchef\b|meniu|g[aă]t|restaurant|patiser|kitchen|\bcook/i, demand: "medie" },
  { name: "Design UI", category: "Creativ", pattern: /\bdesign|figma|\bui\b|\bux\b/i, demand: "medie" },
];

/** Catalog skills mentioned in a text. */
export const skillsIn = (text: string) => SKILLS.filter((s) => s.pattern.test(text));
