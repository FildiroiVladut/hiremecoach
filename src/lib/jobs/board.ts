import "server-only";
import { and, desc, eq, gte, inArray, like } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { PipelineStatus, SkipReason } from "@/lib/db/schema";
import { getLatestProfile } from "@/lib/profiles";
import { buildResults } from "@/lib/results";
import { PACKS } from "@/data/packs";
import { packsWithEsco } from "@/lib/esco/pack";
import { loadEsco } from "./esco";
import { confirmSkill, matchJob, resolveProfile, type JobMatch, type ResolvedProfile } from "./jobMatch";
import { dbCache, jobById, jobsByKeys, upsertJobs, type JobRow } from "./jobStore";
import { pickPacks } from "./pack";
import { jobProfileOf } from "./profileFor";
import { drawJobs, JOOBLE_DAILY_MAX, SOURCES, usageDay, type Draw, type JobScope, type Query } from "./sources/index";
import { buildQueries, dedupeJobs, narrowed, queriesFor, type QueryLang, type SearchQuery } from "./queries";
import { askedSources, atsAllowed, firstRole, fieldGate, isTooFar, searchedSources, searchRoles, type Gate } from "./feed";
import { fetchPage, fromText } from "./sources/paste";
import { DEFAULT_SCOPE } from "./sources/types";
import { moveEntry } from "./pipeline";
import { isExpired, isStale } from "./freshness";
import { benchmarkLines, currencyOf, nearCity, normOf, romanianCity, salaryAds } from "./benchmarkDb";
import { benchmarkForKey, benchmarkFrom, titleRole, type SalaryAd } from "./benchmark";
import { estimateOf, floorFit, floorNote, type Estimate, type FloorFit } from "./salaryFit";
import type { Currency } from "./salary";
import { monthlyEur } from "@/lib/quiz/about";
import { employersFor, outreachMessage, type Employer, type Message, type OutreachInput } from "./outreach";
import { resolveRole } from "./queries";
import { feedHash, filtersLine } from "./scopeKey";
import { buildPlanQueries, planBQueries, planNames, planRoles, siteTitle } from "./plans";
import { tiersFor, type Tier } from "./tiers";
import { packOf, yearsIn, yearsText } from "@/lib/cv/years";
import { extractFacts } from "@/lib/cv/facts";
import type { Lang } from "@/lib/tailor/lang";
import { fmtDate } from "@/lib/dates";
import { reqRo } from "@/lib/labels";
import { relationOf, type Relation } from "./rung";
import { mobilityAsk, type MobilityAsk } from "./mobility";
import { fieldOfIsco } from "@/data/esco/fields";
import { resolveLocation } from "@/lib/geo/places";

/** A job on the board: what the card shows. */
export interface Card {
  jobId: number;
  title: string;
  company: string;
  location: string;
  url: string;
  source: string;
  /** "via Remotive": the source's name, linked; null for a pasted job. */
  credit: string | null;
  postedAt: string | null;
  salary: string | null;
  occupation: string | null;
  /** ISCO 2-digit group of the occupation: "not my field" hides a group. */
  group: string | null;
  seniority: string | null;
  remote: boolean;
  /** Outside the person's fields: waits in "Prea departe". */
  tooFar: boolean;
  /** Posted more than 45 days ago (D2): waits in "Prea departe" as "vechi". */
  stale: boolean;
  /** D4: the ad's salary against the person's minimum; null when either is missing. "below" waits in the drawer. */
  floor: FloorFit | null;
  /** D4: no salary in the ad: the benchmark of its role and place, "~6.000–8.000 lei net · estimat". */
  salaryEst: Estimate | null;
  /** Requirements the ad itself names (not inferred from the occupation). */
  stated: number;
  /** The query that found it (D1): "găsit cu «bucătar șef hotel»". Null for a pasted job. */
  foundWith: string | null;
  /** G2: the plan whose search found it; Plan B cards carry a tag and sort a band lower. */
  plan: Tier;
  match: JobMatch;
  /** SPEC D3/D7: the job against the person's own path, and the card's verdict sentence. */
  relation: Relation;
  /** The Dial field of the ad's occupation: the tab it shows under (D8). Null when the occupation can't be read. */
  field: string | null;
}

