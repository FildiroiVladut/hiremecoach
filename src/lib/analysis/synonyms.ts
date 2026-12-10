import type { Demand } from "@/lib/scoring/fit";
import type { SKILL_CATEGORIES } from "./schema";

/**
 * Concepts behind skill names, in English and Romanian. A declared skill takes
 * the concepts its name points to ("Supplier & stock control" → supply), and
 * an experience proves it when its text shows one of them ("managed suppliers,
 * stock"). Without this, "Kitchen leadership" only matched the words
 * "kitchen leadership", which no CV writes in its experience.
 */

export interface Concept {
  id: string;
  /** Name used when the concept is inferred rather than declared. */
  name: string;
  category: (typeof SKILL_CATEGORIES)[number];
  demand: Demand;
  /** A job family this concept belongs to (inferred only for that family). */
  family?: string;
  /** So wide that it yields to any narrower concept in the same name. */
  broad?: boolean;
  /** Soft skills anyone can claim: proven only by 2+ experiences, never ranked first. */
  generic?: boolean;
  /** A skill name that means this concept. */
  name_: RegExp;
  /** Experience text that proves it. */
  evidence: RegExp;
}

const c = (x: Omit<Concept, "name_"> & { names: RegExp }): Concept => ({ ...x, name_: x.names });

export const CONCEPTS: Concept[] = [
  // Kitchen
  c({ id: "cooking", name: "Gătit profesional", category: "Creativ", demand: "medie", family: "culinary", broad: true,
    names: /g[aă]tit|cooking|\bcuisine\b|buc[aă]t[aă]ri|culinar|\bchef\b/i,
    evidence: /\bchef\b|\bcooks?\b|\bcooking\b|buc[aă]t[aă]r|kitchen|restaurant|bistro|\bcovers\b|\bmenus?\b|meniu/i }),
  c({ id: "kitchen-leadership", name: "Conducere bucătărie", category: "Leadership", demand: "medie", family: "culinary",
    names: /leader|leading|conduc|brigad|kitchen manag|team manag|management (?:de )?echip/i,
    evidence: /\bled\b|\blead(?:ing)?\b|brigade|team of \d|\d+[- ](?:person|people|strong)\b|head chef|executive chef|sous[- ]?chef|chef de cuisine|kitchen manager|ran (?:the|a) (?:kitchen|line|bistro|prep|pass)|\bcondus|coordonat|echip[aă] de \d|brigad|buc[aă]t[aă]r[- ]?[sș]ef/i }),
  c({ id: "hiring-training", name: "Recrutare și instruire", category: "Leadership", demand: "medie",
    names: /hiring|\bhire|recrut|angaj|training|train\b|instru|mentor|onboard|formare/i,
    evidence: /\bhired\b|\bhiring\b|recruit|\btrained\b|\btraining\b|\bmentor|onboard|angajat|recrutat|instruit|format\b|preg[aă]tit (?:personal|echip)/i }),
  c({ id: "pasta", name: "Paste proaspete", category: "Creativ", demand: "medie", family: "culinary",
    names: /pasta|\bpaste\b/i,
    evidence: /pasta|\bpaste\b|ravioli|tortell|gnocchi|tagliatell/i }),
  c({ id: "italian", name: "Bucătărie italiană", category: "Creativ", demand: "medie", family: "culinary",
    names: /ital/i,
    evidence: /ital|pasta|puglia|sicil|trattoria|osteria|risotto/i }),
  c({ id: "seafood", name: "Pește și fructe de mare", category: "Creativ", demand: "medie", family: "culinary",
    names: /\bfish\b|seafood|pe[sș]te|fructe de mare|mediterran/i,
    evidence: /\bfish\b|seafood|sturgeon|shellfish|secondi|pe[sș]te|fructe de mare|mediterran/i }),
  c({ id: "fine-dining", name: "Fine dining", category: "Creativ", demand: "medie", family: "culinary",
    names: /fine[- ]dining|tasting|degusta|gastronom/i,
    evidence: /fine[- ]dining|tasting menu|michelin|gault|\bjre\b|50 best|gambero|meniu (?:de )?degusta|wine[- ]pairing/i }),
  c({ id: "menu", name: "Dezvoltare meniuri", category: "Creativ", demand: "medie", family: "culinary",
    names: /\bmenu|meniu|recipe|re[tț]et/i,
    evidence: /\bmenus?\b|meniu|specials|tasting|pairing|re[tț]et|recipe|invented|new (?:dish|brand)/i }),
  c({ id: "events", name: "Evenimente și banqueting", category: "Operațiuni", demand: "medie", family: "culinary",
    names: /banquet|event|eveniment|catering|large/i,
    evidence: /\bevents?\b|banquet|catering|wedding|nunt|eveniment|\d+\+? guests|invita[tț]i|parties|petrecer/i }),
  c({ id: "creative-fusion", name: "Bucătărie creativă / fusion", category: "Creativ", demand: "medie", family: "culinary",
    names: /creative|creativ|fusion|asian|asiatic/i,
    evidence: /fusion|asian|asiatic|korean|indian|thai|japanese|creative|creativ|invented|inventat/i }),
  c({ id: "private-dining", name: "Private dining", category: "Creativ", demand: "medie", family: "culinary",
    names: /private|privat|personal chef/i,
    evidence: /private (?:chef|events?|dining|table|parties|household)|household|live-in|personal chef|evenimente private|chef privat/i }),
  c({ id: "supply", name: "Furnizori și stocuri", category: "Operațiuni", demand: "medie",
    names: /supplier|furnizor|\bstock|\bstoc|procure|achizi|inventor|inventar|sourcing|aprovizion/i,
    evidence: /supplier|furnizor|\bstocks?\b|\bstoc(?:uri)?\b|procure|sourcing|achizi|inventor|inventar|ordering|comenzi|aprovizion/i }),
  c({ id: "waste-cost", name: "Food cost și reducerea risipei", category: "Operațiuni", demand: "medie", family: "culinary",
    names: /waste|risip|cross[- ]util|food cost|\bcost/i,
    evidence: /waste|cross[- ]utili|risip|food cost|per ingredient|\bcosts?\b|margin|marj/i }),
  c({ id: "diets", name: "Alergeni și diete speciale", category: "Operațiuni", demand: "medie", family: "culinary",
    names: /allerg|alerg|diet|wellness|intoleran|vegan|gluten/i,
    evidence: /allerg|alerg|\bdiets?\b|diete|wellness|vegan|gluten|regim|intoleran/i }),
  c({ id: "hygiene", name: "Siguranță alimentară (HACCP)", category: "Operațiuni", demand: "medie", family: "culinary",
    names: /haccp|hygien|igien|food safety|siguran[tț][aă] aliment/i,
    evidence: /haccp|hygien|igien|food safety|siguran[tț][aă] aliment/i }),
  c({ id: "pastry", name: "Patiserie", category: "Creativ", demand: "medie", family: "culinary",
    names: /pastry|patiser|dessert|desert|bak|brut[aă]r/i,
    evidence: /pastry|patiser|dessert|desert|\bbak|brut[aă]r|cofet/i }),
  c({ id: "kitchen-ops", name: "Operațiuni bucătărie", category: "Operațiuni", demand: "medie", family: "culinary",
    names: /operations|opera[tț]iuni|kitchen manag|launch|deschider/i,
    evidence: /operations|end to end|launched|site search|first orders|opera[tț]iuni|deschis|lansat|\bprep\b|the line|the pass/i }),
  // Soft skills anyone can claim.
  c({ id: "customer", name: "Relații cu clienții", category: "Vânzări", demand: "mare", generic: true,
    names: /customer|client|guest relation|relații cu/i,
    evidence: /clien[tț]|customer|account management/i }),
  c({ id: "organizing", name: "Organizare", category: "Operațiuni", demand: "medie", generic: true,
    names: /organiz|planning|planific|time management/i,
    evidence: /organiz|planific|program[aă]r|planning|scheduling/i }),
  c({ id: "communication", name: "Comunicare", category: "Leadership", demand: "medie", generic: true,
    names: /communic|comunic|teamwork|team ?work|lucru [iî]n echip|team player|adaptab|problem[- ]solving|flexib/i,
    evidence: /communicat|comunic|presented|prezent/i }),
];

