import type { DomainId } from "@/lib/quiz/domains";
import { PAID_KINDS, type QuizAnswers } from "@/lib/quiz/schema";
import { laneFor } from "@/lib/cv/lanes";
import { findSkill, type Demand, type Seniority } from "@/lib/scoring/fit";
import { SKILLS, type SkillDef } from "@/lib/skills/catalog";
import { readCareer } from "./career";
import type { Analysis, AnalysisDirection, AnalysisSkill } from "./schema";
import { ledOn, proofFor, provenBy, textOf } from "./proof";
import { CONCEPTS, conceptsFor, type Concept } from "./synonyms";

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
  /** Job family (see career.ts); roles of another family show only if the person picked their domain. */
  family?: string;
  /** Step on the family's ladder. A role under the highest step held is never suggested. */
  step?: number;
  /** A side door from the family (consultant, instructor…), not a step on its ladder. */
  adjacent?: boolean;
  /** Shown only when the person studied something like this. */
  needsStudies?: RegExp;
  /** Skill names, or "c:<concept>" for any skill of the person that means that concept. */
  required: [name: string, mandatory: boolean, minLevel: number][];
  keywords: string[];
  why?: string;
}

/** What the goal step asks for, read from the person's own words. */
export type GoalKind = "grow" | "change" | "steady" | null;

export function goalKind(text: string): GoalKind {
  const t = text.toLowerCase();
  if (!t.trim()) return null;
  if (/schimb|reconver|alt domeniu|domeniu nou|tranzi[tț]|ies din|switch|change|pivot|new field/.test(t)) return "change";
  if (/avans|promov|cre[sș]t|\burc|devin|senior|\blead|conduc|[sș]ef\b|manager|afacere|business|antreprenor|\bgrow|promot|step up|become|\bhead\b|\bown\b/.test(t)) return "grow";
  if (/stabil|acela[sș]i|p[aă]strez|continu|stable|same/.test(t)) return "steady";
  return null;
}

export interface PullSignals {
  /** "Liked it" (1-5) of the experiences in the role's domain or lane; null when not rated. */
  liked: readonly (number | null)[];
  /** Where the role's domain sits among the dial picks: 0 = picked first, -1 = not picked, null = nothing picked. */
  dialRank: number | null;
  /** Years since the person last worked in the role's lane (0 = still there); null = never. */
  sinceInLane: number | null;
  /** The role's step minus the highest step held in its family; null off the ladder or in another family. */
  stepDelta: number | null;
  /** A side door from the trade (consultant, instructor…), not a step on its ladder. */
  adjacent: boolean;
  /** The person held this very title in the last two years ("Head Chef" at Barko, until 2025). */
  heldRecently?: boolean;
  /** The role belongs to the trade the person works in. */
  ownTrade: boolean;
  goal: GoalKind;
  /** The goals name the role. */
  mentioned: boolean;
}

/**
 * How much a role pulls, before the person says. Starts from the average
 * "liked it" in the role's domain (3 when nothing was rated), then the dial
 * (picked first +1, picked later +0.5, not picked −1), how recent the work in
 * that lane is, the same title held in the last two years, the goal step
 * against the role's step (with no goal, a side door −1), and +1 when the
 * goals name it. Rounded to 1–5; the person corrects it on the profile page.
 */
export function estimatePull(s: PullSignals): number {
  const rated = s.liked.filter((j): j is number => j !== null);
  let pull = rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : 3;
  // What the person said about the work weighs more than where they clicked.
  const soft = rated.length ? 0.5 : 1;
  if (s.dialRank !== null) pull += soft * (s.dialRank === 0 ? 1 : s.dialRank > 0 ? 0.5 : -1);
  if (s.sinceInLane !== null) pull += soft * (s.sinceInLane <= 1 ? 0.25 : s.sinceInLane > 4 ? -0.5 : 0);
  if (s.heldRecently) pull += soft * 0.5;
  if (s.goal === "change") pull += s.ownTrade ? -0.5 : 1;
  else if (s.goal === "grow") pull += (s.stepDelta ?? 0) >= 1 ? 1 : s.adjacent ? 0.5 : 0;
  else if (s.goal === "steady") pull += s.stepDelta === 0 ? 0.5 : (s.stepDelta ?? 0) >= 1 || !s.ownTrade ? -0.5 : 0;
  // With no goal said, a side door is a maybe next to the trade's own ladder.
  else if (s.adjacent) pull -= 1;
  if (s.mentioned) pull += 1;
  return Math.min(5, Math.max(1, Math.round(pull)));
}