export interface Board {
  scope: JobScope;
  city: string | null;
  /** The top role: what the search links look for. */
  topRole: string | null;
  /** Every role the sources were asked for: the top ones by fit plus the followed ones. */
  roles: string[];
  /** Few Jooble calls left today: only the top queries run ("Căutare restrânsă azi"). */
  narrowed: boolean;
  /** D3: what the top direction pays here ("Head Chef · București · median …"), or null. */
  salary: string | null;
  /** D4: the minimum is above what 3 in 4 public ads pay: "Peste 8.500 lei net apar puține anunțuri publice…". */
  floorNote: string | null;
  /** D6: employers to write to directly, and the message ("{company}" open), or null when the person's fields have no list. */
  hidden: HiddenMarket | null;
  /** "Jooble, 5 site-uri de firme": what was asked. */
  searched: string;
  /** G2: the roles of each plan, by name: what the header and the toggle talk about. */
  plans: Record<Tier, string[]>;
  /** A job site's search, one link per role: Plan A's first; Plan B's when B is on. */
  searchLinks: { label: string; scope: "ro" | "abroad"; links: { role: string; plan: Tier; url: string }[] }[];
  /** G3: every source this scope could ask (keys set, in scope), on or off: the source filter's chips. */
  allSources: { id: string; name: string; on: boolean }[];
  /** G3: the active filters, for the credit line: "România + Italia · fără Careerjet". */
  filtersLine: string;
  /** The sources still to ask, in order: the page asks each and shows its cards as it answers. */
  sources: { id: string; name: string }[];
  cards: Card[];
  filtered: Card[];
  /** SPEC D8: one tab per lane of the CV, the main one first; the others open with a question. */
  lanes: { domain: string; label: string }[];
  /** SPEC D5: the one question about moving for work, or null when there is none to ask. */
  mobility: MobilityAsk | null;
}

/** One source's answer for the board. */
export interface SourceDraw {
  source: string;
  cards: Card[];
  filtered: Card[];
  error: string | null;
}

/** The feed for one profile is kept this long: a second visit is one lookup per source. */
export const FEED_TTL_MS = 6 * 3600_000;

const ATTRIBUTION = new Map(SOURCES.map((s) => [s.id, s.attribution]));
const NAMES = new Map(SOURCES.map((s) => [s.id, s.name]));

export async function profileFor(userId: string) {
  const data = await getLatestProfile(userId);
  if (!data) return null;
  const esco = loadEsco();
  const quiz = data.profile.quizAnswers;
  // A profession without a hand pack searches with an ESCO pack of the person's occupations (round 5, E7).
  const searchPacks = packsWithEsco(PACKS, quiz.domains, quiz.experiences.flatMap((e) => (e.occupation ? [e.occupation.id] : [])));
  const packs = pickPacks({ domains: quiz.domains }, searchPacks);
  // The pull the map shows (estimated or set by the person), so a saved job sits where its role does.
  const results = buildResults(data);
  const roles = results.roles;
  const directions = roles.map((r) => ({ role: r.role, interest: r.pull, estimatedInterest: r.pull }));
  const profile = resolveProfile(jobProfileOf({ quiz, skills: data.skills, directions }, searchPacks, esco), searchPacks, esco);
  const top = data.directions.find((d) => d.confirmed) ?? data.directions[0] ?? null;
  // G2: Plan A is searched first, Plan B when A is thin. No plan at all (no directions): D1 as before.
  const tiers = tiersFor(quiz.goals.targetRoles, roles, searchPacks);
  const planA = planRoles(roles, tiers, "A", searchPacks);
  const planB = planRoles(roles, tiers, "B", searchPacks);
  // G3: per language too. Romanian sources get RO + EN titles; abroad and remote boards English ones.
  const planQ = (plan: Tier, lang: QueryLang) => (plan === "A" && !planA.length ? buildQueries(roles, searchPacks, undefined, lang) : buildPlanQueries(roles, searchPacks, { tiers, plan, lang }));
  const queries = { A: { ro: planQ("A", "ro"), en: planQ("A", "en") }, B: { ro: planQ("B", "ro"), en: planQ("B", "en") } };
  const plans = { A: planA.length ? planNames(planA) : searchRoles(roles), B: planNames(planB) };
  const searched = plans.A;
  const minSalary = quiz.about.minSalary;
  // Plan B's fields are not "too far": a Data Analyst ad is near when Data Analyst is Plan B.
  const gate = fieldGate(quiz.domains, roles, [...plans.A, ...plans.B], searchPacks, esco);
  const money = { currency: currencyOf(minSalary), floorEur: minSalary.amount > 0 ? monthlyEur(minSalary) : 0, city: romanianCity(profile.place.city) };
  const scope = { ...DEFAULT_SCOPE, ...(quiz.goals.jobScope ?? {}), ro: true as const };
  // D5: where the CV's experiences were ("La Ripa, Vieste, Puglia" → IT), the main lane, the languages spoken.
  const workedIn = quiz.experiences.flatMap((e) => {
    const found = resolveLocation(e.organization);
    // "Salina, Sicily": the region or country named beside a city says which country the city is in.
    const wider = found.filter((pl) => pl.type === "region" || pl.type === "country");
    return (wider.length ? wider : found).map((pl) => pl.countryCode);
  });
  const mobility = mobilityAsk({ workedIn, mainField: results.lanes[0]?.domain ?? null, languages: quiz.about.languages, abroad: scope.abroad });
  const lanes = results.lanes.filter((l) => l.domain !== "altele").map((l) => ({ domain: l.domain, label: l.label }));
  return { data, packs, profile, gate, searched, plans, queries, money, topRole: top?.role ?? null, scope, lanes, mobility };
}

