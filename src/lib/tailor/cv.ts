import { extractFacts, strongestFact } from "@/lib/cv/facts";
import { fold } from "@/lib/cv/rules/text";
import type { Esco } from "@/lib/jobs/esco";
import { haveFor, type JobMatch, type ResolvedProfile } from "@/lib/jobs/jobMatch";
import { packForIsco, type Pack } from "@/lib/jobs/pack";
import { bareTitle, occupationOf, type ParsedJob } from "@/lib/jobs/parse";
import { jobLang, LABELS, languageLine, type Lang } from "./lang";
import { byPeriod, candidatesOf, endedYearsAgo, isPaid, relevance, termsFor, type MasterExperience } from "./select";

/**
 * A first CV for one job, from the master profile. Truth only: every line is
 * the person's own (lightly reworded), and the job's words are used only for
 * skills the profile has. The person confirms, edits or cycles each bullet.
 */

export interface Bullet {
  text: string;
  reqIds: string[];
  hasFact: boolean;
  alternatives: string[];
  /** What each alternative proves, in the same order: ↻ keeps coverage honest. */
  altReqIds?: string[][];
  state: "proposed" | "confirmed";
}

export interface CvDraft {
  lang: Lang;
  headline: string;
  summary: string;
  /** Years in the field the summary names, and that field: the job's when the person worked in it, else their own. */
  years: number;
  domain: string;
  experiences: { expId: string; title: string; org: string; kind: string; period: string; relevance: number; bullets: Bullet[]; collapsed: boolean }[];
  education: { title: string; org: string; period: string }[];
  skills: string[];
  languages: string[];
  certificates: string[];
  recognitions: string[];
  coverage: { reqId: string; label: string; coveredBy: string | null }[];
  /** For a must-have no bullet covers: the person's own line that proves it, from an experience, to propose on click. */
  proposals: { reqId: string; expId: string; text: string; reqIds: string[]; hasFact: boolean }[];
}

export interface MasterProfile {
  name?: string;
  city?: string;
  experiences: MasterExperience[];
  skills: { name: string; level: number }[];
  languages: { code: string; level: string }[];
}

export interface TailorJob {
  title: string;
  company: string;
  /** The ad's place as written ("Cluj-Napoca, Romania (Hybrid)"). */
  location?: string;
  text: string;
  parsed: ParsedJob;
}

export interface TailorContext {
  packs: readonly Pack[];
  esco: Esco;
  now?: Date;
}

const TOP = 3;
const BULLETS_TOP = 4;
const BULLETS_REST = 2;
const SKILLS_MAX = 12;

const DOMAIN: Record<string, Record<Lang, string>> = {
  hospitality: { ro: "bucătării profesionale", en: "professional kitchens" },
  it: { ro: "software", en: "software" },
  "sales-pm": { ro: "vânzări și proiecte", en: "sales and projects" },
};

/** The ISCO-2 group the person spent most months in. */
function mainGroup(exps: MasterExperience[], now: Date): string | null {
  const by = new Map<string, MasterExperience[]>();
  for (const e of exps) if (e.isco4) by.set(e.isco4.slice(0, 2), [...(by.get(e.isco4.slice(0, 2)) ?? []), e]);
  return [...by.entries()].sort((a, b) => monthsCovered(b[1], now) - monthsCovered(a[1], now))[0]?.[0] ?? null;
}

