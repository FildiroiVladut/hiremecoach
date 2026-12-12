import type { QuizAnswers } from "@/lib/quiz/schema";
import type { AnalysisDirection } from "./schema";
import { fieldById, type FieldId } from "@/data/esco/fields";
import { byTitle, escoIndex, neighbours, skillLabel, stems, type Occupation } from "@/lib/esco/index";
import { estimatePull } from "@/lib/scoring/pull";
import type { Seniority } from "@/lib/scoring/fit";

/**
 * Directions for any profession, from ESCO (round 5, P0–P2). Server only.
 * Continui: the person's own occupations of the last years. Pas următor: a
 * step up in the same group, for someone with 5+ years or who led people.
 * La ce ai mai putea fi bun (wild cards): ESCO neighbours that share at least
 * two skills the CV proves or declares, with a quote; never an unrelated role
 * to fill a gap. Each direction carries RoleDef-like required skills, scored
 * by the same fit code as the hand roles (build.ts).
 */

export interface EscoDirection extends AnalysisDirection {
  /** Set by these directions: true for a wild card, false for the rest; build.ts uses it as is. */
  wild: boolean;
  areas: FieldId[];
  occupationId: string;
  /** Years in this very occupation (not as a trainee): the job itself shows its skills (P2). */
  heldYears?: number;
  /** A wild card's shared skills, proven or declared in the CV. */
  bridge?: string[];
}

export interface EscoDirections {
  directions: EscoDirection[];
  /** Fewer than 2 wild cards with a bridge: said, never padded. */
  note: string | null;
}

/** Wild cards: skills shared on the ESCO side (Jaccard), then lowered once inside the neighbourhood. */
const JACCARD = 0.12;
const JACCARD_LOW = 0.08;
const MIN_BRIDGE = 2;
const MAX_TOTAL = 8;
/** /profil always shows at least this many directions when the CV has one occupation ESCO knows. */
const MIN_TOTAL = 3;
const MAX_WILD = 3;
const STEP_UP = /(?<![\p{L}])(senior|head|manager|director|sef|șef|partner|coordonator|coordinator|chief|lead)(?![\p{L}])/iu;
const LED = /coordon|conduc|condus|led |managed|manag(?:ing|ed) a team|echip[aă] de \d|team of \d|supervi|mentor/i;
const SINGLE_YEAR = 1;
/** Goal words ESCO does not use, read as the words it does ("in-house" is advice to one company). */
const GOAL_WORDS: [RegExp, string, string?, RegExp?][] = [
  [/in[- ]?house/i, "consilier advisor adviser"],
  // The third item: the ESCO title the goal names, a wild card when the CV shows two of its skills.
  // The fourth: the person's own skill names that count for it, where ESCO words them differently ("SQL" vs "limbaje de interogare").
  [
    /(?<![\p{L}])(?:data|date)(?![\p{L}])/iu,
    "data analyst",
    "data analyst",
    /(?<![\p{L}])(?:sql|python|excel|power ?bi|tableau|looker|pandas|statistic\p{L}*|telemetr\p{L}*|data analysis|analiz\p{L}* (?:de )?date)(?![\p{L}])/iu,
  ],
];
/** A goal sentence that says where the person wants to go, quoted before a plain mention. */
const WANTS = /\b(?:want|wish|aspir\w*|move|switch|transition|vreau|a[șs] vrea|caut|m[aă] (?:v[aă]d|reorientez)|tranzi[țt]\w*|reorient\w*)\b/i;

const monthsOf = (e: QuizAnswers["experiences"][number], now: number) => {
  const start = e.startYear * 12 + (e.startMonth ?? 1);
  const end = (e.endYear ?? now) * 12 + (e.endYear === null ? 12 : (e.endMonth ?? 12));
  return Math.max(1, end - start + 1);
};