/** What a card needs to talk about money (D4): the salary ads, the person's currency, minimum and Romanian city. */
export interface Money {
  ads: SalaryAd[];
  currency: Currency;
  floorEur: number;
  city: string | null;
}

export function cardOf(row: JobRow, profile: ResolvedProfile, gate: Gate, foundWith: string | null = null, money: Money | null = null, now = new Date(), plan: Tier = "A"): Card {
  const parsed = row.parsed!;
  const group = parsed.occupation?.isco4.slice(0, 2) ?? null;
  const norm = normOf(parsed, row.raw);
  const key = !norm && money ? titleRole(row.title, PACKS) : null;
  const where = parsed.place.city ? romanianCity(parsed.place.city) : null;
  return {
    jobId: row.id,
    title: row.title,
    company: row.company,
    location: row.location,
    url: row.url,
    source: row.source,
    credit: row.source === "paste" ? null : (ATTRIBUTION.get(row.source) ?? row.source),
    postedAt: row.postedAt?.toISOString() ?? null,
    salary: row.raw.salaryText ?? (parsed.salary ? `${parsed.salary.min ?? ""}${parsed.salary.max ? `–${parsed.salary.max}` : ""} ${parsed.salary.currency}/${parsed.salary.period === "month" ? "lună" : parsed.salary.period === "year" ? "an" : "oră"}` : null),
    occupation: (parsed.occupation && loadEsco().occupations.get(parsed.occupation.escoId)?.ro) ?? parsed.occupation?.label ?? null,
    group,
    seniority: parsed.seniority,
    remote: row.remote || parsed.place.remote === "yes",
    tooFar: isTooFar({ source: row.source, packId: parsed.packId, group, isco4: parsed.occupation?.isco4 ?? null, title: row.title }, gate),
    stale: row.source !== "paste" && isStale(row.postedAt?.toISOString(), now),
    floor: money ? floorFit(norm?.norm, money.floorEur) : null,
    salaryEst: key && money ? estimateOf(benchmarkForKey(money.ads, key, where ?? money.city, PACKS, now, nearCity), money.currency, money.floorEur) : null,
    stated: parsed.reqs.filter((r) => r.kind !== "inferred").length,
    foundWith: row.source === "paste" ? null : foundWith,
    plan: row.source === "paste" ? "A" : plan,
    match: matchJob(profile, { id: String(row.id), parsed, text: row.raw.text }, PACKS, shownRo),
    relation: relationOf({ ...parsed, title: row.title, text: row.raw.text, company: row.company }, profile, PACKS),
    field: parsed.occupation ? fieldOfIsco(parsed.occupation.isco4, parsed.occupation.label) : null,
  };
}

