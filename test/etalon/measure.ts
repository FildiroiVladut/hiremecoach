import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKS } from "@/data/packs";
import { packsWithEsco } from "@/lib/esco/pack";
import { loadEsco } from "@/lib/jobs/esco";
import { parseJob } from "@/lib/jobs/parse";
import { matchJob, resolveProfile } from "@/lib/jobs/jobMatch";
import { jobProfileOf } from "@/lib/jobs/profileFor";
import { fieldGate, isTooFar, splitDeck } from "@/lib/jobs/feed";
import { planNames, planRoles } from "@/lib/jobs/plans";
import { searchRoles } from "@/lib/jobs/feed";
import { tiersFor } from "@/lib/jobs/tiers";
import { isStale } from "@/lib/jobs/freshness";
import { relationOf } from "@/lib/jobs/rung";
import { fieldOfIsco } from "@/data/esco/fields";
import type { DomainId } from "@/lib/quiz/domains";
import { analyse, draftOf } from "../cv/pipeline";

/**
 * SPEC D2 / D11: how the job list does on the etalon. Each CV goes through the
 * quiz's own path (CV → answers → demo analysis → profile), each of its real
 * ads through the board's own path (parseJob → matchJob → field gate → deck),
 * and the deck's order is held against the person's verdicts.
 */

export const NOW = new Date("2026-12-12T12:00:00Z");
const ROOT = join(process.cwd(), "test/etalon");
/** The Board's own threshold for "low" (src/app/jobs/Board.tsx). */
const LOW = 15;

type Verdict = "aș aplica" | "poate" | "nu";

/** What a person would pick on the dial for each etalon CV. */
// Juridic is a Dial field (data/esco/fields) outside the older DomainId list that test/cv/pipeline types.
const SETUP: Record<string, { file: string; domains: string[] }> = {
  vladut: { file: "private/CV_Fildiroi_Vladut_1.pdf", domains: ["hospitality", "software"] },
  avocat: { file: "avocat-ilinca.pdf", domains: ["legal"] },
  mecanic: { file: "cv-test-mecanic-sorin-tanase.pdf", domains: ["engineering"] },
  hr: { file: "cv-test-hr-corina-vasilescu-moraru.pdf", domains: ["people"] },
};

interface Ad { n: number; source: string; title: string; company: string; location: string; postedAt: string | null; salary: string | null; text: string }

export interface CvResult {
  id: string;
  shown: number;
  top10: { n: number; title: string; score: number; verdict: Verdict; sentence: string }[];
  /** The main lane (D8) and the first 10 of its tab. */
  lane: string | null;
  laneTop: { n: number; title: string; score: number; verdict: Verdict; sentence: string }[];
  goodInTop10: number;
  maybeInTop10: number;
  good: number;
  /** "Aș aplica" ads the deck did not show up front: hidden, too far, low or under 50. */
  goodMissed: { n: number; title: string; why: string }[];
}

export async function measure(): Promise<CvResult[]> {
  const ads = JSON.parse(readFileSync(join(ROOT, "ads-2026-12-12.json"), "utf8")) as { cvs: { id: string; ads: Ad[] }[] };
  const labels = JSON.parse(readFileSync(join(ROOT, "labels-2026-12-12.json"), "utf8")) as { cvs: Record<string, Record<string, Verdict>> };
  const esco = loadEsco();
  const out: CvResult[] = [];
  for (const cv of ads.cvs) {
    const setup = SETUP[cv.id];
    if (!setup || !existsSync(join(process.cwd(), "test/fixtures/cv", setup.file))) continue;
    const { quiz, profile: built, results } = analyse(await draftOf([setup.file], setup.domains as DomainId[]));
    // As lib/jobs/board.ts profileFor builds it.
    const searchPacks = packsWithEsco(PACKS, quiz.domains, quiz.experiences.flatMap((e) => (e.occupation ? [e.occupation.id] : [])));
    const roles = results.roles;
    const directions = roles.map((r) => ({ role: r.role, interest: r.pull, estimatedInterest: r.pull }));
    const profile = resolveProfile(jobProfileOf({ quiz, skills: built.skills, directions }, searchPacks, esco, NOW), searchPacks, esco);
    const tiers = tiersFor(quiz.goals.targetRoles, roles, searchPacks);
    const planA = planRoles(roles, tiers, "A", searchPacks);
    const planB = planRoles(roles, tiers, "B", searchPacks);
    const plans = { A: planA.length ? planNames(planA) : searchRoles(roles), B: planNames(planB) };
    const gate = fieldGate(quiz.domains, roles, [...plans.A, ...plans.B], searchPacks, esco);
    // As cardOf and drawSource build and sort the cards.
    const cards = cv.ads.map((a) => {
      const parsed = parseJob({ title: a.title, text: a.text, location: a.location, ...(a.salary ? { salaryText: a.salary } : {}) }, PACKS, esco);
      const group = parsed.occupation?.isco4.slice(0, 2) ?? null;
      const match = matchJob(profile, { id: String(a.n), parsed, text: a.text }, PACKS);
      return {
        ad: a,
        source: a.source,
        tooFar: isTooFar({ source: a.source, packId: parsed.packId, group, isco4: parsed.occupation?.isco4 ?? null, title: a.title }, gate),
        stale: isStale(a.postedAt, NOW),
        floor: null,
        stated: parsed.reqs.filter((r) => r.kind !== "inferred").length,
        match,
        relation: relationOf({ ...parsed, title: a.title, text: a.text, company: a.company }, profile, PACKS),
        field: parsed.occupation ? fieldOfIsco(parsed.occupation.isco4, parsed.occupation.label) : null,
        verdict: labels.cvs[cv.id][String(a.n)],
      };
    });
    const visible = cards.filter((c) => !c.match.hidden).sort((a, b) => b.match.score - a.match.score);
    const { main, far, low } = splitDeck(visible, LOW);
    const top = main.slice(0, 10);
    // D8: the main lane's tab, as the Board shows it first.
    const lane = results.lanes[0]?.domain ?? null;
    const tab = main.filter((c) => c.field === lane).slice(0, 10);
    const whyOut = (c: (typeof cards)[number]) =>
      c.match.hidden ? `ascuns: ${c.match.hidden}` : far.includes(c) ? (c.tooFar ? "prea departe (alt domeniu)" : c.stale ? "vechi" : c.relation.almost ? "aproape potrivite" : `scor ${c.match.score} < 50`) : low.includes(c) ? "low" : "sub primele 10";
    out.push({
      id: cv.id,
      shown: main.length,
      top10: top.map((c) => ({ n: c.ad.n, title: c.ad.title, score: c.match.score, verdict: c.verdict, sentence: c.relation.sentence })),
      lane,
      laneTop: tab.map((c) => ({ n: c.ad.n, title: c.ad.title, score: c.match.score, verdict: c.verdict, sentence: c.relation.sentence })),
      goodInTop10: top.filter((c) => c.verdict === "aș aplica").length,
      maybeInTop10: top.filter((c) => c.verdict === "poate").length,
      good: cards.filter((c) => c.verdict === "aș aplica").length,
      goodMissed: cards.filter((c) => c.verdict === "aș aplica" && !top.includes(c)).map((c) => ({ n: c.ad.n, title: c.ad.title, why: whyOut(c) })),
    });
  }
  return out;
}
