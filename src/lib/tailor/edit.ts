import type { Bullet, CvDraft, CvExperience, ExpMode, PoolItem } from "./cv";

/**
 * Hand edits on a CV draft, pure: each takes a draft and returns a new one,
 * so the editor can keep an undo stack and reset a section to the suggestion.
 */

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const move = <T>(list: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || from >= list.length) return list;
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, x);
  return out;
};
const mapExp = (cv: CvDraft, expId: string, f: (e: CvExperience) => CvExperience): CvDraft => ({ ...cv, experiences: cv.experiences.map((e) => (e.expId === expId ? f(e) : e)) });

/** Reorder experiences: `from` and `to` index the whole list. */
export const moveExperience = (cv: CvDraft, from: number, to: number): CvDraft => {
  const experiences = move(cv.experiences, from, to);
  return experiences === cv.experiences ? cv : { ...cv, experiences };
};

export const moveBullet = (cv: CvDraft, expId: string, from: number, to: number): CvDraft => mapExp(cv, expId, (e) => ({ ...e, bullets: move(e.bullets, from, to) }));

/**
 * "⇄ Mută" on the paper (r4 F3): the line leaves its experience and joins the
 * end of another, shown in full. What it proves travels with it; the person
 * chose the move, so it counts as confirmed.
 */
export function moveBulletTo(cv: CvDraft, fromExp: string, i: number, toExp: string): CvDraft {
  const b = cv.experiences.find((e) => e.expId === fromExp)?.bullets[i];
  if (!b || fromExp === toExp || !cv.experiences.some((e) => e.expId === toExp)) return cv;
  const out = mapExp(cv, fromExp, (e) => ({ ...e, bullets: e.bullets.filter((_, k) => k !== i) }));
  return mapExp(out, toExp, (e) => ({ ...e, mode: "full", collapsed: false, bullets: [...e.bullets, { ...b, state: "confirmed" }] }));
}

/** B / I on a whole line. */
export const toggleEmphasis = (cv: CvDraft, expId: string, i: number, which: "bold" | "italic"): CvDraft =>
  mapExp(cv, expId, (e) => ({ ...e, bullets: e.bullets.map((b, k) => (k === i ? { ...b, [which]: !b[which] } : b)) }));

export const setMode = (cv: CvDraft, expId: string, mode: ExpMode): CvDraft => mapExp(cv, expId, (e) => ({ ...e, mode, collapsed: mode !== "full" }));

/** A line or fact from the profile: it joins its own experience (never another), shown in full. */
export function addFromPool(cv: CvDraft, item: PoolItem): CvDraft {
  const bullet: Bullet = { text: item.text, reqIds: item.reqIds, hasFact: item.hasFact, alternatives: [], state: "confirmed" };
  const next = mapExp(cv, item.expId, (e) => ({ ...e, mode: "full", collapsed: false, bullets: e.bullets.some((b) => fold(b.text) === fold(item.text)) ? e.bullets : [...e.bullets, bullet] }));
  return { ...next, pool: cv.pool.filter((p) => !(p.expId === item.expId && p.text === item.text)) };
}

/** A bullet taken out goes back to the pool, so it can return. */
export function removeBullet(cv: CvDraft, expId: string, i: number): CvDraft {
  const b = cv.experiences.find((e) => e.expId === expId)?.bullets[i];
  if (!b) return cv;
  const next = mapExp(cv, expId, (e) => ({ ...e, bullets: e.bullets.filter((_, k) => k !== i) }));
  return { ...next, pool: [...cv.pool, { kind: "bullet", expId, text: b.text, reqIds: b.reqIds, hasFact: b.hasFact }] };
}

export const removeSkill = (cv: CvDraft, skill: string): CvDraft => ({ ...cv, skills: cv.skills.filter((k) => k !== skill), skillPool: cv.skillPool.includes(skill) ? cv.skillPool : [skill, ...cv.skillPool] });
export const addSkill = (cv: CvDraft, skill: string): CvDraft =>
  cv.skills.some((k) => fold(k) === fold(skill)) ? cv : { ...cv, skills: [...cv.skills, skill], skillPool: cv.skillPool.filter((k) => k !== skill) };
export const moveSkill = (cv: CvDraft, from: number, to: number): CvDraft => ({ ...cv, skills: move(cv.skills, from, to) });

/** ↻ on the headline or the summary: the next suggestion after the current text. */
export function cycleText(current: string, options: string[]): string {
  if (!options.length) return current;
  const i = options.indexOf(current);
  return options[(i + 1) % options.length];
}

export type Section = "headline" | "summary" | "experiences" | "skills";
/** "Reset to suggestion" for one section: the rest of the person's edits stay. */
export function resetSection(cv: CvDraft, suggested: CvDraft, section: Section): CvDraft {
  switch (section) {
    case "headline":
      return { ...cv, headline: suggested.headline };
    case "summary":
      return { ...cv, summary: suggested.summary };
    case "experiences":
      return { ...cv, experiences: suggested.experiences, pool: suggested.pool, proposals: suggested.proposals };
    case "skills":
      return { ...cv, skills: suggested.skills, skillPool: suggested.skillPool };
  }
}
