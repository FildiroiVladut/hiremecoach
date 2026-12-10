import type { DomainId } from "@/lib/quiz/domains";
import type { QuizAnswers } from "@/lib/quiz/schema";
import { findSkill, type Demand, type Seniority } from "@/lib/scoring/fit";
import { SKILLS, type SkillDef } from "@/lib/skills/catalog";
import type { Analysis, AnalysisDirection, AnalysisSkill } from "./schema";

/**
 * Demo analysis, used when no Anthropic credentials are configured (for
 * example on the public live demo). It produces the same shape as the AI,
 * from a small local catalog, so the rest of the pipeline is identical.
 */

interface RoleDef {
  role: string;
  domain: string;
  seniority: Seniority;
  demand: Demand;
  /** Experience text matching this counts as "same domain". */
  domainPattern: RegExp;
  /** Dial domains (quiz step 1) this role belongs to. */
  areas: DomainId[];
  required: [name: string, mandatory: boolean, minLevel: number][];
  keywords: string[];
}

const ROLES: RoleDef[] = [
  { role: "Sales Engineer", areas: ["sales", "software"], domain: "Vânzări tehnice · SaaS", seniority: "junior", demand: "mare", domainPattern: /v[aâ]nz|sales|presales/i,
    required: [["Vânzări B2B", true, 6], ["Prezentări tehnice", true, 5], ["Relații cu clienții", false, 5], ["Automatizare procese", false, 4], ["CRM", false, 4]],
    keywords: ["sales engineer", "presales", "solutions engineer", "SaaS", "demo tehnic"] },
  { role: "Customer Success Manager", areas: ["support"], domain: "SaaS", seniority: "mid", demand: "mare", domainPattern: /clien[tț]|customer|suport|support/i,
    required: [["Relații cu clienții", true, 6], ["Vânzări B2B", false, 4], ["Automatizare procese", false, 3], ["Organizare", false, 4]],
    keywords: ["customer success", "account management", "onboarding clienți", "retenție"] },
  { role: "Account Manager", areas: ["sales"], domain: "Vânzări B2B", seniority: "mid", demand: "mare", domainPattern: /v[aâ]nz|sales|account/i,
    required: [["Vânzări B2B", true, 6], ["Negociere", true, 5], ["Relații cu clienții", true, 5], ["CRM", false, 4]],
    keywords: ["account manager", "key account", "vânzări B2B", "portofoliu clienți"] },
  { role: "Specialist automatizări RevOps", areas: ["operations", "sales"], domain: "Operațiuni de vânzări", seniority: "junior", demand: "mare", domainPattern: /revops|operations|operațiuni/i,
    required: [["Automatizare procese", true, 5], ["Excel / Google Sheets", true, 5], ["CRM", false, 4], ["Analiză date", false, 4]],
    keywords: ["RevOps", "sales operations", "automatizări", "Zapier", "Make", "HubSpot"] },
  { role: "Frontend Developer", areas: ["software"], domain: "Dezvoltare web", seniority: "junior", demand: "mare", domainPattern: /developer|programator|frontend|web/i,
    required: [["JavaScript", true, 5], ["React", true, 4], ["HTML / CSS", true, 5], ["Design UI", false, 3]],
    keywords: ["frontend developer", "React", "JavaScript", "junior web developer"] },
  { role: "Data Analyst", areas: ["data"], domain: "Date și raportare", seniority: "junior", demand: "mare", domainPattern: /analist|analyst|date|data/i,
    required: [["Excel / Google Sheets", true, 5], ["SQL", true, 4], ["Analiză date", true, 4], ["Python", false, 3]],
    keywords: ["data analyst", "SQL", "Power BI", "raportare", "analist date"] },
  { role: "Project Coordinator", areas: ["operations"], domain: "Management de proiect", seniority: "junior", demand: "medie", domainPattern: /proiect|project|coordon/i,
    required: [["Organizare", true, 5], ["Relații cu clienții", false, 4], ["Leadership echipă", false, 4], ["Excel / Google Sheets", false, 4]],
    keywords: ["project coordinator", "coordonator proiect", "PMO", "planificare"] },
  { role: "Sous-chef", areas: ["hospitality"], domain: "HoReCa", seniority: "mid", demand: "medie", domainPattern: /buc[aă]t|chef|restaurant|horeca/i,
    required: [["Gătit profesional", true, 7], ["Leadership echipă", true, 5], ["Organizare", false, 5]],
    keywords: ["sous-chef", "chef de partie", "bucătar", "restaurant"] },
  { role: "Specialist operațiuni HoReCa (food cost)", areas: ["hospitality", "operations"], domain: "HoReCa · operațiuni", seniority: "mid", demand: "medie", domainPattern: /food cost|achizi|stoc/i,
    required: [["Gătit profesional", false, 5], ["Excel / Google Sheets", true, 4], ["Organizare", true, 5], ["Negociere", false, 4]],
    keywords: ["food cost", "operațiuni restaurant", "achiziții HoReCa", "controlling"] },
  { role: "UI Designer", areas: ["design"], domain: "Design de produs", seniority: "junior", demand: "medie", domainPattern: /design/i,
    required: [["Design UI", true, 5], ["HTML / CSS", false, 3], ["Prezentări tehnice", false, 3]],
    keywords: ["UI designer", "Figma", "product design", "UX/UI"] },
];