/** Concepts a skill name points to. */
export const conceptsFor = (skillName: string) => CONCEPTS.filter((k) => k.name_.test(skillName));

const STOP = new Set(["and", "with", "for", "the", "control", "skills", "skill", "basic", "advanced", "avansat", "mediu", "pentru", "sau", "cu", "de", "din", "management", "large", "general"]);

/** Words for how work is done, not what it is about: they prove a skill only when its name has nothing else. */
const PROCESS = /^(?:coordinat|coordonar|communicat|comunicar|organi[sz]at|organizar|maintenan|mentenan|setup|building|relations|rela[tț]ii|operations|opera[tț]iuni|development|dezvoltar|planning|planificar|support|suport)/;

/**
 * Last resort for a name no concept covers: its distinctive words, matched as
 * word starts ("Sushi rolling" → sushi, rolling).
 */
export function wordsPattern(skillName: string): RegExp | null {
  let words = skillName
    .toLowerCase()
    .split(/[^\p{L}\d+#]+/u)
    .filter((w) => w.length >= 4 && !STOP.has(w));
  // "Sales & marketing coordination" is proven by sales or marketing: "team coordination" in a kitchen says nothing about it.
  const distinct = words.filter((w) => !PROCESS.test(w));
  if (distinct.length) words = distinct;
  if (!words.length) return null;
  const esc = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?:^|[^\\p{L}])(?:${esc.join("|")})`, "iu");
}

/** Numbers that measure work: team size, covers, guests, ratings, revenue, percentages. */
export const QUANTITY =
  /\d[\d.,]*\+?\s*(?:[-–]\s*\d+\+?\s*)?(?:-?\s*(?:person|people|strong)\b|persoane|oameni|covers?\b|guests?\b|invita[tț]i|clien[tț]i|clients?\b|customers?\b|staff\b|cooks?\b|members\b|seats?\b|locuri|dishes\b|feluri|mese\b|orders?\b|comenzi|programări|%|lei\b|eur\b|€|\$|k\b)|\d\.\d\+?\s*(?:ratings?|stars?|stele|rating)|(?:team|brigade|echip[aă]) of \d+/i;

/** Recognitions of a kitchen or a person's work. */
export const RECOGNITION = /michelin|gambero rosso|\bjre\b|jeunes restaurateurs|gault\s*&?\s*millau|50 best|bib gourmand|\btoques?\b|world'?s best|award|premi(?:u|at)/i;

/** Titles that lead people. */
export const LEADERSHIP_TITLE =
  /head chef|executive chef|chef executiv|sous[- ]?chef|chef de cuisine|kitchen manager|buc[aă]t[aă]r[- ]?[sș]ef|\bmanager\b|\bhead of\b|team lead|\blead\b|director|supervisor|coordonator|coordinator|[sș]ef\b|founder|fondator|owner|patron/i;