/** ESCO's "… în domeniul TIC" is how nobody writes a job title: "Manager de proiect în domeniul TIC" → "Manager de proiect IT". */
export const humanTitle = (ro: string) => ro.replace(/\s+(?:în|in) domeniul TIC\b/i, " IT").replace(/\s+TIC$/, " IT");

/**
 * IT titles read in halves: "Analyst & System Administrator" is two jobs in one line; ESCO reads only one.
 * A half (or the description) that names one of these, in an IT job, is that occupation too.
 */
const IT_HALVES: [RegExp, string][] = [
  [/(?<![\p{L}])(?:business )?(?:analyst|analist)(?![\p{L}])/iu, "ict business analyst"],
  [/(?<![\p{L}])(?:software implementations?|implementation (?:specialist|consultant|manager)|implementare (?:software|de sisteme))(?![\p{L}])/iu, "ict system integration consultant"],
];

const APPOINTED = /\b(judge|prosecutor|magistrate|notary|bailiff|ombudsman|attorney general|state attorney|member of parliament|mayor|ambassador|minister)\b/i;

const majorGroup = (o: Occupation) => Number(o.isco4.charAt(0));

function seniorityFor(o: Occupation, years: number): Seniority {
  if (majorGroup(o) === 1) return years >= 5 ? "senior" : "mid";
  if (years >= 8) return "senior";
  if (years >= 3) return "mid";
  return years >= 1 ? "junior" : "intern";
}