const ROLES: RoleDef[] = [
  { role: "Sales Engineer", areas: ["sales", "software"], family: "sales", domain: "Vânzări tehnice · SaaS", seniority: "junior", demand: "mare", domainPattern: /v[aâ]nz|sales|presales/i,
    required: [["Vânzări B2B", true, 6], ["Prezentări tehnice", true, 5], ["Relații cu clienții", false, 5], ["Automatizare procese", false, 4], ["CRM", false, 4]],
    keywords: ["sales engineer", "presales", "solutions engineer", "SaaS", "demo tehnic"] },
  { role: "Customer Success Manager", areas: ["support"], family: "support", domain: "SaaS", seniority: "mid", demand: "mare", domainPattern: /clien[tț]|customer|suport|support/i,
    required: [["Relații cu clienții", true, 6], ["Vânzări B2B", false, 4], ["Automatizare procese", false, 3], ["Organizare", false, 4]],
    keywords: ["customer success", "account management", "onboarding clienți", "retenție"] },
  { role: "Account Manager", areas: ["sales"], family: "sales", domain: "Vânzări B2B", seniority: "mid", demand: "mare", domainPattern: /v[aâ]nz|sales|account/i,
    required: [["Vânzări B2B", true, 6], ["Negociere", true, 5], ["Relații cu clienții", true, 5], ["CRM", false, 4]],
    keywords: ["account manager", "key account", "vânzări B2B", "portofoliu clienți"] },
  { role: "Specialist automatizări RevOps", areas: ["operations", "sales"], family: "sales", domain: "Operațiuni de vânzări", seniority: "junior", demand: "mare", domainPattern: /revops|operations|operațiuni/i,
    required: [["Automatizare procese", true, 5], ["Excel / Google Sheets", true, 5], ["CRM", false, 4], ["Analiză date", false, 4]],
    keywords: ["RevOps", "sales operations", "automatizări", "Zapier", "Make", "HubSpot"] },
  { role: "Frontend Developer", areas: ["software"], family: "software", domain: "Dezvoltare web", seniority: "junior", demand: "mare", domainPattern: /developer|programator|frontend|web/i,
    required: [["JavaScript", true, 5], ["React", true, 4], ["HTML / CSS", true, 5], ["Design UI", false, 3]],
    keywords: ["frontend developer", "React", "JavaScript", "junior web developer"] },
  { role: "Data Analyst", areas: ["data"], family: "data", domain: "Date și raportare", seniority: "junior", demand: "mare", domainPattern: /analist|analyst|\bdate\b|\bdata\b/i,
    required: [["Excel / Google Sheets", true, 5], ["SQL", true, 4], ["Analiză date", true, 4], ["Python", false, 3]],
    keywords: ["data analyst", "SQL", "Power BI", "raportare", "analist date"] },
  { role: "Project Coordinator", areas: ["operations"], domain: "Management de proiect", seniority: "junior", demand: "medie", domainPattern: /proiect|project|coordon/i,
    required: [["Organizare", true, 5], ["Relații cu clienții", false, 4], ["Leadership echipă", false, 4], ["Excel / Google Sheets", false, 4]],
    keywords: ["project coordinator", "coordonator proiect", "PMO", "planificare"] },
  { role: "UI Designer", areas: ["design"], family: "design", domain: "Design de produs", seniority: "junior", demand: "medie", domainPattern: /design/i,
    required: [["Design UI", true, 5], ["HTML / CSS", false, 3], ["Prezentări tehnice", false, 3]],
    keywords: ["UI designer", "Figma", "product design", "UX/UI"] },

  // Kitchen: the ladder, then the side doors.
  { role: "Bucătar (cook)", areas: ["hospitality"], family: "culinary", step: 2, domain: "HoReCa · bucătărie", seniority: "junior", demand: "mare", domainPattern: /buc[aă]t|chef|restaurant|horeca|kitchen/i,
    required: [["c:cooking", true, 5], ["c:hygiene", false, 4], ["Organizare", false, 4]],
    keywords: ["bucătar", "cook", "line cook", "ajutor bucătar"] },
  { role: "Chef de partie", areas: ["hospitality"], family: "culinary", step: 3, domain: "HoReCa · bucătărie", seniority: "mid", demand: "mare", domainPattern: /buc[aă]t|chef|restaurant|horeca|kitchen/i,
    required: [["c:cooking", true, 6], ["c:kitchen-ops", false, 5], ["c:hygiene", false, 5], ["c:menu", false, 4]],
    keywords: ["chef de partie", "demi chef", "bucătar de secție", "station chef"] },
  { role: "Sous-chef", areas: ["hospitality"], family: "culinary", step: 4, domain: "HoReCa · bucătărie", seniority: "mid", demand: "medie", domainPattern: /buc[aă]t|chef|restaurant|horeca|kitchen/i,
    required: [["c:cooking", true, 7], ["c:kitchen-leadership", true, 5], ["c:kitchen-ops", false, 5], ["c:menu", false, 4]],
    keywords: ["sous-chef", "sous chef", "bucătar șef adjunct", "restaurant"] },
  { role: "Head Chef", areas: ["hospitality"], family: "culinary", step: 5, domain: "HoReCa · bucătărie", seniority: "senior", demand: "mare", domainPattern: /buc[aă]t|chef|restaurant|horeca|kitchen/i,
    required: [["c:cooking", true, 8], ["c:kitchen-leadership", true, 7], ["c:menu", true, 7], ["c:supply", false, 6], ["c:hiring-training", false, 6], ["c:waste-cost", false, 5]],
    keywords: ["head chef", "chef de cuisine", "bucătar șef", "chef bucătar", "kitchen lead"] },
  { role: "Private Chef", areas: ["hospitality"], family: "culinary", step: 5, domain: "HoReCa · private dining", seniority: "senior", demand: "medie", domainPattern: /buc[aă]t|chef|restaurant|horeca|kitchen/i,
    required: [["c:cooking", true, 8], ["c:private-dining", true, 6], ["c:menu", true, 6], ["c:diets", false, 6], ["c:supply", false, 5]],
    keywords: ["private chef", "personal chef", "chef privat", "yacht chef", "villa chef"] },
  { role: "Executive Chef", areas: ["hospitality"], family: "culinary", step: 5, domain: "HoReCa · bucătărie", seniority: "senior", demand: "medie", domainPattern: /buc[aă]t|chef|restaurant|horeca|kitchen/i,
    required: [["c:cooking", true, 8], ["c:kitchen-leadership", true, 8], ["c:menu", true, 7], ["c:hiring-training", true, 6], ["c:waste-cost", false, 6], ["c:supply", false, 6], ["c:kitchen-ops", false, 6]],
    keywords: ["executive chef", "chef executiv", "corporate chef", "multi-site chef"] },
  { role: "F&B / Culinary Manager", areas: ["hospitality", "operations"], family: "culinary", step: 6, domain: "HoReCa · management", seniority: "senior", demand: "medie", domainPattern: /buc[aă]t|chef|restaurant|horeca|kitchen/i,
    required: [["c:kitchen-leadership", true, 7], ["c:kitchen-ops", true, 6], ["c:waste-cost", true, 6], ["c:supply", false, 6], ["c:hiring-training", false, 6], ["Excel / Google Sheets", false, 4]],
    keywords: ["F&B manager", "food and beverage manager", "culinary manager", "director culinar"] },
  { role: "Culinary Consultant", areas: ["hospitality"], family: "culinary", adjacent: true, domain: "HoReCa · consultanță", seniority: "senior", demand: "medie", domainPattern: /buc[aă]t|chef|restaurant|horeca|kitchen/i,
    required: [["c:menu", true, 7], ["c:kitchen-ops", true, 6], ["c:hiring-training", false, 6], ["c:waste-cost", false, 6], ["Prezentări tehnice", false, 4]],
    keywords: ["culinary consultant", "consultant HoReCa", "restaurant consultant", "deschidere restaurant"],
    why: "Ai deschis bucătării, ai creat meniuri și ai format echipe: exact ce cumpără un restaurant de la un consultant." },
  { role: "Chef R&D / dezvoltare meniuri", areas: ["hospitality"], family: "culinary", adjacent: true, domain: "Food · cercetare și dezvoltare", seniority: "mid", demand: "medie", domainPattern: /buc[aă]t|chef|restaurant|horeca|kitchen/i,
    required: [["c:menu", true, 7], ["c:creative-fusion", true, 6], ["c:cooking", true, 7], ["c:waste-cost", false, 5], ["c:diets", false, 5]],
    keywords: ["development chef", "R&D chef", "menu development", "food innovation"],
    why: "Meniuri noi în fiecare săptămână și branduri inventate din aceleași ingrediente: asta e munca unui development chef." },
  { role: "Chef instructor", areas: ["hospitality", "education"], family: "culinary", adjacent: true, domain: "Educație culinară", seniority: "mid", demand: "medie", domainPattern: /instructor|profesor|teacher|trainer\b|școal|school|academ/i,
    required: [["c:cooking", true, 7], ["c:hiring-training", true, 6], ["Prezentări tehnice", false, 4], ["c:kitchen-leadership", false, 5]],
    keywords: ["chef instructor", "instructor culinar", "profesor gastronomie", "culinary trainer"],
    why: "Ai instruit echipe întregi de bucătari; o școală culinară plătește exact pentru asta." },
  { role: "Agenție de private chefs (fondator)", areas: ["hospitality"], family: "culinary", adjacent: true, domain: "Antreprenoriat · HoReCa", seniority: "senior", demand: "mica", domainPattern: /agen[tț]i|agency|fondator|founder/i,
    required: [["c:private-dining", true, 6], ["c:hiring-training", true, 6], ["c:events", false, 6], ["Relații cu clienții", false, 4], ["Organizare", false, 4]],
    keywords: ["private chef agency", "agenție chef privat", "catering privat", "chef la domiciliu"],
    why: "Lucrezi deja cu clienți privați și știi să angajezi și să formezi bucătari: o agenție îți înmulțește munca." },
  { role: "Analist food cost / operațiuni bucătărie", areas: ["hospitality", "data", "operations"], family: "culinary", adjacent: true,
    needsStudies: /cibernetic|cybernetic|statistic|informatic|econom|matemat|data|date/i,
    domain: "HoReCa · controlling", seniority: "mid", demand: "medie", domainPattern: /analist|analyst|controlling/i,
    required: [["c:waste-cost", true, 6], ["c:supply", true, 5], ["Excel / Google Sheets", true, 5], ["Analiză date", false, 4]],
    keywords: ["food cost analyst", "F&B controller", "kitchen operations analyst", "cost controller HoReCa"],
    why: "Știi din bucătărie unde se pierd banii, iar studiile tale de statistică și economie îți dau unealta să-i măsori." },
];