/** The ad's title as a role to name in a letter: no seniority, no gender marks, no "- Cluj" tail. */
export function roleOf(title: string): string {
  return title
    .replace(/\((?:[mfwdxh]\s*\/\s*)+[mfwdxh]\)/gi, "")
    .split(/\s+/)
    .filter((w) => w && !SENIORITY.has(w.toLowerCase()))
    .join(" ")
    .split(/\s+[-–|(]\s*/)[0]
    .trim();
}

/** Months covered by the experiences, parallel ones counted once. */
export function monthsCovered(exps: MasterExperience[], now: Date): number {
  const months = new Set<number>();
  for (const e of exps) {
    const start = e.startYear * 12 + (e.startMonth ?? 1);
    const end = e.endYear === null ? now.getFullYear() * 12 + now.getMonth() + 1 : e.endYear * 12 + (e.endMonth ?? 12);
    for (let m = start; m <= end; m++) months.add(m);
  }
  return months.size;
}

/** The ad's own words when they read as a skill name ("paste proaspete", "Node.js"), else the label. */
const skillName = (r: ParsedJob["reqs"][number]) => {
  const t = r.term?.trim();
  return t && (t.split(/\s+/).length >= 2 || /[A-Z0-9.+#]/.test(t.slice(1)) || t.toLowerCase() === r.label.toLowerCase()) ? t[0].toUpperCase() + t.slice(1) : r.label;
};

const SENIORITY = new Set(["senior", "sr", "sr.", "junior", "jr", "jr.", "mid", "medior", "lead", "principal", "staff", "intern", "trainee", "stagiar", "entry", "level"]);

export function periodOf(e: MasterExperience, lang: Lang): string {
  const m = (month: number | null | undefined, year: number) => (month ? `${String(month).padStart(2, "0")}.${year}` : String(year));
  const start = m(e.startMonth, e.startYear);
  const end = e.endYear === null ? LABELS[lang].present : m(e.endMonth, e.endYear);
  return start === end ? start : `${start} – ${end}`;
}

/** The ISCO code of each experience, from its title. Done once, outside the pure draft. */
export function withIsco(profile: MasterProfile, packs: readonly Pack[], esco: Esco): MasterProfile {
  return { ...profile, experiences: profile.experiences.map((e) => (e.isco4 ? e : { ...e, isco4: occupationOf(e.role.split(/\s*,\s*/)[0], packs, esco).best?.isco4 })) };
}

/** The job's own words for its occupation: "Bucătar-șef" out of "Bucătar-șef restaurant italian". */
function jobSpelling(job: TailorJob, ctx: TailorContext): string | null {
  const occ = job.parsed.occupation;
  if (!occ) return null;
  // Seniority words never travel to the CV: the person's level is theirs, not the ad's.
  const words = job.title.replace(/\((?:[mfwdxh]\s*\/\s*)+[mfwdxh]\)/gi, "").split(/\s+/).filter((w) => w && !SENIORITY.has(w.toLowerCase()));
  for (let n = 1; n <= words.length; n++) {
    const part = words.slice(0, n).join(" ");
    if (occupationOf(part, ctx.packs, ctx.esco).best?.escoId === occ.escoId) return part.replace(/[,:;|–-]+$/, "").trim();
  }
  // Not found word by word: the title without seniority and gender marks, never claiming a level.
  const plain = words.join(" ").split(/\s+[-–|(]/)[0].trim();
  return bareTitle(plain) ? plain : null;
}

export function tailorCv(master: MasterProfile, resolved: ResolvedProfile, job: TailorJob, match: JobMatch, ctx: TailorContext): CvDraft {
  const now = ctx.now ?? new Date();
  const lang = jobLang(`${job.title}\n${job.text}`);
  const reqs = job.parsed.reqs;
  const terms = new Map(reqs.map((r) => [r.skillId, termsFor(r, resolved, ctx.packs)]));
  const group = job.parsed.occupation?.isco4.slice(0, 2) ?? null;

  // ---- experiences ----
  const paid = master.experiences.filter(isPaid);
  const scored = paid.map((e) => ({ e, rel: relevance(e, reqs, terms, group, now) }));
  const top = new Set([...scored].sort((a, b) => b.rel - a.rel || byPeriod(a.e, b.e)).slice(0, TOP).map((x) => x.e.id));
  const unused: { expId: string; rel: number; c: ReturnType<typeof candidatesOf>[number] }[] = [];
  const experiences = [...scored]
    .sort((a, b) => byPeriod(a.e, b.e))
    .map(({ e, rel }) => {
      const collapsed = rel === 0 && endedYearsAgo(e, now) > 10;
      const all = collapsed ? [] : candidatesOf(e, reqs, terms);
      all.slice(top.has(e.id) ? BULLETS_TOP : BULLETS_REST).forEach((c) => unused.push({ expId: e.id, rel, c }));
      const k = top.has(e.id) ? BULLETS_TOP : BULLETS_REST;
      const chosen = all.slice(0, k);
      const spareC = all.slice(k, k + 2);
      const spare = spareC.map((c) => c.text);
      const spareReqs = spareC.map((c) => c.reqIds);
      return {
        expId: e.id,
        title: e.role.split(/\s*,\s*/)[0],
        org: e.organization.split(/\s*,\s*/)[0],
        kind: e.kind,
        period: periodOf(e, lang),
        relevance: rel,
        collapsed,
        bullets: chosen.map((c): Bullet => ({ text: c.text, reqIds: c.reqIds, hasFact: c.hasFact, alternatives: spare, altReqIds: spareReqs, state: "proposed" })),
      };
    });

  // ---- skills: the job's words for what the profile has, then the rest of the profile ----
  const matched = [...new Set(reqs.filter((r) => haveFor(r, resolved)).sort((a, b) => b.weight - a.weight).map(skillName))];
  const covered = new Set(reqs.filter((r) => haveFor(r, resolved)).map((r) => fold(haveFor(r, resolved)!.name)));
  const rest = [...master.skills]
    .filter((s) => s.level >= 5 && !covered.has(fold(s.name)) && !matched.some((m) => fold(m) === fold(s.name)))
    .sort((a, b) => b.level - a.level)
    .map((s) => s.name);
  const skills = [...new Set([...matched, ...rest])].slice(0, SKILLS_MAX);

  // ---- headline ----
  const inGroup = !!group && paid.some((e) => e.isco4?.startsWith(group));
  const latest = [...paid].sort(byPeriod)[0];
  const title = (inGroup && jobSpelling(job, ctx)) || latest?.role.split(/\s*,\s*/)[0] || "";
  const headline = [title, ...matched.slice(0, 2)].filter(Boolean).join(" · ");

  // ---- summary: years + domain + the strongest fact; then why you, plainly ----
  // Years in the job's field when the person worked in it; else in their own main field. Never kitchen years called "sales".
  const inField = group ? paid.filter((e) => e.isco4?.startsWith(group)) : [];
  const main = mainGroup(paid, now);
  const field = inField.length ? inField : paid.filter((e) => main && e.isco4?.startsWith(main));
  const years = Math.max(1, Math.round(monthsCovered(field.length ? field : paid, now) / 12));
  const domainPack = inField.length ? job.parsed.packId : field[0]?.isco4 ? packForIsco(field[0].isco4, ctx.packs).id : "generic";
  const domain = DOMAIN[domainPack]?.[lang] ?? (inField.length ? (job.parsed.occupation?.label ?? "") : lang === "ro" ? "domeniul meu" : "my field");
  // The fact comes from the job's field: a kitchen number doesn't open a software summary.
  const fieldIds = new Set((field.length ? field : paid.filter((e) => top.has(e.id))).map((e) => e.id));
  const facts = experiences.filter((x) => fieldIds.has(x.expId)).flatMap((x) => x.bullets).flatMap((b) => extractFacts(b.text, "cv").filter((f) => f.kind !== "time"));
  const best = strongestFact(facts);
  const factLine = best ? best.text.replace(/^\p{Lu}/u, (c) => c.toLowerCase()).replace(/[.\s]+$/, "") : "";
  const s1 =
    lang === "ro"
      ? `${title || "Profesionist"} cu ${years} ${years === 1 ? "an" : "ani"} în ${domain}${factLine ? `: ${factLine}` : ""}.`
      : `${title || "Professional"} with ${years} ${years === 1 ? "year" : "years"} in ${domain}${factLine ? `: ${factLine}` : ""}.`;
  const proofs = match.why.filter((w) => w.includes(" · ")).slice(0, 2).map((w) => {
    const [skill, t] = w.split(" · ");
    return t && !/^nivel/.test(t) ? `${skill} (${t})` : skill;
  });
  const s2 = proofs.length
    ? lang === "ro"
      ? `Dovedit în practică: ${proofs.join(" și ")}.`
      : `Proven in practice: ${proofs.join(" and ")}.`
    : "";
  const summary = [s1, s2].filter(Boolean).join(" ");

  // ---- languages, certificates, recognitions, education ----
  const languages = master.languages.map((l) => languageLine(l.code, l.level, lang));
  const certificates = job.parsed.certificates.filter((c) => master.skills.some((s) => fold(s.name).includes(fold(c).replace(/^permis /, ""))));
  const recognitions = [...new Set(paid.flatMap((e) => e.recognitions ?? []))];
  const education = master.experiences
    .filter((e) => e.kind === "curs" && /degree|licen|master|facult|universit|bachelor|diplom/i.test(`${e.role} ${e.organization}`))
    .map((e) => ({ title: e.role.split(/\s*,\s*/)[0], org: e.organization, period: periodOf(e, lang) }));

  // ---- coverage: each must-have, and what covers it ----
  const musts = reqs.filter((r) => r.kind === "must" || (r.kind === "inferred" && !reqs.some((x) => x.kind === "must")));
  const coverage = musts.map((r) => {
    const exp = experiences.find((x) => x.bullets.some((b) => b.reqIds.includes(r.skillId)));
    const i = exp?.bullets.findIndex((b) => b.reqIds.includes(r.skillId)) ?? -1;
    const bySkill = haveFor(r, resolved) ? "skills" : null;
    return { reqId: r.skillId, label: r.label, coveredBy: exp && i >= 0 ? `${exp.expId}:${i}` : bySkill };
  });

  // ---- proposals: the best unused line for each must-have no bullet covers ----
  const proposals = coverage
    .filter((c) => !c.coveredBy?.includes(":"))
    .flatMap((c) => {
      const best = unused.filter((u) => u.c.reqIds.includes(c.reqId)).sort((a, b) => b.rel - a.rel || b.c.score - a.c.score)[0];
      return best ? [{ reqId: c.reqId, expId: best.expId, text: best.c.text, reqIds: best.c.reqIds, hasFact: best.c.hasFact }] : [];
    });

  return { lang, headline, summary, years, domain, experiences, education, skills, languages, certificates, recognitions, coverage, proposals };
}
