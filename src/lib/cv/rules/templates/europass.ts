import { findPeriod } from "../dates";
import { kindFor, paragraphs } from "../entries";
import type { TaggedLine } from "../sections";
import { fold, trimPunct } from "../text";
import { field, type ParsedEntry, type Section } from "../types";

/**
 * The classic Europass CV: every value sits next to a fixed label, in Romanian
 * or English. When the labels are there, reading them beats any guessing.
 */

type Key = "period" | "title" | "employer" | "activities" | "sector" | "qualification" | "school";

const LABELS: [Key, string[]][] = [
  ["period", ["perioada", "dates", "date (de la - pana la)", "dates (from - to)"]],
  ["title", ["functia sau postul ocupat", "occupation or position held"]],
  ["employer", ["numele si adresa angajatorului", "name and address of employer"]],
  ["activities", ["activitati si responsabilitati principale", "main activities and responsibilities", "main activities and responsabilities"]],
  ["sector", ["tipul activitatii sau sectorul de activitate", "type of business or sector"]],
  ["qualification", ["calificarea / diploma obtinuta", "calificarea/diploma obtinuta", "title of qualification awarded"]],
  ["school", ["numele si tipul institutiei de invatamant", "name and type of organisation providing education and training", "numele si tipul institutiei de invatamant/furnizorului de formare"]],
];

const ALL = LABELS.flatMap(([key, names]) => names.map((n) => ({ key, n }))).sort((a, b) => b.n.length - a.n.length);

const norm = (s: string) => fold(s).replace(/\s+/g, " ").trim();

/** At least two different Europass labels. */
export function isEuropassText(text: string): boolean {
  const t = norm(text);
  return new Set(ALL.filter(({ n }) => t.includes(n)).map(({ key }) => key)).size >= 2;
}

const labelOf = (line: string) => {
  const t = norm(line);
  const hit = ALL.find(({ n }) => t.startsWith(n));
  return hit ? { key: hit.key, value: trimPunct(line.slice(hit.n.length)) } : null;
};

/** "SC Alfa SRL, Str. Lalelor nr. 3, București" → "SC Alfa SRL". */
const employerName = (v: string) => trimPunct(v.split(/,\s*(?=(?:str\.?|strada|bd\.?|bulevardul|nr\.?|sos\.?|calea|piata|jud\.?|sector|\d))/i)[0]);

export function readEuropass(tagged: TaggedLine[], now: Date): ParsedEntry[] | null {
  if (!isEuropassText(tagged.map((t) => t.line.text).join(" "))) return null;
  const entries: ParsedEntry[] = [];
  type Draft = { section: Section; values: Partial<Record<Key, string[]>> };
  let current: Draft | null = null;
  let lastKey: Key | null = null;

  const finish = () => {
    if (!current) return;
    const v = (k: Key) => (current!.values[k] ?? []).join(" ").trim();
    const period = findPeriod(v("period"), now);
    const school = current.section === "education" || current.section === "certifications" || !!v("qualification");
    const title = school ? v("qualification") : v("title");
    const org = school ? v("school") : employerName(v("employer"));
    if (period && (title || org)) {
      const activities = paragraphs(current.values.activities ?? []).join(" ");
      const summary = activities.length <= 420 ? activities : `${activities.slice(0, activities.lastIndexOf(" ", 418))}…`;
      entries.push({
        kind: kindFor(school ? "education" : current.section, `${title} ${v("sector")}`),
        organization: field(org, org ? 0.95 : 0),
        title: field(title, title ? 0.95 : 0),
        location: field("", 0),
        period: field(period.text, 0.95),
        start: period.start,
        end: period.ongoing ? null : period.end,
        ongoing: period.ongoing,
        summary: field(summary, summary ? 0.95 : 0),
        result: "",
        descriptionLength: activities.length,
      recognitions: [],
      descriptionText: "",
      yearOnly: false,
        section: school ? "education" : "experience",
      });
    }
    current = null;
  };

  for (const t of tagged) {
    if (t.heading) {
      lastKey = null;
      continue;
    }
    const hit = labelOf(t.line.text);
    if (hit) {
      if (hit.key === "period") {
        finish();
        current = { section: t.section === "header" ? "experience" : t.section, values: {} };
      }
      if (!current) continue;
      lastKey = hit.key;
      if (hit.value) (current.values[hit.key] ??= []).push(hit.value);
      continue;
    }
    // A value under its label, or the next line of a long one.
    if (current && lastKey) (current.values[lastKey] ??= []).push(t.line.text);
  }
  finish();
  return entries.length ? entries : null;
}