/** The pull signals of the catalog's roles for one person, all but "mentioned". */
function pullSignals(quiz: QuizAnswers, career: ReturnType<typeof readCareer>, now: number) {
  const goal = goalKind(quiz.goals.mainGoal);
  const work = quiz.experiences.filter((e) => e.kind !== "curs").map((e) => ({ e, lane: laneFor(e) }));
  return (r: RoleDef): Omit<PullSignals, "mentioned"> => {
    const inDomain = work.filter(({ e, lane }) => r.areas.includes(lane as DomainId) || r.domainPattern.test(textOf(e))).map(({ e }) => e);
    const paidHere = inDomain.filter((e) => PAID_KINDS.includes(e.kind));
    const ranks = r.areas.map((a) => quiz.domains.indexOf(a)).filter((i) => i >= 0);
    const ownTrade = !!career.family && r.family === career.family.id;
    const title = r.role.toLowerCase();
    return {
      heldRecently: paidHere.some((e) => (e.endYear ?? now) >= now - 2 && e.role.toLowerCase().split(/\s*[&/,]\s*/).some((t) => t === title || `${t} chef` === title || t.endsWith(` ${title}`) || t === title.split(" (")[0])),
      liked: inDomain.map((e) => e.enjoyment),
      dialRank: !quiz.domains.length ? null : ranks.length ? Math.min(...ranks) : -1,
      sinceInLane: paidHere.length ? Math.max(0, now - Math.max(...paidHere.map((e) => e.endYear ?? now))) : null,
      stepDelta: ownTrade && r.step !== undefined ? r.step - career.highestStep : null,
      adjacent: !!r.adjacent,
      ownTrade,
      goal,
    };
  };
}

