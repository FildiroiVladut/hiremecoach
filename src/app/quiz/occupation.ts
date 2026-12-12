import { fieldById } from "@/data/esco/fields";
import { SURE, UNSURE, type OccupationGuess } from "@/lib/esco/title";
import type { Draft, DraftExperience } from "./draft";

/**
 * The role tile's "Am înțeles așa. Corect?" (round 5, E3): pure helpers the
 * proposal card and the question queue share.
 */

/** At most this many proposals become questions; the rest stay as "nesigur" lines in the tile. */
export const MAX_PROPOSALS = 5;

export type OccupationState = "none" | "recognised" | "proposal" | "unsure";

export function occupationState(o: OccupationGuess | undefined): OccupationState {
  if (!o) return "none";
  if (o.confirmed || o.confidence >= SURE) return "recognised";
  return o.confidence >= UNSURE ? "proposal" : "unsure";
}

/** "ESCO · AVOCAT · JURIDIC · STAGIAR" */
export function recognisedLine(o: OccupationGuess): string {
  return ["ESCO", o.label, fieldById(o.field)?.short ?? o.field, ...(o.trainee ? ["Stagiar"] : [])].join(" · ").toUpperCase();
}

/** DA: the guess stands, now as the person's answer. */
export const confirmOccupation = (o: OccupationGuess): OccupationGuess => ({ ...o, source: "user", confirmed: true, ask: false });

/** ALTUL: one of the alternatives or a search hit becomes the person's answer; the old guess becomes an alternative. */
export function pickOccupation(o: OccupationGuess, pick: { id: string; label: string; field: OccupationGuess["field"] }): OccupationGuess {
  const alternatives = [{ id: o.id, label: o.label, field: o.field }, ...o.alternatives].filter((a) => a.id !== pick.id).slice(0, 2);
  return { ...o, id: pick.id, label: pick.label, field: pick.field, confidence: 1, alternatives, why: [], source: "user", confirmed: true, ask: false };
}

const months = (e: DraftExperience, now: Date) => {
  const start = Number(e.startYear) * 12 + (e.startMonth ?? 1);
  const end = e.ongoing || !e.endYear ? now.getFullYear() * 12 + now.getMonth() + 1 : Number(e.endYear) * 12 + (e.endMonth ?? 12);
  return Number(e.startYear) ? Math.max(1, end - start) : 0;
};

/**
 * The roles whose proposal is asked in the question queue: the unconfirmed
 * proposals with the most impact first (longest, then most recent), at most 5.
 */
export function proposalIds(d: Pick<Draft, "experiences">, now = new Date()): Set<string> {
  const open = d.experiences.filter((e) => e.occupation && occupationState(e.occupation) !== "recognised" && e.occupation.source !== "user");
  open.sort((a, b) => months(b, now) - months(a, now) || (Number(b.startYear) || 0) - (Number(a.startYear) || 0));
  return new Set(open.slice(0, MAX_PROPOSALS).map((e) => e.id));
}

/** Marks which proposals ask (and clears the flag elsewhere), after new guesses arrive. */
export function markProposals(d: Draft, now = new Date()): Draft {
  const ask = proposalIds(d, now);
  return {
    ...d,
    experiences: d.experiences.map((e) => (e.occupation && !!e.occupation.ask !== ask.has(e.id) ? { ...e, occupation: { ...e.occupation, ask: ask.has(e.id) } } : e)),
  };
}

/** The guess, and the lane it puts the block on (E5), unless the person moved the block themselves. */
export const withOccupation = (e: DraftExperience, occupation: OccupationGuess): DraftExperience => ({
  ...e,
  occupation,
  ...(e.laneLocked || e.kind === "curs" ? {} : { lane: occupation.field }),
});