/** Requirements in Romanian on the card (B4): ESCO's label, else the pack's. */
const shownRo = (r: { skillId: string; label: string }) => reqRo(r, PACKS, (id) => loadEsco().skills.get(id)?.ro);

const fill = (url: string, q: string, city: string) => url.replaceAll("{q}", encodeURIComponent(q)).replaceAll("{city}", encodeURIComponent(city));

/** The board without its jobs: roles, scope, links and the sources to ask. Fast: no source is called. */
export async function boardShell(userId: string, scopeIn?: JobScope, focus?: number): Promise<Board | null> {
  const p = await profileFor(userId);
  if (!p) return null;
  const scope = scopeIn ?? p.scope;
  const city = p.profile.place.city ?? null;
  const ats = atsAllowed(p.packs);
  const asked = askedSources(SOURCES, scope, process.env, ats);
  // Two Jooble ids (Romania, abroad) are one source to the person: one chip.
  const possible = askedSources(SOURCES, { ...scope, off: [] }, process.env, ats).filter((s, i, all) => all.findIndex((x) => x.name === s.name) === i);
  const boards = ats ? p.packs.flatMap((pk) => pk.sources.atsBoards ?? []).length : 0;
  const [left, ads] = await Promise.all([asked.some((s) => s.id.startsWith("jooble")) ? joobleLeft() : JOOBLE_DAILY_MAX, salaryAds()]);
  const lead = firstRole(p.searched, p.data.directions.find((d) => d.id === focus)?.role)[0] ?? null;
  const salary = lead ? (benchmarkLines(ads, [lead], city, p.money.currency).get(lead) ?? null) : null;
  const leadBench = lead ? benchmarkFrom(ads, lead, p.money.city, PACKS, new Date(), nearCity) : null;
  const note = floorNote(leadBench, p.money.floorEur, p.money.currency, p.packs.some((pk) => pk.id === "hospitality"));
  const seen = new Set<string>();
  const links = p.packs.flatMap((pk) => pk.searchLinks).filter((l) => (l.scope === "ro" || scope.abroad) && !seen.has(l.label) && !!seen.add(l.label));
  const linkLead = firstRole(p.plans.A, p.data.directions.find((d) => d.id === focus)?.role);
  const linkRoles = [...linkLead.map((role) => ({ role, plan: "A" as const })), ...p.plans.B.map((role) => ({ role, plan: "B" as const }))];
  return {
    scope,
    city,
    topRole: p.topRole,
    roles: firstRole(p.searched, p.data.directions.find((d) => d.id === focus)?.role),
    narrowed: narrowed(left),
    salary,
    floorNote: note,
    hidden: hiddenMarket(p, lead),
    searched: searchedSources(asked.map((s) => s.id), NAMES, boards),
    plans: p.plans,
    searchLinks: links.map((l) => ({
      label: l.label,
      scope: l.scope,
      links: (linkRoles.length ? linkRoles : [{ role: p.topRole ?? "", plan: "A" as const }]).map((r) => ({ ...r, url: fill(l.url, r.role ? siteTitle(r.role, PACKS, l.scope) : "", city ?? "") })),
    })),
    sources: asked.map((s) => ({ id: s.id, name: s.id === "ats" ? "Site-uri de firme" : s.id === "jooble-abroad" ? "Jooble străinătate" : s.name })),
    allSources: possible.map((s) => ({ id: s.id, name: s.id === "ats" ? "Site-uri de firme" : s.name, on: !scope.off?.includes(s.id) })),
    filtersLine: filtersLine(scope, possible),
    cards: [],
    filtered: [],
    lanes: p.lanes,
    mobility: scope.abroad ? null : p.mobility,
  };
}

/** Jooble calls left today under the app's own daily stop, Romania and abroad together. */
async function joobleLeft(now = new Date()): Promise<number> {
  const cache = dbCache();
  const day = usageDay(now);
  const [ro, abroad] = await Promise.all([cache.usage("jooble", day), cache.usage("jooble-abroad", day)]);
  return JOOBLE_DAILY_MAX - ro.count - abroad.count;
}