const textOf = (e: QuizAnswers["experiences"][number]) =>
  `${e.role} ${e.organization} ${e.description} ${e.result}`;

export function demoAnalysis(quiz: QuizAnswers): Analysis {
  const exps = quiz.experiences;
  const skills = new Map<string, AnalysisSkill>();

  const addSkill = (def: SkillDef | undefined, name: string, declaredLevel: number | null) => {
    const finalName = def?.name ?? name;
    if (skills.has(finalName)) return;
    const pattern = def?.pattern ?? new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const linked = exps.filter((e) => pattern.test(textOf(e)));
    const ledOrTaught = linked.some(
      (e) => e.kind === "job" && /condus|coordonat|predat|mentor|instruit/i.test(textOf(e)),
    );
    const withResult = linked.find((e) => /\d/.test(e.result));
    skills.set(finalName, {
      name: finalName,
      category: def?.category ?? "Tehnic",
      evidenceExperienceIds: linked.map((e) => e.id),
      proposedLevel: declaredLevel ?? 6,
      ledOrTaught,
      inferred: declaredLevel === null,
      marketDemand: def?.demand ?? "medie",
      evidenceNote: linked.length
        ? `${linked.map((e) => e.role).join(", ")}${withResult ? ` · ${withResult.result}` : ""}`
        : "Declarat, fără o experiență care să-l dovedească",
    });
  };

  // Declared skills first, mapped onto the catalog when the names match.
  for (const d of quiz.skills) {
    const def = SKILLS.find((s) => findSkill(d.name, [{ name: s.name, level: 0, enjoyment: null }]));
    addSkill(def, d.name, d.selfRating * 2);
  }
  // Then skills the experiences show but the person did not list.
  for (const def of SKILLS) {
    if (exps.some((e) => def.pattern.test(textOf(e)))) addSkill(def, def.name, null);
  }

  const interests = quiz.goals.interests.toLowerCase();
  const picked = new Set(quiz.domains);
  const directions: AnalysisDirection[] = ROLES.map((r) => {
    const have = r.required.filter(([name]) => skills.has(name)).map(([n]) => n);
    const lacking = r.required.filter(([name]) => !skills.has(name)).map(([n]) => n);
    const mentioned = r.role
      .toLowerCase()
      .split(/[\s()/]+/)
      .some((w) => w.length > 3 && interests.includes(w));
    return {
      role: r.role,
      domain: r.domain,
      seniority: r.seniority,
      why: have.length
        ? `Folosești deja ${have.slice(0, 2).join(" și ")}, exact ce cere rolul.`
        : "Rolul te atrage, dar încă nu ai skillurile cerute.",
      missing: lacking.length ? lacking.join(", ") : "nimic esențial",
      keywords: r.keywords,
      requiredSkills: r.required.map(([name, mandatory, minLevel]) => ({ name, mandatory, minLevel })),
      marketDemand: r.demand,
      estimatedInterest: mentioned ? 5 : r.areas.some((a) => picked.has(a)) ? 4 : 3,
      outsideExperienceDomains: !exps.some((e) => r.domainPattern.test(textOf(e))),
      violatesLimits: false,
      learningPath: lacking.length
        ? `Învață ${lacking.join(", ")} printr-un curs scurt și un proiect public.`
        : "Ești pregătit; lipsește doar un portofoliu care să arate asta.",
      monthsToLearn: lacking.length * 2,
    };
  });

  // Strengths come from skills proven in practice (courses alone don't count),
  // ranked by how many experiences back them.
  const kindOf = new Map(exps.map((e) => [e.id, e.kind]));
  const top = [...skills.values()]
    .filter((s) => s.evidenceExperienceIds.some((id) => kindOf.get(id) !== "curs"))
    .sort((a, b) => b.evidenceExperienceIds.length - a.evidenceExperienceIds.length || b.proposedLevel - a.proposedLevel);
  const strengths = top.length >= 2
    ? [
        `Combini ${top[0].name} cu ${top[1].name}.`,
        ...(top.length >= 3 ? [`Ai dovezi practice și pentru ${top[2].name}.`] : []),
      ]
    : ["Adaugă mai multe experiențe ca să apară combinațiile tale rare."];

  const noEvidence = [...skills.values()].filter((s) => !s.evidenceExperienceIds.length);

  return {
    summary:
      `Analiză demo, făcută fără AI, din cuvintele-cheie din răspunsuri. ` +
      `Ai ${exps.length} experiențe și ${skills.size} skilluri identificate` +
      (top.length ? `, cele mai solide fiind ${top.slice(0, 2).map((s) => s.name).join(" și ")}.` : ".") +
      (noEvidence.length ? ` ${noEvidence.length} skilluri sunt doar declarate, fără dovezi.` : ""),
    skills: [...skills.values()],
    strengths,
    gaps: noEvidence.slice(0, 3).map((s) => ({
      gap: `${s.name} nu are o dovadă concretă`,
      howToClose: "Un proiect mic, public, în care îl folosești.",
    })),
    cvVsReality: quiz.cv.text.trim() || quiz.cv.pdfBase64
      ? ["Comparația CV-ului cu quizul se face doar în analiza cu AI."]
      : [],
    directions,
  };
}
