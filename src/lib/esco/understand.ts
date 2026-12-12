import { cleanTitle, GENERIC, SURE, type OccupationGuess, type UnderstandInput } from "./title";
/**
 * Role → ESCO occupation (round 5, E2). Server only (reads the ESCO index).
 * Every guess carries its confidence, two alternatives and `why`: the words
 * that decided it. Nothing is guessed silently: below 0.75 the person is asked.
 */
export { cleanTitle, SURE, UNSURE, type OccupationGuess, type UnderstandInput } from "./title";
import { hasRoleWord } from "@/lib/cv/rules/signals";
import { escoIndex, scoreContext, stems, titleHits, type Occupation } from "./index";

const isGeneric = (c: string) => c.split(" ").every((w) => GENERIC.has(w) || w.length < 3);

type Hit = ReturnType<typeof titleHits>[number];

/** The longest run of words of `c` that is an ESCO label (the whole title first). */
function labelHits(c: string): { hits: Hit[]; phrase: string } {
  const exact = titleHits(c);
  if (exact.length) return { hits: exact, phrase: c };
  const w = c.split(" ");
  for (let n = Math.min(5, w.length - 1); n >= 1; n--) {
    for (let i = 0; i + n <= w.length; i++) {
      const phrase = w.slice(i, i + n).join(" ");
      if (n === 1 && (GENERIC.has(phrase) || phrase.length < 4)) continue;
      const hit = titleHits(phrase);
      if (hit.length) return { hits: hit, phrase };
    }
  }
  return { hits: [], phrase: "" };
}

/** One clear owner of a label: the only occupation with it, the only one with it as a preferred label, or a top-3 label against later ranks elsewhere ("paralegal"). */
function clearOwner(hits: Hit[]): Occupation | null {
  if (!hits.length) return null;
  if (hits.length === 1) return hits[0].occ;
  const preferred = hits.filter((h) => h.preferred);
  if (preferred.length === 1) return preferred[0].occ;
  const [a, b] = [...hits].sort((x, y) => x.rank - y.rank);
  return a.rank <= 2 && b.rank >= 5 ? a.occ : null;
}

/**
 * Words that a kind of employer carries (§ E2.3): a law firm's legal form says
 * "lawyer", a hospital says "nurse, medical". The raw word is replaced, so
 * "Royal Infirmary" does not read as "infirmier".
 */
const ORG_TYPES: [RegExp, string][] = [
  [/(?<![\p{L}])(?:sca|scpa|spa?rl|llp|asocia[tț]ii|associates|cabinet(?:ul)? (?:de )?avocat\w*|law firm|barou\w*|law clinic|attorneys?)(?![\p{L}])/giu, " avocat lawyer law "],
  [/(?<![\p{L}])(?:spital\w*|hospital|infirmary|clinic[aă]?|clinical|nhs|medical center|centru medical|cabinet medical)(?![\p{L}])/giu, " hospital spital medical nursing "],
  [/(?<![\p{L}])(?:construct\w*|drumuri|roads|santier\w*|șantier\w*|proiectare|structuri)(?![\p{L}])/giu, " construction constructii civil engineering site "],
  [/(?<![\p{L}])(?:service auto|werkstatt|garage|autoservice|vulcanizare)(?![\p{L}])/giu, " vehicle mechanic automotive repair "],
  [/(?<![\p{L}])(?:motorsport|racing|karting)(?![\p{L}])/giu, " racing driver motor sport "],
  [/(?<![\p{L}])(?:data|analytics|software|telemetr\w*)(?![\p{L}])/giu, " data analyst software developer "],
];
const orgWords = (org: string) => ORG_TYPES.reduce((t, [re, words]) => t.replace(re, words), org);

const bagOf = (parts: [string, number][]) => {
  const bag = new Map<string, number>();
  for (const [text, w] of parts) for (const s of stems(text)) bag.set(s, (bag.get(s) ?? 0) + w);
  return bag;
};

/** The words of the CV that weighed most for an occupation: the context stems it shares, back as written. */
function whyOf(occ: Occupation, sources: { text: string; weight: number; quote?: string }[]): string[] {
  const ix = escoIndex();
  const mine = new Set(occ.labels.flatMap((l) => stems(l)));
  for (const id of occ.essential) for (const l of ix.esco.skills.get(id)?.labels ?? []) for (const s of stems(l)) mine.add(s);
  const scored = new Map<string, { word: string; score: number }>();
  for (const { text, weight, quote } of sources) {
    for (const raw of text.split(/[\s,;:.()/·—–-]+/)) {
      const word = raw.replace(/^[„"“]|[”"]$/g, "");
      const s = stems(word)[0];
      if (!s || !mine.has(s)) continue;
      const v = weight * (ix.idf.get(s) ?? 0);
      const prev = scored.get(s);
      // A word that a kind of employer stands for is quoted as the employer's name ("Asociații SCA"), never as the word it added.
      const shown = quote ? (quote.length > 40 ? quote.slice(0, 40).replace(/\s+\S*$/, "") + "…" : quote) : word;
      if (!prev || v > prev.score) scored.set(quote ?? s, { word: shown, score: v + (prev?.score ?? 0) });
    }
  }
  return [...scored.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.word);
}