/**
 * One source for the board: the profile's queries (D1) sent to it, within
 * Jooble's budget (company boards once), scored. The feed is kept 6 h, one row
 * per query so each card still says which query found it; `fresh` ("Trage mai
 * multe") skips it, and each source's own cache still saves calls.
 */
export async function drawSource(userId: string, sourceId: string, scopeIn: JobScope | undefined, opts: { ip?: string; ua?: string; fresh?: boolean; plan?: Tier } = {}): Promise<SourceDraw | null> {
  const p = await profileFor(userId);
  const source = SOURCES.find((s) => s.id === sourceId);
  if (!p || !source) return null;
  const scope = scopeIn ?? p.scope;
  const city = p.profile.place.city ?? null;
  const db = await getDb();
  const ctx = { env: process.env, fetch };
  const countries = scope.abroad ? scope.countries.filter((c) => ctx.env[`JOOBLE_KEY_${c.toUpperCase()}`]).length : 0;
  const plan = opts.plan ?? "A";
  const budget = { joobleLeft: sourceId.startsWith("jooble") ? await joobleLeft() : JOOBLE_DAILY_MAX, abroadCountries: countries };
  const lang: QueryLang = source.scope === "ro" ? "ro" : "en";
  const queries: SearchQuery[] = plan === "B" ? planBQueries(sourceId, p.queries.A[lang], p.queries.B[lang], budget) : queriesFor(sourceId, p.queries.A[lang], budget);
  if (!queries.length) return { source: sourceId, cards: [], filtered: [], error: null };
  const feedKey = `feed:${feedHash(queries.map((q) => q.keywords), city, scope)}`;
  const keyOf = (q: string) => `${feedKey}|q:${q.toLowerCase()}`;
  /** Job id → the first query (in rank order) that found it. */
  let found: { keywords: string; jobIds: number[] }[] | null = null;
  let error: string | null = null;
  if (!opts.fresh) {
    const hits = await db
      .select()
      .from(schema.jobFetches)
      .where(and(eq(schema.jobFetches.source, sourceId), like(schema.jobFetches.queryKey, `${feedKey}|q:%`), gte(schema.jobFetches.at, new Date(Date.now() - FEED_TTL_MS))))
      .orderBy(desc(schema.jobFetches.at));
    const latest = hits[0]?.at.getTime();
    const rows = hits.filter((h) => h.at.getTime() === latest);
    if (queries.length && queries.every((q) => rows.some((r) => r.queryKey === keyOf(q.keywords)))) {
      found = queries.map((q) => ({ keywords: q.keywords, jobIds: rows.find((r) => r.queryKey === keyOf(q.keywords))!.jobIds }));
    }
  }
  if (!found) {
    const boards = atsAllowed(p.packs) ? p.packs.flatMap((pk) => pk.sources.atsBoards ?? []) : [];
    const base = { city: city ?? undefined, scope, atsBoards: [], userIp: opts.ip, userAgent: opts.ua } satisfies Omit<Query, "keywords">;
    const draw = (q: SearchQuery) => drawJobs({ ...base, keywords: q.keywords, atsBoards: sourceId === "ats" ? boards : [] }, { cache: dbCache(), ctx, sources: [source] });
    // Jooble times out when asked 6 things at once: its queries go one after another (~1.5 s each).
    const draws: Draw[] = [];
    if (sourceId.startsWith("jooble")) for (const q of queries) draws.push(await draw(q));
    else draws.push(...(await Promise.all(queries.map(draw))));
    error = draws.flatMap((d) => d.errors).map((e) => e.message)[0] ?? null;
    const rows = await jobsByKeys(draws.flatMap((d) => d.jobs));
    const idOf = new Map(rows.map((r) => [`${r.source}|${r.externalId}`, r.id]));
    found = queries.map((q, i) => ({ keywords: q.keywords, jobIds: [...new Set(draws[i].jobs.map((j) => idOf.get(`${j.source}|${j.externalId}`)).filter((id): id is number => id !== undefined))] }));
    const at = new Date();
    if (!error && found.length) await db.insert(schema.jobFetches).values(found.map((f) => ({ source: sourceId, queryKey: keyOf(f.keywords), jobIds: f.jobIds, at })));
  }
  const by = new Map<number, string>();
  for (const f of found) for (const id of f.jobIds) if (!by.has(id)) by.set(id, f.keywords);
  const all = by.size ? await db.select().from(schema.jobs).where(inArray(schema.jobs.id, [...by.keys()])) : [];
  // Two queries, or two ids of one source, bring the same ad once; rank order decides which query is named.
  const order = [...by.keys()];
  const rows = dedupeJobs(all.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map((r) => ({ ...r, location: r.location ?? "" })));
  const decided = new Set((await db.select({ jobId: schema.pipeline.jobId }).from(schema.pipeline).where(eq(schema.pipeline.userId, userId))).map((r) => r.jobId));
  const money: Money = { ...p.money, ads: await salaryAds() };
  const cards = rows
    // D2: an ad past its own end date, or found closed, is not shown.
    .filter((r) => r.parsed && !decided.has(r.id) && !r.closedAt && !isExpired(r.raw, new Date()))
    .map((r) => cardOf(r, p.profile, p.gate, sourceId === "ats" ? null : (by.get(r.id) ?? null), money, new Date(), plan))
    .sort((a, b) => b.match.score - a.match.score);
  return { source: sourceId, cards: cards.filter((c) => !c.match.hidden), filtered: cards.filter((c) => c.match.hidden), error };
}

