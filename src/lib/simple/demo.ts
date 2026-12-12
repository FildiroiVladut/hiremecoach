import type { SimpleProfile } from "./profile";

/** The example profile: lets the flow be tried without an AI key or a CV. */
export const DEMO_PROFILE: SimpleProfile = {
  person: {
    name: "Andrei Popescu (exemplu)",
    headline: "Frontend Developer · 4 ani",
    seniority: "mid",
    yearsExperience: 4,
    languages: [
      { code: "ro", level: "nativ" },
      { code: "en", level: "C1" },
    ],
    skills: ["React", "TypeScript", "JavaScript", "Next.js", "CSS", "Tailwind CSS", "REST API", "Git", "Testare cu Jest", "Accesibilitate web"],
    experiences: [
      {
        title: "Frontend Developer",
        company: "Shopfront SRL",
        period: "2022 – prezent",
        summary: "A refăcut checkout-ul în React și TypeScript; conversia a crescut cu 12%.",
      },
      {
        title: "Junior Web Developer",
        company: "Agenția Pixel",
        period: "2020 – 2022",
        summary: "Site-uri de prezentare și magazine online pentru 20+ clienți.",
      },
    ],
  },
  search: {
    titles: ["Frontend Developer", "React Developer"],
    cities: ["București"],
    country: "ro",
    remote: "also",
    contracts: ["full-time"],
    minSalary: null,
    exclude: [],
  },
};
