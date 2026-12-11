import { halfYears, packOf, yearsIn, yearsOfPeriods, yearsText } from "@/lib/cv/years";
import { extractFacts } from "@/lib/cv/facts";
import { fold } from "@/lib/cv/rules/text";
import type { Esco } from "@/lib/jobs/esco";
import { haveFor, type JobMatch, type ResolvedProfile } from "@/lib/jobs/jobMatch";
import { packForIsco, type Pack } from "@/lib/jobs/pack";
import { bareTitle, occupationOf, type ParsedJob } from "@/lib/jobs/parse";
import { factPhrases } from "./factPhrase";
import { reqRo, skillRo } from "@/lib/labels";
import { jobLang, LABELS, languageLine, mostLang, type Lang } from "./lang";
import { byPeriod, candidatesOf, isPaid, proves, relevance, termsFor, type Candidate, type MasterExperience } from "./select";
import { suggestFor, type ReqSuggestions } from "./suggest";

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
  /** B / I from the paper's toolbar (r4 F3): the whole line. */
  bold?: boolean;
  italic?: boolean;
}

export interface CvDraft {
  lang: Lang;
  /** The language most of the person's own lines are in, when it is not the CV's: the page offers to switch. */
  sourceLang?: Lang | null;
  headline: string;
  summary: string;
  /** Years in the field the summary names, and that field: the job's when the person worked in it, else their own. */
  years: number;
  domain: string;
  /** Up to 3 headlines and summaries: the first is used, ↻ cycles the rest. */
  headlines: string[];
  summaries: string[];
  /** The job's ISCO-2 group: "similar jobs" for what the person taught the draft. */
  jobGroup: string | null;
  experiences: CvExperience[];
  /** One line per off-field field: "Bucătării profesionale · 8 ani". */
  lineGroups: { group: string; label: string }[];
  education: { title: string; org: string; period: string }[];
  skills: string[];
  /** The profile's other skills, for "+". */
  skillPool: string[];
  languages: string[];
  certificates: string[];
  /** Never filled any more (B9): a restaurant's awards are not the person's. Kept so older saved drafts still parse. */
  recognitions: string[];
  /** "La Ripa (Michelin Guide, Gambero Rosso)": the awarded places the person worked in, by role. */
  kitchens?: { org: string; awards: string[] }[];
  coverage: { reqId: string; label: string; coveredBy: string | null }[];
  /** For a must-have no bullet covers: the person's own line that proves it, from an experience, to propose on click. */
  proposals: { reqId: string; expId: string; text: string; reqIds: string[]; hasFact: boolean }[];
  /** Lines and facts of the profile not used: "Add from profile". */
  pool: PoolItem[];
  /** What the draft did because of the person's past edits ("Am ascuns bucătăriile, ca data trecută"). */
  notes: string[];
  /** Filled on Lock it in: what the person changed from the suggestion, to learn from. */
  edits?: CvEdits;
  /** "Ce cer ei" (r4 F4): for each requirement no line on the page proves, up to two of the person's sentences closest to it, in three tones. */
  suggestions?: ReqSuggestions[];
  /** The paper's contact lines (r4 F3), copied in when a version is saved; typed on the page, kept in this browser. */
  contact?: { city: string; phone: string; email: string };
}

export type ExpMode = "full" | "line" | "hidden";
export interface CvExperience {
  expId: string;
  title: string;
  org: string;
  kind: string;
  period: string;
  relevance: number;
  /** The field of the role (a pack id: "hospitality", "it"…): off-field lines group by it. */
  group: string | null;
  /** In the job's field or proving what it asks. */
  onField: boolean;
  mode: ExpMode;
  /** Kept for versions locked before modes: true = not shown in full. */
  collapsed: boolean;
  bullets: Bullet[];
  /** In "One line" mode: the one bullet that carries over, if any. */
  lineBullet: Bullet | null;
}
export interface PoolItem {
  kind: "bullet" | "fact";
  expId: string;
  text: string;
  reqIds: string[];
  hasFact: boolean;
}
export interface CvEdits {
  jobGroup: string | null;
  /** Experience groups the person showed less of than suggested. */
  demoted: { group: string; mode: ExpMode }[];
  /** Fields the person showed more of than suggested: a "learned" hide they undid. */
  promoted?: string[];
  removedSkills: string[];
  addedSkills?: string[];
}