export interface HiddenMarket {
  /** The role as the page names it: "Multe posturi de Head Chef nu se publică." */
  role: string;
  employers: Employer[];
  messages: Record<Lang, Message>;
}

type Profiled = NonNullable<Awaited<ReturnType<typeof profileFor>>>;

/** D6: the employers of the person's fields and a message built from their own facts (A4), years (A5) and start date. */
function hiddenMarket(p: Profiled, lead: string | null, now = new Date()): HiddenMarket | null {
  const employers = employersFor(p.packs.map((pk) => pk.id));
  if (!employers.length || !lead) return null;
  const r = resolveRole(lead, PACKS);
  const pack = r?.pack.id ?? p.packs[0].id;
  const exps = p.data.profile.quizAnswers.experiences.filter((e) => e.kind !== "curs");
  const inField = exps.filter((e) => packOf(e, PACKS) === pack);
  const facts = inField.flatMap((e) => e.facts ?? extractFacts([e.description, e.result].join("\n"), e.id));
  const years = yearsIn(exps, `field:${pack}`, PACKS, now);
  const input: OutreachInput = {
    pack,
    role: { ro: r?.role.titles.ro[0] ?? lead, en: r?.role.titles.en[0] ?? lead },
    years: { ro: yearsText(years, "ro"), en: yearsText(years, "en") },
    facts,
    availability: p.data.profile.quizAnswers.about.availability,
  };
  return { role: lead, employers, messages: { ro: outreachMessage(input, "ro"), en: outreachMessage(input, "en") } };
}

/**
 * "Salvează în Aplicări" (D6): the employer becomes a job of source "outreach"
 * (its site, the message as its text) and a card in "Salvat", counted by the
 * follow-ups like any saved job. Only employers of the person's own list.
 */
export async function saveOutreach(userId: string, employerName: string, message: string) {
  const p = await profileFor(userId);
  const e = p && employersFor(p.packs.map((pk) => pk.id)).find((x) => x.name === employerName);
  if (!p || !e) return null;
  const role = p.searched[0] ?? "rolul tău";
  const [row] = await upsertJobs([
    { source: "outreach", externalId: `employer:${e.name}`, url: e.url, title: `Candidatură spontană · ${role}`, company: e.name, location: e.city, text: message.slice(0, 4000) },
  ]);
  return decide(userId, row.id, { status: "saved" });
}

export type PasteOutcome = { state: "ok"; card: Card } | { state: "blocked"; reason: string } | { state: "empty" };