const yearsWord = (y: number) => (y < 1 ? "sub un an" : y < 2 ? "un an" : `${Math.round(y)} ani`);
/** "Cercetare juridică" → "cercetare juridică"; "MS Office" stays. */
/** A skill name in the middle of a sentence: lowercased, except acronyms and product names (SQL, Excel, Python). */
const PROPER = /^(?:excel|python|tableau|looker|jira|word|powerpoint|outlook|google|linkedin|autocad|revit|sap|java\w*)\b/i;
const lower = (s: string) => (/^\p{Lu}\p{Lu}/u.test(s) || PROPER.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** A quote of at most n characters, cut at a word, with "…". */
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "").replace(/[\s,—–-]+$/, "")}…`);

/**
 * The person's ESCO picture: proven / declared skills by id and name, their
 * occupations with years (trainee and stage roles count for the occupation),
 * and the words of their goals.
 */
function picture(quiz: QuizAnswers, now: number) {
  const ix = escoIndex();
  const skills = new Map((quiz.escoSkills ?? []).map((s) => [s.id, s]));
  const years = new Map<string, { occ: Occupation; months: number; recent: number; trainee: boolean; exps: QuizAnswers["experiences"] }>();
  for (const e of quiz.experiences) {
    if (e.kind === "curs" || !e.occupation) continue;
    const occ = ix.byId.get(e.occupation.id);
    if (!occ) continue;
    const m = monthsOf(e, now);
    const recent = (e.endYear ?? now) >= now - 5 ? m : 0;
    const row = years.get(occ.id) ?? { occ, months: 0, recent: 0, trainee: true, exps: [] };
    row.months += m;
    row.recent += recent;
    row.trainee &&= e.occupation.trainee;
    row.exps.push(e);
    years.set(occ.id, row);
  }
  const goals = [quiz.goals.mainGoal, quiz.goals.interests, quiz.goals.energizers, quiz.cv.summary ?? "", quiz.cv.headline ?? ""].join(" ");
  const led = quiz.experiences.some((e) => e.kind !== "curs" && LED.test(`${e.description} ${e.result}`));
  return { skills, years, goals, led };
}

/** The goals' words an occupation's labels or skills hold: "in-house", "energy" → consilier juridic. `common`: words that say nothing new (the person's own job). */
function goalHitsOf(o: Occupation, goalStems: Set<string>, common: Set<string> = new Set()): string[] {
  if (!goalStems.size) return [];
  const ix = escoIndex();
  const mine = new Set([...o.labels.slice(0, 30).flatMap((l) => stems(l)), ...o.essential.flatMap((id) => ix.esco.skills.get(id)?.labels.slice(0, 3).flatMap((l) => stems(l)) ?? [])]);
  return [...goalStems].filter((s) => mine.has(s) && !common.has(s) && (ix.idf.get(s) ?? 0) > 2);
}

function goalHits(o: Occupation, goalStems: Set<string>, goalText: string, common?: Set<string>): string | null {
  const hits = goalHitsOf(o, goalStems, common);
  if (!hits.length) return null;
  // Quote the goal sentence that holds the first hit.
  const sentence = goalText.split(/(?<=[.!?;])\s+/).find((x) => stems(x).some((s) => hits.includes(s))) ?? "";
  const q = sentence.trim();
  return q ? (q.length > 90 ? `${q.slice(0, 89).replace(/\s+\S*$/, "")}…` : q) : null;
}

export function escoDirections(quiz: QuizAnswers, now = new Date().getFullYear(), opts: { skipFields?: ReadonlySet<string> } = {}): EscoDirections {
  // No role read as an ESCO occupation outside the hand-made fields: nothing to load.
  if (!quiz.experiences.some((e) => e.kind !== "curs" && e.occupation && !opts.skipFields?.has(e.occupation.field))) return { directions: [], note: null };
  const { skills: byId, years, goals, led } = picture(quiz, now);
  // A skill of the person stands for an ESCO skill by id, or when its own words cover two thirds of one of the ESCO labels ("negociere" ↔ "negociază contracte").
  const mineByWords = [...byId.values()].map((s) => ({ s, set: new Set(stems(s.name)) })).filter((x) => x.set.size);
  const labelSets = new Map<string, Set<string>[]>();
  const has = (id: string) => {
    const direct = byId.get(id);
    if (direct) return direct;
    let sets = labelSets.get(id);
    if (!sets) {
      sets = (escoIndex().esco.skills.get(id)?.labels.slice(0, 12) ?? []).map((l) => new Set(stems(l))).filter((t) => t.size);
      labelSets.set(id, sets);
    }
    return mineByWords.find(({ set }) => sets!.some((t) => t.size <= 4 && [...set].filter((x) => t.has(x)).length >= Math.max(1, Math.ceil(0.67 * Math.min(t.size, set.size))) && [...t].filter((x) => set.has(x)).length >= Math.ceil(0.5 * t.size)))?.s;
  };
  const skills = { has: (id: string) => !!has(id), get: (id: string) => has(id) };
  // What a job held for 2+ years shows without a line saying it: its occupation's essential skills (the bridge's second half).
  const byRole = new Map<string, Occupation>();
  for (const r of years.values()) if (!r.trainee && r.months >= 24) for (const id of r.occ.essential) if (!byRole.has(id)) byRole.set(id, r.occ);
  const skip = opts.skipFields ?? new Set<string>();
  const own = [...years.values()].filter((r) => !skip.has(r.occ.field));
  if (!own.length) return { directions: [], note: null };
  own.sort((a, b) => b.recent - a.recent || b.months - a.months);
  const fieldYears = new Map<string, number>();
  for (const r of years.values()) fieldYears.set(r.occ.field, (fieldYears.get(r.occ.field) ?? 0) + r.months / 12);
  const mainField = [...fieldYears].sort((a, b) => b[1] - a[1])[0][0];
  const topGroup = Math.min(...own.map((r) => majorGroup(r.occ)).filter((g) => g > 0));
  const synonyms = new Set(stems(GOAL_WORDS.filter(([re]) => re.test(goals)).map(([, w]) => w).join(" ")));
  const goalStems = new Set(stems(goals));
  // A synonym counts in the occupation's own name only: "in-house" → consilier juridic, not every label that says "advisor".
  const synonymHits = (o: Occupation) => stems(`${o.ro} ${o.en}`).filter((s) => synonyms.has(s)).length;

  const ownIds = new Set([...years.keys()]);
  // The words of the person's own jobs: a goal that repeats them ("avocat") points nowhere new.
  const ownWords = new Set(own.flatMap((r) => r.occ.labels.slice(0, 30).flatMap((l) => stems(l))));
  // "Unde o dovedești" (P3): a CV line near a missing skill, for "Ai „…”: adaugă-l la competențe".
  const cvLines = quiz.experiences
    .filter((e) => e.kind !== "curs")
    .flatMap((e) => `${e.description}\n${e.result ?? ""}`.split(/(?<=[.;])\s+|\n+/))
    .map((l) => l.replace(/^[-•·*▪]\s*/, "").trim())
    .filter((l) => l.length >= 12)
    .map((l) => ({ l, set: new Set(stems(l)) }));
  const idfs = escoIndex().idf;
  const nearLine = (id: string): string | null => {
    const labels = escoIndex().esco.skills.get(id)?.labels.slice(0, 8) ?? [];
    for (const label of labels) {
      const t = [...new Set(stems(label))];
      if (!t.length) continue;
      const hit = cvLines.find(({ set }) => {
        const common = t.filter((x) => set.has(x));
        // Two shared words, or one very rare one ("talent", not "juridic"): a single common word proves nothing.
        return common.length >= Math.max(1, Math.ceil(0.5 * t.length)) && common.some((x) => (idfs.get(x) ?? 0) > 3) && (common.length >= 2 || t.length === 1 || (idfs.get(common[0]) ?? 0) > 5.5);
      });
      if (hit) return hit.l;
    }
    return null;
  };
  const missingText = (missing: { id: string; name: string }[]) => {
    if (!missing.length) return "nimic esențial";
    const top = missing.slice(0, 4).map((m) => ({ name: lower(m.name), line: nearLine(m.id) }));
    if (!top.some((m) => m.line)) return top.map((m) => m.name).join(", ");
    return top.map((m) => (m.line ? `${m.name} (ai „${clip(m.line, 60)}”: adaugă-l la competențe)` : m.name)).join("; ");
  };

  const make = (occ: Occupation, kind: "continue" | "step" | "wild" | "goal", why: string, bridge: string[] = [], held?: number): EscoDirection => {
    const yrs = (years.get(occ.id)?.months ?? 0) / 12 || (fieldYears.get(occ.field) ?? 0);
    // P2: required = what the person shows of the role's essential skills (mandatory, level 3 → 6 on the 1–10 scale)
    // plus the essential ones still missing, to five; the missing ones are what "Ce-ți lipsește" names.
    const essential = occ.essential.map((id) => ({ id, name: skillLabel(id), have: skills.get(id) }));
    const shown = essential.filter((s) => s.have).slice(0, 5);
    const missing = essential.filter((s) => !s.have);
    const required = [
      ...shown.map((s) => ({ name: s.have!.name, mandatory: true, minLevel: 6 })),
      ...missing.slice(0, Math.max(1, 5 - shown.length)).map((s) => ({ name: s.name, mandatory: false, minLevel: 4 })),
      ...occ.optional
        .filter((id) => skills.has(id))
        .slice(0, 5)
        .map((id) => ({ name: skills.get(id)!.name, mandatory: false, minLevel: 4 })),
    ];
    const field = fieldById(occ.field);
    const en = occ.labels.slice(0, 3);
    const goalQuote = goalHits(occ, goalStems, goals, ownWords);
    const pull = estimatePull({ role: occ.ro, areas: [occ.field], adjacent: kind === "wild" }, quiz, now).pull;
    return {
      role: humanTitle(occ.ro),
      domain: field?.name ?? occ.field,
      seniority: seniorityFor(occ, yrs),
      why: goalQuote ? `${why} Ai scris: „${goalQuote}”.` : why,
      missing: missingText(missing),
      keywords: [...new Set([occ.ro.toLowerCase(), ...en])].slice(0, 6),
      requiredSkills: required,
      marketDemand: "medie",
      estimatedInterest: Math.min(5, Math.round(pull + (goalQuote ? 1 : 0))),
      outsideExperienceDomains: kind === "wild" && !fieldYears.has(occ.field),
      violatesLimits: false,
      learningPath: missing.length ? `Arată ${missing.slice(0, 2).map((s) => lower(s.name)).join(" și ")} într-un proiect sau un curs scurt.` : "Ești pregătit; lipsește doar un portofoliu care să arate asta.",
      monthsToLearn: Math.min(12, missing.slice(0, 4).length * 2),
      wild: kind === "wild",
      ...(kind === "continue" && !(years.get(occ.id)?.trainee ?? true) ? { heldYears: Math.round(yrs * 10) / 10 } : held ? { heldYears: held } : {}),
      areas: [occ.field],
      occupationId: occ.id,
      ...(bridge.length ? { bridge } : {}),
    };
  };

  const out: EscoDirection[] = [];
  const taken = new Set<string>();
  // Offices one is appointed or elected to (judge, prosecutor, notary, bailiff…) are no job ad to apply to, unless the person holds one.
  const appointed = (occupationId: string) => !ownIds.has(occupationId) && APPOINTED.test(escoIndex().byId.get(occupationId)?.en ?? "");
  const nearOf = (id: string, k?: number) => neighbours(id, k).filter((n) => !appointed(n.occ.id));
  const push = (d: EscoDirection) => {
    if (appointed(d.occupationId)) return;
    // Two ESCO occupations may carry the same Romanian name ("Contabil"): one card per name.
    if (taken.has(d.occupationId) || out.length >= MAX_TOTAL || out.some((o) => o.role.toLowerCase() === d.role.toLowerCase())) return;
    taken.add(d.occupationId);
    out.push(d);
  };

  // 1. Continui: each occupation of the last 5 years (else the longest), most months first; a trainee-only one too, as the job itself.
  const recentOwn = own.filter((r) => r.recent > 0);
  for (const r of (recentOwn.length ? recentOwn : own.slice(0, 1)).slice(0, 3)) {
    if (r.months / 12 < SINGLE_YEAR / 4 && !r.trainee) continue;
    const e = [...r.exps].sort((a, b) => (b.endYear ?? now) - (a.endYear ?? now))[0];
    push(make(r.occ, "continue", `Ai ${yearsWord(r.months / 12)} ca „${e.role}”${e.organization ? ` la ${e.organization.split(",")[0]}` : ""}.`));
  }

  // 1b. The other half of a two-role IT title ("Analyst & System Administrator"), or what the job's text says it implemented.
  for (const r of own.slice(0, 3)) {
    if (r.occ.field !== "software" && r.occ.field !== "data") continue;
    for (const e of r.exps) {
      for (const [re, title] of IT_HALVES) {
        const said = re.exec(e.role) ?? re.exec(e.description ?? "");
        const occ = said && byTitle(title)[0];
        if (!occ || taken.has(occ.id)) continue;
        // Held in the title: counts the job's years, like the job's own occupation. Only said in the text: no years.
        const held = re.test(e.role) ? Math.round((monthsOf(e, now) / 12) * 10) / 10 : undefined;
        push(make(occ, "continue", `Ai scris „${said[0]}” la „${e.role}”${e.organization ? ` (${e.organization.split(",")[0]})` : ""}.`, [], held));
      }
    }
  }

  // 2. Pas următor: same ISCO group or a manager group, ≥ 0.3 of the skills, a step-up word; only with 5+ years in the field or people led.
  const main = own[0].occ;
  if ((fieldYears.get(main.field) ?? 0) >= 5 || led) {
    const step = nearOf(main.id, 60).find(
      (n) => n.jaccard >= 0.3 && (n.occ.isco4.slice(0, 3) === main.isco4.slice(0, 3) || n.occ.isco4.startsWith("1")) && STEP_UP.test(`${n.occ.ro} ${n.occ.en}`) && !taken.has(n.occ.id),
    );
    if (step) push(make(step.occ, "step", `Ai ${yearsWord(fieldYears.get(main.field) ?? 0)} în ${(fieldById(main.field)?.name ?? "domeniu").toLowerCase()}${led ? " și ai coordonat oameni" : ""}: pasul următor e ${lower(step.occ.ro)}.`));
  }

  // 2b. What the goals ask for (P1.4): a close neighbour in the person's own field that their words name ("in-house", "energy" → consilier juridic).
  if (goalStems.size) {
    const fy = fieldYears.get(main.field) ?? 0;
    const best = nearOf(main.id, 20)
      .filter((n) => n.jaccard >= 0.15 && n.occ.field === main.field && !taken.has(n.occ.id) && !ownIds.has(n.occ.id))
      .map((n) => ({ n, hits: goalHitsOf(n.occ, goalStems, ownWords).length + 2 * synonymHits(n.occ) }))
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits || b.n.jaccard - a.n.jaccard)[0];
    if (best) {
      const said = goals.split(/(?<=[.!?;])\s+|\n/).find((x) => GOAL_WORDS.some(([re]) => re.test(x)) || stems(x).some((s) => goalHitsOf(best.n.occ, new Set([s]), ownWords).length));
      const q = said?.trim() ?? "";
      const quote = q.length > 90 ? `${q.slice(0, 89).replace(/\s+\S*$/, "")}…` : q;
      const d = make(best.n.occ, "goal", `Lângă ce faci deja: ${lower(best.n.occ.ro)} folosește aceleași competențe.`, [], fy >= 2 ? Math.round(fy / 2) : undefined);
      push(quote && !d.why.includes("Ai scris") ? { ...d, why: `${d.why} Ai scris: „${quote}”.` } : d);
    }
  }

  // 3. Wild cards: neighbours with a bridge of ≥ 2 proven or declared shared skills, a different isco4, never a lower skill level.
  const wildFrom = (threshold: number) => {
    const found: { occ: Occupation; bridge: string[]; jaccard: number; quotes: string[] }[] = [];
    for (const r of own.slice(0, 3)) {
      for (const n of nearOf(r.occ.id, 20)) {
        if (n.jaccard < threshold || n.occ.isco4 === r.occ.isco4 || taken.has(n.occ.id) || ownIds.has(n.occ.id)) continue;
        if (topGroup <= 3 && majorGroup(n.occ) >= 4) continue;
        // ≥ 2 shared skills: at least one quoted from the CV, the other may come from a job held for 2+ years.
        const quoted = n.shared.filter((id) => skills.has(id));
        const fromRole = n.shared.filter((id) => !skills.has(id) && byRole.has(id));
        if (!quoted.length || quoted.length + fromRole.length < MIN_BRIDGE) continue;
        const shared = [...quoted, ...fromRole];
        const quotedNames = [...new Set(quoted.map((id) => skills.get(id)!.name))];
        const names = [quotedNames[0], quotedNames[1] ?? skillLabel(fromRole[0] ?? quoted[1])];
        if (!names[1] || names[0] === names[1]) continue;
        if (!found.some((f) => f.occ.id === n.occ.id)) found.push({ occ: n.occ, bridge: names, jaccard: n.jaccard, quotes: quotedNames.length >= 2 ? ["", ""] : [""] });
      }
    }
    return found;
  };
  let wild = wildFrom(JACCARD);
  if (wild.length < 2) wild = [...wild, ...wildFrom(JACCARD_LOW).filter((w) => !wild.some((x) => x.occ.id === w.occ.id))];
  const wildDirs = wild.map((w) =>
    make(
      w.occ,
      "wild",
      w.quotes.length >= 2
        ? `Ai deja „${lower(w.bridge[0])}” și „${lower(w.bridge[1])}” (din CV), exact ce cere un ${lower(w.occ.ro)}.`
        : `Ai deja „${lower(w.bridge[0])}” (din CV) și ${lower(w.bridge[1])} din munca ta, exact ce cere un ${lower(w.occ.ro)}.`,
      w.bridge,
    ),
  );
  // Rank by how much of the role the person already shows; keep one from another field when one has the coverage.
  const shownShare = (d: EscoDirection) => d.requiredSkills.filter((r) => r.mandatory).length / Math.max(1, d.requiredSkills.length);
  wildDirs.sort((a, b) => shownShare(b) - shownShare(a));
  const otherField = wildDirs.find((d) => d.areas[0] !== mainField && shownShare(d) >= 0.5);
  const pickedWild = [...(otherField ? [otherField] : []), ...wildDirs.filter((d) => d !== otherField)].slice(0, MAX_WILD);
  for (const d of pickedWild) push(d);

  // 3b. A field the goals name outright ("Data / IT"): its occupation is a wild card when the CV already shows two of its skills.
  for (const [re, , title, bridge] of GOAL_WORDS) {
    if (!title || !re.test(goals) || out.filter((d) => d.wild).length >= MAX_WILD) continue;
    const target = byTitle(title)[0];
    if (!target || taken.has(target.id) || ownIds.has(target.id)) continue;
    const quoted = [
      ...new Set([
        ...[...byId.values()].filter((x) => bridge?.test(x.name)).map((x) => x.name),
        ...[...target.essential, ...target.optional].filter((id) => skills.has(id)).map((id) => skills.get(id)!.name),
      ]),
    ];
    if (quoted.length < MIN_BRIDGE) continue;
    const sentences = goals.split(/(?<=[.!?;·|])\s+|\n|\s+·\s+/).map((x) => x.trim());
    const said = sentences.find((x) => WANTS.test(x) && (re.test(x) || /\bIT\b/.test(x))) ?? sentences.find((x) => re.test(x)) ?? "";
    push(make(target, "wild", `Ai scris: „${clip(said, 80)}”, iar CV-ul arată deja „${lower(quoted[0])}” și „${lower(quoted[1])}”.`, quoted.slice(0, 2)));
  }

  // 4. Never fewer than MIN_TOTAL (3): the person's other own occupations, then the closest roles in their own fields.
  // Not wild cards (those stay honest, see the note): roles that use the same skills as a job already held.
  for (const r of own) {
    if (out.length >= MIN_TOTAL) break;
    if (taken.has(r.occ.id)) continue;
    const e = [...r.exps].sort((a, b) => (b.endYear ?? now) - (a.endYear ?? now))[0];
    push(make(r.occ, "continue", `Ai ${yearsWord(r.months / 12)} ca „${e.role}”${e.organization ? ` la ${e.organization.split(",")[0]}` : ""}.`));
  }
  for (const r of own.slice(0, 3)) {
    if (out.length >= MIN_TOTAL) break;
    const near = nearOf(r.occ.id, 30).filter(
      (n) => n.jaccard >= 0.12 && fieldYears.has(n.occ.field) && !taken.has(n.occ.id) && !ownIds.has(n.occ.id) && !(topGroup <= 3 && majorGroup(n.occ) >= 4),
    );
    for (const n of near) {
      if (out.length >= MIN_TOTAL) break;
      push(make(n.occ, "goal", `Lângă ce faci deja: ${lower(n.occ.ro)} folosește multe din competențele unui ${lower(r.occ.ro)}.`));
    }
  }

  const wildCount = out.filter((d) => d.wild).length;
  const note = wildCount === 0 ? null : wildCount < 2 ? "Am găsit o singură direcție neașteptată care chiar se sprijină pe CV-ul tău." : null;
  return { directions: out, note };
}