export interface MasterProfile {
  name?: string;
  city?: string;
  experiences: MasterExperience[];
  skills: { name: string; level: number }[];
  languages: { code: string; level: string }[];
  /** Roles the person grouped under a lead on /profil: role id → lead id. They follow the lead with no bullets. */
  under?: Record<string, string>;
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
  /** The CV's language when the person chose it; else the ad's. */
  lang?: Lang;
}

const TOP = 3;
const BULLETS_TOP = 4;
const BULLETS_REST = 2;
const SKILLS_MAX = 10;

const DOMAIN: Record<string, Record<Lang, string>> = {
  hospitality: { ro: "bucătării profesionale", en: "professional kitchens" },
  it: { ro: "software", en: "software" },
  "sales-pm": { ro: "vânzări și proiecte", en: "sales and projects" },
};

/** The ISCO-2 group the person spent most months in. */
function mainGroup(exps: MasterExperience[], now: Date): string | null {
  const by = new Map<string, MasterExperience[]>();
  for (const e of exps) if (e.isco4) by.set(e.isco4.slice(0, 2), [...(by.get(e.isco4.slice(0, 2)) ?? []), e]);
  return [...by.entries()].sort((a, b) => yearsOfPeriods(b[1], now) - yearsOfPeriods(a[1], now))[0]?.[0] ?? null;
}