export async function pasteJob(userId: string, input: string): Promise<PasteOutcome> {
  const p = await profileFor(userId);
  const text = input.trim();
  if (!p || !text) return { state: "empty" };
  let job;
  if (/^https?:\/\/\S+$/i.test(text)) {
    const page = await fetchPage(text, { env: process.env, fetch });
    if (page.state === "blocked") return page;
    job = page.job;
  } else {
    if (text.length < 40) return { state: "empty" };
    job = fromText(text);
  }
  if (isExpired(job, new Date())) return { state: "blocked", reason: `Anunțul s-a închis pe ${fmtDate(job.validThrough!)}. Dacă știi că e încă deschis, lipește textul lui.` };
  const [row] = await upsertJobs([job]);
  return { state: "ok", card: cardOf(row, p.profile, p.gate, null, { ...p.money, ads: await salaryAds() }) };
}

/** Save (→ the pipeline, "saved") or skip (with an optional reason). Each move adds a dated line. */
export async function decide(userId: string, jobId: number, move: { status: PipelineStatus; reason?: SkipReason; score?: number; pull?: number }) {
  const db = await getDb();
  const at = new Date();
  const [had] = await db.select().from(schema.pipeline).where(and(eq(schema.pipeline.userId, userId), eq(schema.pipeline.jobId, jobId)));
  if (had) {
    if (had.status === move.status) {
      if (!move.reason || move.reason === had.skipReason) return had;
      const [row] = await db.update(schema.pipeline).set({ skipReason: move.reason, updatedAt: at }).where(eq(schema.pipeline.id, had.id)).returning();
      return row;
    }
    const next = moveEntry(had, move.status, at);
    const [row] = await db
      .update(schema.pipeline)
      .set({ status: next.status, skipReason: move.reason ?? had.skipReason, history: next.history, updatedAt: at })
      .where(eq(schema.pipeline.id, had.id))
      .returning();
    return row;
  }
  const [row] = await db
    .insert(schema.pipeline)
    .values({ userId, jobId, status: move.status, skipReason: move.reason ?? null, score: move.score ?? null, pull: move.pull ?? null, history: [{ status: move.status, at: at.toISOString() }], updatedAt: at })
    .returning();
  return row;
}

/** "Maybe you have it": the person says yes. The skill joins the latest profile, and the card is matched again. */
export async function confirmAdjacent(userId: string, jobId: number, label: string, from: string): Promise<Card | null> {
  const p = await profileFor(userId);
  const row = await jobById(jobId);
  if (!p || !row?.parsed) return null;
  const next = confirmSkill(p.profile, label, from, PACKS, loadEsco());
  if (next !== p.profile) {
    const added = next.skills.at(-1)!;
    const db = await getDb();
    await db.insert(schema.profileSkills).values({
      profileId: p.data.profile.id,
      name: added.name,
      category: "confirmat",
      level: added.level,
      inferred: false,
      calibration: null,
      marketDemand: "medie",
      evidenceNote: `Confirmat de tine: ai lucrat cu ${from}.`,
      experienceKeys: [],
    });
  }
  return cardOf(row, next, p.gate, null, { ...p.money, ads: await salaryAds() });
}

/** Saved jobs for the profile map: outlined squares next to the roles. */
export async function savedForMap(userId: string) {
  const db = await getDb();
  return db
    .select({ id: schema.jobs.id, title: schema.jobs.title, company: schema.jobs.company, score: schema.pipeline.score, pull: schema.pipeline.pull })
    .from(schema.pipeline)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.pipeline.jobId))
    .where(and(eq(schema.pipeline.userId, userId), inArray(schema.pipeline.status, ["saved", "tailored", "applied", "replied", "interview", "offer"])))
    .orderBy(desc(schema.pipeline.updatedAt))
    .limit(12);
}

/** The scope chips on /jobs: kept on the latest profile, the same field the quiz's goal step sets. */
export async function saveScope(userId: string, scope: JobScope) {
  const data = await getLatestProfile(userId);
  if (!data) return;
  const db = await getDb();
  const quiz = data.profile.quizAnswers;
  await db
    .update(schema.profiles)
    .set({ quizAnswers: { ...quiz, goals: { ...quiz.goals, jobScope: { ...scope, ro: true } } } })
    .where(eq(schema.profiles.id, data.profile.id));
}