/** A title of the CV (headline part) that is an exact ESCO label with one clear owner. */
interface KnownTitle {
  phrase: string;
  text: string;
  occ: Occupation;
}

function knownTitles(headline = ""): KnownTitle[] {
  const out: KnownTitle[] = [];
  for (const part of headline.split(/\s*[|·•,;]\s*|\s+[—–-]\s+/)) {
    const clean = cleanTitle(part);
    const c = clean.words[0];
    if (!c) continue;
    const owner = clearOwner(titleHits(clean.candidates[0]));
    if (owner) out.push({ phrase: c, text: part.trim(), occ: owner });
  }
  return out;
}

const toAlt = (o: Occupation) => ({ id: o.id, label: o.ro, field: o.field });

/**
 * One experience → its occupation. `others` are the person's other matched
 * occupations (context ×1); `remembered` is a correction for the same cleaned
 * title (confidence 0.9).
 */
export function guessOccupation(
  e: UnderstandInput["experiences"][number],
  ctx: { headline?: string; others?: Occupation[]; remembered?: Map<string, string>; titles?: KnownTitle[] } = {},
): OccupationGuess | null {
  if (!e.role.trim()) return null;
  const clean = cleanTitle(e.role);
  const base = { seniority: clean.seniority, trainee: clean.trainee, specialty: clean.specialty, cleaned: clean.cleaned, source: "auto" as const, confirmed: false };
  const ix = escoIndex();

  const rememberedId = ctx.remembered?.get(clean.cleaned);
  if (rememberedId && ix.byId.get(rememberedId)) {
    const o = ix.byId.get(rememberedId)!;
    return { id: o.id, label: o.ro, field: o.field, confidence: 0.9, alternatives: [], why: [`„${e.role}”`], ...base };
  }

  // 2. An exact label of the cleaned title (or of one of its "A / B" halves), with one clear owner.
  const stageOnly = !clean.candidates.length;
  const generic = stageOnly || clean.candidates.every(isGeneric);
  const hits = generic ? [] : clean.candidates.map(labelHits).filter((h) => h.hits.length);
  // Only a whole title or a several-word label can decide on its own: one word of a longer title ("driver" of "racing driver") is a hint.
  const owners = hits.filter((h) => h.phrase.includes(" ") || clean.candidates.includes(h.phrase)).map((h) => clearOwner(h.hits));
  const exactOne = owners.length && owners[0] && owners.every((o) => o?.id === owners[0]!.id) ? owners[0] : null;

  const description = [e.description ?? "", e.result ?? ""].join(" ");
  const title = clean.candidates.join(" ");
  // A stage or a generic title ("Stagiu clinic", "Associate") is read through the person's own work: the other roles weigh more.
  const orgType = ORG_TYPES.some(([re]) => new RegExp(re.source, "iu").test(e.organization));
  const sources = [
    { text: title, weight: stageOnly ? 0 : 3 },
    { text: orgWords(e.organization), weight: 2, quote: orgType ? e.organization : undefined },
    { text: description, weight: 1 },
    // A stage is read through what it was about; the headline says what the person became.
    { text: ctx.headline ?? "", weight: stageOnly ? 0 : 2 },
  ];
  const context = bagOf([
    ...sources.map((s) => [s.text, s.weight] as [string, number]),
    ...(ctx.others ?? []).map((o) => [o.labels.slice(0, 3).join(" "), 1] as [string, number]),
  ]);

  // "Inginer execuție" under a headline "Inginer construcții civile": a title that is only the head noun of a known title of the same CV takes that title's occupation.
  if (!exactOne && !generic) {
    const head = clean.words[0].split(" ")[0];
    const family = (ctx.titles ?? []).find((t) => t.phrase.split(" ")[0] === head && t.phrase !== clean.words[0]);
    // The head must be a job noun ("inginer", "mecanic"), not an adjective ("legal team" is no "legal assistant").
    if (family && head.length >= 4 && hasRoleWord(head)) {
      const alts = scoreContext(context, 4, (x) => x.id !== family.occ.id).slice(0, 2).map((x) => toAlt(x.occ));
      return { id: family.occ.id, label: family.occ.ro, field: family.occ.field, confidence: 0.8, alternatives: alts, why: [`„${e.role.trim()}”`, `„${family.text}”`], ...base };
    }
  }

  if (exactOne) {
    const o = exactOne;
    const alts = scoreContext(context, 4, (x) => x.id !== o.id).slice(0, 2).map((x) => toAlt(x.occ));
    return { id: o.id, label: o.ro, field: o.field, confidence: 0.95, alternatives: alts, why: [`„${e.role.trim()}”`], ...base };
  }

  // 3. Several label hits, a generic title or none: the whole context decides (among the hits when there are some).
  // A whole-title or several-word label limits the choice to its owners; one word of a longer title ("legal" of "legal team") is left to the context.
  const strong = hits.filter((h) => h.phrase.includes(" ") || clean.candidates.includes(h.phrase));
  const among = new Set(strong.flatMap((h) => h.hits.map((x) => x.occ.id)));
  const ranked = among.size ? scoreContext(context, 12, (o) => among.has(o.id)) : scoreContext(context, 40);
  let pool = ranked.length >= 2 || !among.size ? ranked : [...ranked, ...scoreContext(context, 4, (o) => !among.has(o.id))];
  // A stage with no job title is one of the person's own sure jobs, in training.
  // A stage with no job title leans on the person's own sure jobs (×1.3), but what the stage was about still counts ("Python" at a data firm).
  if (stageOnly && ctx.others?.length) {
    const own = new Set(ctx.others.map((o) => o.id));
    const count = new Map<string, number>();
    for (const o of ctx.others) count.set(o.id, (count.get(o.id) ?? 0) + 1);
    const mine = scoreContext(context, 40, (o) => own.has(o.id));
    const merged = [...mine.map((x) => ({ ...x, score: x.score * (1 + 0.3 * count.get(x.occ.id)!) })), ...pool.filter((x) => !own.has(x.occ.id))].sort((a, b) => b.score - a.score);
    // Nothing in the stage's own words: the person's most frequent sure job.
    const usual = [...new Set(ctx.others)].sort((a, b) => count.get(b.id)! - count.get(a.id)!).map((occ) => ({ occ, score: 0 }));
    pool = mine.length ? merged : [...usual, ...pool.filter((x) => !own.has(x.occ.id))];
  }
  if (!pool.length) return null;
  const [top, second] = pool;
  // Softmax margin between the top two, on the scores relative to the top one: a lead of a third is sure (0.8), a tie is 0.5.
  const rel = second ? (top.score - second.score) / (top.score || 1) : 1;
  const p = 1 / (1 + Math.exp(-rel * 8));
  // The top three in one ISCO unit group (three kinds of nurse): the job is clear, only the specialisation is not.
  const sameUnit = pool.length >= 2 && pool.slice(0, 3).every((x) => x.occ.isco4 === top.occ.isco4);
  const confidence = Math.round(Math.min(0.94, Math.max(among.size ? Math.max(p, 0.6) : p, sameUnit ? 0.8 : 0)) * 100) / 100;
  const why = whyOf(top.occ, sources);
  return {
    id: top.occ.id,
    label: top.occ.ro,
    field: top.occ.field,
    confidence,
    alternatives: pool.slice(1, 3).map((x) => toAlt(x.occ)),
    why: why.length ? why.map((w) => `„${w}”`) : [`„${e.role.trim()}”`],
    ...base,
  };
}

