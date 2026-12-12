import { fold } from "@/lib/cv/rules/text";
import { fieldOfIsco } from "@/data/esco/fields";
import { packForIsco, type Pack } from "./pack";
import type { ParsedJob } from "./parse";
import type { ProfileExperience, ResolvedProfile } from "./jobMatch";

/**
 * SPEC Phase 2 (D3, D7): where a job stands against the person's own path,
 * the way a person from the trade would say it. Pure, no AI.
 *
 * - The trade is the job's field: its pack, or its ISCO 2-digit group, or a
 *   higher rung of the same line (a head chef's trade holds cooks' posts).
 * - A rung is ISCO's skill level (elementary 1 · clerical to operators 2 ·
 *   technicians and chefs 3 · professionals and managers 4), plus half a rung
 *   for a lead. "Junior" in an ad asks for less experience; it is no lower rung.
 * - The context is the kind of place, read from the title and the firm: an ad
 *   for a delivery or fast-food kitchen is another world from a CV built in
 *   fine dining. A requirement ("restaurant, hotel sau cantină") is no place.
 */

export type Rung = "up" | "same" | "down" | "far-down";

export interface Relation {
  /** Null: the person has no experience in the job's trade. */
  rung: Rung | null;
  /** The ad's kind of place differs from the CV's ("delivery" against fine dining). */
  offContext: string | null;
  /** The card's verdict, in one sentence (D7). */
  sentence: string;
  /** Where the card goes: up front, or with the "almost" ones (D3). */
  almost: boolean;
}

/** "In the last five years": experience older than this no longer sets the person's level (lib/jobs/jobMatch FADE_YEARS). */
const RECENT_YEARS = 5;
const rankOf = (isco4: string) => ({ "1": 4, "2": 4, "3": 3, "9": 1 } as Record<string, number>)[isco4[0]] ?? 2;
const LEAD = /\b(?:head|executive|lead|sef|director|chief)\b/;

const FINE = /\b(?:michelin|jre|gambero rosso|gault|50 best|fine dining|tasting menu|meniu degustare|5 stele|luxury|lux|exclusive|exclusivist)\b/;
const VOLUME: [RegExp, string][] = [
  [/\b(?:delivery|livrare)\b/, "restaurant de delivery"],
  [/\b(?:fast[ -]?food|shaorma|kebab)\b/, "fast food"],
  [/\b(?:cantina|cantine|autoservire|self[ -]?service)\b/, "cantină"],
];

/** Months as "1 an", "4 ani", "8 luni". */
const span = (months: number) => {
  const y = Math.round(months / 12);
  return months < 12 ? `${Math.max(1, Math.round(months))} luni` : y === 1 ? "1 an" : `${y} ani`;
};

/** "Barko și Sunday Morning": the places of the experiences named, at most two. */
const places = (exps: readonly ProfileExperience[]) => {
  const orgs = [...new Set(exps.map((e) => e.org).filter(Boolean))].slice(0, 2);
  return orgs.length ? ` la ${orgs.join(" și ")}` : "";
};

export function relationOf(job: ParsedJob & { title: string; text?: string; company?: string }, p: ResolvedProfile, packs: readonly Pack[]): Relation {
  const isco = job.occupation?.isco4;
  const field = isco ? (job.packId !== "generic" ? job.packId : packForIsco(isco, packs).id) : null;
  const dial = isco ? fieldOfIsco(isco, job.occupation?.label) : null;
  const trade = isco
    ? p.experiences.filter(
        (e) => e.isco4 && (e.isco4.slice(0, 2) === isco.slice(0, 2) || (field !== "generic" && packForIsco(e.isco4, packs).id === field) || fieldOfIsco(e.isco4) === dial),
      )
    : [];

  // ---- context: the title and the firm ----
  const ad = fold(`${job.title} ${job.company ?? ""}`);
  const volume = VOLUME.find(([re]) => re.test(ad))?.[1] ?? null;
  const offContext = volume && FINE.test(fold(p.cvText ?? "")) ? volume : null;

  if (!isco || !trade.length) {
    return { rung: null, offContext, sentence: isco ? "Domeniu nou pentru tine: CV-ul nu are încă o experiență aici." : "", almost: false };
  }

  // ---- rung ----
  const lead = (e: ProfileExperience) => e.months >= 12 && LEAD.test(fold(e.title));
  const theirs = (e: ProfileExperience) => rankOf(e.isco4!) + (lead(e) ? 0.5 : 0);
  const top = Math.max(...trade.filter((e) => e.months >= 12).map(theirs), ...trade.map((e) => rankOf(e.isco4!)));
  const peers = trade.filter((e) => theirs(e) >= top - 0.25);
  // The most recent of those, then the longest: what the person is now.
  const best = peers.reduce((a, e) => ((e.yearsSince ?? 0) < (a.yearsSince ?? 0) || ((e.yearsSince ?? 0) === (a.yearsSince ?? 0) && e.months > a.months) ? e : a), peers[0]);
  const jobRank = rankOf(isco) + (job.seniority === "lead" ? 0.5 : 0);
  const diff = jobRank - top;
  let rung: Rung = diff >= 0.5 ? "up" : diff > -1 ? "same" : diff >= -1.5 ? "down" : "far-down";
  // The very job, done for two years or more in the last five, is the person's level whatever came after:
  // a mechanic turned diagnostics technician is still at home in a mechanic's post.
  const exact = trade.filter((e) => e.isco4 === isco && (e.yearsSince ?? 0) <= RECENT_YEARS);
  let shown = best;
  if (rung === "down" && exact.reduce((a, e) => a + e.months, 0) >= 24) {
    rung = "same";
    shown = exact.reduce((a, e) => (e.months > a.months ? e : a), exact[0]);
  }

  const same = (rung === "same" && shown !== best ? exact : peers).filter((e) => fold(e.title) === fold(shown.title));
  const months = same.reduce((a, e) => a + e.months, 0);
  const been = `${shown.title} ${span(months)}${places(same)}`;
  const sentence = {
    up: `Un pas mai sus. Ai fost ${been}.`,
    same: `La nivelul tău. Ai fost ${been}.`,
    down: `Un pas sub nivelul tău: ai fost ${best.title}.`,
    "far-down": `Mult sub nivelul tău: ai fost ${best.title}.`,
  }[rung];
  return {
    rung,
    offContext,
    sentence: offContext ? `${sentence} Alt context: ${offContext}, față de fine dining-ul din CV.` : sentence,
    almost: rung === "far-down" || !!offContext,
  };
}
