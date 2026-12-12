/**
 * Work fields: one taxonomy for the Dial, the timeline lanes and the analysis
 * (round 5, E0). Client-safe: ids, names and ISCO-08 prefixes only, never ESCO
 * data. The 12 core fields are the Dial's original slices (same ids, order and
 * copy); the others can be added to the wheel by the person (W3) or proven by
 * an experience (E5). An ESCO occupation belongs to the field whose ISCO prefix
 * is the longest match of its 4-digit code.
 */

export interface Field {
  id: string;
  /** ≤ 10 characters, printed on the Dial. */
  short: string;
  name: string;
  /** The hub line: typical roles. */
  roles: string;
  /** ISCO-08 prefixes, longest prefix wins. */
  isco: string[];
  core: boolean;
}

export const FIELDS = [
  // ---- core: the Dial's 12 slices, same ids, order and copy as before ----
  { id: "software", short: "Software", name: "Software și IT", roles: "Developer · QA · DevOps · suport IT", isco: ["133", "25", "35"], core: true },
  { id: "sales", short: "Vânzări", name: "Vânzări", roles: "Account executive · business development · presales", isco: ["1221", "2433", "2434", "332", "52", "3339"], core: true },
  { id: "marketing", short: "Marketing", name: "Marketing", roles: "Growth · conținut · social media · performance", isco: ["1222", "2431", "2432"], core: true },
  { id: "design", short: "Design", name: "Design și creație", roles: "UI/UX · grafică · video · copywriting", isco: ["2163", "2166", "3432"], core: true },
  { id: "data", short: "Date", name: "Date și analiză", roles: "Data analyst · BI · data engineer", isco: ["212"], core: true },
  { id: "finance", short: "Finanțe", name: "Finanțe și contabilitate", roles: "Contabil · controller · analist financiar", isco: ["1211", "241", "331", "431", "421"], core: true },
  { id: "operations", short: "Operațiuni", name: "Operațiuni și logistică", roles: "Supply chain · achiziții · coordonare", isco: ["1324", "3323", "3331", "432"], core: true },
  { id: "people", short: "HR", name: "HR și recrutare", roles: "Recruiter · HR generalist · training", isco: ["1212", "2423", "2424", "3333", "4416"], core: true },
  { id: "support", short: "Suport", name: "Suport și customer success", roles: "Suport clienți · customer success · account management", isco: ["41", "42", "334", "44"], core: true },
  { id: "engineering", short: "Inginerie", name: "Inginerie și producție", roles: "Mecanic · electric · producție", isco: ["214", "215", "311", "313", "72", "74", "82"], core: true },
  { id: "education", short: "Educație", name: "Educație și formare", roles: "Profesor · trainer · design instrucțional", isco: ["23", "1345", "5312"], core: true },
  { id: "hospitality", short: "HoReCa", name: "HoReCa și retail", roles: "Bucătărie · restaurant · hotel · magazin · evenimente", isco: ["141", "142", "3434", "512", "513", "523", "94"], core: true },
  // ---- added by the person or proven by a CV ----
  { id: "legal", short: "Juridic", name: "Juridic", roles: "Avocat · consilier juridic · notar · mediator", isco: ["261", "3411"], core: false },
  { id: "health", short: "Sănătate", name: "Sănătate", roles: "Medic · asistent medical · farmacist · fizioterapeut", isco: ["22", "32", "1342", "1343", "532"], core: false },
  { id: "construction", short: "Construcții", name: "Construcții și arhitectură", roles: "Inginer constructor · șef de șantier · arhitect", isco: ["1323", "2142", "2161", "2162", "2164", "2165", "3112", "3123", "71", "9312", "9313"], core: false },
  { id: "agriculture", short: "Agricultură", name: "Agricultură și mediu", roles: "Agronom · fermier · silvicultor · zootehnist", isco: ["1311", "1312", "2132", "3142", "3143", "61", "62", "63", "92"], core: false },
  { id: "transport", short: "Transport", name: "Transport și logistică rutieră", roles: "Șofer · dispecer · pilot · controlor trafic", isco: ["315", "83", "511", "4323", "5165", "9331", "9333"], core: false },
  { id: "media", short: "Media", name: "Media și comunicare", roles: "Jurnalist · redactor · traducător · editor", isco: ["264", "3521"], core: false },
  { id: "arts", short: "Artă", name: "Artă și cultură", roles: "Artist · muzician · fotograf · curator", isco: ["262", "265", "343"], core: false },
  { id: "science", short: "Știință", name: "Știință și cercetare", roles: "Cercetător · chimist · biolog · fizician", isco: ["1223", "211", "213", "314"], core: false },
  { id: "public", short: "Public", name: "Administrație publică", roles: "Funcționar public · consilier politici · inspector", isco: ["111", "1213", "2422", "335"], core: false },
  { id: "social", short: "Social", name: "Social și psihologie", roles: "Psiholog · asistent social · consilier", isco: ["263", "341", "3412", "531"], core: false },
  { id: "security", short: "Siguranță", name: "Siguranță și apărare", roles: "Poliție · pompieri · pază · armată", isco: ["0", "54"], core: false },
  { id: "wellness", short: "Wellness", name: "Frumusețe, fitness și sport", roles: "Hair stylist · cosmetician · antrenor", isco: ["342", "514", "516"], core: false },
  { id: "trades", short: "Meserii", name: "Meserii și producție", roles: "Electrician · sudor · tâmplar · operator CNC", isco: ["73", "75", "81", "93", "96", "7"], core: false },
  { id: "facility", short: "Întreținere", name: "Curățenie și întreținere", roles: "Administrator clădire · menaj · întreținere", isco: ["515", "91"], core: false },
  { id: "management", short: "Management", name: "Management general", roles: "Director general · manager de operațiuni", isco: ["11", "12", "13", "14"], core: false },
] as const satisfies readonly Field[];

