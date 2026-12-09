/**
 * Job sites come as suggestions; each user accepts or rejects them one by one.
 * Every source says what the app may do there, by the site's own terms:
 * "aplicare automată permisă" only with an official API or an email address,
 * otherwise "doar alertă" (you get the job and the CV, and apply on the site).
 */
export interface SourceDef {
  key: string;
  name: string;
  url: string;
  /** api: the app fetches it · manual: you paste postings you find there. */
  kind: "api" | "manual";
  allowsAutoApply: boolean;
  countries: ("global" | "ro" | "md" | "eu")[];
  note: string;
}

export const SOURCE_CATALOG: SourceDef[] = [
  { key: "remotive", name: "Remotive", url: "https://remotive.com", kind: "api", allowsAutoApply: false, countries: ["global"], note: "Joburi remote, prin API-ul public. Aplici pe site; anunțurile apar cu o zi întârziere." },
  { key: "arbeitnow", name: "Arbeitnow", url: "https://www.arbeitnow.com", kind: "api", allowsAutoApply: false, countries: ["eu"], note: "Joburi din Europa (mai ales Germania), prin API-ul public. Aplici pe site." },
  { key: "email", name: "Anunțuri cu aplicare prin email", url: "", kind: "manual", allowsAutoApply: true, countries: ["global"], note: "Lipești anunțul; dacă cere CV-ul pe email, aplicarea se poate face automat după ce conectezi Gmail." },
  { key: "ejobs", name: "eJobs", url: "https://www.ejobs.ro", kind: "manual", allowsAutoApply: false, countries: ["ro"], note: "Fără API public: lipești anunțul, aplici pe site." },
  { key: "bestjobs", name: "BestJobs", url: "https://www.bestjobs.eu", kind: "manual", allowsAutoApply: false, countries: ["ro"], note: "Fără API public: lipești anunțul, aplici pe site." },
  { key: "olx", name: "OLX Locuri de muncă", url: "https://www.olx.ro/locuri-de-munca/", kind: "manual", allowsAutoApply: false, countries: ["ro"], note: "Fără API public: lipești anunțul, aplici pe site." },
  { key: "rabota", name: "Rabota.md", url: "https://www.rabota.md", kind: "manual", allowsAutoApply: false, countries: ["md"], note: "Fără API public: lipești anunțul, aplici pe site." },
  { key: "delucru", name: "Delucru.md", url: "https://www.delucru.md", kind: "manual", allowsAutoApply: false, countries: ["md"], note: "Fără API public: lipești anunțul, aplici pe site." },
  { key: "indeed", name: "Indeed", url: "https://www.indeed.com", kind: "manual", allowsAutoApply: false, countries: ["global"], note: "Termenii interzic automatizarea: doar alertă." },
  { key: "linkedin", name: "LinkedIn", url: "https://www.linkedin.com/jobs/", kind: "manual", allowsAutoApply: false, countries: ["global"], note: "Termenii interzic automatizarea: doar alertă." },
];

const RO = /rom[aâ]nia|bucure[sș]ti|cluj|ia[sș]i|timi[sș]oara|bra[sș]ov|constan[tț]a|craiova|sibiu|oradea/i;
const MD = /moldova|chi[sș]in[aă]u|b[aă]l[tț]i/i;
const EU = /europ|german|berlin|munich|m[uü]nchen|austria|netherlands|olanda|spain|spania|ital|fran/i;

/** The catalog sites that suit the user's location. */
export function suggestSources(location: string): SourceDef[] {
  return SOURCE_CATALOG.filter(
    (s) =>
      s.countries.includes("global") ||
      (s.countries.includes("ro") && RO.test(location)) ||
      (s.countries.includes("md") && MD.test(location)) ||
      (s.countries.includes("eu") && (EU.test(location) || RO.test(location))),
  );
}
