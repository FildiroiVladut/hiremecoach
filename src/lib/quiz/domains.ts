/**
 * Work domains on the quiz's first step (the dial). `short` is printed on the
 * wheel, so it stays one short word; `name` and `roles` show in its centre.
 * The order is the order around the wheel, clockwise from 12 o'clock.
 */
export const DOMAINS = [
  { id: "software", short: "Software", name: "Software și IT", roles: "Developer · QA · DevOps · suport IT" },
  { id: "sales", short: "Vânzări", name: "Vânzări", roles: "Account executive · business development · presales" },
  { id: "marketing", short: "Marketing", name: "Marketing", roles: "Growth · conținut · social media · performance" },
  { id: "design", short: "Design", name: "Design și creație", roles: "UI/UX · grafică · video · copywriting" },
  { id: "data", short: "Date", name: "Date și analiză", roles: "Data analyst · BI · data engineer" },
  { id: "finance", short: "Finanțe", name: "Finanțe și contabilitate", roles: "Contabil · controller · analist financiar" },
  { id: "operations", short: "Operațiuni", name: "Operațiuni și logistică", roles: "Supply chain · achiziții · coordonare" },
  { id: "people", short: "HR", name: "HR și recrutare", roles: "Recruiter · HR generalist · training" },
  { id: "support", short: "Suport", name: "Suport și customer success", roles: "Suport clienți · customer success · account management" },
  { id: "engineering", short: "Inginerie", name: "Inginerie și producție", roles: "Mecanic · electric · producție" },
  { id: "education", short: "Educație", name: "Educație și formare", roles: "Profesor · trainer · design instrucțional" },
  { id: "hospitality", short: "HoReCa", name: "HoReCa și retail", roles: "Bucătărie · restaurant · hotel · magazin · evenimente" },
] as const;

export type DomainId = (typeof DOMAINS)[number]["id"];

export const DOMAIN_IDS = DOMAINS.map((d) => d.id) as unknown as readonly [DomainId, ...DomainId[]];

export const domainName = (id: string) => DOMAINS.find((d) => d.id === id)?.name ?? id;