export type FieldId = (typeof FIELDS)[number]["id"];

export const FIELD_IDS = FIELDS.map((f) => f.id) as unknown as readonly [FieldId, ...FieldId[]];

export const CORE_FIELDS = FIELDS.filter((f) => f.core);

export const fieldById = (id: string): Field | undefined => FIELDS.find((f) => f.id === id);

export const isFieldId = (id: string): id is FieldId => FIELDS.some((f) => f.id === id);

/** Every prefix of every field, longest first, so the longest prefix wins. */
const PREFIXES = FIELDS.flatMap((f) => f.isco.map((p) => ({ p, id: f.id as FieldId }))).sort((a, b) => b.p.length - a.p.length);

const SALES_LABEL = /\bsales\b|\baccount\b/;
const DATA_LABEL = /\bdata\b|statistic|business intelligence/;

/**
 * The field of an occupation from its ISCO-08 code (and its English preferred
 * label, for the data field that ISCO spreads over several groups).
 */
export function fieldOfIsco(isco4: string, enLabel = ""): FieldId {
  if (DATA_LABEL.test(enLabel.toLowerCase())) return "data";
  // Retail and wholesale managers (142x) are HoReCa and retail, but a "sales account manager" sells: Vânzări.
  if (isco4.startsWith("142") && SALES_LABEL.test(enLabel.toLowerCase())) return "sales";
  const hit = PREFIXES.find(({ p }) => isco4.startsWith(p));
  if (hit) return hit.id;
  // Nothing listed: the first digit decides; 2 and 3 take the closest listed prefix of the same 2-digit group.
  const d = isco4.charAt(0);
  if (d === "2" || d === "3") {
    const group = PREFIXES.filter(({ p }) => p.startsWith(isco4.slice(0, 2)));
    if (group.length) {
      const n = Number(isco4.padEnd(4, "0"));
      return group.sort((a, b) => Math.abs(Number(a.p.padEnd(4, "0")) - n) - Math.abs(Number(b.p.padEnd(4, "0")) - n))[0].id;
    }
    return d === "2" ? "management" : "engineering";
  }
  return ({ "1": "management", "4": "support", "5": "facility", "6": "agriculture", "7": "trades", "8": "trades", "9": "facility" } as Record<string, FieldId>)[d] ?? "management";
}
