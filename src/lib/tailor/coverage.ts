import type { CvDraft } from "./cv";

/**
 * What the ad asks, against the page (B9). A requirement is covered as soon as
 * the page has evidence for it, proposed or confirmed, so the counter agrees
 * with the match score; "confirmed" counts what the person has said yes to
 * (or what the skills list already names).
 */
export type CoverState = "done" | "proposed" | "skills" | "open";
export interface Cover {
  reqId: string;
  label: string;
  coveredBy: string | null;
  state: CoverState;
  expId: string | null;
}

export function coverageOf(cv: Pick<CvDraft, "coverage" | "experiences">): Cover[] {
  const bullets = cv.experiences.flatMap((e) => (e.mode === "full" ? e.bullets : e.mode === "line" && e.lineBullet ? [e.lineBullet] : []).map((b) => ({ e, b })));
  return cv.coverage.map((c) => {
    const hit = bullets.find((x) => x.b.reqIds.includes(c.reqId) && x.b.state === "confirmed") ?? bullets.find((x) => x.b.reqIds.includes(c.reqId));
    const state: CoverState = hit ? (hit.b.state === "confirmed" ? "done" : "proposed") : c.coveredBy === "skills" ? "skills" : "open";
    return { ...c, state, expId: hit?.e.expId ?? null };
  });
}

export interface CoverCount {
  total: number;
  covered: number;
  confirmed: number;
  /** "6 din 6 acoperite · 1 confirmat" */
  line: string;
}

export function coverCount(cover: readonly Cover[]): CoverCount {
  const total = cover.length;
  const covered = cover.filter((c) => c.state !== "open").length;
  const confirmed = cover.filter((c) => c.state === "done" || c.state === "skills").length;
  const line = `${covered} din ${total} acoperite${covered ? ` · ${confirmed} ${confirmed === 1 ? "confirmat" : "confirmate"}` : ""}`;
  return { total, covered, confirmed, line };
}

/**
 * "Potrivire 72 → 91", live (r4 F3/F4). The match score was computed on the
 * suggestion; every requirement the page covers on top of it closes part of
 * the gap to 100, every one it loses takes back its share. Unchanged
 * coverage gives the score back as it was.
 */
export function liveScore(base: number, before: Pick<CoverCount, "total" | "covered">, now: Pick<CoverCount, "covered">): number {
  if (!before.total) return base;
  const delta = now.covered - before.covered;
  if (delta > 0) {
    const open = before.total - before.covered;
    return Math.min(100, Math.round(base + ((100 - base) * delta) / Math.max(open, 1)));
  }
  if (delta < 0) return Math.max(0, Math.round(base + (base * delta) / Math.max(before.covered, 1)));
  return base;
}
