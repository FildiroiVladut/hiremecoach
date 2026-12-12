/**
 * Etalon (SPEC D11): the four CVs and the searches that collect their real
 * ads, once. The searches are broad on purpose (every role the CV holds, RO
 * and EN), so the pool also holds the jobs a good ranking should push down.
 */

export interface EtalonSearch {
  keywords: string;
  where: "ro" | "remote" | "abroad";
  /** For "abroad": ISO code, lower case. */
  country?: string;
}

export interface EtalonCv {
  id: string;
  /** Who it is, for the labelling sheet. */
  label: string;
  /** The CV file in test/fixtures/cv (or the upload, for Vladut). */
  file: string;
  city: string;
  searches: EtalonSearch[];
}

const ro = (...k: string[]): EtalonSearch[] => k.map((keywords) => ({ keywords, where: "ro" }));
const remote = (...k: string[]): EtalonSearch[] => k.map((keywords) => ({ keywords, where: "remote" }));
const abroad = (country: string, ...k: string[]): EtalonSearch[] => k.map((keywords) => ({ keywords, where: "abroad", country }));

export const ETALON_CVS: EtalonCv[] = [
  {
    id: "vladut",
    label: "Vladut · Head Chef / Private Chef, 2 ani IT în trecut",
    file: "CV_Fildiroi_Vladut_1.pdf",
    city: "București",
    searches: [
      ...ro("Head Chef", "Bucătar șef", "Sous Chef", "Chef de Partie", "Private Chef", "Bucătar", "IT Project Manager", "Web Developer"),
      ...remote("Web Developer", "IT Project Manager"),
      ...abroad("it", "Chef de Partie", "Sous Chef"),
    ],
  },
  {
    id: "avocat",
    label: "Ilinca · avocat, Senior Associate (litigii)",
    file: "avocat-ilinca.pdf",
    city: "București",
    searches: [...ro("Avocat", "Senior Associate", "Consilier juridic", "Avocat litigii", "Legal Counsel"), ...remote("Legal Counsel")],
  },
  {
    id: "mecanic",
    label: "Sorin · mecanic auto / tehnician diagnoză, a lucrat în Germania",
    file: "cv-test-mecanic-sorin-tanase.pdf",
    city: "București",
    searches: [...ro("Mecanic auto", "Tehnician diagnoză auto", "Electrician auto", "Mecatronist auto"), ...abroad("de", "Kfz-Mechatroniker", "Kfz-Mechaniker")],
  },
  {
    id: "hr",
    label: "Corina · HR Director / Head of People",
    file: "cv-test-hr-corina-vasilescu-moraru.pdf",
    city: "București",
    searches: [...ro("HR Director", "Head of People", "HR Manager", "HR Business Partner"), ...remote("HR Business Partner")],
  },
];

/** Ads kept per CV: enough to measure the top 10, few enough to label in ~15 minutes. */
export const ADS_PER_CV = 40;
