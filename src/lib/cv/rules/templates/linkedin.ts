import { findPeriod } from "../dates";
import { classifyHeader, kindFor, paragraphs } from "../entries";
import type { TaggedLine } from "../sections";
import { fold } from "../text";
import { field, type CvDocument, type ParsedEntry } from "../types";

/**
 * LinkedIn's "Save to PDF": company, then title, then a period with its length
 * in brackets ("March 2021 - Present (3 years 9 months)"), then location, then
 * the description. Several roles at one company share a company line followed
 * by the total time there ("5 years 2 months").
 */

const DURATION_ONLY = /^\(?\s*\d+\s+(years?|yrs?|ani|an)(\s+\d+\s+(months?|mos?|luni|lun[aă]))?\s*\)?$|^\(?\s*\d+\s+(months?|mos?|luni|lun[aă])\s*\)?$/i;
const WITH_DURATION = /\(\s*(?:less than a year|\d+\s+(?:years?|yrs?|months?|mos?|ani|an|luni|lun[aă])[^)]*)\)\s*$/i;

export function isLinkedIn(tagged: TaggedLine[]): boolean {
  const heads = new Set(tagged.filter((t) => t.heading).map((t) => fold(t.line.text.trim())));
  const hasSide = heads.has("top skills") || heads.has("contact") || tagged.some((t) => /^top skills$/i.test(t.line.text.trim()));
  return hasSide && tagged.some((t) => t.section === "experience") && tagged.some((t) => WITH_DURATION.test(t.line.text) && findPeriod(t.line.text));
}

export function readLinkedIn(doc: CvDocument, tagged: TaggedLine[], now: Date): { entries: ParsedEntry[]; skills: string[] } | null {
  if (!isLinkedIn(tagged)) return null;
  const exp = tagged.filter((t) => t.section === "experience" && !t.heading);
  const anchors = exp.map((t, k) => ({ k, p: WITH_DURATION.test(t.line.text) ? findPeriod(t.line.text, now) : null })).filter((a) => a.p);
  if (!anchors.length) return null;

  const isBig = (k: number) => doc.layout && (exp[k].line.bold || exp[k].line.fontSize > doc.bodySize + 0.5);
  const looksLikeText = (k: number) => exp[k].line.text.length > 60 || /[.;]$/.test(exp[k].line.text);
  let company = "";
  const starts: number[] = [];
  const parts = anchors.map(({ k, p }) => {
    const titleAt = k - 1;
    let start = titleAt;
    const above = k - 2;
    if (above >= 0 && DURATION_ONLY.test(exp[above].line.text.trim()) && above - 1 >= 0) {
      company = exp[above - 1].line.text;
      start = above - 1;
    } else if (above >= 0 && (isBig(above) || (!doc.layout && !looksLikeText(above))) && !starts.includes(above)) {
      company = exp[above].line.text;
      start = above;
    }
    starts.push(start);
    return { k, p: p!, titleAt, start, company };
  });

  const entries: ParsedEntry[] = parts.map((e, n) => {
    const next = parts[n + 1];
    let from = e.k + 1;
    const header = classifyHeader([{ text: exp[from]?.line.text ?? "", bold: false }], "experience");
    const location = from < exp.length && header.location.confidence >= 0.8 && exp[from].line.text.length < 60 ? exp[from++].line.text : "";
    const to = next ? next.start : exp.length;
    const desc = exp.slice(from, to).map((t) => t.line.text);
    const text = paragraphs(desc).join(" ");
    const summary = text.length <= 420 ? text : `${text.slice(0, text.lastIndexOf(" ", 418))}…`;
    const title = exp[e.titleAt]?.line.text ?? "";
    return {
      kind: kindFor("experience", `${title} ${e.company}`),
      organization: field(e.company, e.company ? 0.9 : 0),
      title: field(title, title ? 0.9 : 0),
      location: field(location, location ? 0.9 : 0),
      period: field(e.p.text, 0.95),
      start: e.p.start,
      end: e.p.ongoing ? null : e.p.end,
      ongoing: e.p.ongoing,
      summary: field(summary, summary ? 0.9 : 0),
      result: "",
      descriptionLength: text.length,
      recognitions: [],
      descriptionText: text,
      yearOnly: e.p.yearOnly,
      section: "experience",
    };
  });

  // "Top Skills" in the sidebar: LinkedIn lists at most three, one per line.
  const skills: string[] = [];
  const at = tagged.findIndex((t) => /^top skills$/i.test(t.line.text.trim()));
  if (at >= 0) {
    for (const t of tagged.slice(at + 1, at + 4)) {
      if (t.heading || t.line.column !== tagged[at].line.column) break;
      skills.push(t.line.text.trim());
    }
  }
  return { entries, skills };
}
