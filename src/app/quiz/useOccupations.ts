"use client";

import { useEffect, useRef } from "react";
import { understandCv } from "@/app/actions";
import { cleanTitle } from "@/lib/esco/title";
import type { Draft, DraftExperience } from "./draft";
import { markProposals, withOccupation } from "./occupation";

/** A role that has no guess yet, or whose title changed since its guess. */
export function needsGuess(e: DraftExperience): boolean {
  if (e.kind === "curs" || !e.role.trim()) return false;
  return !e.occupation || e.occupation.cleaned !== cleanTitle(e.role).cleaned;
}

/**
 * Keeps every role's ESCO occupation current (round 5, E2): after a CV is read
 * and when a role is added or retitled, 600 ms after the last change, the
 * server guesses again. The person's own answers are sent along and stay.
 */
export function useOccupations(draft: Draft, onChange: (next: Draft) => void) {
  const latest = useRef(draft);
  const change = useRef(onChange);
  useEffect(() => {
    latest.current = draft;
    change.current = onChange;
  });
  // New or retitled roles, or a CV whose skills were never read (a draft from before round 5).
  const stale = [
    ...draft.experiences.filter(needsGuess).map((e) => `${e.id}:${e.role}`),
    ...(draft.escoSkills === undefined && draft.experiences.some((e) => e.role.trim()) ? ["skills"] : []),
  ].join("|");
  useEffect(() => {
    if (!stale) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const d = latest.current;
      const input = {
        headline: d.cv.headline,
        experiences: d.experiences.map((e) => ({
          id: e.id,
          kind: e.kind,
          role: e.role,
          organization: e.organization,
          description: e.description.slice(0, 4000),
          result: e.result.slice(0, 600),
          startYear: e.startYear,
          endYear: e.endYear,
          ongoing: e.ongoing,
          // A guess for an older title is dropped; the person's answers are kept (they teach the same title).
          occupation: e.occupation && (e.occupation.source === "user" || !needsGuess(e)) ? e.occupation : null,
        })),
        declared: d.cv.declared?.map(({ name, quote }) => ({ name: name.slice(0, 160), quote: quote.slice(0, 200) })),
      };
      try {
        const { occupations: guesses, skills } = await understandCv(input);
        if (cancelled) return;
        const now = latest.current;
        const roleOf = new Map(input.experiences.map((e) => [e.id, e.role]));
        change.current(markProposals({
          ...now,
          escoSkills: skills,
          // Only roles still titled as when they were sent take the answer.
          experiences: now.experiences.map((e) => (guesses[e.id] && roleOf.get(e.id) === e.role && needsGuess(e) ? withOccupation(e, guesses[e.id]) : e)),
        }));
      } catch (error) {
        console.error("understandCv failed", error);
      }
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [stale]);
}