/** The ad's title as a role to name in a letter: no seniority, no gender marks, no "- Cluj" tail. */
export function roleOf(title: string): string {
  return title
    .replace(STUDENT_TAG, "")
    .replace(/\((?:[mfwdxh]\s*\/\s*)+[mfwdxh]\)/gi, "")
    .split(/\s+/)
    .filter((w) => w && !SENIORITY.has(w.toLowerCase()))
    .join(" ")
    .split(/\s+[-–|(]\s*/)[0]
    .trim();
}


/** The ad's own words when they read as a skill name ("paste proaspete", "Node.js"), else the label. */
const skillName = (r: ParsedJob["reqs"][number]) => {
  const t = r.term?.trim();
  return t && (t.split(/\s+/).length >= 2 || /[A-Z0-9.+#]/.test(t.slice(1)) || t.toLowerCase() === r.label.toLowerCase()) ? t[0].toUpperCase() + t.slice(1) : r.label;
};

const SENIORITY = new Set(["senior", "sr", "sr.", "junior", "jr", "jr.", "mid", "medior", "lead", "principal", "staff", "intern", "trainee", "stagiar", "entry", "level", "working", "student", "werkstudent", "werkstudentin"]);
/** "Working Student - …", "Intern: …": a tag in front of the role, not the role. */
const STUDENT_TAG = /^\s*(?:working\s+student|werkstudent(?:in)?|student|intern(?:ship)?|stagiar|trainee|praktikum|praktikant(?:in)?)\s*[-–|:]\s*/i;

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
  const words = job.title.replace(STUDENT_TAG, "").replace(/\((?:[mfwdxh]\s*\/\s*)+[mfwdxh]\)/gi, "").split(/\s+/).filter((w) => w && !SENIORITY.has(w.toLowerCase()) && !/^[-–|:]$/.test(w));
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
  const lang = ctx.lang ?? jobLang(`${job.title}\n${job.text}`);
  const reqs = job.parsed.reqs;
  const terms = new Map(reqs.map((r) => [r.skillId, termsFor(r, resolved, ctx.packs)]));
  const group = job.parsed.occupation?.isco4.slice(0, 2) ?? null;
  const musts = reqs.filter((r) => r.kind === "must" || (r.kind === "inferred" && !reqs.some((x) => x.kind === "must")));

  // ---- experiences: the job's field first, then the rest; newest first inside each ----
  const paid = master.experiences.filter(isPaid);
  const jobPack = job.parsed.packId !== "generic" ? job.parsed.packId : null;
  const scored = paid.map((e) => {
    const text = `${e.role} ${e.description} ${e.result}`;
    const provesReq = reqs.some((r) => proves(text, terms.get(r.skillId) ?? []));
    // The match's own "why you" lines name it as proof ("HTML · nivel 7 · IT Project Manager · Org").
    const named = match.why.some((w) => w.includes(` · ${e.role.split(/\s*,\s*/)[0]} · `) || w.endsWith(` · ${e.role.split(/\s*,\s*/)[0]}`));
    // Lines group by field ("Bucătării profesionale"), not ISCO code: a chef and a cook are one kitchen.
    const field = packOf(e, ctx.packs);
    // In the job's field (its pack, or its ISCO group), or proving what it asks: never folded into a line.
    const onField = !group || field === jobPack || !!e.isco4?.startsWith(group) || provesReq || named;
    return { e, rel: relevance(e, reqs, terms, group, now) + (named ? 2 : 0), onField, egroup: field };
  });
  // Ongoing first, then by end date: a reader scans a CV by time. Relevance picks who gets the most bullets.
  const byTime = [...scored].sort((a, b) => Number(b.onField) - Number(a.onField) || byPeriod(a.e, b.e));
  // A role grouped under a lead comes right after it (B1), whatever its own date.
  const under = master.under ?? {};
  const ordered = byTime.filter((x) => !(under[x.e.id] && byTime.some((y) => y.e.id === under[x.e.id]))).flatMap((x) => [x, ...byTime.filter((y) => under[y.e.id] === x.e.id)]);
  const topIds = new Set(
    ordered
      .filter((x) => x.onField)
      .sort((a, b) => b.rel - a.rel)
      .slice(0, TOP)
      .map((x) => x.e.id),
  );
  const unused: { expId: string; rel: number; c: Candidate }[] = [];
  const lineTaken = new Set<string>();
  const experiences = ordered.map(({ e, rel, onField, egroup }): CvExperience => {
    const all = candidatesOf(e, reqs, terms);
    const k = under[e.id] ? 0 : onField ? (topIds.has(e.id) ? BULLETS_TOP : BULLETS_REST) : BULLETS_REST;
    const chosen = all.slice(0, k);
    const spareC = all.slice(k, k + 2);
    all.slice(k).forEach((c) => unused.push({ expId: e.id, rel, c }));
    const bullet = (c: Candidate): Bullet => ({ text: c.text, reqIds: c.reqIds, hasFact: c.hasFact, alternatives: spareC.map((x) => x.text), altReqIds: spareC.map((x) => x.reqIds), state: "proposed" });
    // Off-field: one line per field, with at most one bullet that carries over (proves something they ask).
    const key = egroup;
    const transferable = !onField && !lineTaken.has(key) ? all.find((c) => c.reqIds.length) : undefined;
    if (transferable) lineTaken.add(key);
    return {
      expId: e.id,
      title: e.role.split(/\s*,\s*/)[0],
      org: e.organization.split(/\s*,\s*/)[0],
      kind: e.kind,
      period: periodOf(e, lang),
      relevance: rel,
      group: egroup,
      onField,
      mode: onField ? "full" : "line",
      collapsed: !onField,
      bullets: chosen.map(bullet),
      lineBullet: transferable ? bullet(transferable) : null,
    };
  });
  const lineGroups = [...new Set(experiences.filter((x) => x.mode === "line").map((x) => x.group ?? "generic"))].map((g) => {
    // The years of the roles on the line, each month once (A5), not the whole field's.
    const exps = paid.filter((e) => experiences.find((x) => x.expId === e.id && x.mode === "line" && x.group === g));
    const name = DOMAIN[g]?.[lang] ?? (lang === "ro" ? "alte domenii" : "other fields");
    return { group: g, label: `${name[0].toUpperCase()}${name.slice(1)} · ${yearsText(yearsOfPeriods(exps, now), lang)}` };
  });

  // ---- skills: what they ask that the profile has, then the profile's on-field skills, off-field last; 10 at most ----
  const cap = (t: string) => (/^\p{Ll}/u.test(t) ? t[0].toUpperCase() + t.slice(1) : t);
  const adLang = jobLang(`${job.title}\n${job.text}`);
  // A Romanian CV names skills in Romanian (B4): the ad's own words when the ad is Romanian, else ESCO's or the pack's Romanian name.
  const escoRo = (id: string) => ctx.esco.skills.get(id)?.ro;
  const nameOf = (r: ParsedJob["reqs"][number]) => (lang === "ro" && !(adLang === "ro" && r.term) ? reqRo(r, ctx.packs, escoRo) : skillName(r));
  const matched = [...new Set(reqs.filter((r) => haveFor(r, resolved)).sort((a, b) => b.weight - a.weight).map((r) => cap(nameOf(r))))];
  const covered = new Set(reqs.filter((r) => haveFor(r, resolved)).map((r) => fold(haveFor(r, resolved)!.name)));
  const onText = fold([job.title, job.text, ...paid.filter((e) => scored.find((x) => x.e === e)?.onField).map((e) => `${e.role} ${e.description} ${e.result}`)].join(" "));
  const rest = [...master.skills]
    .filter((s) => s.level >= 5 && !covered.has(fold(s.name)) && !matched.some((m) => fold(m) === fold(s.name)))
    .map((s) => ({ name: cap(lang === "ro" ? skillRo(s.name, ctx.packs) : s.name), level: s.level, on: proves(onText, [fold(s.name)]) }))
    .sort((a, b) => Number(b.on) - Number(a.on) || b.level - a.level);
  const skills = [...new Set([...matched, ...rest.map((r) => r.name)])].slice(0, SKILLS_MAX);
  const skillPool = [...new Set(master.skills.map((s) => cap(s.name)))].filter((n) => !skills.includes(n));

  // ---- headline: the job's occupation, as the ad spells it, + the top 2 matched skills; never an off-field title ----
  // The ad's own words only when the CV is in the ad's language; else the occupation's ESCO name in the CV's language.
  const occ = job.parsed.occupation;
  const occName = occ ? (lang === "ro" ? (ctx.esco.occupations.get(occ.escoId)?.ro ?? occ.label) : occ.label) : null;
  const target = (lang === adLang ? jobSpelling(job, ctx) : null) || (occName ? cap(occName) : roleOf(job.title));
  const relevant = experiences.filter((x) => x.onField && x.relevance > 0);
  const ownTitle = relevant[0]?.title ?? "";
  const headlines = [
    [target, ...matched.slice(0, 2)],
    [target, ...matched.slice(0, 3)],
    [ownTitle, ...matched.slice(0, 2)],
  ]
    .map((h) => h.filter(Boolean).join(" · "))
    .filter((h, i, a) => h && a.indexOf(h) === i);
  const headline = headlines[0] ?? target;

  // ---- summary: years and field of what's relevant; never kitchen years called data years ----
  // The job's field is its pack, read the way /profil reads it (lane first), so the years match everywhere.
  const inPack = job.parsed.packId !== "generic" ? paid.filter((e) => packOf(e, ctx.packs) === job.parsed.packId) : [];
  const inField = inPack.length ? inPack : group ? paid.filter((e) => e.isco4?.startsWith(group)) : [];
  const relExps = paid.filter((e) => relevant.some((x) => x.expId === e.id));
  const main = mainGroup(paid, now);
  const field = inField.length ? inField : relExps.length ? relExps : paid.filter((e) => main && e.isco4?.startsWith(main));
  const rawYears = inPack.length ? yearsIn(paid, `field:${job.parsed.packId}`, ctx.packs, now) : yearsOfPeriods(field.length ? field : paid, now);
  const years = Math.max(0.5, halfYears(rawYears));
  const domainPack = inField.length ? job.parsed.packId : null;
  const domain = domainPack
    ? (DOMAIN[domainPack]?.[lang] ?? job.parsed.occupation?.label ?? "")
    : relExps.length
      ? lang === "ro" ? "experiență relevantă" : "relevant experience"
      : field[0]?.isco4 ? (DOMAIN[packForIsco(field[0].isco4, ctx.packs).id]?.[lang] ?? (lang === "ro" ? "domeniul meu" : "my field")) : lang === "ro" ? "domeniul meu" : "my field";
  const fieldIds = new Set(field.map((e) => e.id));
  const facts = experiences.filter((x) => fieldIds.has(x.expId)).flatMap((x) => x.bullets).flatMap((b) => extractFacts(b.text, "cv").filter((f) => f.kind !== "time"));
  // Facts retold in the CV's language (numbers and nouns), never a source sentence spliced in.
  const factLine = factPhrases(facts, lang).join(", ");
  const yrs = yearsText(years, lang);
  // "8 ani în bucătării profesionale", but "3 ani de experiență relevantă".
  const generic = !domainPack && relExps.length > 0;
  const inDomain = lang === "ro" ? `${generic ? "de" : "în"} ${domain}` : `${generic ? "of" : "in"} ${domain}`;
  // Where it was proven, by role and place: the profile's skill names may be in another language.
  const proofs = [
    ...new Set(
      match.why
        .map((w) => w.split(" · "))
        .filter(([, role, org]) => role && org && !/^nivel/.test(role))
        .map(([, role, org]) => (lang === "ro" ? `${role} la ${org}` : `${role} at ${org}`)),
    ),
  ].slice(0, 2);
  const s2 = proofs.length ? (lang === "ro" ? `Dovedit ca ${proofs.join(" și ca ")}.` : `Proven as ${proofs.join(" and as ")}.`) : "";
  const fact = factLine ? `: ${factLine}` : "";
  const lead = inField.length ? target : ownTitle || target;
  const summaries = [
    lang === "ro" ? `${lead || "Profesionist"} cu ${yrs} ${inDomain}${fact}. ${s2}` : `${lead || "Professional"} with ${yrs} ${inDomain}${fact}. ${s2}`,
    matched.length
      ? lang === "ro"
        ? `Aduc ${matched.slice(0, 3).join(", ")}, dovedite în ${yrs} ${inDomain}${fact}.`
        : `I bring ${matched.slice(0, 3).join(", ")}, proven over ${yrs} ${inDomain}${fact}.`
      : "",
    lang === "ro" ? `${yrs} ${inDomain}${fact}. Caut un rol de ${target} unde să pun asta la treabă.` : `${yrs} ${inDomain}${fact}. Looking for a ${target} role to put it to work.`,
  ]
    .map((x) => x.replace(/\s+/g, " ").replace(/\.\./g, ".").trim())
    .filter((x, i, a) => x && a.indexOf(x) === i);
  const summary = summaries[0];

  // ---- languages, certificates, recognitions, education ----
  const languages = master.languages.map((l) => languageLine(l.code, l.level, lang));
  const certificates = job.parsed.certificates.filter((c) => master.skills.some((s) => fold(s.name).includes(fold(c).replace(/^permis /, ""))));
  const kitchens = paid
    // A freelance role is not a place: its awards (if any) are not a kitchen's.
    .filter((e) => scored.find((x) => x.e === e)?.onField && e.recognitions?.length && e.organization.trim() && !/^(freelance|self-employed|independent|pfa)\b/i.test(e.organization.trim()))
    .reduce<{ org: string; awards: string[] }[]>((out, e) => {
      const org = e.organization.split(/\s*,\s*/)[0].trim();
      const at = out.find((k) => k.org.toLowerCase() === org.toLowerCase());
      if (at) at.awards = [...new Set([...at.awards, ...e.recognitions!])];
      else out.push({ org, awards: [...new Set(e.recognitions!)] });
      return out;
    }, []);
  const education = master.experiences
    .filter((e) => e.kind === "curs" && /degree|licen|master|facult|universit|bachelor|diplom/i.test(`${e.role} ${e.organization}`))
    .map((e) => ({ title: e.role.split(/\s*,\s*/)[0], org: e.organization, period: periodOf(e, lang) }));

  // ---- coverage: each must-have, and what covers it ----
  const coverage = musts.map((r) => {
    const exp = experiences.find((x) => x.mode === "full" && x.bullets.some((b) => b.reqIds.includes(r.skillId)));
    const i = exp?.bullets.findIndex((b) => b.reqIds.includes(r.skillId)) ?? -1;
    const bySkill = haveFor(r, resolved) ? "skills" : null;
    // The panel around the CV is Romanian whatever the CV's language (B4).
    return { reqId: r.skillId, label: reqRo(r, ctx.packs, (id) => ctx.esco.skills.get(id)?.ro), coveredBy: exp && i >= 0 ? `${exp.expId}:${i}` : bySkill };
  });

  // ---- proposals and the "add from profile" pool ----
  const proposals = coverage
    .filter((c) => !c.coveredBy?.includes(":"))
    .flatMap((c) => {
      const b = unused.filter((u) => u.c.reqIds.includes(c.reqId)).sort((a, z) => z.rel - a.rel || z.c.score - a.c.score)[0];
      return b ? [{ reqId: c.reqId, expId: b.expId, text: b.c.text, reqIds: b.c.reqIds, hasFact: b.c.hasFact }] : [];
    });
  const shown = new Set(experiences.flatMap((x) => x.bullets.map((b) => fold(b.text))));
  const pool: PoolItem[] = [
    ...unused.map((u) => ({ kind: "bullet" as const, expId: u.expId, text: u.c.text, reqIds: u.c.reqIds, hasFact: u.c.hasFact })),
    ...paid.flatMap((e) =>
      (e.facts ?? [])
        .map((f) => f.text.trim())
        .filter((t) => t && !shown.has(fold(t)) && !unused.some((u) => fold(u.c.text) === fold(t)))
        .map((t) => ({ kind: "fact" as const, expId: e.id, text: t, reqIds: reqs.filter((r) => proves(t, terms.get(r.skillId) ?? [])).map((r) => r.skillId), hasFact: true })),
    ),
  ].filter((x, i, a) => a.findIndex((y) => fold(y.text) === fold(x.text)) === i);

  return {
    lang,
    headline,
    headlines,
    summary,
    sourceLang: (() => {
      const own = mostLang(paid.flatMap((e) => candidatesOf(e, reqs, terms).map((c) => c.text)));
      return own && own !== lang ? own : null;
    })(),
    summaries,
    years,
    domain,
    jobGroup: group,
    experiences,
    lineGroups,
    education,
    skills,
    skillPool,
    languages,
    certificates,
    recognitions: [],
    kitchens,
    coverage,
    proposals,
    pool,
    // Built for every requirement without a line on the page: the panel shows them on click.
    suggestions: coverage
      .filter((c) => !c.coveredBy?.includes(":"))
      .map((c) => suggestFor(musts.find((r) => r.skillId === c.reqId)!, c.label, paid, terms.get(c.reqId) ?? [], ctx.packs, experiences.flatMap((x) => x.bullets.map((b) => b.text)))),
    notes: [],
  };
}