const mentions = (role: string, interests: string) =>
  role
    .toLowerCase()
    .split(/[\s()/]+/)
    .some((w) => w.length > 3 && interests.toLowerCase().includes(w));

/**
 * The rules' pull estimate for a role of the catalog, from the saved answers;
 * null for a role the catalog doesn't hold (one the AI named).
 */
export function pullFor(
  quiz: Pick<QuizAnswers, "domains" | "experiences" | "goals">,
  role: string,
  now = new Date().getFullYear(),
): number | null {
  const r = ROLES.find((x) => x.role === role);
  if (!r) return null;
  return estimatePull({ ...pullSignals(quiz as QuizAnswers, readCareer(quiz.experiences, now), now)(r), mentioned: mentions(r.role, quiz.goals.interests) });
}

interface Built extends AnalysisSkill {
  concepts: Set<string>;
  generic: boolean;
}

export function demoAnalysis(quiz: QuizAnswers, now = new Date().getFullYear()): Analysis {
  const exps = quiz.experiences;
  const career = readCareer(exps, now);
  const skills = new Map<string, Built>();
  const covered = () => new Set([...skills.values()].flatMap((s) => [...s.concepts]));

  const addSkill = (
    name: string,
    opts: { def?: SkillDef; concepts: Concept[]; declaredLevel: number | null; category?: Built["category"]; demand?: Demand },
  ) => {
    if (skills.has(name)) return;
    const { def, concepts, declaredLevel } = opts;
    const proof = proofFor(name, { def, concepts });
    const { generic } = proof;
    const linked = provenBy(proof, exps);
    if (declaredLevel === null && !linked.length) return;
    const ledOrTaught = ledOn(proof, linked);
    const withResult = linked.find((e) => /\d/.test(e.result));
    skills.set(name, {
      name,
      category: def?.category ?? opts.category ?? concepts[0]?.category ?? "Tehnic",
      evidenceExperienceIds: linked.map((e) => e.id),
      proposedLevel: declaredLevel ?? 6,
      ledOrTaught,
      inferred: declaredLevel === null,
      marketDemand: def?.demand ?? opts.demand ?? concepts[0]?.demand ?? "medie",
      evidenceNote: linked.length
        ? `${linked.map((e) => e.role).join(", ")}${withResult ? ` · ${withResult.result}` : ""}`
        : "Declarat, fără o experiență care să-l dovedească",
      concepts: new Set(concepts.map((k) => k.id)),
      generic,
    });
  };

  // Declared skills first, mapped onto the catalog when the names match.
  for (const d of quiz.skills) {
    const def = SKILLS.find((s) => findSkill(d.name, [{ name: s.name, level: 0, enjoyment: null }]));
    // "Asian-fusion cuisine" is about fusion, not about cooking in general:
    // the broad concept only counts when nothing narrower matched.
    let concepts = conceptsFor(d.name);
    if (concepts.length > 1) concepts = concepts.filter((k) => !k.broad);
    addSkill(def?.name ?? d.name, { def, concepts, declaredLevel: d.selfRating ? d.selfRating * 2 : 6 });
  }
  // Then skills the experiences show but the person did not list, unless a
  // declared skill already stands for the same thing.
  for (const def of SKILLS) {
    const concepts = conceptsFor(def.name);
    const have = covered();
    if (concepts.some((k) => have.has(k.id))) continue;
    addSkill(def.name, { def, concepts, declaredLevel: null });
  }
  // And the core skills of the person's own trade.
  for (const k of CONCEPTS) {
    if (!career.family || k.family !== career.family.id || covered().has(k.id)) continue;
    addSkill(k.name, { concepts: [k], declaredLevel: null });
  }

  /** The person's skill that stands for a required one ("c:menu" → "Menu development"). */
  const skillFor = (required: string) => {
    if (!required.startsWith("c:")) return required;
    const id = required.slice(2);
    return [...skills.values()].find((s) => s.concepts.has(id))?.name ?? CONCEPTS.find((k) => k.id === id)?.name ?? id;
  };

  const interests = quiz.goals.interests.toLowerCase();
  const picked = new Set(quiz.domains);
  const studies = exps.filter((e) => e.kind === "curs").map(textOf).join(" ");
  const roles = ROLES.filter((r) => {
    // Without a clear trade (no paid work in a known family), every role stays.
    if (!career.family) return true;
    if (r.family === career.family.id) {
      if (r.needsStudies && !r.needsStudies.test(studies)) return false;
      // The same step as the highest one held, or one up; never a step below,
      // not even "to explore".
      return r.adjacent || r.step === undefined || (r.step >= career.highestStep && r.step <= career.highestStep + 1);
    }
    // Other trades only when the person picked them on the dial.
    return r.areas.some((a) => picked.has(a));
  });

  const pullOf = pullSignals(quiz, career, now);

  const directions: AnalysisDirection[] = roles.map((r) => {
    const required = r.required.map(([name, mandatory, minLevel]) => ({ name: skillFor(name), mandatory, minLevel }));
    const have = required.filter((q) => skills.get(q.name)?.evidenceExperienceIds.length).map((q) => q.name);
    const lacking = required.filter((q) => !skills.has(q.name)).map((q) => q.name);
    const mentioned = mentions(r.role, interests);
    return {
      role: r.role,
      domain: r.domain,
      seniority: r.seniority,
      why:
        r.why ??
        (have.length
          ? `Folosești deja ${have.slice(0, 2).join(" și ")}, exact ce cere rolul.`
          : "Rolul te atrage, dar încă nu ai skillurile cerute."),
      missing: lacking.length ? lacking.join(", ") : "nimic esențial",
      keywords: r.keywords,
      requiredSkills: required,
      marketDemand: r.demand,
      // An estimate the person can change on the profile page.
      estimatedInterest: estimatePull({ ...pullOf(r), mentioned }),
      outsideExperienceDomains: !exps.some((e) => r.domainPattern.test(textOf(e))),
      violatesLimits: false,
      learningPath: lacking.length
        ? `Învață ${lacking.join(", ")} printr-un curs scurt și un proiect public.`
        : "Ești pregătit; lipsește doar un portofoliu care să arate asta.",
      monthsToLearn: lacking.length * 2,
    };
  });

  // Strengths come from skills proven in practice (courses alone don't count):
  // the trade's own skills before soft skills, then by how much backs them.
  const kindOf = new Map(exps.map((e) => [e.id, e.kind]));
  const top = [...skills.values()]
    .filter((s) => s.evidenceExperienceIds.some((id) => kindOf.get(id) !== "curs"))
    .sort(
      (a, b) =>
        Number(a.generic) - Number(b.generic) ||
        b.evidenceExperienceIds.length - a.evidenceExperienceIds.length ||
        b.proposedLevel - a.proposedLevel,
    );
  const strengths = top.length >= 2
    ? [
        `Combini ${top[0].name} cu ${top[1].name}.`,
        ...(top.length >= 3 ? [`Ai dovezi practice și pentru ${top[2].name}.`] : []),
      ]
    : ["Adaugă mai multe experiențe ca să apară combinațiile tale rare."];

  const noEvidence = [...skills.values()].filter((s) => !s.evidenceExperienceIds.length);
  const count =
    `${career.jobs} ${career.jobs === 1 ? "job" : "joburi"}` +
    (career.groupedRoles ? ` și ${career.groupedRoles} roluri anterioare grupate` : "");
  const trade = career.family
    ? ` Domeniul tău principal e ${career.family.label}; cel mai înalt nivel atins: ${career.highestTitle}.`
    : "";

  return {
    summary:
      `Analiză demo, făcută fără AI, din cuvintele-cheie din răspunsuri.${trade} ` +
      `Ai ${count} și ${skills.size} skilluri identificate` +
      (top.length ? `, cele mai solide fiind ${top.slice(0, 2).map((s) => s.name).join(" și ")}.` : ".") +
      (noEvidence.length ? ` ${noEvidence.length} skilluri sunt doar declarate, fără dovezi.` : ""),
    skills: [...skills.values()].map(({ concepts: _c, generic: _g, ...s }) => s),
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
