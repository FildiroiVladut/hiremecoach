import { fold } from "./queries";

/**
 * How much an ad's title is one of the roles the person searches for (0–100).
 * The job board searched for "IT Project Manager"; a "Lead Embedded Software Engineer"
 * that came back because it shares tech words is not that role. The head noun
 * (manager, analyst, developer…) must match (40), the words around it give the rest (60).
 */
const NOISE = new Set(["it", "ict", "tic", "sef", "chief", "senior", "junior", "mid", "lead", "principal", "staff", "head", "sr", "jr", "i", "ii", "iii", "with", "and", "or", "for", "the", "of", "in", "de", "si", "și", "la", "pe", "cu", "domeniul", "m", "f", "d", "h", "x", "remote", "hybrid"]);
/** Romanian ↔ English head nouns, so "Manager de proiect" and "Project Manager" share theirs. */
const SAME: Record<string, string> = {
  dezvoltator: "developer", programator: "developer", analist: "analyst", inginer: "engineer", specialist: "specialist", consultant: "consultant",
  administrator: "administrator", tehnician: "technician", coordonator: "coordinator", proiect: "project", proiecte: "project", projects: "project",
  afaceri: "business", vanzari: "sales", vânzări: "sales", tic: "it", ict: "it", sisteme: "system", sistem: "system", systems: "system",
  integrare: "integration", implementare: "implementation", clienti: "customer", clienților: "customer", client: "customer",
};
const words = (s: string) =>
  fold(s.replace(/\([^)]*\)/g, " "))
    .split(" ")
    .map((w) => SAME[w] ?? w)
    .filter((w) => w && !NOISE.has(w));

/** Romanian titles put the head first ("Manager de proiect"), English ones last ("Project Manager"). */
const HEADS = new Set(["manager", "analyst", "developer", "engineer", "administrator", "consultant", "specialist", "technician", "coordinator", "architect", "designer", "officer", "owner", "director", "assistant", "asistent", "agent", "representative", "scientist", "tester", "lawyer", "avocat", "nurse", "chef", "mecanic", "mechanic", "accountant", "contabil", "recruiter", "driver", "instructor", "bucatar", "ospatar", "barman", "receptioner", "camerista", "vanzator", "sofer", "operator", "muncitor", "electrician", "sudor", "asistenta", "medic", "profesor", "educator", "consilier", "jurist", "paralegal", "procuror", "notar", "counsel", "advisor", "adviser", "secretary", "clerk"]);
const headOf = (w: string[]) => w.find((x) => HEADS.has(x) && w.indexOf(x) === 0) ?? [...w].reverse().find((x) => HEADS.has(x)) ?? w[w.length - 1] ?? "";

export function titleFit(adTitle: string, targets: readonly string[]): number {
  const ad = words(adTitle);
  if (!ad.length) return 0;
  const adSet = new Set(ad);
  const adHead = headOf(ad);
  let best = 0;
  for (const t of targets) {
    const tw = words(t);
    if (!tw.length) continue;
    const head = headOf(tw);
    const rest = tw.filter((x) => x !== head);
    const headHit = head === adHead || (adSet.has(head) && (HEADS.has(head) || head === tw[tw.length - 1]));
    const share = rest.length ? rest.filter((x) => adSet.has(x)).length / rest.length : headHit ? 1 : 0;
    // Only the role noun in common ("Sales Engineer" ↔ "Embedded Software Engineer") is a weak 40: it can't hold an ad up.
    if (headHit) best = Math.max(best, Math.round(40 + 60 * share));
  }
  return best;
}

/**
 * The card's score: the role the ad is for first, then how well the person covers it.
 * A matching title lifts a thin ad (no requirements named); an unrelated one can't top the list on shared tech words.
 */
export const rankedScore = (match: number, title: number) => Math.round(0.55 * title + 0.45 * match);

/**
 * The score a card shows: an ad for one of the searched roles (title ≥ 75) is lifted to the ranked score;
 * a close one (60–75) keeps its own; one that shares only the role noun, or nothing, drops to it.
 * Without targets (nothing searched) the match stands.
 */
export function shownScore(match: number, adTitle: string, targets: readonly string[], opts: { experienced?: boolean } = {}): { score: number; title: number } {
  if (!targets.length) return { score: match, title: 0 };
  const title = titleFit(adTitle, targets);
  const ranked = rankedScore(match, title);
  const score = title >= 75 ? Math.max(match, ranked) : title >= 60 ? match : Math.min(match, ranked);
  // A student job or an internship is no step for someone with years of work: it waits in the drawer.
  return { score: opts.experienced && STUDENT.test(adTitle) ? Math.min(score, 40) : score, title };
}

const STUDENT = /\b(working student|student|intern|internship|trainee|stagiar|stagiu|practic[aă]|werkstudent|praktikant|graduate program(?:me)?|apprentice|ucenic)\b/i;

/** The person's own titles as targets, each half of a two-role line on its own: "Analyst & System Administrator" → both. */
export const titleHalves = (titles: readonly string[]) =>
  [...new Set(titles.flatMap((t) => [t, ...t.split(/\s*(?:&|\/|\+|,|\band\b|\bși\b)\s*/i)]).map((t) => t.trim()).filter((t) => t.length >= 3))]
    // "Associate", "Legal team": a title that says only rank or team matches any ad ("People Associate").
    .filter((t) => words(t).some((w) => !GENERIC_OWN.has(w)));

const GENERIC_OWN = new Set(["associate", "team", "legal", "partner", "member", "staff", "employee", "angajat", "volunteer", "voluntar", "intern", "stagiar", "trainee", "assistant", "disputes", "investigations"]);