/**
 * Every experience of a CV: courses are skipped (their title is a degree), the
 * sure ones first so their occupations give context to the generic ones.
 */
export function understand(input: UnderstandInput): Record<string, OccupationGuess> {
  const out: Record<string, OccupationGuess> = {};
  const remembered = new Map<string, string>();
  for (const e of input.experiences) if (e.occupation?.source === "user") remembered.set(e.occupation.cleaned, e.occupation.id);
  const work = input.experiences.filter((e) => e.kind !== "curs");
  const ix = escoIndex();
  // A person's own answer stays as it is.
  for (const e of work) if (e.occupation?.source === "user") out[e.id] = e.occupation;
  const titles = knownTitles(input.headline);
  const first = work.filter((e) => !out[e.id]).map((e) => ({ e, g: guessOccupation(e, { headline: input.headline, remembered, titles }) }));
  const sure = first.filter((x) => x.g && x.g.confidence >= SURE && !x.g.trainee).map((x) => ix.byId.get(x.g!.id)!);
  // The person's own exact titles join the headline's: "Mecanic și vulcanizare" is read like their "Mecanic auto".
  const own: KnownTitle[] = first.flatMap(({ e, g }) =>
    g && g.confidence >= 0.95 && !g.trainee ? cleanTitle(e.role).words.map((phrase) => ({ phrase, text: e.role.trim(), occ: ix.byId.get(g.id)! })) : [],
  );
  for (const { e, g } of first) {
    if (!g) continue;
    // A stage or an unsure guess is read again through the person's sure roles.
    const again = g.confidence < 0.95 || g.trainee;
    const second = again ? guessOccupation(e, { headline: input.headline, others: sure, remembered, titles: [...titles, ...own] }) : null;
    // A stage takes the second reading (it leans on the person's jobs); another role keeps the surer of the two.
    // A different answer must be clearly surer (+0.1): a near tie keeps the reading of the role's own words.
    out[e.id] = second && (g.trainee || (second.id === g.id ? second.confidence >= g.confidence : second.confidence >= g.confidence + 0.1)) ? second : g;
  }
  return out;
}
